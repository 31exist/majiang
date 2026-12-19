import { recordSnapshotStorageKey } from '../../config/backend';
import { apiGetRecordSnapshot, apiCheckRecordHash, type LedgerRecord } from '../../api/win_loss';
import { ensureVerifiedIdentity, getIdentityScope, isCurrentIdentityScope, onIdentityChange, type IdentityScope } from '../../api/client';
import { EMPTY_RECORD_HASH, recordHash } from './hash';
import { isObject } from '../../shared/session';

interface Snapshot {
  schema: 1;
  owner: string;
  hash: string;
  records: LedgerRecord[];
  fetchedAt: number;
}
let owner = '';
let snapshot: Snapshot | null = null;
let fullTask: Promise<Snapshot> | null = null;
let refreshTask: Promise<Snapshot> | null = null;
let generation = 0;
const updates = new Set<() => void>();
const switches = new Set<() => void>();

function subscribe(listeners: Set<() => void>, listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const subscribeSnapshot = (listener: () => void) => subscribe(updates, listener);
export const subscribeIdentity = (listener: () => void) => subscribe(switches, listener);

function notify(listeners: Set<() => void>) {
  for (const listener of listeners) {
    try { listener(); } catch { console.warn('[snapshot] 页面订阅更新失败'); }
  }
}

function abandonRequests() {
  generation++;
  fullTask = null;
  refreshTask = null;
}
onIdentityChange(scope => {
  abandonRequests();
  owner = '';
  snapshot = null;
  if (scope.generation > 1) notify(switches);
});

function invalidated() {
  return Object.assign(new Error('账目请求已失效'), {code: 'SNAPSHOT_INVALIDATED'});
}
function current(scope: IdentityScope, epoch: number) {
  return epoch === generation && scope.uid === owner && isCurrentIdentityScope(scope);
}

// 已发布的小程序使用 schema 1。磁盘数据不可信，先验归属、时间、金额与全量摘要。
function validSnapshot(value: unknown, uid: string): value is Snapshot {
  if (!isObject(value) || value.schema !== 1 || value.owner !== uid || !Array.isArray(value.records) ||
      typeof value.fetchedAt !== 'number' || !(value.fetchedAt > 0 && value.fetchedAt <= Date.now()) ||
      typeof value.hash !== 'string') return false;
  try {
    return recordHash(value.records) === value.hash;
  } catch { return false; }
}
function initialize(uid: string) {
  if (owner === uid) return;
  owner = uid;
  snapshot = null;
  const key = recordSnapshotStorageKey(uid);
  try {
    const saved: unknown = wx.getStorageSync(key);
    if (validSnapshot(saved, uid)) {
      // 只保留业务字段，旧缓存中多余的占位字段在下一次正常写入时移除。
      const records = saved.records.map(({ date, amount, isWin, signed }) => ({ date, amount, isWin, signed }));
      snapshot = {schema: 1, owner: uid, records, hash: saved.hash, fetchedAt: saved.fetchedAt};
    } else if (saved) wx.removeStorageSync(key);
  } catch { /* 存储不可用时回源。 */ }
}

function clearDisk() {
  if (owner) {
    try { wx.removeStorageSync(recordSnapshotStorageKey(owner)); } catch { /* 内存状态优先。 */ }
  }
}
// 内存只接收已核对的快照或确定保存的补丁。发布前先完成更新，订阅者异常不改变写入结果。
function persist(value: Snapshot) {
  const changed = snapshot?.hash !== value.hash;
  snapshot = value;
  try { wx.setStorageSync(recordSnapshotStorageKey(owner), value); }
  catch { clearDisk(); }
  if (changed) notify(updates);
  return value;
}
async function ready() {
  const scope = await ensureVerifiedIdentity();
  if (!isCurrentIdentityScope(scope)) throw invalidated();
  initialize(scope.uid);
  return scope;
}
function fetchFull(scope: IdentityScope, epoch: number): Promise<Snapshot> {
  if (!current(scope, epoch)) throw invalidated();
  if (fullTask) return fullTask;
  const task = apiGetRecordSnapshot().then(result => {
    if (!current(scope, epoch) || result.owner !== owner || !isCurrentIdentityScope(result.identityScope)) throw invalidated();
    if (recordHash(result.data) !== result.hash) throw new Error('完整账目校验不一致，请重试');
    return persist({schema: 1, owner, hash: result.hash, records: result.data, fetchedAt: Date.now()});
  });
  fullTask = task;
  const clear = () => { if (fullTask === task) fullTask = null; };
  task.then(clear, clear);
  return task;
}

function copy(value: Snapshot): Snapshot {
  return {...value, records: value.records.map(row => ({...row}))};
}

// 30 天是软期限。展示和下拉都检查，过期仍可展示，失败不续期。
export async function refreshRecordSnapshot(): Promise<Snapshot> {
  let scope: IdentityScope;
  try { scope = await ready(); }
  catch (error) {
    if (snapshot && owner === getIdentityScope().uid) return copy(snapshot);
    throw error;
  }
  const epoch = generation;
  if (!current(scope, epoch)) throw invalidated();
  if (!refreshTask) {
    const task = apiCheckRecordHash().then(result => {
      if (!current(scope, epoch) || result.owner !== owner || !isCurrentIdentityScope(result.identityScope)) throw invalidated();
      const {hash} = result;
      if (hash === EMPTY_RECORD_HASH) return persist({schema: 1, owner, hash, records: [], fetchedAt: Date.now()});
      if (snapshot && snapshot.hash === hash) return persist({...snapshot, fetchedAt: Date.now()});
      return fetchFull(scope, epoch);
    }).catch(error => {
      if (current(scope, epoch) && snapshot) return snapshot;
      throw error;
    });
    refreshTask = task;
    const clear = () => { if (refreshTask === task) refreshTask = null; };
    task.then(clear, clear);
  }
  const value = await refreshTask;
  if (!current(scope, epoch)) throw invalidated();
  return copy(value);
}

// 统计、切月和翻页在已验证身份下共用内存快照。对外返回副本，页面不能修改基线。
export async function getRecordSnapshot(): Promise<Snapshot> {
  if (snapshot && owner === getIdentityScope().uid) return copy(snapshot);
  const scope = await ready();
  if (!isCurrentIdentityScope(scope)) throw invalidated();
  return snapshot ? copy(snapshot) : refreshRecordSnapshot();
}
export async function reloadRecordSnapshot() {
  const scope = await ready();
  return copy(await fetchFull(scope, generation));
}
export function invalidateRecordSnapshot(expected?: IdentityScope) {
  if (expected && !isCurrentIdentityScope(expected)) return;
  abandonRequests();
  snapshot = null;
  clearDisk();
}
export function applySavedRecord(saved: LedgerRecord, uid: string, identityScope: IdentityScope) {
  if (!isCurrentIdentityScope(identityScope) || identityScope.uid !== uid) return;
  initialize(uid);
  abandonRequests();
  if (!snapshot) return;
  const records = snapshot.records.filter(row => row.date !== saved.date);
  records.push({...saved});
  records.sort((left, right) => left.date.localeCompare(right.date));
  // 保存不续期，也不把一笔记录冒充完整账本。
  persist({...snapshot, hash: recordHash(records), records});
}

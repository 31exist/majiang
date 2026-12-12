import { recordSnapshotStorageKey } from './backend-config.js';
import { apiGetRecordSnapshot, apiCheckRecordHash, validateRecordHash } from './api.js';
import { ensureVerifiedIdentity, getIdentityScope, isCurrentIdentityScope, onIdentityChange } from './http.js';
import { EMPTY_RECORD_HASH, recordHash, signedRecordAmount } from './record-hash.js';

export const RECORD_SNAPSHOT_TTL = 30 * 24 * 60 * 60 * 1000;
let owner = '', snapshot = null, fullTask = null, refreshTask = null, generation = 0;
const copy = value => JSON.parse(JSON.stringify(value));
function invalidated() { const error = new Error('账目请求已失效'); error.code = 'SNAPSHOT_INVALIDATED'; return error; }
function current(scope, epoch) { return epoch === generation && scope.uid === owner && isCurrentIdentityScope(scope); }
function assertCurrent(scope, epoch) { if (!current(scope, epoch)) throw invalidated(); }
function validRecord(row) {
  try {
    signedRecordAmount(row);
    return (row.updatedAt == null || Number.isFinite(row.updatedAt));
  } catch (_) { return false; }
}
function validSnapshot(value, uid) {
  if (!value || value.schema !== 1 || value.owner !== uid || !Array.isArray(value.records)
    || !Number.isFinite(value.fetchedAt) || value.fetchedAt <= 0 || value.fetchedAt > Date.now()
    || typeof value.hash !== 'string' || !/^[0-9a-f]{64}$/.test(value.hash)) return false;
  const dates = new Set();
  return value.records.every(row => validRecord(row) && !dates.has(row.date) && !!dates.add(row.date))
    && recordHash(value.records) === value.hash;
}
function initialize(uid) {
  if (owner === uid) return;
  owner = uid; snapshot = null;
  try {
    const saved = uni.getStorageSync(recordSnapshotStorageKey(uid));
    // 磁盘内容必须先校验归属和实际账目摘要，损坏时丢弃并回源。
    if (validSnapshot(saved, uid)) snapshot = saved;
    else if (saved) uni.removeStorageSync(recordSnapshotStorageKey(uid));
  } catch (_) { snapshot = null; }
}
function notify() { if (typeof uni.$emit === 'function') uni.$emit('record-snapshot-updated'); }
function persist(value) {
  if (!validSnapshot(value, owner)) throw new Error('完整账目快照格式异常');
  const changed = !snapshot || snapshot.owner !== value.owner
    || snapshot.hash !== value.hash;
  snapshot = value;
  try { uni.setStorageSync(recordSnapshotStorageKey(owner), value); }
  catch (_) { try { uni.removeStorageSync(recordSnapshotStorageKey(owner)); } catch (_) { /* 本次继续使用内存快照。 */ } }
  if (changed) notify();
  return value;
}
function matches(value, hash) {
  return value && recordHash(value.records) === hash;
}
async function ready() {
  const scope = await ensureVerifiedIdentity();
  if (!isCurrentIdentityScope(scope)) throw invalidated();
  initialize(scope.uid);
  return scope;
}
function fetchFull(scope, epoch) {
  if (fullTask) return fullTask;
  const pending = apiGetRecordSnapshot().then(result => {
    assertCurrent(scope, epoch);
    if (result.owner !== owner || !isCurrentIdentityScope(result.identityScope)) throw invalidated();
    const hash = validateRecordHash(result.hash);
    if (recordHash(result.data) !== hash) throw new Error('完整账目校验不一致，请重试');
    return persist({ schema: 1, owner, hash,
      records: result.data, fetchedAt: Date.now() });
  });
  fullTask = pending;
  const clear = () => { if (fullTask === pending) fullTask = null; };
  pending.then(clear, clear);
  return pending;
}

// 页面展示及刷新统一check；通过校验续期，已有账本时后台失败保留展示。
export async function refreshRecordSnapshot() {
  let scope;
  try { scope = await ready(); }
  catch (error) {
    if (snapshot && owner === getIdentityScope().uid) return copy(snapshot);
    throw error;
  }
  if (!refreshTask) {
    const epoch = generation;
    const pending = apiCheckRecordHash().then(result => {
      assertCurrent(scope, epoch);
      if (result.owner !== owner || !isCurrentIdentityScope(result.identityScope)) throw invalidated();
      const hash = validateRecordHash(result.hash);
      if (hash === EMPTY_RECORD_HASH) {
        // 权威空账本优先，不以金额为0或磁盘内容推断空态。
        return persist({ schema: 1, owner, hash: EMPTY_RECORD_HASH,
          records: [], fetchedAt: Date.now() });
      }
      if (snapshot && matches(snapshot, hash)) {
        return persist({ ...snapshot, hash, fetchedAt: Date.now() });
      }
      return fetchFull(scope, epoch);
    });
    const tolerant = pending.catch(error => {
      if (current(scope, epoch) && snapshot) return snapshot;
      throw error;
    });
    refreshTask = tolerant;
    const clear = () => { if (refreshTask === tolerant) refreshTask = null; };
    tolerant.then(clear, clear);
  }
  return copy(await refreshTask);
}
// 统计、切月、翻页及范围变化只读同一份快照，不自行发起摘要检查。
export async function getRecordSnapshot() {
  if (snapshot && owner === getIdentityScope().uid) return copy(snapshot);
  await ready();
  return snapshot ? copy(snapshot) : refreshRecordSnapshot();
}
// 需要重新核查账目时强制全量，不先查询第二次摘要。
export async function reloadRecordSnapshot() {
  const scope = await ready();
  return copy(await fetchFull(scope, generation));
}
export function invalidateRecordSnapshot(expectedScope) {
  if (expectedScope && !isCurrentIdentityScope(expectedScope)) return;
  generation++; snapshot = null; fullTask = null; refreshTask = null;
  if (owner) try { uni.removeStorageSync(recordSnapshotStorageKey(owner)); } catch (_) { /* 内存已失效。 */ }
}
export function applySavedRecord(saved, uid, identityScope = getIdentityScope()) {
  if (!isCurrentIdentityScope(identityScope) || owner && owner !== uid) return false;
  initialize(uid);
  const previous = snapshot;
  generation++; fullTask = null; refreshTask = null;
  if (!previous || !validRecord(saved)) return false;
  const records = previous.records.filter(row => row.date !== saved.date);
  records.push({ date: saved.date, amount: saved.amount, isWin: saved.isWin, signed: signedRecordAmount(saved), updatedAt: saved.updatedAt });
  records.sort((left, right) => left.date.localeCompare(right.date));
  // 成功后立即更新正式缓存摘要；后台check确认前不续期。
  persist({ ...previous, hash: recordHash(records), records });
  return true;
}

onIdentityChange(scope => {
  generation++; owner = ''; snapshot = null; fullTask = null; refreshTask = null;
  if (typeof uni.$emit === 'function') uni.$emit('record-snapshot-identity-changed', scope);
});

import { CLOUD_ENV } from './cloud-config.js';
import { apiGetRecordSnapshot, apiCheckRecordSnapshotVersion } from './api.js';

const STORAGE_KEY = `record_snapshot_v1:${CLOUD_ENV}`;
let initialized = false, snapshot = null, loading = null, versionCheck = null, lastVersionCheckAt = 0, generation = 0;

function validRecord(record) {
  if (!record || typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) || !Number.isSafeInteger(record.amount) || record.amount < 0 || record.amount > 99999 || typeof record.isWin !== 'boolean' || !Number.isFinite(record.updatedAt)) return false;
  const parsed = new Date(record.date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === record.date;
}
function validSnapshot(value) {
  if (!value || value.version !== 1 || typeof value.owner !== 'string' || !value.owner || !Number.isSafeInteger(value.recordSnapshotVersion) || value.recordSnapshotVersion < 1 || !Array.isArray(value.records) || !Number.isFinite(value.fetchedAt)) return false;
  const dates = new Set();
  return value.records.every(record => validRecord(record) && !dates.has(record.date) && !!dates.add(record.date));
}
const copy = value => JSON.parse(JSON.stringify(value));
function init() {
  if (initialized) return;
  initialized = true;
  try {
    const saved = uni.getStorageSync(STORAGE_KEY);
    snapshot = validSnapshot(saved) ? saved : null;
    if (saved && !snapshot) uni.removeStorageSync(STORAGE_KEY);
  } catch (_) { snapshot = null; }
}
function persist(value) {
  if (!validSnapshot(value)) throw new Error('完整账目快照格式异常');
  snapshot = value;
  try { uni.setStorageSync(STORAGE_KEY, value); }
  catch (error) {
    try { uni.removeStorageSync(STORAGE_KEY); } catch (_) { /* keep the valid in-memory snapshot for this session */ }
    console.warn('[snapshot] local persistence failed; using memory for this session:', error);
  }
}
function fromCloud(result, requestGeneration) {
  if (requestGeneration !== generation) {
    const error = new Error('完整账目快照请求已失效');
    error.code = 'SNAPSHOT_INVALIDATED';
    throw error;
  }
  if (!result || typeof result.owner !== 'string' || !Number.isSafeInteger(result.recordSnapshotVersion) || !Array.isArray(result.data)) throw new Error('完整账目快照返回格式异常');
  const previousVersion = snapshot?.recordSnapshotVersion;
  const value = { version: 1, owner: result.owner, recordSnapshotVersion: result.recordSnapshotVersion, records: result.data, fetchedAt: Date.now() };
  persist(value);
  lastVersionCheckAt = value.fetchedAt;
  if (previousVersion !== undefined && previousVersion !== value.recordSnapshotVersion && typeof uni.$emit === 'function') uni.$emit('record-snapshot-updated');
  return value;
}

async function fetchSnapshot() {
  if (!loading) {
    const requestGeneration = generation;
    const pending = apiGetRecordSnapshot().then(result => fromCloud(result, requestGeneration));
    loading = pending;
    const clear = () => { if (loading === pending) loading = null; };
    pending.then(clear, clear);
  }
  return loading;
}
function checkVersionInBackground() {
  if (versionCheck || !snapshot || Date.now() - lastVersionCheckAt < 60000) return;
  lastVersionCheckAt = Date.now();
  const current = snapshot;
  versionCheck = apiCheckRecordSnapshotVersion().then(result => {
    if (result.owner !== current.owner || result.recordSnapshotVersion !== current.recordSnapshotVersion) return fetchSnapshot();
    return current;
  }).catch(error => { console.warn('[snapshot] version check failed:', error); return current; }).finally(() => { versionCheck = null; });
}
export function verifyRecordSnapshotVersion() { init(); checkVersionInBackground(); }
export async function getRecordSnapshot() {
  init();
  if (snapshot) { checkVersionInBackground(); return copy(snapshot); }
  return copy(await fetchSnapshot());
}
export async function reloadRecordSnapshot() {
  invalidateRecordSnapshot();
  return copy(await fetchSnapshot());
}
export function invalidateRecordSnapshot() {
  init(); generation++; snapshot = null; loading = null; versionCheck = null; lastVersionCheckAt = 0;
  try { uni.removeStorageSync(STORAGE_KEY); } catch (_) { /* next read refetches */ }
}
export function applySavedRecord(saved, owner, recordSnapshotVersion) {
  init();
  if (!snapshot) return false;
  if (snapshot.owner !== owner || !validRecord(saved) || !Number.isSafeInteger(recordSnapshotVersion) || recordSnapshotVersion !== snapshot.recordSnapshotVersion + 1) { invalidateRecordSnapshot(); return false; }
  const records = snapshot.records.filter(record => record.date !== saved.date);
  records.push({ date: saved.date, amount: saved.amount, isWin: saved.isWin, updatedAt: saved.updatedAt });
  records.sort((a, b) => a.date.localeCompare(b.date));
  try {
    generation++; loading = null;
    persist({ ...snapshot, recordSnapshotVersion, records, fetchedAt: Date.now() });
    return true;
  }
  catch (error) { invalidateRecordSnapshot(); console.warn('[snapshot] saved record was not cached:', error); return false; }
}
export function reconcileDayRecord(date, record) {
  init(); if (!snapshot) return;
  const records = snapshot.records.filter(item => item.date !== date);
  if (record) records.push({ date: record.date, amount: record.amount, isWin: record.isWin, updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now() });
  records.sort((a, b) => a.date.localeCompare(b.date));
  try { persist({ ...snapshot, records, fetchedAt: Date.now() }); } catch (_) { invalidateRecordSnapshot(); }
}

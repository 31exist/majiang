import { CLOUD_ENV } from './cloud-config.js';
// All persisted balances live in one atomic storage value. Preferences use other keys.
export const CACHE_TTL = 72 * 60 * 60 * 1000;
const STORAGE_KEY = `account_cache_v1:${CLOUD_ENV}`;
let state, owner = '', diskAvailable = true, epoch = 0;
const revisions = new Map();
const inflight = new Map();
let clearing = false, resetSerial = 0;
export function resetToken() { return resetSerial; }
export function assertResetToken(token) { if (token !== resetSerial) throw invalidatedError(); }

export function invalidatedError() {
  const error = new Error('查询期间账目缓存已失效');
  error.code = 'CACHE_INVALIDATED';
  return error;
}
export function isCacheInvalidated(error) { return error && error.code === 'CACHE_INVALIDATED'; }
function empty() { return { version: 1, owner: '', entries: {}, pending: {}, lastNow: Date.now() }; }
function persist() {
  if (!diskAvailable) return;
  // Bound disk usage; eviction is safe because absent data is queried again.
  const keys = Object.keys(state.entries).sort((a, b) => (state.entries[b]?.fetchedAt || 0) - (state.entries[a]?.fetchedAt || 0));
  for (const key of keys.slice(128)) delete state.entries[key];
  try { uni.setStorageSync(STORAGE_KEY, state); }
  catch (error) {
    // Never trust an older disk snapshot after a failed write. Try to remove it.
    diskAvailable = false;
    state.entries = {};
    try { uni.removeStorageSync(STORAGE_KEY); } catch (_) { /* session stays uncached */ }
    console.warn('[cache] 本地存储不可用，本次改为直接查询', error);
  }
}
function init() {
  if (state) return;
  state = empty();
  try {
    const saved = uni.getStorageSync(STORAGE_KEY);
    if (saved && saved.version === 1 && typeof saved.owner === 'string' && saved.entries && typeof saved.entries === 'object' && !Array.isArray(saved.entries) && saved.pending && typeof saved.pending === 'object' && !Array.isArray(saved.pending) && Object.keys(saved.pending).every(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && saved.pending[date] === true) && Number.isFinite(saved.lastNow)) {
      state = saved;
      if (Date.now() < saved.lastNow) state.entries = {};
      // A write may have reached the server before the previous process ended.
      for (const date of Object.keys(state.pending)) evictDate(date);
    }
  } catch (_) { diskAvailable = false; }
}
function clock() {
  init();
  const now = Date.now();
  if (now < state.lastNow) { epoch++; state.entries = {}; persist(); }
  state.lastNow = now;
  return now;
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
export function setCacheOwner(value) {
  init();
  if (typeof value !== 'string' || !value) throw new Error('用户身份无效');
  if (state.owner !== value) { state = empty(); state.owner = value; epoch++; persist(); }
  owner = value;
}
function baseDateKeys(date) { return ['total', `year:${date.slice(0, 4)}`, `month:${date.slice(0, 7)}`, `days:${date.slice(0, 7)}`, `day:${date}`]; }
function rangeIncludesDate(key, date) {
  return /^total:\d{4}-\d{2}-\d{2}$/.test(key) && date >= key.slice(6);
}
export function dateKeys(date) {
  // Include ranges that are only in flight, not yet present on disk.
  const known = new Set([...Object.keys(state.entries), ...revisions.keys()]);
  return [...baseDateKeys(date), ...[...known].filter(key => rangeIncludesDate(key, date))];
}
function evictDate(date) { for (const key of dateKeys(date)) delete state.entries[key]; }
function bump(keys) { for (const key of keys) revisions.set(key, (revisions.get(key) || 0) + 1); }
function blocked(key) { return Object.keys(state.pending).some(date => baseDateKeys(date).includes(key) || rangeIncludesDate(key, date)); }
export function scopeRevision(keys) {
  init();
  for (const key of keys) if (!revisions.has(key)) revisions.set(key, 0);
  return keys.map(key => revisions.get(key)).join('/');
}
export function cacheStamp(keys) { clock(); return `${epoch}/${scopeRevision(keys)}`; }
export function assertCacheStamp(keys, stamp) { if (stamp !== cacheStamp(keys)) throw invalidatedError(); }
export function peekCache(key, validate) {
  const now = clock();
  if (!owner || !diskAvailable || blocked(key)) return undefined;
  const entry = state.entries[key];
  if (!entry) return undefined;
  try {
    if (!Number.isFinite(entry.fetchedAt) || entry.fetchedAt > now || now - entry.fetchedAt >= CACHE_TTL || !validate(entry.value)) throw new Error('invalid');
    return copy(entry.value);
  } catch (_) { delete state.entries[key]; persist(); return undefined; }
}
// Commit related values together: one synchronous disk write per cloud response.
export function storeCacheBatch(items, fetchedAt) {
  init();
  if (!owner || !diskAvailable) return;
  const entries = [];
  for (const { key, value, validate } of items) {
    if (!blocked(key) && validate(value)) entries.push([key, { value: copy(value), fetchedAt }]);
  }
  if (!entries.length) return;
  for (const [key, entry] of entries) state.entries[key] = entry;
  persist();
}
export function sharedQuery(key, scopes, loader) {
  const stamp = cacheStamp(scopes);
  const id = `${key}@${stamp}`;
  if (inflight.has(id)) return inflight.get(id);
  const promise = Promise.resolve().then(() => { assertCacheStamp(scopes, stamp); return loader(); }).then(value => { assertCacheStamp(scopes, stamp); return value; });
  inflight.set(id, promise);
  const clear = () => { if (inflight.get(id) === promise) inflight.delete(id); };
  promise.then(clear, clear);
  return promise;
}
export function beginWrite(date) {
  init();
  const wasPending = !!state.pending[date];
  bump(dateKeys(date));
  state.pending[date] = true;
  // Attempt the journal before sending the write; storage failure disables caching.
  persist();
  return { wasPending };
}
export function finishWrite(date, outcome, write) {
  init();
  bump(dateKeys(date));
  if (outcome !== 'rejected') evictDate(date);
  // An unknown outcome keeps affected scopes uncached until a confirmed save of this day.
  if (outcome === 'success' || (outcome === 'rejected' && !write?.wasPending)) delete state.pending[date];
  persist();
}
export function invalidateAccountCache() {
  init();
  // No awaits: version switch and storage update cannot interleave with another tap.
  epoch++; resetSerial++;
  if (clearing) return;
  clearing = true;
  try {
    const hadEntries = Object.keys(state.entries).length > 0;
    state.entries = {};
    if (hadEntries) persist(); // Further taps need no repeated disk writes.
  }
  finally { clearing = false; }
}

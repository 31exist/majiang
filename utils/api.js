import { peekCache, storeCacheBatch, sharedQuery, setCacheOwner, cacheStamp, assertCacheStamp, beginWrite, finishWrite, invalidateAccountCache, isCacheInvalidated, resetToken, assertResetToken, scopeRevision, invalidatedError } from './account-cache.js';
export { invalidateAccountCache, isCacheInvalidated };

export function callCloud(name, data = {}) {
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    if (typeof wx === 'undefined' || !wx.cloud) { reject(new Error('云开发未初始化')); return; }
    wx.cloud.callFunction({ name, data,
      success: res => {
        if (res.result && res.result.success === true) resolve(res.result);
        else {
          const error = new Error(res.result?.message || '云函数返回异常');
          // Only an explicit rejection is a definite non-write, not a malformed reply.
          error.definiteRejection = res.result?.success === false;
          reject(error);
        }
      },
      fail: error => reject(error || new Error('云函数调用失败'))
    });
    // #endif
    // #ifndef MP-WEIXIN
    reject(new Error('非微信小程序环境'));
    // #endif
  });
}

// Verify identity once per process, before reading disk balances. No database query.
let identity;
function ensureOwner() {
  if (!identity) {
    const pending = callCloud('getStats', { identityOnly: true }).then(result => {
      if (typeof result.owner !== 'string' || !result.owner) {
        const error = new Error('getStats云函数版本不匹配，请重新上传部署');
        error.code = 'CLOUD_PROTOCOL_MISMATCH';
        throw error;
      }
      setCacheOwner(result.owner);
      return result.owner;
    });
    identity = pending;
    pending.catch(() => { if (identity === pending) identity = null; });
  }
  return identity;
}
async function readOwner(scopes) {
  const reset = resetToken(), revision = scopeRevision(scopes);
  await ensureOwner();
  assertResetToken(reset);
  if (revision !== scopeRevision(scopes)) throw invalidatedError();
}
export function statsPeriod() {
  const date = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}
const safeAmount = value => Number.isSafeInteger(value);
function validDays(value, prefix) {
  if (!Array.isArray(value) || value.length > 31) return false;
  const dates = new Set();
  return value.every(row => {
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !row.date.startsWith(prefix + '-') || dates.has(row.date) || !Number.isSafeInteger(row.amount) || row.amount < 0 || row.amount > 99999 || typeof row.isWin !== 'boolean') return false;
    const date = new Date(row.date + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.date) return false;
    dates.add(row.date); return true;
  });
}
function sumDays(rows) { return rows.reduce((sum, row) => sum + (row.isWin ? row.amount : -row.amount), 0); }
function cachedCalendarTotal(prefix) {
  const days = peekCache(`days:${prefix}`, value => validDays(value, prefix));
  return days === undefined ? undefined : sumDays(days);
}
const writes = new Set();
export async function apiAddRecord(date, amount, isWin) {
  await ensureOwner();
  if (writes.has(date)) throw new Error('这一天正在保存，请稍候');
  writes.add(date);
  const write = beginWrite(date);
  try {
    const result = await callCloud('addRecord', { date, amount, isWin });
    if (result.date !== date) throw new Error('保存返回格式异常，需核对保存结果');
    finishWrite(date, 'success', write);
    return result;
  } catch (error) {
    finishWrite(date, error.definiteRejection ? 'rejected' : 'unknown', write);
    throw error;
  } finally { writes.delete(date); }
}

export async function apiGetStats(startDate = '') {
  // Capture before identity/bootstrap so a red-tile tap also fences this wait.
  const period = statsPeriod();
  const prefix = `${period.year}-${String(period.month).padStart(2, '0')}`;
  const keys = { total: startDate ? `total:${startDate}` : 'total', month: `month:${prefix}`, year: `year:${period.year}` };
  const scopes = Object.values(keys);
  await readOwner(scopes);
  const stamp = cacheStamp(scopes);
  const data = {};
  for (const name of Object.keys(keys)) {
    data[name] = name === 'month' ? cachedCalendarTotal(prefix) : undefined;
    if (data[name] === undefined) data[name] = peekCache(keys[name], safeAmount);
  }
  const missing = Object.keys(keys).filter(name => data[name] === undefined);
  if (missing.length) {
    const result = await sharedQuery(`stats:${prefix}:${startDate}:${missing.join(',')}`, scopes, () => callCloud('getStats', { startDate, year: period.year, month: period.month, scopes: missing }));
    assertCacheStamp(scopes, stamp);
    if (!result.data || result.period?.year !== period.year || result.period?.month !== period.month || !missing.every(name => safeAmount(result.data[name]))) throw new Error('统计返回格式异常，请检查云函数是否已更新');
    const fetchedAt = Date.now(), cacheItems = [];
    for (const name of missing) {
      // A parallel calendar query may already have established this month's snapshot.
      const calendarTotal = name === 'month' ? cachedCalendarTotal(prefix) : undefined;
      if (calendarTotal !== undefined) { data[name] = calendarTotal; continue; }
      data[name] = result.data[name];
      cacheItems.push({ key: keys[name], value: data[name], validate: safeAmount });
    }
    storeCacheBatch(cacheItems, fetchedAt);
  }
  const calendarTotal = cachedCalendarTotal(prefix);
  if (calendarTotal !== undefined) data.month = calendarTotal;
  assertCacheStamp(scopes, stamp);
  return { success: true, data };
}

export async function apiGetMonthList(year, month) {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const key = `days:${prefix}`, scopes = [key, `month:${prefix}`];
  await readOwner(scopes);
  const validate = value => validDays(value, prefix);
  const cached = peekCache(key, validate);
  if (cached !== undefined) return { success: true, data: cached };
  const stamp = cacheStamp(scopes);
  const result = await sharedQuery(key, scopes, () => callCloud('getMonthList', { year, month }));
  assertCacheStamp(scopes, stamp);
  if (!validate(result.data)) throw new Error('当月账目格式异常');
  const fetchedAt = Date.now();
  // Calendar and its total share one query and one expiry, never rounded display values.
  const total = sumDays(result.data);
  storeCacheBatch([{ key, value: result.data, validate }, { key: `month:${prefix}`, value: total, validate: safeAmount }], fetchedAt);
  return result;
}

export async function apiGetRecord(date) {
  await readOwner([`day:${date}`]);
  // Editor always checks the cloud. Only simultaneous requests are deduplicated.
  return sharedQuery(`day:${date}`, [`day:${date}`], () => callCloud('getRecord', { date }));
}

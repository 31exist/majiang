import { request, ensureVerifiedIdentity, getIdentityScope, isCurrentIdentityScope } from './http.js';
import { validRecordDate } from './record-hash.js';
import { sessionChangedError } from './session.js';

const ROOT = '/api/user_win_loss/';
export function validateRecordHash(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new Error('账本摘要格式异常');
  return value;
}
function normalizeItem(item) {
  if (!item || !validRecordDate(item.play_date) || !Number.isInteger(item.amount)
    || item.amount < -2147483648 || item.amount > 2147483647) throw new Error('账目返回格式异常');
  return { date: item.play_date, amount: Math.abs(item.amount), isWin: item.amount >= 0,
    signed: item.amount === 0 ? 0 : item.amount, updatedAt: null };
}
function owned(result) {
  if (!isCurrentIdentityScope(result.scope)) throw sessionChangedError();
  return { owner: result.scope.uid, identityScope: result.scope };
}
const writes = new Set();
export async function apiAddRecord(date, amount, isWin) {
  if (!validRecordDate(date) || !Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') {
    const error = new Error('记账金额或输赢选项无效'); error.definiteRejection = true; throw error;
  }
  const before = getIdentityScope();
  let expectedScope;
  try {
    expectedScope = await ensureVerifiedIdentity();
    if (before.uid && !isCurrentIdentityScope(before)) throw sessionChangedError();
  } catch (error) { error.definiteRejection = true; throw error; }
  const key = JSON.stringify([expectedScope, date]);
  if (writes.has(key)) { const error = new Error('这一天正在保存，请稍候'); error.definiteRejection = true; throw error; }
  writes.add(key);
  try {
    const signed = amount === 0 ? 0 : isWin ? amount : -amount;
    const result = await request(ROOT + 'save_user_win_loss', 'POST', { play_date: date, amount: signed });
    const identity = owned(result);
    // 保存接口仅确认成功；写入本地账本的内容仍待返回页面check，不伪造ID/时间。
    return { ...identity,
      data: { date, amount, isWin: signed >= 0, signed, updatedAt: null } };
  } catch (error) { error.identityScope = expectedScope; throw error; }
  finally { writes.delete(key); }
}
export async function apiGetRecordSnapshot() {
  const result = await request(ROOT + 'get_user_win_loss_list');
  const identity = owned(result);
  if (!Array.isArray(result.data?.items)) throw new Error('完整账目返回格式异常');
  const hash = validateRecordHash(result.data?.win_loss_hash);
  return { ...identity, hash, data: result.data.items.map(normalizeItem) };
}
export async function apiCheckRecordHash() {
  const result = await request(ROOT + 'get_user_win_loss_hash');
  const identity = owned(result), hash = validateRecordHash(result.data?.win_loss_hash);
  return { ...identity, hash };
}
export async function apiGetRecord(date) {
  if (!validRecordDate(date)) throw new Error('记账日期无效');
  const result = await request(ROOT + 'get_user_win_loss_list?start_date=' + encodeURIComponent(date) + '&end_date=' + encodeURIComponent(date));
  const identity = owned(result);
  if (!Array.isArray(result.data?.items) || result.data.items.length > 1) throw new Error('单日账目返回格式异常');
  const row = result.data.items.length ? normalizeItem(result.data.items[0]) : null;
  if (row && row.date !== date) throw new Error('单日账目日期不匹配');
  return { ...identity, data: row };
}

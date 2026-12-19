import { request, ensureVerifiedIdentity, getIdentityScope, isCurrentIdentityScope, type IdentityScope } from './client';
import { validRecordDate } from '../features/win_loss/hash';
import { sessionChangedError, isObject } from '../shared/session';

export interface LedgerRecord {
  date: string;
  amount: number;
  isWin: boolean;
  signed: number;
  updatedAt: null;
}
const ROOT = '/api/user_win_loss/';
export function validateRecordHash(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new Error('账本摘要格式异常');
  return value;
}

function normalizeItem(item: unknown): LedgerRecord {
  if (!isObject(item) || !validRecordDate(item.play_date) || typeof item.amount !== 'number' ||
      !Number.isInteger(item.amount) || item.amount < -2147483648 || item.amount > 2147483647) {
    throw new Error('账目返回格式异常');
  }
  return {date: item.play_date, amount: Math.abs(item.amount), isWin: item.amount >= 0,
    signed: item.amount || 0, updatedAt: null};
}

function owned(result: {scope: IdentityScope}) {
  if (!isCurrentIdentityScope(result.scope)) throw sessionChangedError();
  return {owner: result.scope.uid, identityScope: result.scope};
}

function rejection(error: unknown) {
  return Object.assign(error instanceof Error ? error : new Error('保存请求未发出'), {definiteRejection: true});
}
const writes = new Set<string>();
export async function apiAddRecord(date: string, amount: number, isWin: boolean) {
  if (!validRecordDate(date) || !Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') {
    throw rejection(new Error('记账金额或输赢选项无效'));
  }
  const before = getIdentityScope();
  let expectedScope: IdentityScope;
  try {
    expectedScope = await ensureVerifiedIdentity();
    if ((before.uid && !isCurrentIdentityScope(before)) || !isCurrentIdentityScope(expectedScope)) throw sessionChangedError();
  } catch (error) { throw rejection(error); }
  const key = JSON.stringify([expectedScope, date]);
  if (writes.has(key)) throw rejection(new Error('这一天正在保存，请稍候'));
  writes.add(key);
  try {
    const signed = amount === 0 ? 0 : isWin ? amount : -amount;
    const result = await request(ROOT + 'save_user_win_loss', 'POST', {play_date: date, amount: signed});
    // 保存只确认成功。本地补丁复用提交值，返回页面再校验摘要。
    return {...owned(result), data: normalizeItem({play_date: date, amount: signed})};
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error('保存结果未知'), {identityScope: expectedScope});
  } finally { writes.delete(key); }
}

export async function apiGetRecordSnapshot() {
  const result = await request(ROOT + 'get_user_win_loss_list');
  const identity = owned(result);
  if (!isObject(result.data) || !Array.isArray(result.data.items)) throw new Error('完整账目返回格式异常');
  const hash = validateRecordHash(result.data.win_loss_hash);
  return {...identity, hash, data: result.data.items.map(normalizeItem)};
}
export async function apiCheckRecordHash() {
  const result = await request(ROOT + 'get_user_win_loss_hash');
  const identity = owned(result);
  return {...identity, hash: validateRecordHash(isObject(result.data) && result.data.win_loss_hash)};
}
export async function apiGetRecord(date: string) {
  if (!validRecordDate(date)) throw new Error('记账日期无效');
  const result = await request(ROOT + 'get_user_win_loss_list?start_date=' + date + '&end_date=' + date);
  const identity = owned(result);
  if (!isObject(result.data) || !Array.isArray(result.data.items) || result.data.items.length > 1) {
    throw new Error('单日账目返回格式异常');
  }
  const row = result.data.items.length ? normalizeItem(result.data.items[0]) : null;
  if (row && row.date !== date) throw new Error('单日账目日期不匹配');
  return {...identity, data: row};
}

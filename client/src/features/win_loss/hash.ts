import { sha256Ascii } from '../../utils/sha256';

interface HashRow { date: string; amount: number; isWin: boolean; signed?: number }

// 账本摘要与后端使用相同编码；不依赖浏览器crypto或微信平台API。
export const EMPTY_RECORD_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
export function validRecordDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1000-01-01') return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function signedRecordAmount(record: HashRow) {
  if (!record || !validRecordDate(record.date) || !Number.isInteger(record.amount) || record.amount < 0
    || typeof record.isWin !== 'boolean') throw new Error('账目数据格式异常');
  const amount = record.amount === 0 ? 0 : record.isWin ? record.amount : -record.amount;
  if (amount < -2147483648 || amount > 2147483647 || record.signed !== undefined && record.signed !== amount) throw new Error('账目金额格式异常');
  return amount;
}
export function recordHash(records: readonly HashRow[]) {
  if (!Array.isArray(records)) throw new Error('完整账目格式异常');
  const dates = new Set<string>();
  for (const record of records) {
    signedRecordAmount(record);
    if (dates.has(record.date)) throw new Error('完整账目存在重复日期');
    dates.add(record.date);
  }
  const text = [...records].sort((left, right) => left.date.localeCompare(right.date))
    .map(record => record.date + '|' + signedRecordAmount(record) + '\n').join('');
  return sha256Ascii(text);
}

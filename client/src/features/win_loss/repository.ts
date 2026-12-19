import { apiAddRecord, apiGetRecord, type LedgerRecord } from '../../api/win_loss';
import { isCurrentIdentityScope, type IdentityScope } from '../../api/client';
import { getRecordSnapshot, reloadRecordSnapshot, applySavedRecord, invalidateRecordSnapshot } from './snapshot';
import { MIN_RECORD_DATE, today } from '../../utils/date';
export { refreshRecordSnapshot, subscribeSnapshot, subscribeIdentity } from './snapshot';
export type { LedgerRecord };
export type DateMap = Record<string, LedgerRecord>;

export async function addRecord(date: string, amount: number, isWin: boolean) {
  const result = await apiAddRecord(date, amount, isWin).catch(async (error: Error & {
    definiteRejection?: boolean; identityScope?: IdentityScope;
  }) => {
    if (!error.definiteRejection && error.identityScope && isCurrentIdentityScope(error.identityScope)) {
      // 只核查，不重放。即使核查成功，调用方也需知道这次写响应丢失。
      invalidateRecordSnapshot(error.identityScope);
      try { await reloadRecordSnapshot(); } catch { console.warn('[snapshot] 暂时无法核查保存结果'); }
    }
    throw error;
  });
  applySavedRecord(result.data, result.owner, result.identityScope);
  return result;
}

export async function getRecord(date: string) {
  return (await apiGetRecord(date)).data;
}

export async function getSnapshotStats(startDate = '') {
  const {records} = await getRecordSnapshot();
  const current = today(), year = current.slice(0, 4), month = current.slice(0, 7);
  const stats = {total: 0, month: 0, year: 0};
  for (const row of records) {
    if (row.date < MIN_RECORD_DATE) continue;
    if (row.date >= startDate) stats.total += row.signed;
    if (row.date.startsWith(year)) stats.year += row.signed;
    if (row.date.startsWith(month)) stats.month += row.signed;
  }
  return stats;
}

const monthKey = (year: number, month: number) => year + '-' + String(month).padStart(2, '0');
export async function getMonthMap(year: number, month: number) {
  return (await getMonthMaps([{year, month}]))[monthKey(year, month)];
}

export async function getMonthMaps(months: ReadonlyArray<{year: number; month: number}>) {
  const maps: Record<string, DateMap> = {};
  for (const item of months) maps[monthKey(item.year, item.month)] = {};
  const {records} = await getRecordSnapshot();
  for (const row of records) {
    const map = maps[row.date.slice(0, 7)];
    if (map) map[row.date] = row;
  }
  return maps;
}

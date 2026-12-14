// utils/storage.js
// 账目以云端为准；首页和日历从历史全量快照计算，单日编辑仍实时查询。
import { solarStrToLunar } from './lunar.js';
import { apiAddRecord, apiGetRecord } from './api.js';
import { getRecordSnapshot, reloadRecordSnapshot, applySavedRecord, invalidateRecordSnapshot } from './record-snapshot.js';
import { MIN_RECORD_DATE } from './date-picker.js';
import { isCurrentIdentityScope } from './http.js';
export { invalidateRecordSnapshot, refreshRecordSnapshot } from './record-snapshot.js';

// ========== 云端接口（全部 async，失败直接抛） ==========

/**
 * 新增/覆盖记录（同一天自动覆盖）
 */
export async function addRecord(date, amount, isWin) {
	amount = Number(amount);
	if (!Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') throw new Error('记账金额或输赢选项无效');
	try {
		const result = await apiAddRecord(date, amount, isWin);
		applySavedRecord(result.data, result.owner, result.identityScope);
		return result;
	} catch (error) {
		if (!error.definiteRejection && (!error.identityScope || isCurrentIdentityScope(error.identityScope))) {
			invalidateRecordSnapshot(error.identityScope);
			try { await reloadRecordSnapshot(); } catch (reloadError) { console.warn('[snapshot] uncertain save could not be reconciled:', reloadError); }
		}
		throw error;
	}
}

/**
 * 统计：{ total, month, year }
 */
export async function getSnapshotStats(startDate = '') {
	const { records } = await getRecordSnapshot();
	const current = today(), yearPrefix = current.slice(0, 4), monthPrefix = current.slice(0, 7);
	const sum = rows => rows.reduce((total, record) => total + (record.isWin ? record.amount : -record.amount), 0);
	const supported = records.filter(record => record.date >= MIN_RECORD_DATE);
	return { total: sum(supported.filter(record => !startDate || record.date >= startDate)), month: sum(supported.filter(record => record.date.startsWith(monthPrefix))), year: sum(supported.filter(record => record.date.startsWith(yearPrefix))) };
}

/**
 * 日历当月列表 → dateMap { dateStr: record }
 */
export async function getMonthMap(year, month) {
	const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return (await getMonthMaps([{ year, month }]))[prefix];
}

// 多月视图一次读取并遍历快照，避免每张月历重复复制整本历史账目。
export async function getMonthMaps(months) {
  const month2Map = {};
  for (const item of months) month2Map[`${item.year}-${String(item.month).padStart(2, '0')}`] = {};
  const { records } = await getRecordSnapshot();
  for (const record of records) {
    const map = month2Map[record.date.slice(0, 7)];
    if (!map) continue;
    if (map[record.date]) throw new Error('当月存在重复账目');
    map[record.date] = normalizeRecord(record);
  }
  return month2Map;
}

// ========== 工具方法 ==========

export function today() {
	const d = new Date(Date.now() + 8 * 3600000);
	const yyyy = d.getUTCFullYear();
	const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(d.getUTCDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

export function formatDateCN(dateStr) {
	const [, m, d] = dateStr.split('-');
	return `${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

export function buildMonthGrid(year, month, dateMap = {}) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const length = Math.ceil((offset + count) / 7) * 7;
  return Array.from({ length }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1, index - offset + 1));
    const dateStr = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
    const isOutsideMonth = date.getUTCMonth() + 1 !== month;
    return { date: dateStr, day: date.getUTCDate(), isEmpty: false, isOutsideMonth,
      record: isOutsideMonth ? null : dateMap[dateStr] || null, lunar: solarStrToLunar(dateStr) };
  });
}

// null means the day has no record; failed reads still throw and block saving.
export async function getRecord(date) {
  const res = await apiGetRecord(date);
  if (!res || !Object.prototype.hasOwnProperty.call(res, 'data')) throw new Error('getRecord 返回格式异常');
  return res.data === null ? null : normalizeRecord(res.data);
}

function normalizeRecord(record) {
  if (!record || typeof record.date !== 'string' || !Number.isSafeInteger(record.amount) || record.amount < 0 || record.amount > 2147483648 || typeof record.isWin !== 'boolean') throw new Error('账目数据格式异常');
  return { date: record.date, amount: record.amount, isWin: record.isWin, updatedAt: record.updatedAt, signed: record.isWin ? record.amount : -record.amount };
}

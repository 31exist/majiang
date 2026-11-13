// utils/storage.js
// 账目以云端为准；首页和日历从历史全量快照计算，单日编辑仍实时查询。
import { solarStrToLunar } from './lunar.js';
import { apiAddRecord, apiGetRecord } from './api.js';
import { getRecordSnapshot, reloadRecordSnapshot, applySavedRecord, reconcileDayRecord, invalidateRecordSnapshot } from './record-snapshot.js';
import { MIN_RECORD_DATE } from './date-picker.js';
export { invalidateRecordSnapshot } from './record-snapshot.js';

// ========== 云端接口（全部 async，失败直接抛） ==========

/**
 * 新增/覆盖记录（同一天自动覆盖）
 */
export async function addRecord(date, amount, isWin) {
	amount = Number(amount);
	if (!Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') throw new Error('记账金额或输赢选项无效');
	try {
		const result = await apiAddRecord(date, amount, isWin);
		if (!applySavedRecord(result.data, result.owner, result.recordSnapshotVersion)) {
			try { await reloadRecordSnapshot(); } catch (error) { console.warn('[snapshot] save succeeded but full reload failed:', error); }
		}
		return result;
	} catch (error) {
		if (!error.definiteRejection) {
			invalidateRecordSnapshot();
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
	const { records } = await getRecordSnapshot();
	const prefix = `${year}-${String(month).padStart(2, '0')}`;
	const map = {};
	records.filter(record => record.date.startsWith(prefix + '-')).forEach(r => {
		if (map[r.date]) throw new Error('当月存在重复账目');
		map[r.date] = normalizeRecord(r);
	});
	return map;
}

// ========== 工具方法 ==========

export function today() {
	const d = new Date();
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

export function formatDateCN(dateStr) {
	const [, m, d] = dateStr.split('-');
	return `${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

export function buildMonthGrid(year, month, dateMap) {
	const firstDay = new Date(year, month - 1, 1);
	const daysInMonth = new Date(year, month, 0).getDate();
	const startPadding = (firstDay.getDay() + 6) % 7;

	const grid = [];

	for (let i = 0; i < startPadding; i++) {
		grid.push({ date: '', day: '', isEmpty: true });
	}

	for (let d = 1; d <= daysInMonth; d++) {
		const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
		grid.push({
			date: dateStr,
			day: d,
			isEmpty: false,
			record: dateMap[dateStr] || null,
			lunar: solarStrToLunar(dateStr)
		});
	}

	const remain = Math.ceil(grid.length / 7) * 7 - grid.length;
	for (let d = 1; d <= remain; d++) {
		grid.push({ date: '', day: '', isEmpty: true });
	}

	return grid;
}

// null means the day has no record; failed reads still throw and block saving.
export async function getRecord(date) {
  const res = await apiGetRecord(date);
  if (!res || !Object.prototype.hasOwnProperty.call(res, 'data')) throw new Error('getRecord 返回格式异常');
  if (res.data === null) { reconcileDayRecord(date, null); return null; }
  const record = normalizeRecord(res.data);
  reconcileDayRecord(date, res.data);
  return record;
}

function normalizeRecord(record) {
  if (!record || typeof record.date !== 'string' || !Number.isSafeInteger(record.amount) || record.amount < 0 || record.amount > 99999 || typeof record.isWin !== 'boolean') throw new Error('账目数据格式异常');
  return { date: record.date, amount: record.amount, isWin: record.isWin, updatedAt: record.updatedAt, signed: record.isWin ? record.amount : -record.amount };
}

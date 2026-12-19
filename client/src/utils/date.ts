export const MIN_RECORD_DATE = '2026-01-01';
const MIN_YEAR = Number(MIN_RECORD_DATE.slice(0, 4));
const twoDigits = (value: number) => String(value).padStart(2, '0');

export function today() {
  // 账本按北京时间划分业务日，设备时区变化不影响记账。
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

export function formatDateCN(date: string) {
  const [, month, day] = date.split('-').map(Number);
  return month + '月' + day + '日';
}

function dayStart(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysBefore(date: string, currentDate: string) {
  return (dayStart(currentDate) - dayStart(date)) / 86400000;
}

// 年、月切换时重新收紧后续列，兼容 31 日和闰日的回退。
export function buildDatePicker(selected: string, limit: string) {
  const [maxYear, maxMonth, maxDay] = limit.split('-').map(Number);
  const candidate = selected || limit;
  const parts = (candidate < MIN_RECORD_DATE ? MIN_RECORD_DATE : candidate).split('-').map(Number);
  const year = Math.max(MIN_YEAR, Math.min(Number.isFinite(parts[0]) ? parts[0] : maxYear, maxYear));
  const monthLimit = year === maxYear ? maxMonth : 12;
  const month = Math.max(1, Math.min(parts[1] || 1, monthLimit));
  const monthLength = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dayLimit = year === maxYear && month === maxMonth ? Math.min(monthLength, maxDay) : monthLength;
  const day = Math.max(1, Math.min(parts[2] || 1, dayLimit));
  const years = Array.from({length: maxYear - MIN_YEAR + 1}, (_, i) => (MIN_YEAR + i) + '年');
  const months = Array.from({length: monthLimit}, (_, i) => (i + 1) + '月');
  const days = Array.from({length: dayLimit}, (_, i) => (i + 1) + '日');
  return {
    columns: [years, months, days],
    value: [year - MIN_YEAR, month - 1, day - 1],
    date: year + '-' + twoDigits(month) + '-' + twoDigits(day)
  };
}

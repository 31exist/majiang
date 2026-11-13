// Display only selectable dates; clamp day when the year or month changes.
export const MIN_RECORD_DATE = '2026-01-01';

export function buildDatePicker(selected, limit) {
  const firstYear = Number(MIN_RECORD_DATE.slice(0, 4));
  const [maxYear, maxMonth, maxDay] = limit.split('-').map(Number);
  const candidate = String(selected || limit);
  const parts = (candidate < MIN_RECORD_DATE ? MIN_RECORD_DATE : candidate).split('-').map(Number);
  const year = Math.max(firstYear, Math.min(Number.isFinite(parts[0]) ? parts[0] : maxYear, maxYear));
  const monthLimit = year === maxYear ? maxMonth : 12;
  const month = Math.max(1, Math.min(parts[1] || 1, monthLimit));
  const daysInMonth = new Date(year, month, 0).getDate();
  const dayLimit = year === maxYear && month === maxMonth ? Math.min(daysInMonth, maxDay) : daysInMonth;
  const day = Math.max(1, Math.min(parts[2] || 1, dayLimit));
  const years = Array.from({ length: maxYear - firstYear + 1 }, (_, i) => (firstYear + i) + '年');
  const months = Array.from({ length: monthLimit }, (_, i) => (i + 1) + '月');
  const days = Array.from({ length: dayLimit }, (_, i) => (i + 1) + '日');
  return { columns: [years, months, days], value: [year - firstYear, month - 1, day - 1], date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}

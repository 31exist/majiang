import { MIN_RECORD_DATE } from './date-picker.js';

export const OVERVIEW_PAGE_SIZE = 6;
export const OVERVIEW_RANGES = [
  { value: '3', label: '近3个月' },
  { value: '6', label: '近半年' },
  { value: 'year', label: '今年' }
];

// Recent ranges include the current month. Never request future/pre-launch months.
export function overviewMonths(range, todayDate) {
  if (!OVERVIEW_RANGES.some(item => item.value === range)) return [];
  const [year, month] = todayDate.split('-').map(Number);
  const last = year * 12 + month - 1;
  const [minYear, minMonth] = MIN_RECORD_DATE.split('-').map(Number);
  const first = Math.max(minYear * 12 + minMonth - 1, range === 'year' ? year * 12 : last - Number(range) + 1);
  const result = [];
  for (let index = last; index >= first; index--) {
    const y = Math.floor(index / 12), m = index % 12 + 1;
    result.push({ key: `${y}-${String(m).padStart(2, '0')}`, year: y, month: m });
  }
  return result;
}

// All mini calendars reserve six full weeks. No lunar calculation or display.
export function overviewGrid(year, month, dateMap = {}) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return Array.from({ length: 42 }, (_, index) => {
    const day = index - offset + 1;
    if (day < 1 || day > count) return { isEmpty: true, date: '', day: '', record: null };
    const date = `${prefix}-${String(day).padStart(2, '0')}`;
    return { isEmpty: false, date, day, record: dateMap[date] || null };
  });
}

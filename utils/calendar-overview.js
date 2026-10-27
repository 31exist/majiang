import { MIN_RECORD_DATE } from './date-picker.js';

// Browsing starts at this month and ends at launch, across year boundaries.
export function overviewMonths(todayDate) {
  const [year, month] = todayDate.split('-').map(Number);
  const last = year * 12 + month - 1;
  const [minYear, minMonth] = MIN_RECORD_DATE.split('-').map(Number);
  const first = minYear * 12 + minMonth - 1;
  const result = [];
  for (let index = last; index >= first; index--) {
    const y = Math.floor(index / 12), m = index % 12 + 1;
    result.push({ key: `${y}-${String(m).padStart(2, '0')}`, year: y, month: m });
  }
  return result;
}

// Include a partly visible row so the initial list fills the viewport and can scroll.
// Invalid measurements fall back to four cards; callers clamp to remaining months.
export function overviewPageSize(windowHeight, gridTop, cardHeight, rowGap) {
  if (![windowHeight, gridTop, cardHeight, rowGap].every(Number.isFinite) || windowHeight <= 0 || cardHeight <= 0 || rowGap < 0) return 4;
  const available = Math.max(0, windowHeight - gridTop);
  return Math.max(1, Math.ceil((available - .01) / (cardHeight + rowGap))) * 2;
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

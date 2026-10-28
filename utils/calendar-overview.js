export const OVERVIEW_START_MONTH = '2026-01';

// The overview starts at this month and stops at January 2026.
export function overviewMonths(todayDate) {
  const [year, month] = todayDate.split('-').map(Number);
  const last = year * 12 + month - 1;
  const [minYear, minMonth] = OVERVIEW_START_MONTH.split('-').map(Number);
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
  if (![windowHeight, gridTop, rowGap].every(Number.isFinite) || windowHeight <= 0 || rowGap < 0) return 4;
  if (Array.isArray(cardHeight)) {
    if (!cardHeight.length || !cardHeight.every(height => Number.isFinite(height) && height > 0)) return 4;
    let top = gridTop, count = 0;
    for (const height of cardHeight) {
      if (top >= windowHeight - .01) break;
      count += 2; top += height + rowGap;
    }
    return Math.max(2, count);
  }
  if (!Number.isFinite(cardHeight) || cardHeight <= 0) return 4;
  const available = Math.max(0, windowHeight - gridTop);
  return Math.max(1, Math.ceil((available - .01) / (cardHeight + rowGap))) * 2;
}

// Reserve only the complete weeks required by this month, before querying amounts.
export function overviewGrid(year, month, dateMap = {}) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const cells = Math.ceil((offset + count) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => {
    const day = index - offset + 1;
    if (day < 1 || day > count) return { isEmpty: true, date: '', day: '', record: null };
    const date = `${prefix}-${String(day).padStart(2, '0')}`;
    return { isEmpty: false, date, day, record: dateMap[date] || null };
  });
}

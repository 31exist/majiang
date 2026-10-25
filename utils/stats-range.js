import { MIN_RECORD_DATE } from './date-picker.js';

// Only these fixed labels can be displayed; there is no free-text input.
export const STATS_RANGE_TAGS = [
  { id: 'none', name: '默认标签' },
  { id: 'recent', name: '最近战况' },
  { id: 'spring-festival', name: '春节团圆局' },
  { id: 'hometown', name: '回老家打牌' },
  { id: 'farm-break', name: '家人一起玩' },
  { id: 'friends', name: '好友切磋局' },
  { id: 'neighbors', name: '邻里麻将局' },
  { id: 'holiday', name: '假期放松局' }
];
const SETTINGS_KEY = 'stats_range_settings_v1';

export function rangeTagName(id) {
  const tag = STATS_RANGE_TAGS.find(item => item.id === id);
  return tag && tag.id !== 'none' ? tag.name : '';
}
export function isValidRangeDate(date, limit) {
  if (date === '') return true;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < MIN_RECORD_DATE || date > limit) return false;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}
export function formatRangeDate(date) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}
export function readStatsRange(limit) {
  try {
    const saved = uni.getStorageSync(SETTINGS_KEY);
    if (saved && typeof saved === 'object' && isValidRangeDate(saved.startDate, limit)) {
      return { startDate: saved.startDate, tagId: saved.startDate && STATS_RANGE_TAGS.some(tag => tag.id === saved.tagId) ? saved.tagId : 'none' };
    }
    // Preserve the start date selected before labels were introduced.
    const oldDate = uni.getStorageSync('stats_start_date');
    if (isValidRangeDate(oldDate, limit)) return { startDate: oldDate, tagId: 'none' };
  } catch (_) { /* unavailable local preferences fall back to historical totals */ }
  return { startDate: '', tagId: 'none' };
}
export function saveStatsRange(startDate, tagId, limit) {
  if (!isValidRangeDate(startDate, limit) || !STATS_RANGE_TAGS.some(tag => tag.id === tagId)) throw new Error('统计设置无效');
  // One write keeps the selected date and label consistent if storage fails.
  uni.setStorageSync(SETTINGS_KEY, { startDate, tagId: startDate ? tagId : 'none' });
}

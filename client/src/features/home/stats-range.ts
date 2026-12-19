import { MIN_RECORD_DATE } from '../../utils/date';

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

export interface StatsRange { startDate: string; tagId: string }

export function rangeTagName(id: string) {
  const tag = STATS_RANGE_TAGS.find(item => item.id === id);
  return tag && tag.id !== 'none' ? tag.name : '';
}

export function isValidRangeDate(date: unknown, limit: string): date is string {
  if (date === '') return true;
  if (typeof date !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date < MIN_RECORD_DATE || date > limit) return false;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function formatRangeDate(date: string) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return year + '年' + month + '月' + day + '日';
}

export function readStatsRange(limit: string): StatsRange {
  try {
    const saved: Partial<StatsRange> | undefined = wx.getStorageSync(SETTINGS_KEY);
    if (saved && isValidRangeDate(saved.startDate, limit)) {
      const tagId = saved.startDate && saved.tagId && rangeTagName(saved.tagId) ? saved.tagId : 'none';
      return { startDate: saved.startDate, tagId };
    }
    // 保留标签功能上线前用户选好的起始日期。
    const oldDate: unknown = wx.getStorageSync('stats_start_date');
    if (isValidRangeDate(oldDate, limit)) return { startDate: oldDate, tagId: 'none' };
  } catch { /* 本地不可读时按默认范围展示。 */ }
  return { startDate: '', tagId: 'none' };
}

export function saveStatsRange(startDate: string, tagId: string, limit: string) {
  if (!isValidRangeDate(startDate, limit) || !STATS_RANGE_TAGS.some(tag => tag.id === tagId)) throw new Error('统计设置无效');
  // 一次写入，避免只保存日期或标签。
  wx.setStorageSync(SETTINGS_KEY, { startDate, tagId: startDate ? tagId : 'none' });
}

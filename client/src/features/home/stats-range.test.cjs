const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const range = require(path.join(process.env.CLIENT_TEST_BUILD, 'features/home/stats-range.js'));
const today = '2026-11-12';

test('统计范围仅接受历史所有或有效日期，覆盖起点、今天、闰日和非法输入', () => {
  for (const date of ['', '2026-01-01', '2026-02-28', today]) assert.equal(range.isValidRangeDate(date, today), true, date);
  for (const date of [null, undefined, 20260101, '2025-12-31', '2026-11-13', '2025-02-28', '2026-02-29', '2026-04-31', '2026-1-01', ' 2026-01-01']) {
    assert.equal(range.isValidRangeDate(date, today), false, String(date));
  }
  assert.equal(range.isValidRangeDate('2028-02-29', '2028-02-29'), true);
  assert.equal(range.formatRangeDate('2026-01-01'), '2026年1月1日');
});

test('统计日期与标签一次写入，历史所有清除标签，旧版本起始日期能恢复', t => {
  const store = new Map();
  const prior = global.wx;
  t.after(() => { global.wx = prior; });
  global.wx = {
    getStorageSync(key) { return store.has(key) ? structuredClone(store.get(key)) : ''; },
    setStorageSync(key, data) { store.set(key, structuredClone(data)); }
  };
  const all = { startDate: '', tagId: 'none' };
  assert.equal(range.STATS_RANGE_TAGS.length, 8);
  assert.equal(new Set(range.STATS_RANGE_TAGS.map(tag => tag.id)).size, 8);
  range.saveStatsRange('2026-01-01', 'friends', today);
  assert.deepEqual(range.readStatsRange(today), { startDate: '2026-01-01', tagId: 'friends' });
  assert.equal(range.rangeTagName('friends'), '好友切磋局');
  assert.equal(range.rangeTagName('none'), '');
  assert.equal(range.rangeTagName('unknown'), '');

  range.saveStatsRange('', 'holiday', today);
  assert.deepEqual(range.readStatsRange(today), all);
  assert.deepEqual(store.get('stats_range_settings_v1'), all);
  assert.throws(() => range.saveStatsRange('2026-11-13', 'none', today), /统计设置无效/);
  assert.throws(() => range.saveStatsRange('2026-11-12', 'custom-text', today), /统计设置无效/);

  store.set('stats_range_settings_v1', { startDate: '2026-02-30', tagId: 'friends' });
  store.set('stats_start_date', '2025-06-01');
  assert.deepEqual(range.readStatsRange(today), all);
  store.set('stats_start_date', '2026-06-01');
  assert.deepEqual(range.readStatsRange(today), { startDate: '2026-06-01', tagId: 'none' });
  store.set('stats_range_settings_v1', { startDate: '2026-06-01', tagId: 'removed-tag' });
  assert.deepEqual(range.readStatsRange(today), { startDate: '2026-06-01', tagId: 'none' });
  store.set('stats_range_settings_v1', { startDate: '2026-11-13', tagId: 'friends' });
  store.set('stats_start_date', '2026-11-13');
  assert.deepEqual(range.readStatsRange(today), all);
  global.wx.getStorageSync = () => { throw Error('unavailable'); };
  assert.deepEqual(range.readStatsRange(today), all);
});

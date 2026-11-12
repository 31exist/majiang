// Offline boundary checks for the homepage cumulative start-date preference.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
if (!vm.SourceTextModule) {
  const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
const root = path.resolve(__dirname, '..');
const store = new Map();
const clone = value => structuredClone(value);
const context = vm.createContext({
  Date,
  uni: {
    getStorageSync(key) { return store.has(key) ? clone(store.get(key)) : ''; },
    setStorageSync(key, value) { store.set(key, clone(value)); }
  }
});
const modules = new Map();
async function load(file) {
  if (modules.has(file)) return modules.get(file);
  const module = new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { context, identifier: file });
  modules.set(file, module);
  await module.link((specifier, parent) => load(path.resolve(path.dirname(parent.identifier), specifier)));
  return module;
}

(async () => {
  const module = await load(path.join(root, 'utils/stats-range.js'));
  await module.evaluate();
  const range = module.namespace;
  const today = '2026-11-12';

  for (const date of ['', '2025-01-01', '2025-12-31', '2026-02-28', today]) assert.equal(range.isValidRangeDate(date, today), true, date);
  for (const date of [null, undefined, 20260101, '2024-12-31', '2026-11-13', '2025-02-29', '2026-02-29', '2026-04-31', '2026-1-01', ' 2026-01-01']) assert.equal(range.isValidRangeDate(date, today), false, String(date));
  assert.equal(range.isValidRangeDate('2028-02-29', '2028-02-29'), true);
  assert.equal(range.formatRangeDate('2025-01-01'), '2025年1月1日');

  range.saveStatsRange('2025-01-01', 'friends', today);
  assert.deepEqual(clone(range.readStatsRange(today)), { startDate: '2025-01-01', tagId: 'friends' });
  assert.equal(range.rangeTagName('friends'), '好友切磋局');
  assert.equal(range.rangeTagName('none'), '');
  assert.equal(range.rangeTagName('unknown'), '');

  range.saveStatsRange('', 'holiday', today);
  assert.deepEqual(clone(range.readStatsRange(today)), { startDate: '', tagId: 'none' });
  assert.deepEqual(clone(store.get('stats_range_settings_v1')), { startDate: '', tagId: 'none' });
  assert.throws(() => range.saveStatsRange('2026-11-13', 'none', today), /统计设置无效/);
  assert.throws(() => range.saveStatsRange('2026-11-12', 'custom-text', today), /统计设置无效/);

  store.set('stats_range_settings_v1', { startDate: '2026-02-30', tagId: 'friends' });
  store.set('stats_start_date', '2025-06-01');
  assert.deepEqual(clone(range.readStatsRange(today)), { startDate: '2025-06-01', tagId: 'none' });
  store.set('stats_range_settings_v1', { startDate: '2025-06-01', tagId: 'removed-tag' });
  assert.deepEqual(clone(range.readStatsRange(today)), { startDate: '2025-06-01', tagId: 'none' });
  store.set('stats_range_settings_v1', { startDate: '2026-11-13', tagId: 'friends' });
  store.set('stats_start_date', '2026-11-13');
  assert.deepEqual(clone(range.readStatsRange(today)), { startDate: '', tagId: 'none' });

  assert.equal(range.STATS_RANGE_TAGS.length, 8);
  assert.equal(new Set(range.STATS_RANGE_TAGS.map(tag => tag.id)).size, 8);
  console.log('PASS: cumulative range validates minimum/today/leap/invalid/future dates, persists atomically, constrains labels, migrates legacy dates and safely falls back.');
})().catch(error => { console.error(error); process.exit(1); });

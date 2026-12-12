// Offline exhaustive verification against HKO-derived month starts; no app/cloud writes.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
if (!process.argv.includes('--zone')) {
  for (const timezone of ['Asia/Shanghai', 'UTC', 'America/New_York']) {
    require('node:child_process').execFileSync(process.execPath, [__filename, '--zone'], {
      env: { ...process.env, TZ: timezone }, stdio: 'inherit'
    });
  }
} else (async () => {
  const source = fs.readFileSync(path.join(root, 'utils/lunar.js'), 'utf8');
  const { solarToLunar, solarStrToLunar } = await import('data:text/javascript,' + encodeURIComponent(source));
  const { buildDatePicker, MIN_RECORD_DATE } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(root, 'utils/date-picker.js'), 'utf8')));
  const ref = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../qa/testkit/lunar-hko-reference.json'), 'utf8'));
  const starts = [ref.initialMonth, ...ref.monthStarts];
  const stamp = text => Date.parse(text + 'T00:00:00Z');
  const end = stamp(ref.range[1]);
  let current = 0, count = 0, leapDays = 0;
  const monthNames = ['正月','二月','三月','四月','五月','六月','七月','八月','九月','十月','冬月','腊月'];
  for (let year = 2025; year <= 2054; year++) {
    const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lengths = [31,isLeap ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
    for (let month = 1; month <= 12; month++) {
      assert.equal(new Date(Date.UTC(year, month, 0)).getUTCDate(), lengths[month - 1]);
      for (let day = 1; day <= lengths[month - 1]; day++) {
        const iso = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
        const time = stamp(iso);
        assert.equal(new Date(time).toISOString().slice(0,10), iso);
        assert.equal(time, stamp(ref.range[0]) + count * 86400000, 'civil day gap or duplicate');
        while (current + 1 < starts.length && stamp(starts[current + 1][0]) <= time) current++;
        const [start, ly, lm, leap] = starts[current];
        const ld = (time - stamp(start)) / 86400000 + 1;
        const actual = solarToLunar(year, month, day);
        assert.deepEqual([actual.year, actual.month, actual.day, actual.isLeap], [ly, lm, ld, leap], iso);
        assert.equal(actual.monthStr, (leap ? '闰' : '') + monthNames[lm - 1]);
        assert.equal(solarStrToLunar(iso), actual.fullStr, 'cached conversion mismatch');
        if (iso >= MIN_RECORD_DATE) {
          const picker = buildDatePicker(iso, ref.range[1]);
          assert.equal(picker.date, iso); assert.equal(picker.columns[0][0], '2026年');
          assert.equal(picker.columns[2].length, lengths[month - 1]);
          const currentLimit = buildDatePicker(iso, iso);
          assert.equal(currentLimit.columns[0].at(-1), year + '年');
          assert.equal(currentLimit.columns[1].at(-1), month + '月');
          assert.equal(currentLimit.columns[2].at(-1), day + '日');
        }
        count++; if (month === 2 && day === 29) leapDays++;
      }
    }
  }
  assert.equal(count, 10957); assert.equal(leapDays, 7); assert.equal(end, stamp(ref.range[0]) + (count - 1) * 86400000);
  assert.equal(solarStrToLunar('2026-10-24'), '九月十五');
  assert.equal(solarStrToLunar('2025-07-25'), '闰六月初一');
  assert.equal(solarStrToLunar('2034-01-01'), '闰冬月十一');
  assert.equal(MIN_RECORD_DATE, '2026-01-01');
  assert.equal(buildDatePicker('2025-12-31', '2026-10-24').date, MIN_RECORD_DATE);
  assert.equal(buildDatePicker('2027-01-01', '2026-10-24').date, '2026-01-01');
  for (const [y,m,d] of [[2025,2,29],[2026,2,30],[2026,0,1],[2026,13,1],[1899,12,31],[2100,1,1]]) assert.throws(() => solarToLunar(y,m,d), RangeError);
  console.log(`PASS ${process.env.TZ}: ${count} civil/lunar dates and date-picker options match HKO reference; 7 leap days, month starts, leap months, cross-year and invalid-date guards.`);
})().catch(error => { console.error(error); process.exitCode = 1; });

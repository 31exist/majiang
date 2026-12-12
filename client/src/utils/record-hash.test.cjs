const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
(async () => {
  const source = fs.readFileSync(path.join(__dirname, 'record-hash.js'));
  const hash = await import('data:text/javascript;base64,' + source.toString('base64'));
  const expected = text => crypto.createHash('sha256').update(text).digest('hex');
  for (const text of ['', 'abc', 'a'.repeat(55), 'b'.repeat(56), 'c'.repeat(64), 'abc123'.repeat(1000)]) {
    assert.equal(hash.sha256Ascii(text), expected(text));
  }
  assert.equal(hash.EMPTY_RECORD_HASH, expected(''));
  const rows = [{ date: '2026-12-12', amount: 0, isWin: false }, { date: '2025-01-01', amount: 123, isWin: false }, { date: '2026-02-28', amount: 99999, isWin: true }];
  assert.equal(hash.recordHash(rows), expected('2025-01-01|-123\n2026-02-28|99999\n2026-12-12|0\n'));
  assert.notEqual(hash.recordHash(rows.slice(0, 0)), hash.recordHash(rows.slice(0, 1)));
  assert.throws(() => hash.recordHash([rows[0], rows[0]]));
  assert.throws(() => hash.recordHash([{ date: '2026-02-29', amount: 1, isWin: true }]));
  assert.throws(() => hash.recordHash([{ date: '2026-12-12', amount: 1, isWin: true, signed: -1 }]));
  assert.equal(hash.validRecordDate('2028-02-29'), true);
  assert.equal(hash.validRecordDate('1900-02-29'), false);
  console.log('PASS record-hash: 独立SHA-256黄金值、完整历史排序、有效0元、重复/非法日、金额一致性');
})().catch(error => { console.error(error); process.exitCode = 1; });

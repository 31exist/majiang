const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { recordHash, EMPTY_RECORD_HASH, validRecordDate } = require(path.join(process.env.CLIENT_TEST_BUILD, 'features/win_loss/hash'));
const { sha256Ascii } = require(path.join(process.env.CLIENT_TEST_BUILD, 'utils/sha256'));
const expected = text => createHash('sha256').update(text).digest('hex');

test('各长度输入的摘要与 Node 标准库一致', () => {
  for (const text of ['', 'abc', 'a'.repeat(55), 'b'.repeat(56), 'c'.repeat(64), 'abc123'.repeat(1000)]) {
    assert.equal(sha256Ascii(text), expected(text));
  }
  assert.equal(EMPTY_RECORD_HASH, expected(''));
  assert.equal(recordHash([]), EMPTY_RECORD_HASH);
});

test('完整账目按日期升序计算，保留历史、负数和实际零元', () => {
  const rows = [
    { date: '2026-12-12', amount: 0, isWin: false, signed: 0 },
    { date: '2025-01-01', amount: 123, isWin: false, signed: -123 },
    { date: '2026-02-28', amount: 99999, isWin: true, signed: 99999 }
  ];
  const input = structuredClone(rows);
  assert.equal(recordHash(rows), expected('2025-01-01|-123\n2026-02-28|99999\n2026-12-12|0\n'));
  assert.deepEqual(rows, input, '计算摘要不能改变原始记录顺序');
  assert.notEqual(recordHash([rows[0]]), EMPTY_RECORD_HASH);
});

test('拒绝重复日期和无效日期，区分世纪平年与闰年', () => {
  const row = { date: '2026-02-28', amount: 1, isWin: true, signed: 1 };
  assert.throws(() => recordHash([row, row]), /重复日期/);
  assert.throws(() => recordHash(new Array(1)), /账目数据格式异常/);
  assert.throws(() => recordHash([{ ...row, date: '2026-02-29' }]), /账目数据格式异常/);
  assert.equal(validRecordDate('2028-02-29'), true);
  assert.equal(validRecordDate('2000-02-29'), true);
  assert.equal(validRecordDate('1900-02-29'), false);
});

test('缺失 signed 或与实际输赢不符时拒绝计算摘要', () => {
  const row = { date: '2026-12-12', amount: 1, isWin: true };
  assert.throws(() => recordHash([row]), /账目金额格式异常/);
  assert.throws(() => recordHash([{ ...row, signed: -1 }]), /账目金额格式异常/);
  assert.throws(() => recordHash([{ ...row, amount: 0 }]), /账目金额格式异常/);
});

const assert = require('node:assert/strict');
const { runtime, row } = require('./tests/cloud-harness.cjs');

(async () => {
  const data = Array.from({ length: 400 }, (_, i) => {
    const date = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    return row(date, i % 2 ? i : -i, `r${String(i).padStart(5, '0')}`);
  });
  data.push(row('2026-10-23', -20, 'r00401'), row('2026-10-23', 500, 'other', 'u2'));

  let rt = runtime(data);
  const api = rt.load('recordApi');
  let out = await api({ action: 'getRecordSnapshot' });
  assert.equal(out.success, true);
  assert.equal(out.action, 'getRecordSnapshot');
  assert.equal(out.owner, 'u1');
  assert.equal(out.recordSnapshotVersion, 1);
  assert.equal(out.data.length, 401);
  assert.equal(rt.users.length, 1); // Existing records lazily create the user row.

  out = await api({ action: 'checkRecordSnapshotVersion' });
  assert.equal(out.recordSnapshotVersion, 1);
  assert.equal(out.data, null);

  out = await api({ action: 'getRecord', date: '2026-10-23' });
  assert.deepEqual(JSON.parse(JSON.stringify(out.data)), { date: '2026-10-23', amount: 20, isWin: false, updatedAt: 10 });

  out = await api({ action: 'saveRecord', date: '2026-10-23', amount: 66, isWin: true });
  assert.equal(out.recordSnapshotVersion, 2);
  assert.equal(out.data.operation, 'updated');
  assert.equal(rt.calls.transaction, 1);

  out = await api({ action: 'saveRecord', date: '2026-10-22', amount: 12, isWin: false });
  assert.equal(out.recordSnapshotVersion, 3);
  assert.equal(out.data.operation, 'created');
  assert.equal(rt.rows.filter(item => item._openid === 'u1' && item.date === '2026-10-22').length, 1);

  rt = runtime([row('2026-10-23', 20)], { failUserUpdate: true });
  const atomicApi = rt.load('recordApi');
  await assert.rejects(atomicApi({ action: 'saveRecord', date: '2026-10-23', amount: 66, isWin: true }), /injected/);
  assert.equal(rt.rows[0].amount, 20);
  assert.equal(rt.users[0].recordSnapshotVersion, 1);

  rt = runtime([row('2026-10-01', 1), row('2026-10-01', 2, 'r2')]);
  assert.equal((await rt.load('recordApi')({ action: 'getRecordSnapshot' })).success, false);
  assert.equal((await rt.load('recordApi')({ action: 'getRecord', date: '2026-10-01' })).success, false);
  assert.equal((await rt.load('recordApi')({ action: 'saveRecord', date: '2026-10-01', amount: 10, isWin: true })).success, false);
  assert.equal(rt.calls.update, 0);

  rt = runtime([]);
  const emptyApi = rt.load('recordApi');
  for (const event of [{ amount: -1, isWin: true }, { amount: 1.5, isWin: true }, { amount: 100000, isWin: true }, { amount: '10', isWin: true }, { amount: 1, isWin: 'false' }]) {
    assert.equal((await emptyApi({ action: 'saveRecord', date: '2026-10-23', ...event })).success, false);
  }
  assert.equal((await emptyApi({ action: 'saveRecord', date: '2026-10-24', amount: 1, isWin: true })).success, false);
  assert.equal((await emptyApi({ action: 'saveRecord', date: '2025-12-31', amount: 1, isWin: true })).success, false);
  assert.equal((await emptyApi({ action: 'saveRecord', date: '2026-02-30', amount: 1, isWin: true })).success, false);
  assert.equal((await emptyApi({ action: 'getRecord', date: '2025-12-31' })).success, false);
  assert.equal((await emptyApi({ action: 'getRecord', date: '2026-10-24' })).success, false);
  assert.equal((await emptyApi({ action: 'getStat' })).success, false);
  assert.equal((await emptyApi({ action: 'getMonthRecordList' })).success, false);
  assert.equal((await emptyApi({ action: 'unknown' })).success, false);

  console.log('PASS: unified snapshot API, lazy users migration, pagination, owner isolation, validation, duplicate refusal and transactional save/version rollback.');
})().catch(error => { console.error(error); process.exit(1); });

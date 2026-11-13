// Contract automation: sends frontend-shaped events through the real recordApi entry.
const assert = require('node:assert/strict');
const { runtime, row } = require('./tests/cloud-harness.cjs');
const clean = value => JSON.parse(JSON.stringify(value));

function assertSuccess(response, action) {
  assert.equal(response.success, true);
  assert.equal(response.action, action);
  assert.equal(response.owner, 'u1');
  assert.ok(Object.prototype.hasOwnProperty.call(response, 'data'));
}

(async () => {
  const fixtures = Array.from({ length: 501 }, (_, index) => row(
    new Date(Date.UTC(2027, 0, 1 + index)).toISOString().slice(0, 10),
    index % 2 ? index : -index,
    `r${String(index).padStart(4, '0')}`
  ));
  const server = runtime(fixtures, { clock: '2028-12-31T03:00:00Z' });
  const call = server.load('recordApi');

  // First frontend launch: full history plus lazy users migration.
  let response = await call({ action: 'getRecordSnapshot' });
  assertSuccess(response, 'getRecordSnapshot');
  assert.equal(response.recordSnapshotVersion, 1);
  assert.equal(response.data.length, 501);
  assert.equal(server.users.length, 1);
  assert.equal(server.calls.get >= 4, true); // initial user lookup + two 500-row pages + version confirmation

  // Editor queries the selected day through the same public entry.
  response = await call({ action: 'getRecord', date: '2027-04-11' });
  assertSuccess(response, 'getRecord');
  assert.equal(response.data.date, '2027-04-11');

  // Create: transaction commits record and version, then returns frontend contract.
  response = await call({ action: 'saveRecord', date: '2026-10-22', amount: 88, isWin: false });
  assertSuccess(response, 'saveRecord');
  assert.equal(response.recordSnapshotVersion, 2);
  assert.deepEqual(clean(response.data), { date: '2026-10-22', amount: 88, isWin: false, updatedAt: response.data.updatedAt, operation: 'created' });
  assert.equal(server.rows.filter(item => item._openid === 'u1' && item.date === '2026-10-22').length, 1);
  assert.equal(server.users[0].recordSnapshotVersion, 2);

  // Version check is lightweight and agrees with the committed write.
  response = await call({ action: 'checkRecordSnapshotVersion' });
  assertSuccess(response, 'checkRecordSnapshotVersion');
  assert.equal(response.recordSnapshotVersion, 2);
  assert.equal(response.data, null);

  // Update the same date: no duplicate row, version advances exactly once.
  response = await call({ action: 'saveRecord', date: '2026-10-22', amount: 99, isWin: true });
  assertSuccess(response, 'saveRecord');
  assert.equal(response.recordSnapshotVersion, 3);
  assert.equal(response.data.operation, 'updated');
  const saved = server.rows.filter(item => item._openid === 'u1' && item.date === '2026-10-22');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].amount, 99);
  assert.equal(saved[0].isWin, true);
  assert.equal(server.users[0].recordSnapshotVersion, 3);

  // A fresh snapshot exposes the confirmed write and matching version.
  response = await call({ action: 'getRecordSnapshot' });
  assertSuccess(response, 'getRecordSnapshot');
  assert.equal(response.recordSnapshotVersion, 3);
  assert.deepEqual(clean(response.data.find(item => item.date === '2026-10-22')), { date: '2026-10-22', amount: 99, isWin: true, updatedAt: saved[0].updatedAt });

  // Explicit validation errors never mutate records or version.
  const rowsBefore = clean(server.rows), versionBefore = server.users[0].recordSnapshotVersion;
  response = await call({ action: 'saveRecord', date: '2026-10-23', amount: 100000, isWin: true });
  assert.equal(response.success, false);
  assert.equal(response.action, 'saveRecord');
  assert.equal(response.code, 'INVALID_AMOUNT');
  assert.deepEqual(clean(server.rows), rowsBefore);
  assert.equal(server.users[0].recordSnapshotVersion, versionBefore);

  response = await call({ action: 'getMonthRecordList', year: 2026, month: 10 });
  assert.deepEqual(clean(response), { success: false, action: 'getMonthRecordList', code: 'INVALID_ACTION', message: '不支持的账目操作' });

  // Official runTransaction wrapper is exercised by the harness; a failed version write rolls back the record.
  const failing = runtime([row('2026-10-22', 10)], { failUserUpdate: true });
  const failingCall = failing.load('recordApi');
  await assert.rejects(failingCall({ action: 'saveRecord', date: '2026-10-22', amount: 20, isWin: true }), /injected/);
  assert.equal(failing.rows[0].amount, 10);
  assert.equal(failing.users[0].recordSnapshotVersion, 1);

  console.log('PASS: frontend-shaped recordApi flow covers bootstrap, pagination, query, create, update, version check, full refresh, validation, removed actions and transaction rollback.');
})().catch(error => { console.error(error); process.exit(1); });

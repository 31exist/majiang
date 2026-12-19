// 检查编译后的账本、接口、会话和缓存，HTTP 与时钟由本地夹具提供。
// 摘要期望由testkit中的Node crypto独立产生，不启动UI，不连接微信或真实数据库。
const test = require('node:test');
const assert = require('node:assert/strict');
const { ledgerFixture: fixture, clock, record } = require('../testkit/client.cjs');
const DAY = 86400000;
const ROOT = '/api/user_win_loss/';
const route = request => new URL(request.path, 'https://fixture.invalid');
const count = (client, action) => client.calls.filter(request => route(request).pathname.endsWith('/' + action)).length;
const fullCount = client => client.calls.filter(request => route(request).pathname === ROOT + 'get_user_win_loss_list'
  && !route(request).searchParams.has('start_date') && !route(request).searchParams.has('end_date')).length;
const rangeCount = client => client.calls.filter(request => route(request).pathname === ROOT + 'get_user_win_loss_list'
  && route(request).searchParams.has('start_date')).length;

test('历史保留、现界面统计范围、单份快照与本地切月', async () => {
  const f = fixture([
    record('2025-09-10', 500), record('2026-09-15', -120),
    record('2026-10-01', 9800), record('2026-10-23', -80),
    record('2026-10-23', 999, true, '1002'),
  ]);
  await f.repository.refreshRecordSnapshot(); // 显式模拟展示页onShow，不把普通读取当刷新。
  assert.deepEqual(structuredClone(await f.repository.getSnapshotStats()), { total: 9600, month: 9720, year: 9600 });
  assert.equal((await f.repository.getSnapshotStats('2026-10-23')).total, -80);
  assert.equal(count(f.client, 'wechat_login'), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(f.client), 1);
  const saved = f.saved('1001');
  assert.equal(saved.schema, 1);
  assert.equal(saved.owner, '1001');
  assert.equal(saved.records.length, 4);
  assert.equal(saved.hash, f.server.hash('1001'));
  assert.equal(saved.records[0].date, '2025-09-10');
  const callsBefore = f.client.calls.length;
  const october = await f.repository.getMonthMap(2026, 10);
  assert.equal(october['2026-10-01'].signed, 9800);
  assert.equal(october['2026-10-23'].signed, -80);
  assert.equal(Object.keys(await f.repository.getMonthMap(2026, 9)).length, 1);
  await f.repository.getSnapshotStats('2026-09-15');
  await f.snapshot.getRecordSnapshot();
  assert.equal(f.client.calls.length, callsBefore, '切月和统计范围不能额外请求摘要或明细');
});

test('同一在途进入、统计和日历请求合并', async () => {
  const f = fixture([record('2026-10-23', 50)]);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.client.control.hook = async (request, send) => {
    const response = await send();
    if (route(request).pathname === ROOT + 'get_user_win_loss_hash') {
      started.resolve();
      await release.promise;
    }
    return response;
  };
  const checks = Promise.all([
    f.repository.refreshRecordSnapshot(), f.repository.getSnapshotStats(),
    f.repository.getMonthMap(2026, 10), f.snapshot.refreshRecordSnapshot(),
  ]);
  await started.promise;
  release.resolve();
  await checks;
  assert.equal(count(f.client, 'wechat_login'), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(f.client), 1);
});

test('零元归一、同日覆盖、保存先写缓存但不续期', async () => {
  const f = fixture([record('2026-10-23', -80)]);
  await f.repository.refreshRecordSnapshot();
  const fetchedAt = f.saved().fetchedAt;
  clock(f, f.client.control.now + 1500);
  const saved = await f.repository.addRecord('2026-10-22', 0, false);
  const zero = { date: '2026-10-22', amount: 0, isWin: true, signed: 0 };
  assert.equal(f.client.calls.at(-1).data.amount, 0);
  assert.deepEqual(structuredClone(saved.data), zero);
  assert.deepEqual(f.saved().records.find(row => row.date === zero.date), zero);
  assert.equal(f.saved().fetchedAt, fetchedAt);
  assert.equal(f.saved().records.length, 2);
  assert.equal(fullCount(f.client), 1, '保存成功直接更新完整缓存，不重新获取全量');
  clock(f, f.client.control.now + 1500);
  await f.repository.addRecord('2026-10-22', 88, true);
  assert.equal(f.server.rows.filter(row => row.owner === '1001' && row.date === '2026-10-22').length, 1);
  assert.equal(f.saved().records.length, 2);
  assert.equal(f.saved().fetchedAt, fetchedAt);
  assert.equal(fullCount(f.client), 1);
  assert.equal((await f.repository.getSnapshotStats()).total, 8);
});

test('按日实时回显不补写缓存，展示页刷新才同步外部修改', async () => {
  const f = fixture([record('2026-10-23', 99)]);
  await f.repository.refreshRecordSnapshot();
  const before = structuredClone(f.saved());
  f.server.rows[0].amount = 999;
  assert.equal((await f.repository.getRecord('2026-10-23')).signed, 999);
  assert.deepEqual(structuredClone(f.saved()), before);
  assert.equal(rangeCount(f.client), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal((await f.repository.getSnapshotStats()).total, 99);
  await f.repository.refreshRecordSnapshot();
  assert.equal((await f.repository.getSnapshotStats()).total, 999);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 2);
  assert.equal(fullCount(f.client), 2);
});

test('冷启确认同UID并校验复用，跨设备摘要变化立即刷新', async () => {
  const initial = fixture([record('2026-10-23', -80)]);
  await initial.repository.refreshRecordSnapshot();
  const reopened = fixture([], { server: initial.server, store: initial.client.store });
  await reopened.repository.refreshRecordSnapshot();
  assert.equal(count(reopened.client, 'wechat_login'), 1);
  assert.equal(count(reopened.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(reopened.client), 0);
  assert.equal((await reopened.repository.getSnapshotStats()).total, -80);
  const otherDevice = fixture([], { server: initial.server });
  await otherDevice.repository.addRecord('2026-10-23', 4321, true);
  await reopened.repository.refreshRecordSnapshot();
  assert.equal((await reopened.repository.getSnapshotStats()).total, 4321);
  assert.equal(fullCount(reopened.client), 1);
});

test('空账本免查明细，真实零元记录参与摘要', async () => {
  const empty = fixture();
  await empty.repository.refreshRecordSnapshot();
  assert.equal(empty.saved().records.length, 0);
  assert.equal(empty.saved().hash, empty.server.hash('1001'));
  assert.equal(fullCount(empty.client), 0);
  const fetchedAt = empty.saved().fetchedAt;
  clock(empty, fetchedAt + 31 * DAY);
  await empty.repository.refreshRecordSnapshot();
  assert.equal(empty.saved().fetchedAt, empty.client.control.now, '空账本check成功同样续期');
  assert.equal(fullCount(empty.client), 0, '即使超过30天，服务端确认空账本仍不查明细');
  const zero = fixture([record('2026-10-23', 0, false)]);
  await zero.repository.refreshRecordSnapshot();
  assert.equal(zero.saved().records.length, 1);
  assert.equal(zero.saved().records[0].isWin, true);
  assert.equal(fullCount(zero.client), 1);
  assert.notEqual(zero.saved().hash, empty.saved().hash);
  assert.equal((await zero.repository.getSnapshotStats()).total, 0);
  assert.ok((await zero.repository.getMonthMap(2026, 10))['2026-10-23']);
});

test('check成功续期，普通读取和保存不续期，过期检查失败保留展示', async () => {
  const f = fixture([record('2026-10-23', 10)]);
  await f.repository.refreshRecordSnapshot();
  const first = f.saved().fetchedAt;
  clock(f, first + 10 * DAY); await f.repository.getSnapshotStats();
  assert.equal(f.saved().fetchedAt, first);
  await f.repository.addRecord('2026-10-22', 20, true);
  assert.equal(f.saved().fetchedAt, first);
  assert.equal(fullCount(f.client), 1);
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, first + 10 * DAY);
  clock(f, first + 50 * DAY);
  f.client.control.hook = () => { throw Error('offline'); };
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, first + 10 * DAY);
  assert.equal((await f.repository.getSnapshotStats()).total, 30);
  f.client.control.hook = null;
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, f.client.control.now);
  assert.equal(fullCount(f.client), 1);
});

test('磁盘摘要和内容篡改均由后端摘要及全量结果纠正', async () => {
  const initial = fixture([record('2026-10-23', 10)]);
  await initial.repository.refreshRecordSnapshot();
  const key = initial.key('1001');
  const damagedHash = structuredClone(initial.saved());
  damagedHash.hash = '0'.repeat(64);
  initial.client.store.set(key, damagedHash);
  const reopened = fixture([], { server: initial.server, store: initial.client.store });
  await reopened.repository.refreshRecordSnapshot();
  assert.equal(fullCount(reopened.client), 1);
  const damagedContent = structuredClone(reopened.saved());
  damagedContent.records[0].amount = 999;
  damagedContent.records[0].signed = 999;
  // 不改保存的hash，验证实现必须重算实际items，不能只比较两个hash字段。
  reopened.client.store.set(key, damagedContent);
  const repaired = fixture([], { server: reopened.server, store: reopened.client.store });
  await repaired.repository.refreshRecordSnapshot();
  assert.equal((await repaired.repository.getSnapshotStats()).total, 10);
  assert.equal(fullCount(repaired.client), 1);
});

test('连续保存两天分别更新本地摘要，只在返回页面时检查且不重复拉全量', async () => {
  const f = fixture([record('2026-10-23', 10)]);
  await f.repository.refreshRecordSnapshot();
  const fetchedAt = f.saved().fetchedAt;
  const before = f.client.calls.length;
  for (const [date, amount, isWin, total] of [
    ['2026-10-22', 25, false, -15],
    ['2026-10-21', 40, true, 25],
  ]) {
    clock(f, f.client.control.now + 1000);
    await f.repository.addRecord(date, amount, isWin);
    assert.equal(f.saved().hash, f.server.hash('1001'));
    assert.equal(f.saved().fetchedAt, fetchedAt);
    assert.equal((await f.repository.getSnapshotStats()).total, total);
  }
  const writes = f.client.calls.slice(before);
  assert.deepEqual(writes.map(call => [call.method, call.path, call.data]), [
    ['POST', ROOT + 'save_user_win_loss', { play_date: '2026-10-22', amount: -25 }],
    ['POST', ROOT + 'save_user_win_loss', { play_date: '2026-10-21', amount: 40 }],
  ]);
  await f.repository.refreshRecordSnapshot();
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 2);
  assert.equal(fullCount(f.client), 1);
  assert.equal(f.saved().fetchedAt, f.client.control.now);
});

test('未知保存不重放，失效核查后仍向调用方报告未知结果', async () => {
  const f = fixture([record('2026-10-23', 10)]);
  await f.repository.refreshRecordSnapshot();
  f.client.control.hook = async (request, send) => {
    const response = await send();
    if (route(request).pathname === ROOT + 'save_user_win_loss') throw new Error('save response lost');
    return response;
  };
  await assert.rejects(f.repository.addRecord('2026-10-21', 25, false), error => typeof error.message === 'string' && !error.definiteRejection);
  assert.equal(count(f.client, 'save_user_win_loss'), 1);
  assert.equal(fullCount(f.client), 2);
  const row = f.saved().records.find(item => item.date === '2026-10-21');
  assert.equal(row.signed, -25);
  assert.equal(f.saved().records.length, 2);
});

test('明确拒绝不改快照，查询失败不会伪装成功零元', async () => {
  const f = fixture([record('2026-10-23', 10)]);
  await f.repository.refreshRecordSnapshot();
  const before = structuredClone(f.saved());
  f.client.control.hook = (request, send) => route(request).pathname === ROOT + 'save_user_win_loss'
    ? { statusCode: 200, data: { code: 10001, message: 'fixture business refusal', data: null } } : send();
  await assert.rejects(f.repository.addRecord('2026-10-21', 25, false), /fixture business refusal/);
  assert.deepEqual(structuredClone(f.saved()), before);
  assert.equal(fullCount(f.client), 1);
  const failed = fixture([record('2026-10-23', 77)]);
  failed.client.control.hook = (request, send) => route(request).pathname === ROOT + 'get_user_win_loss_list'
    ? Promise.reject(new Error('fixture offline')) : send();
  await assert.rejects(failed.repository.refreshRecordSnapshot());
  assert.equal(failed.saved('1001'), undefined);
  await assert.rejects(failed.repository.getSnapshotStats());
});

test('本地持久化失败时保留本进程已验证数据', async () => {
  const f = fixture([record('2026-10-23', 77)]);
  f.client.control.failSet = true;
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved('1001'), undefined);
  assert.equal((await f.repository.getSnapshotStats()).total, 77);
  assert.equal((await f.repository.getMonthMap(2026, 10))['2026-10-23'].signed, 77);
  await f.repository.refreshRecordSnapshot();
  assert.equal(fullCount(f.client), 1);
});

test('换号按UID隔离，旧账号迟到回包不能污染新账号', async () => {
  const f = fixture([record('2026-10-23', 111), record('2026-10-23', 999, true, '1002')]);
  await f.repository.refreshRecordSnapshot();
  const oldSaved = structuredClone(f.saved('1001'));
  const header = f.client.calls.at(-1).header.Authorization;
  assert.match(header, /^Bearer \S+$/);
  const token = header.slice('Bearer '.length);
  assert.equal(f.server.tokens.get(token), '1001');
  const started = Promise.withResolvers();
  const releaseOld = Promise.withResolvers();
  f.client.control.hook = async (request, send) => {
    const response = await send();
    if (route(request).pathname === ROOT + 'get_user_win_loss_list' && !route(request).search
      && request.header.Authorization === header) {
      started.resolve();
      await releaseOld.promise;
    }
    return response;
  };
  const late = f.snapshot.reloadRecordSnapshot().then(value => ({ value }), error => ({ error }));
  await started.promise;
  assert.equal(f.server.tokens.delete(token), true);
  f.server.currentWechatUid = '1002';
  await assert.rejects(f.http.request(ROOT + 'get_user_win_loss_hash'), error => error.code === 'SESSION_CHANGED');
  await f.repository.refreshRecordSnapshot();
  assert.equal((await f.repository.getSnapshotStats()).total, 999);
  assert.equal(f.saved('1002').owner, '1002');
  releaseOld.resolve();
  const outcome = await late;
  assert.ok(outcome.error, '旧账号全量结果必须失效');
  assert.ok(['SESSION_CHANGED', 'SNAPSHOT_INVALIDATED'].includes(outcome.error.code));
  assert.equal((await f.repository.getSnapshotStats()).total, 999);
  assert.equal(f.saved('1002').records.length, 1);
  assert.equal(f.saved('1002').records[0].amount, 999);
  assert.deepEqual(structuredClone(f.saved('1001')), oldSaved);
});

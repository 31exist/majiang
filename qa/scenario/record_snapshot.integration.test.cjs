// 跨模块检查真实storage/api/session/snapshot源码；HTTP与时钟使用合成替身。
// 摘要期望由testkit中的Node crypto独立产生，不启动UI，不连接微信或真实数据库。
const assert = require('node:assert/strict');
const vm = require('node:vm');
if (!vm.SourceTextModule) {
  const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
const { createClient, backend, record } = require('../testkit/client.cjs');
const clean = value => JSON.parse(JSON.stringify(value));
const DAY = 86400000;
const ROOT = '/api/user_win_loss/';
const route = request => new URL(request.path, 'https://fixture.invalid');
const count = (client, action) => client.calls.filter(request => route(request).pathname.endsWith('/' + action)).length;
const fullCount = client => client.calls.filter(request => route(request).pathname === ROOT + 'get_user_win_loss_list'
  && !route(request).searchParams.has('start_date') && !route(request).searchParams.has('end_date')).length;
const rangeCount = client => client.calls.filter(request => route(request).pathname === ROOT + 'get_user_win_loss_list'
  && route(request).searchParams.has('start_date')).length;
async function settle() { for (let index = 0; index < 200; index++) await Promise.resolve(); }
async function until(condition, message) {
  for (let index = 0; index < 2000; index++) {
    if (condition()) return;
    await Promise.resolve();
  }
  assert.fail(message);
}
async function fixture(rows = [], options = {}) {
  const server = options.server || backend(rows);
  const client = await createClient({ server, store: options.store, clock: options.clock ?? server.now });
  const storage = await client.load('utils/storage.js');
  const snapshot = await client.load('utils/record-snapshot.js');
  const config = await client.load('utils/backend-config.js');
  const http = await client.load('utils/http.js');
  return { client, server, storage, snapshot, config, http,
    key: uid => config.recordSnapshotStorageKey(uid),
    saved: uid => client.store.get(config.recordSnapshotStorageKey(uid || server.currentWechatUid)),
  };
}
function clock(f, now) { f.client.control.now = now; f.server.now = now; }
const scenarios = [];
function scenario(name, check) { scenarios.push({ name, check }); }

scenario('历史保留、现界面统计范围、单份快照与本地切月', async () => {
  const f = await fixture([
    record('2025-09-10', 500), record('2026-09-15', -120),
    record('2026-10-01', 9800), record('2026-10-23', -80),
    record('2026-10-23', 999, true, '1002'),
  ]);
  await f.storage.refreshRecordSnapshot(); // 显式模拟展示页onShow，不把普通读取当刷新。
  assert.deepEqual(clean(await f.storage.getSnapshotStats()), { total: 9600, month: 9720, year: 9600 });
  assert.equal((await f.storage.getSnapshotStats('2026-10-23')).total, -80);
  assert.equal(count(f.client, 'wechat_login'), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(f.client), 1);
  const saved = f.saved('1001');
  assert.equal(saved.schema, 1);
  assert.equal(saved.owner, '1001');
  assert.equal(saved.records.length, 4);
  assert.equal(saved.hash, f.server.stat('1001').hash);
  assert.equal(saved.records.length, 4);
  assert.equal(saved.records[0].date, '2025-09-10');
  const callsBefore = f.client.calls.length;
  const october = await f.storage.getMonthMap(2026, 10);
  assert.equal(october['2026-10-01'].signed, 9800);
  assert.equal(october['2026-10-23'].signed, -80);
  assert.equal(Object.keys(await f.storage.getMonthMap(2026, 9)).length, 1);
  await f.storage.getSnapshotStats('2026-09-15');
  await f.snapshot.getRecordSnapshot();
  assert.equal(f.client.calls.length, callsBefore, '切月和统计范围不能额外请求meta或明细');
});

scenario('同一在途进入、统计和日历请求合并', async () => {
  const f = await fixture([record('2026-10-23', 50)]);
  let release;
  f.client.control.hook = async (request, send) => {
    const response = await send();
    if (route(request).pathname === ROOT + 'get_user_win_loss_hash') {
      return new Promise(resolve => { release = () => resolve(response); });
    }
    return response;
  };
  const checks = Promise.all([
    f.storage.refreshRecordSnapshot(), f.storage.getSnapshotStats(),
    f.storage.getMonthMap(2026, 10), f.snapshot.refreshRecordSnapshot(),
  ]);
  await until(() => release, '未进入合成meta请求');
  release();
  await checks;
  assert.equal(count(f.client, 'wechat_login'), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(f.client), 1);
});

scenario('零元归一、同日覆盖、保存先写缓存但不续期', async () => {
  const f = await fixture([record('2026-10-23', -80)]);
  await f.storage.refreshRecordSnapshot();
  const fetchedAt = f.saved().fetchedAt;
  clock(f, f.client.control.now + 1500);
  const result = await f.storage.addRecord('2026-10-22', 0, false);
  assert.equal(result.stat, undefined);
  assert.equal(f.saved().records.length, 2);
  const zero = f.saved().records.find(row => row.date === '2026-10-22');
  assert.equal(zero.amount, 0);
  assert.equal(zero.isWin, true, '带符号0统一为平，不保留旧负零输赢方向');
  assert.equal(zero.signed, 0);
  assert.equal(f.saved().fetchedAt, fetchedAt);
  assert.equal(f.saved().records.length, 2);
  assert.equal(fullCount(f.client), 1, 'hash匹配时应直接更新本地');
  clock(f, f.client.control.now + 1500);
  await f.storage.addRecord('2026-10-22', 88, true);
  assert.equal(f.server.rows.filter(row => row.owner === '1001' && row.date === '2026-10-22').length, 1);
  assert.equal(f.saved().records.length, 2);
  assert.equal(f.saved().fetchedAt, fetchedAt);
  assert.equal(fullCount(f.client), 1);
  assert.equal((await f.storage.getSnapshotStats()).total, 8);
});

scenario('按日实时回显不补写缓存，展示页刷新才同步外部修改', async () => {
  const f = await fixture([record('2026-10-23', 99)]);
  await f.storage.refreshRecordSnapshot();
  const before = clean(f.saved());
  f.server.rows[0].amount = 999;
  assert.equal((await f.storage.getRecord('2026-10-23')).signed, 999);
  assert.deepEqual(clean(f.saved()), before);
  assert.equal(rangeCount(f.client), 1);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 1);
  assert.equal((await f.storage.getSnapshotStats()).total, 99);
  await f.storage.refreshRecordSnapshot();
  assert.equal((await f.storage.getSnapshotStats()).total, 999);
  assert.equal(count(f.client, 'get_user_win_loss_hash'), 2);
  assert.equal(fullCount(f.client), 2);
});

scenario('冷启确认同UID并校验复用，跨设备摘要变化立即刷新', async () => {
  const initial = await fixture([record('2026-10-23', -80)]);
  await initial.storage.refreshRecordSnapshot();
  const reopened = await fixture([], { server: initial.server, store: initial.client.store });
  await reopened.storage.refreshRecordSnapshot();
  assert.equal(count(reopened.client, 'wechat_login'), 1);
  assert.equal(count(reopened.client, 'get_user_win_loss_hash'), 1);
  assert.equal(fullCount(reopened.client), 0);
  assert.equal((await reopened.storage.getSnapshotStats()).total, -80);
  const otherDevice = await fixture([], { server: initial.server });
  await otherDevice.storage.addRecord('2026-10-23', 4321, true);
  await settle();
  // 不等待旧版的60秒节流；再次进入就检查。
  await reopened.storage.refreshRecordSnapshot();
  assert.equal((await reopened.storage.getSnapshotStats()).total, 4321);
  assert.equal(fullCount(reopened.client), 1);
});

scenario('空账本免明细查询，实际零元记录参与计数与摘要', async () => {
  const empty = await fixture();
  await empty.storage.refreshRecordSnapshot();
  assert.equal(empty.saved().records.length, 0);
  assert.equal(empty.saved().records.length, 0);
  assert.equal(fullCount(empty.client), 0);
  const fetchedAt = empty.saved().fetchedAt;
  clock(empty, fetchedAt + 31 * DAY);
  await empty.storage.refreshRecordSnapshot();
  assert.equal(empty.saved().fetchedAt, empty.client.control.now, '空账本check成功同样续期');
  assert.equal(fullCount(empty.client), 0, '即使超过30天，服务端确认空账本仍不查明细');
  const zero = await fixture([record('2026-10-23', 0, false)]);
  await zero.storage.refreshRecordSnapshot();
  assert.equal(zero.saved().records.length, 1);
  assert.equal(zero.saved().records[0].isWin, true);
  assert.equal(fullCount(zero.client), 1);
  assert.notEqual(zero.saved().hash, empty.saved().hash);
  assert.equal((await zero.storage.getSnapshotStats()).total, 0);
  assert.ok((await zero.storage.getMonthMap(2026, 10))['2026-10-23']);
});

scenario('check成功续期，普通读取和保存不续期，过期检查失败保留展示', async () => {
  const f = await fixture([record('2026-10-23', 10)]);
  await f.storage.refreshRecordSnapshot();
  const first = f.saved().fetchedAt;
  clock(f, first + 10 * DAY); await f.storage.getSnapshotStats();
  assert.equal(f.saved().fetchedAt, first);
  await f.storage.addRecord('2026-10-22', 20, true);
  assert.equal(f.saved().fetchedAt, first);
  assert.equal(fullCount(f.client), 1);
  await f.storage.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, first + 10 * DAY);
  clock(f, first + 50 * DAY);
  f.client.control.hook = () => { throw Error('offline'); };
  await f.storage.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, first + 10 * DAY);
  assert.equal((await f.storage.getSnapshotStats()).total, 30);
  f.client.control.hook = null;
  await f.storage.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, f.client.control.now);
  assert.equal(fullCount(f.client), 1);
});

scenario('磁盘摘要和内容篡改均由后端摘要及全量结果纠正', async () => {
  const initial = await fixture([record('2026-10-23', 10)]);
  await initial.storage.refreshRecordSnapshot();
  const key = initial.key('1001');
  const damagedVersion = clean(initial.saved());
  damagedVersion.hash = '0'.repeat(64);
  initial.client.store.set(key, damagedVersion);
  const reopened = await fixture([], { server: initial.server, store: initial.client.store });
  await reopened.storage.refreshRecordSnapshot();
  assert.equal(fullCount(reopened.client), 1);
  const damagedContent = clean(reopened.saved());
  damagedContent.records[0].amount = 999;
  damagedContent.records[0].signed = 999;
  // 不改保存的hash，验证实现必须重算实际items，不能只比较两个hash字段。
  reopened.client.store.set(key, damagedContent);
  const repaired = await fixture([], { server: reopened.server, store: reopened.client.store });
  await repaired.storage.refreshRecordSnapshot();
  assert.equal((await repaired.storage.getSnapshotStats()).total, 10);
  assert.equal(fullCount(repaired.client), 1);
});

scenario('连续保存仅重算摘要，不额外查询全量', async () => {
  const server = backend([record('2026-10-23', 10)]);
  const f = await fixture([], { server });
  await f.storage.refreshRecordSnapshot();
  const fetchedAt = f.saved().fetchedAt;
  clock(f, f.client.control.now + 1000);
  await f.storage.addRecord('2026-10-22', 25, false);
  assert.equal(f.saved().fetchedAt, fetchedAt);
  assert.equal(fullCount(f.client), 1);
  assert.equal((await f.storage.getSnapshotStats()).total, -15);
});

scenario('未知保存不重放，失效核查后仍向调用方报告未知结果', async () => {
  const f = await fixture([record('2026-10-23', 10)]);
  await f.storage.refreshRecordSnapshot();
  f.client.control.hook = async (request, send) => {
    const response = await send();
    if (route(request).pathname === ROOT + 'save_user_win_loss') throw new Error('save response lost');
    return response;
  };
  await assert.rejects(f.storage.addRecord('2026-10-21', 25, false), error => typeof error.message === 'string' && !error.definiteRejection);
  assert.equal(count(f.client, 'save_user_win_loss'), 1);
  assert.equal(fullCount(f.client), 2);
  const row = f.saved().records.find(item => item.date === '2026-10-21');
  assert.equal(row.signed, -25);
  assert.equal(f.saved().records.length, 2);
});

scenario('明确拒绝不改快照，查询失败不会伪装成功零元', async () => {
  const f = await fixture([record('2026-10-23', 10)]);
  await f.storage.refreshRecordSnapshot();
  const before = clean(f.saved());
  f.client.control.hook = (request, send) => route(request).pathname === ROOT + 'save_user_win_loss'
    ? { statusCode: 200, data: { code: 10001, message: 'fixture business refusal', data: null } } : send();
  await assert.rejects(f.storage.addRecord('2026-10-21', 25, false), /fixture business refusal/);
  assert.deepEqual(clean(f.saved()), before);
  assert.equal(fullCount(f.client), 1);
  const failed = await fixture([record('2026-10-23', 77)]);
  failed.client.control.hook = (request, send) => route(request).pathname === ROOT + 'get_user_win_loss_list'
    ? Promise.reject(new Error('fixture offline')) : send();
  await assert.rejects(failed.storage.refreshRecordSnapshot());
  assert.equal(failed.saved('1001'), undefined);
  await assert.rejects(failed.storage.getSnapshotStats());
});

scenario('本地持久化失败时保留本进程已验证数据', async () => {
  const f = await fixture([record('2026-10-23', 77)]);
  f.client.control.failSet = true;
  await f.storage.refreshRecordSnapshot();
  assert.equal(f.saved('1001'), undefined);
  assert.equal((await f.storage.getSnapshotStats()).total, 77);
  assert.equal((await f.storage.getMonthMap(2026, 10))['2026-10-23'].signed, 77);
  await f.storage.refreshRecordSnapshot();
  assert.equal(fullCount(f.client), 1);
});

scenario('换号按UID隔离，旧账号迟到回包不能污染新账号', async () => {
  const f = await fixture([record('2026-10-23', 111), record('2026-10-23', 999, true, '1002')]);
  await f.storage.refreshRecordSnapshot();
  const oldSaved = clean(f.saved('1001'));
  let releaseOld;
  f.client.control.hook = async (request, send) => {
    const uid = f.server.tokens.get((request.header.Authorization || '').replace(/^Bearer /, ''));
    const response = await send();
    if (route(request).pathname === ROOT + 'get_user_win_loss_list' && !route(request).search
      && uid === '1001') return new Promise(resolve => { releaseOld = () => resolve(response); });
    return response;
  };
  const late = f.snapshot.reloadRecordSnapshot().then(value => ({ value }), error => ({ error }));
  await until(() => releaseOld, '未进入旧账号全量请求');
  const credential = f.client.store.get(f.config.AUTH_STORAGE_KEY);
  f.server.tokens.delete(credential.token);
  f.server.currentWechatUid = '1002';
  await assert.rejects(f.http.request(ROOT + 'get_user_win_loss_hash'), error => error.code === 'SESSION_CHANGED');
  await f.storage.refreshRecordSnapshot();
  assert.equal((await f.storage.getSnapshotStats()).total, 999);
  assert.equal(f.saved('1002').owner, '1002');
  releaseOld();
  const outcome = await late;
  assert.ok(outcome.error, '旧账号全量结果必须失效');
  assert.ok(['SESSION_CHANGED', 'SNAPSHOT_INVALIDATED'].includes(outcome.error.code));
  assert.equal((await f.storage.getSnapshotStats()).total, 999);
  assert.equal(f.saved('1002').records.length, 1);
  assert.equal(f.saved('1002').records[0].amount, 999);
  assert.deepEqual(clean(f.saved('1001')), oldSaved);
});

(async () => {
  for (const item of scenarios) {
    await item.check();
    console.log('PASS 前端跨模块场景：' + item.name);
  }
  console.log(`PASS ${scenarios.length}项前端缓存/统计跨模块场景（合成HTTP，未运行UI或真实MySQL）。`);
})().catch(error => { console.error(error); process.exit(1); });

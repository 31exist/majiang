const test = require('node:test');
const assert = require('node:assert/strict');
const { ledgerFixture: fixture, record, clock } = require('../../../../qa/testkit/client.cjs');

const DAY = 86400000;
const count = (f, action) => f.client.calls.filter(call => call.path.endsWith('/' + action)).length;
const fullCount = f => count(f, 'get_user_win_loss_list');

// 在后端已经处理请求、客户端尚未收到结果时暂停，确定性地控制响应顺序。
function holdResponse(f, match) {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.client.control.hook = async (request, send) => {
    const result = await send();
    if (match(request)) {
      started.resolve();
      await release.promise;
    }
    return result;
  };
  return { started: started.promise, release: release.resolve };
}

test('已过期的账本保存后只更新内容，离线时保持原时间，核对成功后才续期', async () => {
  const f = fixture([record('2026-10-23', 5)]);
  await f.repository.refreshRecordSnapshot();
  const first = f.saved().fetchedAt;
  clock(f, first + 31 * DAY);
  await f.repository.addRecord('2026-10-23', 8, true);
  assert.equal(count(f, 'wechat_login'), 2);
  assert.equal(f.saved().fetchedAt, first);
  assert.equal(f.saved().records[0].amount, 8);
  f.client.control.hook = () => { throw new Error('offline'); };
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, first);
  assert.equal((await f.repository.getSnapshotStats()).total, 8);
  f.client.control.hook = null;
  await f.repository.refreshRecordSnapshot();
  assert.equal(f.saved().fetchedAt, f.server.now);
  assert.equal(fullCount(f), 1);
});

test('后端确认空账本时清除已过期的本地明细，无需再拉全量', async () => {
  const f = fixture();
  await f.repository.refreshRecordSnapshot();
  await f.repository.addRecord('2026-10-23', 0, true);
  assert.equal(f.saved().records.length, 1);
  f.server.rows = [];
  clock(f, f.server.now + 31 * DAY);
  await f.repository.refreshRecordSnapshot();
  assert.deepEqual(f.saved().records, []);
  assert.equal(f.saved().fetchedAt, f.server.now);
  assert.equal(fullCount(f), 0);
});

test('首次登录失败不能写入空快照，返回的明细和摘要不符也不能落盘', async () => {
  const f = fixture([record('2026-10-23', 1)]);
  f.client.control.hook = () => { throw new Error('offline'); };
  await assert.rejects(f.repository.refreshRecordSnapshot(), /暂时无法连接/);
  assert.equal(f.client.store.size, 0);
  f.client.control.hook = async (request, send) => {
    const result = await send();
    if (request.path.endsWith('/get_user_win_loss_list')) result.data.data.items[0].amount = 99;
    return result;
  };
  await assert.rejects(f.repository.refreshRecordSnapshot(), /完整账目校验不一致/);
  assert.equal(f.saved(), undefined);
});

test('保存前续期发现换号，表单不提交，保留原用户的账本', async () => {
  const f = fixture([record('2026-10-23', 33)]);
  await f.repository.refreshRecordSnapshot();
  const previous = structuredClone(f.saved());
  clock(f, f.server.now + 8 * DAY);
  f.server.currentWechatUid = '1002';
  await assert.rejects(f.repository.addRecord('2026-10-23', 99, true),
    error => error.code === 'SESSION_CHANGED' && error.definiteRejection);
  assert.equal(count(f, 'save_user_win_loss'), 0);
  assert.equal((await f.repository.getSnapshotStats()).total, 0);
  assert.deepEqual(f.saved('1001'), previous);
  assert.equal((await f.snapshot.getRecordSnapshot()).owner, '1002');
});

test('保存前发起的全量查询迟到，不能覆盖新增的账目', async () => {
  const f = fixture([record('2026-10-01', 10)]);
  await f.repository.refreshRecordSnapshot();
  const pending = holdResponse(f, request => request.path.endsWith('/get_user_win_loss_list'));
  const invalidated = assert.rejects(f.snapshot.reloadRecordSnapshot(), { code: 'SNAPSHOT_INVALIDATED' });
  await pending.started;
  await f.repository.addRecord('2026-10-23', 20, false);
  pending.release();
  await invalidated;
  assert.equal((await f.repository.getSnapshotStats()).total, -10);
  assert.equal(f.saved().hash, f.server.hash('1001'));
});

test('不同日期并发保存，响应倒序仍然保留两笔', async () => {
  const f = fixture();
  await f.repository.refreshRecordSnapshot();
  const pending = holdResponse(f, request => request.data?.play_date === '2026-10-01');
  const first = f.repository.addRecord('2026-10-01', 10, true);
  await pending.started;
  await f.repository.addRecord('2026-10-23', 30, true);
  pending.release();
  await first;
  assert.equal((await f.repository.getSnapshotStats()).total, 40);
  assert.equal(f.saved().hash, f.server.hash('1001'));
});

test('同日保存尚未返回时阻止第二次提交，完成后恢复正常编辑', async () => {
  const f = fixture();
  const pending = holdResponse(f, request => request.path.endsWith('/save_user_win_loss'));
  const first = f.repository.addRecord('2026-10-23', 1, true);
  await pending.started;
  await assert.rejects(f.repository.addRecord('2026-10-23', 2, false), /正在保存/);
  assert.equal(count(f, 'save_user_win_loss'), 1);
  pending.release();
  await first;
  await f.repository.addRecord('2026-10-23', 3, true);
  assert.equal(count(f, 'save_user_win_loss'), 2);
  assert.equal(f.server.rows[0].amount, 3);
});

test('其他设备新增后本地再保存，返回页面核查时才获取完整账本', async () => {
  const f = fixture([record('2026-10-01', 10)]);
  await f.repository.refreshRecordSnapshot();
  f.server.rows.push(record('2026-10-02', 20));
  await f.repository.addRecord('2026-10-23', 30, true);
  assert.equal(fullCount(f), 1);
  assert.equal((await f.repository.getSnapshotStats()).total, 40);
  await f.repository.refreshRecordSnapshot();
  assert.equal(fullCount(f), 2);
  assert.equal((await f.repository.getSnapshotStats()).total, 60);
});

test('没有完整账本时保存不能把单笔写成全量，返回页面补齐历史', async () => {
  const f = fixture([record('2026-10-01', 10)]);
  await f.repository.addRecord('2026-10-23', 5, true);
  assert.equal(fullCount(f), 0);
  assert.equal(f.saved(), undefined);
  await f.repository.refreshRecordSnapshot();
  assert.equal(fullCount(f), 1);
  assert.equal((await f.repository.getSnapshotStats()).total, 15);
});

// 由Go隔离MySQL场景启动；真实前端模块通过本机HTTP调用被测Go服务。
// 仅以云托管SDK替身承接HTTP，不伪造本应用的登录、账目或缓存结果。
const assert = require('node:assert/strict');
const { createClient } = require('../testkit/client.cjs');
const base = process.argv[2];
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base || '')) throw new Error('只允许Go场景创建的本机HTTP地址');
const server = { async send(request) {
  const response = await fetch(base + request.path, {
    method: request.method,
    headers: request.header,
    ...(request.data === undefined ? {} : { body: JSON.stringify(request.data) }),
  });
  return { statusCode: response.status, data: await response.json() };
} };
require('node:test')('原生前端贯通本机 Go 和 MySQL，覆盖零元、同日修改、单日回源和冷启缓存核对', async () => {
  const { withTestBuild } = await import('../../client/scripts/test.mjs');
  await withTestBuild(async compiled => {
    process.env.CLIENT_TEST_BUILD = compiled;
    const c = createClient({ server });
    const storage = c.load('features/win_loss/repository.js');
    const snapshot = c.load('features/win_loss/snapshot.js');
    assert.equal((await storage.getSnapshotStats()).total, 0);
    assert.equal(c.calls.filter(call => call.path === '/api/user_win_loss/get_user_win_loss_list').length, 0,
      'Go确认空账本后不查询全量');
    await storage.addRecord('2026-10-20', 0, false);
    let current = await snapshot.getRecordSnapshot();
    assert.equal(current.records.length, 1);
    assert.equal(current.records[0].signed, 0);
    await storage.addRecord('2026-10-20', 248, false);
    current = await snapshot.getRecordSnapshot();
    assert.equal(current.records.length, 1);
    assert.equal(current.records[0].signed, -248);
    assert.equal((await storage.getSnapshotStats()).total, -248);
    const day = await storage.getRecord('2026-10-20');
    assert.deepEqual(structuredClone(day), { date: '2026-10-20', amount: 248, isWin: false, signed: -248 });
    assert.equal((await storage.getRecord('2026-10-19')), null);
    const reopened = createClient({ server, store: c.store });
    const reopenedSnapshot = reopened.load('features/win_loss/snapshot.js');
    assert.equal((await reopenedSnapshot.refreshRecordSnapshot()).records[0].signed, -248);
    assert.equal(reopened.calls.filter(call => call.path === '/api/user_win_loss/get_user_win_loss_list').length, 0,
      '真实Go返回同hash后，冷启复用本地完整快照');
  });
});

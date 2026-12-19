const assert = require('node:assert/strict');
const { createFixture } = require('../../scripts/api.test-fixture.cjs');
(async () => {
  const fixture = await createFixture();
  fixture.control.records = [{ play_date: '2026-12-01', amount: 120 }];
  const snapshot = await fixture.moduleFor('features/win_loss/snapshot.js');
  const storage = await fixture.moduleFor('features/win_loss/repository.js');
  await snapshot.refreshRecordSnapshot();
  assert.equal((await storage.getSnapshotStats()).total, 120);
  await storage.addRecord('2026-12-02', 20, false);
  await snapshot.refreshRecordSnapshot();
  assert.equal((await storage.getSnapshotStats()).total, 100);
  const api = await fixture.moduleFor('api/win_loss.js');
  for (const responseData of [{}, { win_loss_hash: null }, { win_loss_hash: 'invalid' }, { win_lose_hash: 'a'.repeat(64) }]) {
    fixture.control.hook = (request, next) => {
      const result = next();
      if (request.path.endsWith('/get_user_win_loss_list')) result.data.data = { items: [], ...responseData };
      if (request.path.endsWith('/get_user_win_loss_hash')) result.data.data = responseData;
      return result;
    };
    await assert.rejects(() => api.apiGetRecordSnapshot(), /账本摘要格式异常/);
    await assert.rejects(() => api.apiCheckRecordHash(), /账本摘要格式异常/);
  }
  console.log('统一摘要协议：保存与缓存check通过，缺失/非法/旧字段响应均拒绝');
})().catch(error => { console.error(error); process.exitCode = 1; });

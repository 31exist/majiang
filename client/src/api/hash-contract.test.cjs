const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('../../../qa/testkit/client.cjs');

test('全量与摘要接口都拒绝缺失、非法或已废弃的摘要字段', async () => {
  const f = createClient();
  const api = f.load('api/win_loss');
  for (const data of [{}, { win_loss_hash: null }, { win_loss_hash: 'invalid' }, { win_lose_hash: 'a'.repeat(64) }]) {
    f.control.hook = async (request, send) => {
      const result = await send();
      if (request.path.endsWith('/get_user_win_loss_list')) result.data.data = { items: [], ...data };
      if (request.path.endsWith('/get_user_win_loss_hash')) result.data.data = data;
      return result;
    };
    await assert.rejects(api.apiGetRecordSnapshot(), /账本摘要格式异常/);
    await assert.rejects(api.apiCheckRecordHash(), /账本摘要格式异常/);
  }
});

test('单日查询拒绝其他日期、多条明细和非法金额', async () => {
  const f = createClient();
  const api = f.load('api/win_loss');
  const row = { play_date: '2026-10-22', amount: 10 };
  for (const [items, reason] of [
    [[{ ...row, play_date: '2026-10-23' }], /单日账目日期不匹配/],
    [[row, row], /单日账目返回格式异常/],
    [[{ ...row, amount: '10' }], /账目返回格式异常/],
  ]) {
    f.control.hook = async (request, send) => {
      const result = await send();
      if (request.path.includes('/get_user_win_loss_list?')) result.data.data = { items };
      return result;
    };
    await assert.rejects(api.apiGetRecord(row.play_date), reason);
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createSessionClient } = require(path.join(process.env.CLIENT_TEST_BUILD, 'shared/session'));

const LOGIN = '/api/auth/wechat_login';
const SAVE = '/api/user_win_loss/save_user_win_loss';
const LIST = '/api/user_win_loss/get_user_win_loss_list';
const DAY = 86400000;
const ok = data => ({ statusCode: 200, data: { code: 0, message: '', data } });

function fixture() {
  const control = { uid: '101', now: Date.parse('2026-12-12T00:00:00Z'), reject: 0, hook: null, logins: 0 };
  const calls = [];
  const client = createSessionClient({
    now: () => control.now,
    getWechatCode: async () => 'fixture-code',
    transport: async request => {
      calls.push(structuredClone(request));
      if (request.path === LOGIN) {
        control.logins++;
        return ok({
          token: 'token-' + control.logins,
          expire_at: new Date(control.now + 7 * DAY).toISOString(),
          uid: control.uid
        });
      }
      if (control.reject > 0) {
        control.reject--;
        return { statusCode: 401, data: { code: 40101, message: 'expired', data: null } };
      }
      if (control.hook) return control.hook(request);
      assert.equal(request.path, SAVE);
      return ok({});
    }
  });
  const save = amount => client.request(SAVE, 'POST', { play_date: '2026-12-12', amount });
  const writes = () => calls.filter(call => call.path === SAVE);
  return { client, control, calls, save, writes };
}

test('冷启动合并并发登录，新的客户端实例重新确认微信身份', async () => {
  const f = fixture();
  const scopes = await Promise.all(Array.from({ length: 10 }, () => f.client.ensureIdentity()));
  assert.equal(f.control.logins, 1);
  assert.equal(f.calls[0].header.Authorization, undefined);
  assert.deepEqual(f.calls[0].data, { code: 'fixture-code' });
  for (const scope of scopes) assert.deepEqual(scope, { uid: '101', generation: 1 });
  const reopened = fixture();
  reopened.control.uid = '202';
  assert.equal((await reopened.client.ensureIdentity()).uid, '202');
  assert.equal(reopened.control.logins, 1);
  assert.equal(f.client.scope().uid, '101');
});

test('同账号首次 401 后用新凭据重试一次，保留原日期、0 元和身份代次', async () => {
  const f = fixture();
  const before = await f.client.ensureIdentity();
  f.control.reject = 1;
  const result = await f.save(0);
  assert.deepEqual(result.data, {});
  assert.deepEqual(result.scope, before);
  assert.equal(f.control.logins, 2);
  assert.deepEqual(f.calls.map(call => call.path), [LOGIN, SAVE, LOGIN, SAVE]);
  assert.deepEqual(f.writes().map(call => call.header.Authorization), ['Bearer token-1', 'Bearer token-2']);
  for (const call of f.writes()) {
    assert.equal(call.method, 'POST');
    assert.deepEqual(call.data, { play_date: '2026-12-12', amount: 0 });
  }
});

test('401 后切换账号时终止原保存，不把账目写入新账号', async () => {
  const f = fixture();
  const before = await f.client.ensureIdentity();
  f.control.uid = '202';
  f.control.reject = 1;
  await assert.rejects(f.save(3), { code: 'SESSION_CHANGED' });
  assert.equal(f.writes().length, 1);
  assert.equal(f.client.scope().uid, '202');
  assert.equal(f.client.isCurrent(before), false);
});

test('超时和 500 视作保存结果未知，业务拒绝单独标记，均不重放', async () => {
  const f = fixture();
  f.control.hook = () => { throw new Error('timeout'); };
  await assert.rejects(f.save(1), error => !error.definiteRejection && /timeout/.test(error.message));
  f.control.hook = () => ({ statusCode: 500, data: { code: 50001, message: 'system error', data: null } });
  await assert.rejects(f.save(2), error => !error.definiteRejection && error.status === 500);
  f.control.hook = () => ({ statusCode: 200, data: { code: 10001, message: 'invalid date', data: null } });
  await assert.rejects(f.save(3), { definiteRejection: true, code: 10001 });
  assert.deepEqual(f.writes().map(call => call.data.amount), [1, 2, 3]);
  assert.equal(f.control.logins, 1);
});

test('连续两次 401 后清除失效凭据，下次请求先重新登录', async () => {
  const f = fixture();
  f.control.reject = 2;
  await assert.rejects(f.save(-8), { status: 401, definiteRejection: true });
  assert.equal(f.control.logins, 2);
  assert.equal(f.writes().length, 2);
  await f.save(9);
  assert.deepEqual(f.calls.map(call => call.path), [LOGIN, SAVE, LOGIN, SAVE, LOGIN, SAVE]);
  assert.deepEqual(f.writes().map(call => [call.header.Authorization, call.data.amount]), [
    ['Bearer token-1', -8], ['Bearer token-2', -8], ['Bearer token-3', 9]
  ]);
});

test('账号从 A 到 B 再到 A，最早的请求仍然失效', async () => {
  const f = fixture();
  const first = await f.client.ensureIdentity();
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  f.control.hook = () => { started.resolve(); return response.promise; };
  const request = f.client.request(LIST);
  await started.promise;
  for (const uid of ['202', '101']) {
    f.control.now += 8 * DAY;
    f.control.uid = uid;
    await f.client.ensureIdentity();
  }
  response.resolve(ok({
    items: [{ play_date: '2026-12-12', amount: 999 }],
    win_loss_hash: createHash('sha256').update('2026-12-12|999\n').digest('hex')
  }));
  await assert.rejects(request, { code: 'SESSION_CHANGED' });
  assert.deepEqual(f.client.scope(), { uid: '101', generation: 3 });
  assert.equal(f.client.isCurrent(first), false);
});

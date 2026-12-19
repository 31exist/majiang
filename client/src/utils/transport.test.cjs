const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createTransport } = require(path.join(process.env.CLIENT_TEST_BUILD, 'utils/transport'));

const target = { kind: 'wx-cloud', cloudEnv: 'fixture-env', cloudService: 'fixture-service' };
const request = {
  path: '/api/user_win_loss/get_user_win_loss_hash',
  method: 'GET',
  header: { Authorization: 'Bearer fixture-token' }
};

test('云托管仅初始化一次，请求携带预设环境、服务和各自的凭据', async () => {
  const initialized = [], calls = [];
  const send = createTransport(target, {
    cloud: {
      init(options) { initialized.push(options); },
      async callContainer(value) {
        calls.push(value);
        return { statusCode: 200, data: { code: 0, data: { win_loss_hash: 'a'.repeat(64) } } };
      }
    }
  });
  await send(request);
  await send({ ...request, header: {} });
  assert.deepEqual(initialized, [{ env: 'fixture-env' }]);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.config.env, 'fixture-env');
    assert.equal(call.header['X-WX-SERVICE'], 'fixture-service');
    assert.equal(call.path, request.path);
  }
  assert.equal(calls[0].header.Authorization, 'Bearer fixture-token');
  assert.equal(calls[1].header.Authorization, undefined);
});

test('非法路径在初始化和发送前被拒绝', async () => {
  const calls = [];
  const send = createTransport(target, {
    cloud: {
      init() { calls.push('init'); },
      async callContainer() { calls.push('cloud'); }
    },
    async http() { calls.push('http'); }
  });
  await assert.rejects(send({ ...request, path: '/openapi/invalid' }), /接口路径无效/);
  assert.deepEqual(calls, []);
});

test('云托管失败不携带会话回退到其他 HTTP 地址，缺少配置直接拒绝', async () => {
  let httpCalls = 0;
  const dependencies = {
    async http() { httpCalls++; },
    cloud: { init() {}, async callContainer() { throw Error('cloud unavailable'); } }
  };
  await assert.rejects(createTransport(target, dependencies)(request), /暂时无法连接/);
  assert.equal(httpCalls, 0);
  for (const key of ['cloudEnv', 'cloudService']) {
    assert.throws(() => createTransport({ ...target, [key]: '' }, dependencies), /云托管环境和服务尚未配置/);
  }
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const source = fs.readFileSync(path.join(__dirname, 'transport.js'));
  const { createTransport } = await import('data:text/javascript;base64,' + source.toString('base64'));
  let httpCalls = 0, initCalls = 0, received;
  const dependencies = {
    http: async () => { httpCalls++; },
    cloud: { init() { initCalls++; }, async callContainer(value) { received = value; return { statusCode: 200, data: { code: 0, data: {} } }; } },
  };
  const config = { kind: 'wx-cloud', cloudEnv: 'fixture-env', cloudService: 'fixture-service' };
  const send = createTransport(config, dependencies);
  await send({ path: '/api/user_win_loss/get_user_win_loss_hash', method: 'GET', header: { Authorization: 'Bearer fixture-token' } });
  await send({ path: '/api/user_win_loss/get_user_win_loss_hash', method: 'GET', header: {} });
  assert.equal(initCalls, 1);
  assert.equal(received.config.env, 'fixture-env');
  assert.equal(received.header['X-WX-SERVICE'], 'fixture-service');
  dependencies.cloud.callContainer = async () => { throw Error('cloud unavailable'); };
  await assert.rejects(send({ path: '/api/user_win_loss/get_user_win_loss_hash', method: 'GET', header: {} }));
  assert.equal(httpCalls, 0); // 云托管失败不携带会话回退到另一公网环境。
  assert.throws(() => createTransport({ kind: 'wx-cloud', cloudEnv: '', cloudService: '' }, dependencies));
  await assert.rejects(send({ path: '/openapi/invalid', method: 'GET', header: {} }));
  console.log('PASS transport: 云托管环境/服务头、单次初始化、失败不回退公网及缺配置拒绝');
})().catch(error => { console.error(error); process.exitCode = 1; });

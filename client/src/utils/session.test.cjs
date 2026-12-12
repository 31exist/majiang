const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const { createSessionClient } = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, 'session.js')).toString('base64'));
  function fixture() {
    const control = { uid: '101', now: Date.parse('2026-12-12T00:00:00Z'), reject: 0, hook: null, logins: 0 };
    const calls = [], storage = new Map();
    const client = createSessionClient({
      storageKey: 'auth-fixture', now: () => control.now,
      storage: { setStorageSync: (key, value) => storage.set(key, value), removeStorageSync: key => storage.delete(key) },
      getWechatCode: async () => 'real-code-fixture',
      transport: async request => {
        calls.push(request);
        if (request.path === '/api/auth/wechat_login') {
          control.logins++;
          return { statusCode: 200, data: { code: 0, data: { token: 'token-' + control.logins, expire_at: new Date(control.now + 7 * 86400000).toISOString(), uid: control.uid } } };
        }
        if (control.reject-- > 0) return { statusCode: 401, data: { code: 40101, message: 'expired' } };
        if (control.hook) return control.hook(request);
        return { statusCode: 200, data: { code: 0, data: { amount: 0 } } };
      },
    });
    return { client, control, calls, storage };
  }
  {
    const f = fixture(); f.storage.set('auth-fixture', { user: { uid: '999' }, token: 'old-phone-token' });
    await Promise.all(Array.from({ length: 10 }, () => f.client.ensureIdentity()));
    assert.equal(f.control.logins, 1); assert.equal(f.client.verifiedUid(), '101');
    assert.equal(f.storage.get('auth-fixture').uid, '101');
  }
  {
    const f = fixture(); await f.client.ensureIdentity(); const generation = f.client.scope().generation;
    f.control.reject = 1;
    const result = await f.client.request('/api/user_win_loss/save_user_win_loss', 'POST', { amount: 0 });
    assert.equal(result.data.amount, 0); assert.equal(f.control.logins, 2); assert.equal(f.client.scope().generation, generation);
    assert.equal(f.calls.filter(x => x.path.includes('save_user_win_loss')).length, 2);
  }
  {
    const f = fixture(); await f.client.ensureIdentity(); f.control.uid = '202'; f.control.reject = 1;
    await assert.rejects(f.client.request('/api/user_win_loss/save_user_win_loss', 'POST', { amount: 3 }), error => error.code === 'SESSION_CHANGED');
    assert.equal(f.calls.filter(x => x.path.includes('save_user_win_loss')).length, 1);
    assert.equal(f.client.verifiedUid(), '202');
  }
  {
    const f = fixture(); await f.client.ensureIdentity();
    f.control.hook = () => { throw new Error('timeout'); };
    await assert.rejects(f.client.request('/api/user_win_loss/save_user_win_loss', 'POST'), error => !error.definiteRejection && /timeout/.test(error.message));
    assert.equal(f.calls.filter(x => x.path.includes('save_user_win_loss')).length, 1); assert.equal(f.control.logins, 1);
    f.control.hook = () => ({ statusCode: 500, data: { code: 50001, message: 'system error' } });
    await assert.rejects(f.client.request('/api/user_win_loss/save_user_win_loss', 'POST'), error => !error.definiteRejection && error.status === 500);
    f.control.hook = () => ({ statusCode: 200, data: { code: 10001, message: 'invalid date' } });
    await assert.rejects(f.client.request('/api/user_win_loss/save_user_win_loss', 'POST'), error => error.definiteRejection === true);
  }
  {
    const f = fixture(); await f.client.ensureIdentity(); f.control.reject = 9;
    await assert.rejects(f.client.request('/api/user_win_loss/save_user_win_loss', 'POST'), error => error.status === 401);
    assert.equal(f.control.logins, 2); assert.equal(f.calls.filter(x => x.path.includes('save_user_win_loss')).length, 2);
    assert.equal(f.client.verifiedUid(), '');
  }
  {
    const f = fixture(); await f.client.ensureIdentity();
    let resolve;
    f.control.hook = () => new Promise(done => { resolve = done; });
    const request = f.client.request('/api/user_win_loss/get_user_win_loss_list');
    await new Promise(done => setImmediate(done));
    f.control.now += 8 * 86400000; f.control.uid = '202'; await f.client.ensureIdentity();
    f.control.now += 8 * 86400000; f.control.uid = '101'; await f.client.ensureIdentity();
    resolve({ statusCode: 200, data: { code: 0, data: { amount: 999 } } });
    await assert.rejects(request, error => error.code === 'SESSION_CHANGED');
    assert.equal(f.client.scope().generation, 3);
  }
  console.log('PASS session: 冷启真实身份、并发登录合并、同UID续期、换号禁止保存重放、超时/500不重试、401最多一次、A→B→A隔离');
})().catch(error => { console.error(error); process.exitCode = 1; });

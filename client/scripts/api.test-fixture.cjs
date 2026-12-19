// 实际前端模块的HTTP替身；不连接微信或真实数据库。
const createLoader = require('./compiled-fixture.cjs');
const crypto = require('node:crypto');
exports.createFixture = async function ({ storage = new Map(), now = Date.parse('2026-12-12T00:00:00Z') } = {}) {
  const accounts = new Map(), tokens = new Map(), calls = [];
  const clone = value => structuredClone(value);
  const control = { now, uid: '101', hook: null, failSet: false, failRemove: false, logins: 0 };
  const account = uid => { if (!accounts.has(uid)) accounts.set(uid, { records: [] }); return accounts.get(uid); };
  Object.defineProperties(control, {
    records: { get: () => account(control.uid).records, set: rows => { account(control.uid).records = rows; } },
  });
  const stat = entry => ({ hash: crypto.createHash('sha256')
    .update([...entry.records].sort((a, b) => a.play_date.localeCompare(b.play_date)).map(row => row.play_date + '|' + row.amount + '\n').join('')).digest('hex') });
  const wire = (row, index) => ({ play_date: row.play_date, amount: row.amount });
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [control.now])); } static now() { return control.now; } }
  const ok = data => ({ statusCode: 200, data: { code: 0, message: '', data } });
  const moduleFor = createLoader({ Date: Clock, console: { warn() {} }, setTimeout, clearTimeout,
    wx: {
      login: options => options.success({ code: 'test-wechat-code' }),
      setStorageSync: (key, value) => { if (control.failSet) throw Error('disk full'); storage.set(key, clone(value)); },
      getStorageSync: key => clone(storage.get(key) || ''),
      removeStorageSync: key => { if (control.failRemove) throw Error('disk unavailable'); storage.delete(key); },
      cloud: { init() {}, async callContainer(request) {
      calls.push(clone(request));
      const next = () => {
        if (request.path === '/api/auth/wechat_login') {
          const token = 'test-token-' + ++control.logins; tokens.set(token, control.uid);
          return ok({ token, expire_at: new Clock(control.now + 7 * 86400000).toISOString(), uid: control.uid });
        }
        const uid = tokens.get((request.header.Authorization || '').replace(/^Bearer /, ''));
        if (!uid) return { statusCode: 401, data: { code: 40100, message: '会话已失效', data: null } };
        const entry = account(uid), url = new URL(request.path, 'https://fixture.invalid');
        if (url.pathname.endsWith('/get_user_win_loss_hash')) return ok({win_loss_hash:stat(entry).hash});
        if (url.pathname.endsWith('/get_user_win_loss_list')) {
          const start = url.searchParams.get('start_date'), end = url.searchParams.get('end_date');
          const rows = entry.records.filter(row => !start || row.play_date >= start && row.play_date <= end);
          return ok({ items: rows.slice().sort((a, b) => a.play_date.localeCompare(b.play_date)).map(wire), ...(!start ? { win_loss_hash: stat(entry).hash } : {}) });
        }
        if (url.pathname.endsWith('/save_user_win_loss')) {
          const { play_date, amount } = request.data;
          if (!Number.isInteger(amount) || amount < -99999 || amount > 99999) return { statusCode: 200, data: { code: 10001, message: '金额无效', data: null } };
          entry.records = entry.records.filter(row => row.play_date !== play_date).concat({ play_date, amount });
          return ok({});
        }
        throw Error('fixture URI not registered: ' + request.path);
      };
      return control.hook ? control.hook(request, next) : next();
    } } },
  });
  return { api: await moduleFor('api/win_loss.js'), moduleFor, calls, control, storage, accounts, tokens };
};

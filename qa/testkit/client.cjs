// 注入微信接口替身。默认使用合成后端，隔离联调时由调用方提供本机 HTTP 传输。
const createLoader = require('../../client/scripts/compiled-fixture.cjs');
const { createHash } = require('node:crypto');
const clone = value => structuredClone(value);
const timestamp = value => new Date(value + 8 * 3600000).toISOString().replace('Z', '+08:00');
function record(date, amount, isWin = amount >= 0, owner = '1001') {
  return { owner, date, amount: Math.abs(amount), isWin };
}
// 合成后端独立用Node标准库生成摘要，不调用待测前端的SHA实现。
function backend(rows = []) {
  const state = { rows: clone(rows), currentWechatUid: '1001', tokens: new Map(), sequence: 0,
    now: Date.parse('2026-10-23T03:00:00Z') };
  const wireRecord = row => ({ play_date: row.date,
    amount: row.amount === 0 ? 0 : row.isWin ? row.amount : -row.amount });
  const ok = data => ({ statusCode: 200, data: { code: 0, message: '', data } });
  state.hash = uid => {
    const mine = state.rows.filter(row => row.owner === uid).sort((a, b) => a.date.localeCompare(b.date));
    const canonical = mine.map(row => row.date + '|' + wireRecord(row).amount + '\n').join('');
    return createHash('sha256').update(canonical).digest('hex');
  };
  state.send = async request => {
    const parsed = new URL(request.path, 'https://fixture.invalid');
    if (parsed.pathname === '/api/auth/wechat_login') {
      const uid = state.currentWechatUid, token = `fixture-${uid}-${++state.sequence}`;
      state.tokens.set(token, uid);
      return ok({ token, expire_at: timestamp(state.now + 7 * 86400000), uid });
    }
    const uid = state.tokens.get((request.header.Authorization || '').replace(/^Bearer /, ''));
    if (!uid) return { statusCode: 401, data: { code: 10002, message: '登录已失效', data: null } };
    const mine = state.rows.filter(row => row.owner === uid);
    switch (parsed.pathname) {
      case '/api/user_win_loss/get_user_win_loss_hash': return ok({win_loss_hash:state.hash(uid)});
      case '/api/user_win_loss/get_user_win_loss_list': {
        const start = parsed.searchParams.get('start_date'), end = parsed.searchParams.get('end_date');
        if (start !== null || end !== null) return ok({ items: mine.filter(row => row.date >= start && row.date <= end).sort((a, b) => a.date.localeCompare(b.date)).map(wireRecord) });
        return ok({ items: mine.slice().sort((a, b) => a.date.localeCompare(b.date)).map(wireRecord), win_loss_hash: state.hash(uid) });
      }
      case '/api/user_win_loss/save_user_win_loss': {
        const { play_date: date, amount } = request.data;
        if (!Number.isInteger(amount) || Math.abs(amount) > 99999) return { statusCode: 200, data: { code: 10001, message: '金额无效', data: null } };
        const row = mine.find(row => row.date === date);
        const saved = record(date, amount, amount >= 0, uid);
        if (row) Object.assign(row, saved);
        else state.rows.push(saved);
        return ok({});
      }
      default: return { statusCode: 404, data: { code: 10005, message: '接口不存在', data: null } };
    }
  };
  return state;
}
function createClient({ server = backend(), store = new Map() } = {}) {
  const control = { now: server.now ?? Date.now(), hook: null, failSet: false }, calls = [];
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [control.now])); }
    static now() { return control.now; }
  }
  const platform = {
    getStorageSync(key) { return store.has(key) ? clone(store.get(key)) : ''; },
    setStorageSync(key, value) { if (control.failSet) throw new Error('disk unavailable'); store.set(key, clone(value)); },
    removeStorageSync(key) { store.delete(key); },
    login({ success }) { queueMicrotask(() => success({ code: 'fixture-code' })); },
  };
  const load = createLoader({ Date: Clock, console: { warn() {} },
    wx: { ...platform, cloud: { init() {}, callContainer(request) {
      calls.push(clone(request));
      const send = () => server.send(request);
      return Promise.resolve().then(() => control.hook ? control.hook(request, send) : send());
    } } }
  });
  return { store, calls, control, load };
}

function ledgerFixture(rows = [], options = {}) {
  const server = options.server || backend(rows);
  const client = createClient({ server, store: options.store });
  const repository = client.load('features/win_loss/repository.js');
  const snapshot = client.load('features/win_loss/snapshot.js');
  const { recordSnapshotStorageKey } = client.load('config/backend.js');
  const http = client.load('api/client.js');
  return { client, server, repository, snapshot, http,
    key: recordSnapshotStorageKey,
    saved: uid => client.store.get(recordSnapshotStorageKey(uid || server.currentWechatUid)),
  };
}
function clock(f, now) { f.client.control.now = now; f.server.now = now; }

module.exports = { createClient, backend, record, ledgerFixture, clock };

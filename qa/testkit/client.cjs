// 前端场景专用HTTP替身：只验证真实前端源码，不代表真实Go/MySQL集成验收。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const clientRoot = path.join(root, 'client/src');
const clone = value => structuredClone(value);
const fixtureEnv = { VITE_API_TRANSPORT: 'wx-cloud', VITE_WX_CLOUD_ENV: 'fixture-env', VITE_WX_CLOUD_SERVICE: 'fixture-service' };
const timestamp = value => new Date(value + 8 * 3600000).toISOString().replace('Z', '+08:00');
function record(date, amount, isWin = amount >= 0, owner = '1001') {
  return { owner, date, amount: Math.abs(amount), isWin, updatedAt: Date.parse('2026-10-23T03:00:00.123Z') };
}
// 合成后端独立用Node标准库生成摘要，不调用待测前端的SHA实现。
function backend(rows = [], now) {
  const state = { rows: clone(rows), currentWechatUid: '1001', tokens: new Map(), sequence: 0,
    now: Date.parse('2026-10-23T03:00:00Z') };
  const clock = () => now ? now() : state.now;
  const wireRecord = row => ({ play_date: row.date,
    amount: row.amount === 0 ? 0 : row.isWin ? row.amount : -row.amount });
  const ok = data => ({ statusCode: 200, data: { code: 0, message: '', data } });
  state.stat = uid => {
    const mine = state.rows.filter(row => row.owner === uid).sort((a, b) => a.date.localeCompare(b.date));
    const canonical = mine.map(row => row.date + '|' + wireRecord(row).amount + '\n').join('');
    return { hash: createHash('sha256').update(canonical).digest('hex'), };
  };
  state.send = async request => {
    const parsed = new URL(request.path, 'https://fixture.invalid');
    if (parsed.pathname === '/api/auth/wechat_login') {
      const uid = state.currentWechatUid, token = `fixture-${uid}-${++state.sequence}`;
      state.tokens.set(token, uid);
      return ok({ token, expire_at: timestamp(clock() + 7 * 86400000), uid });
    }
    const uid = state.tokens.get((request.header.Authorization || '').replace(/^Bearer /, ''));
    if (!uid) return { statusCode: 401, data: { code: 10002, message: '登录已失效', data: null } };
    const mine = state.rows.filter(row => row.owner === uid);
    switch (parsed.pathname) {
      case '/api/user_win_loss/get_user_win_loss_hash': return ok({win_loss_hash:state.stat(uid).hash});
      case '/api/user_win_loss/get_user_win_loss_list': {
        const start = parsed.searchParams.get('start_date'), end = parsed.searchParams.get('end_date');
        if (start !== null || end !== null) return ok({ items: mine.filter(row => row.date >= start && row.date <= end).sort((a, b) => a.date.localeCompare(b.date)).map(wireRecord) });
        return ok({ items: mine.slice().sort((a, b) => a.date.localeCompare(b.date)).map(wireRecord), win_loss_hash: state.stat(uid).hash });
      }
      case '/api/user_win_loss/save_user_win_loss': {
        const { play_date: date, amount } = request.data;
        if (!Number.isInteger(amount) || Math.abs(amount) > 99999) return { statusCode: 200, data: { code: 10001, message: '金额无效', data: null } };
        let row = mine.find(row => row.date === date);
        if (!row) { row = record(date, amount, amount >= 0, uid); state.rows.push(row); }
        Object.assign(row, { amount: Math.abs(amount), isWin: amount >= 0, updatedAt: clock() });
        return ok({});
      }
      default: return { statusCode: 404, data: { code: 10005, message: '接口不存在', data: null } };
    }
  };
  return state;
}
async function createClient({ server = backend(), store = new Map(), clock = Date.parse('2026-10-23T03:00:00Z') } = {}) {
  if (!vm.SourceTextModule) throw new Error('请通过 --experimental-vm-modules 启动场景检查');
  const control = { now: clock, hook: null, failSet: false, failRemove: false }, calls = [], events = [], modules = new Map();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [control.now])); }
    static now() { return control.now; }
  }
  const uni = {
    getStorageSync(key) { return store.has(key) ? clone(store.get(key)) : ''; },
    setStorageSync(key, value) { if (control.failSet) throw new Error('disk unavailable'); store.set(key, clone(value)); },
    removeStorageSync(key) { if (control.failRemove) throw new Error('disk unavailable'); store.delete(key); },
    login({ success }) { queueMicrotask(() => success({ code: 'fixture-code' })); },
    $emit(name) { events.push(name); }
  };
  const context = vm.createContext({ Date: Clock, uni, setTimeout, clearTimeout, queueMicrotask, console: { warn() {} },
    wx: { cloud: { init() {}, callContainer(request) {
      calls.push(clone(request));
      const send = () => server.send(request);
      return Promise.resolve().then(() => control.hook ? control.hook(request, send) : send());
    } } }
  });
  async function moduleFor(file) {
    if (modules.has(file)) return modules.get(file);
    let source = fs.readFileSync(file, 'utf8').replace(/\s*\/\/ #ifndef MP-WEIXIN[\s\S]*?\/\/ #endif/g, '');
    const module = new vm.SourceTextModule(source, { context, identifier: file, initializeImportMeta(meta) { meta.env = fixtureEnv; } });
    modules.set(file, module);
    return module;
  }
  async function load(file) {
    const module = await moduleFor(path.join(clientRoot, file));
    if (module.status === 'unlinked') await module.link((specifier, parent) => moduleFor(path.resolve(path.dirname(parent.identifier), specifier)));
    if (module.status !== 'evaluated') await module.evaluate();
    return module.namespace;
  }
  return { server, store, calls, control, events, load };
}
module.exports = { createClient, backend, record };

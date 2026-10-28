// Run: node scripts/check-cache.cjs (relaunches with Node's VM-module flag if needed).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
if (!vm.SourceTextModule) {
  const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
const { runtime, row } = require('./tests/cloud-harness.cjs');
const root = path.resolve(__dirname, '..');
const HOUR = 3600000, TTL = 72 * HOUR;
const KEY = 'account_cache_v1:majiang-d9g4cxkof324a238d';
const clone = x => structuredClone(x);
const clean = x => JSON.parse(JSON.stringify(x));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS', name); }

async function client({ mode = 'production', previewNewUser = false, data = [], store = new Map(), owner = 'u1', clock = Date.parse('2026-10-23T03:00:00Z'), backend, viewport = { windowWidth: 375, windowHeight: 650 }, cardHeight = 290 } = {}) {
  const control = { now: clock, hook: null, failSet: false, failRemove: false, failGet: false };
  const server = backend || runtime(data, { owner, clock: () => control.now });
  const functions = new Map();
  const calls = [];
  const ui = { toasts: [], switches: [], navigations: [], backs: [], scrolls: [], failBack: false, stopped: 0, timers: [], storageWrites: 0, routes: [{ route: 'pages/index/index' }], modals: [], confirm: true };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [control.now])); } static now() { return control.now; } }
  const uni = {
    getWindowInfo() { return clone(viewport); },
    createSelectorQuery() {
      let instance;
      const query = { in(value) { instance = value; return query; }, select() { return query; }, boundingClientRect() { return query; }, exec(callback) { const rows = Math.ceil((instance?.shownCount || 4) / 2); callback([{ top: 70, bottom: 70 + rows * cardHeight + Math.max(0, rows - 1) * 10 }, { height: cardHeight }]); } };
      return query;
    },
    getStorageSync(key) { if (control.failGet) throw Error('disk read failed'); return store.has(key) ? clone(store.get(key)) : ''; },
    setStorageSync(key, value) { ui.storageWrites++; if (control.failSet) throw Error('disk write failed'); store.set(key, clone(value)); },
    removeStorageSync(key) { if (control.failRemove) throw Error('disk remove failed'); store.delete(key); },
    stopPullDownRefresh() { ui.stopped++; },
    showToast(value) { ui.toasts.push(value); },
    switchTab(value) { ui.switches.push(value); ui.routes = [{ route: value.url.slice(1) }]; },
    navigateTo(value) { ui.navigations.push(value); },
    navigateBack(value) { if (ui.failBack) value.fail(); else ui.backs.push(value); },
    pageScrollTo(value) { ui.scrolls.push(value); },
    showModal(value) { ui.modals.push(value); value.success({ confirm: ui.confirm }); }
  };
  async function direct(name, data) {
    if (!functions.has(name)) functions.set(name, server.load(name));
    return clean(await functions.get(name)(data));
  }
  const context = vm.createContext({ process: { env: { NODE_ENV: mode } }, Date: Clock, getCurrentPages: () => ui.routes, console: { warn() {} }, uni,
    setTimeout(fn) { ui.timers.push(fn); return ui.timers.length; }, clearTimeout() {},
    wx: { cloud: { callFunction({ name, data, success, fail }) {
      calls.push({ name, data: clone(data) });
      Promise.resolve().then(() => control.hook ? control.hook(name, data, () => direct(name, data)) : direct(name, data)).then(result => success({ result }), fail);
    } } }
  });
  const modules = new Map();
  async function moduleFor(file) {
    if (modules.has(file)) return modules.get(file);
    let source = fs.readFileSync(file, 'utf8');
    // Explicitly enable the fixture only inside this isolated VM, never in project source.
    if (previewNewUser && file.endsWith('/utils/dev-preview.js')) source = source.replace('PREVIEW_NEW_USER = false', 'PREVIEW_NEW_USER = true');
    if (file.endsWith('.vue')) source = source.match(/<script>([\s\S]*?)<\/script>/)[1];
    source = source.replace(/\s*\/\/ #ifndef MP-WEIXIN[\s\S]*?\/\/ #endif/g, '');
    const module = new vm.SourceTextModule(source, { context, identifier: file });
    modules.set(file, module);
    await module.link((specifier, parent) => moduleFor(specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : path.resolve(path.dirname(parent.identifier), specifier)));
    return module;
  }
  const apiModule = await moduleFor(path.join(root, 'utils/api.js'));
  await apiModule.evaluate();
  const cache = modules.get(path.join(root, 'utils/account-cache.js')).namespace;
  async function load(file) {
    const module = await moduleFor(path.join(root, file));
    await module.evaluate();
    return module.namespace;
  }
  async function page(file) {
    const definition = (await load(file)).default;
    const instance = definition.data();
    for (const [key, method] of Object.entries(definition.methods)) instance[key] = method.bind(instance);
    for (const [key, getter] of Object.entries(definition.computed || {})) Object.defineProperty(instance, key, { get: () => getter.call(instance) });
    return { instance, definition };
  }
  return { api: apiModule.namespace, cache, control, calls, server, store, direct, page, load, ui };
}
const fixtures = [row('2025-09-10', 500, 'a'), row('2026-09-15', -120, 'b'), row('2026-10-01', 9800, 'c'), row('2026-10-23', -80, 'd'), row('2026-10-23', 999, 'other', 'u2')];
function oracle(rows, period = '2026-10', start = '') {
  const mine = rows.filter(r => r._openid === 'u1');
  const sum = list => list.reduce((n, r) => n + (r.isWin ? r.amount : -r.amount), 0);
  return { total: sum(mine.filter(r => !start || r.date >= start)), month: sum(mine.filter(r => r.date.startsWith(period))), year: sum(mine.filter(r => r.date.startsWith(period.slice(0, 4)))) };
}
const lastStats = c => c.calls.filter(x => x.name === 'getStats' && !x.data.identityOnly).at(-1);

(async () => {
  await test('cloud selective scopes, explicit period, no-DB identity and fallback vs independent sums', async () => {
    for (const unsupported of [false, true]) {
      const server = runtime(fixtures, { unsupported });
      const stats = server.load('getStats');
      const before = clean(server.calls);
      assert.equal((await stats({ identityOnly: true })).owner, 'u1');
      assert.deepEqual(server.calls, before);
      for (const scopes of [['total'], ['month'], ['year'], ['total', 'year'], ['month', 'year'], ['total', 'month', 'year']]) {
        for (const startDate of ['', '2026-10-15']) {
          const out = await stats({ scopes, startDate, year: 2026, month: 10 });
          assert.equal(out.success, true);
          const expected = oracle(server.rows, '2026-10', startDate);
          assert.deepEqual(clean(out.data), Object.fromEntries(scopes.map(k => [k, expected[k]])));
        }
      }
      assert.deepEqual(clean((await stats({ year: 2025, month: 9 })).data), oracle(server.rows, '2025-09'));
      for (const scopes of [[], ['bad'], ['total', 'total'], 'total']) assert.equal((await stats({ scopes })).success, false);
    }
  });
  await test('old cloud identity response reports deployment mismatch, rejects stored balances and retries after deployment', async () => {
    const c = await client({ data: fixtures });
    c.store.set(KEY, { version: 1, owner: 'u1', entries: { total: { value: 999999, fetchedAt: c.control.now } }, pending: {}, lastNow: c.control.now });
    c.control.hook = (name, data, next) => data.identityOnly ? { success: true, data: { total: 0, month: 0, year: 0 } } : next();
    await assert.rejects(c.api.apiGetStats(), e => e.code === 'CLOUD_PROTOCOL_MISMATCH' && /重新上传部署/.test(e.message));
    assert.equal(c.calls.length, 1);
    c.control.hook = (name, data, next) => data.identityOnly ? { success: false, message: '用户身份无效' } : next();
    await assert.rejects(c.api.apiGetStats(), /用户身份无效/);
    c.control.hook = null;
    c.api.invalidateAccountCache();
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
  });
  await test('cache vs actual cloud functions, hits, custom total cached, editor always queries', async () => {
    const c = await client({ data: fixtures });
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    const count = c.calls.length;
    await c.api.apiGetStats(); await c.api.apiGetStats();
    assert.equal(c.calls.length, count);
    const month = await c.api.apiGetMonthList(2026, 10);
    assert.equal(month.data.length, 2);
    month.data[0].amount = 1; // callers cannot mutate stored cache
    assert.equal((await c.api.apiGetMonthList(2026, 10)).data[0].amount, 9800);
    assert.equal(c.calls.filter(x => x.name === 'getMonthList').length, 1);
    await c.api.apiGetStats('2026-10-15');
    const customCalls = c.calls.length;
    await c.api.apiGetStats('2026-10-15');
    assert.equal(c.calls.length, customCalls);
    assert.deepEqual(lastStats(c).data.scopes, ['total']);
    await c.api.apiGetRecord('2026-10-23'); await c.api.apiGetRecord('2026-10-23');
    assert.equal(c.calls.filter(x => x.name === 'getRecord').length, 2);
  });
  await test('independent 72h deadlines, hit does not renew, exact expiry and empty month cache', async () => {
    const c = await client();
    await c.api.apiGetStats();
    const first = c.store.get(KEY).entries.total.fetchedAt;
    c.control.now += 10 * HOUR;
    await c.api.apiGetMonthList(2026, 9);
    await c.api.apiGetStats();
    assert.equal(c.store.get(KEY).entries.total.fetchedAt, first);
    c.control.now = first + TTL;
    await c.api.apiGetStats();
    const before = c.calls.length;
    await c.api.apiGetMonthList(2026, 9);
    assert.equal(c.calls.length, before);
    c.control.now += 10 * HOUR;
    await c.api.apiGetMonthList(2026, 9);
    assert.equal(c.calls.length, before + 1);
  });
  await test('save invalidates precisely: previous month, previous year, current day; calendar total exact', async () => {
    const c = await client({ data: fixtures });
    await c.api.apiGetStats();
    await c.api.apiGetMonthList(2026, 10); await c.api.apiGetMonthList(2026, 9);
    await c.api.apiAddRecord('2026-09-15', 250, true);
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    assert.deepEqual(lastStats(c).data.scopes, ['total', 'year']);
    let count = c.calls.length; await c.api.apiGetMonthList(2026, 10); assert.equal(c.calls.length, count);
    assert.equal((await c.api.apiGetMonthList(2026, 9)).data[0].amount, 250);
    await c.api.apiAddRecord('2025-09-10', 700, false);
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    assert.deepEqual(lastStats(c).data.scopes, ['total']);
    await c.api.apiAddRecord('2026-10-23', 12345, true);
    const days = (await c.api.apiGetMonthList(2026, 10)).data;
    assert.equal(days.reduce((s, r) => s + (r.isWin ? r.amount : -r.amount), 0), oracle(c.server.rows).month);
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    assert.deepEqual(lastStats(c).data.scopes, ['total', 'year']); // month reused from calendar
  });
  await test('manual cache reset sends no requests; settings survive repeated resets and cold reopen', async () => {
    const c = await client({ data: fixtures });
    c.store.set('stats_start_date', '2026-01-01');
    c.store.set('easter_copy_cycle_v1', { bag: [1, 2, 3] });
    await c.api.apiGetStats(); await c.api.apiGetMonthList(2026, 10);
    const count = c.calls.length, writes = c.ui.storageWrites;
    for (let i = 0; i < 50; i++) c.api.invalidateAccountCache();
    assert.equal(c.calls.length, count);
    assert.equal(c.ui.storageWrites, writes + 1);
    assert.deepEqual(c.store.get(KEY).entries, {});
    assert.equal(c.store.get('stats_start_date'), '2026-01-01');
    assert.deepEqual(c.store.get('easter_copy_cycle_v1'), { bag: [1, 2, 3] });
    const reopened = await client({ data: fixtures, store: c.store });
    await reopened.api.apiGetStats();
    assert.equal(reopened.calls.length, 2); // identity + missing stats
  });
  await test('manual cache reset fences identity bootstrap and old stats/month requests, never backfills', async () => {
    const c = await client({ data: fixtures });
    const identity = deferred();
    c.control.hook = (name, data, next) => data.identityOnly ? identity.promise : next();
    const initial = assert.rejects(c.api.apiGetStats(), e => e.code === 'CACHE_INVALIDATED');
    await tick(); c.api.invalidateAccountCache(); identity.resolve({ success: true, owner: 'u1' }); await initial;
    assert.equal(c.calls.length, 1);
    c.control.hook = null;
    for (const kind of ['stats', 'month']) {
      c.api.invalidateAccountCache();
      const slow = deferred();
      c.control.hook = (name, data, next) => (name === (kind === 'stats' ? 'getStats' : 'getMonthList')) ? slow.promise : next();
      const request = kind === 'stats' ? c.api.apiGetStats() : c.api.apiGetMonthList(2026, 10);
      const rejected = assert.rejects(request, e => e.code === 'CACHE_INVALIDATED');
      await tick(); c.api.invalidateAccountCache();
      slow.resolve(kind === 'stats' ? { success: true, data: { total: 1, month: 1, year: 1 }, period: { year: 2026, month: 10 } } : { success: true, data: [] });
      await rejected;
      assert.deepEqual(c.store.get(KEY).entries, {});
      c.control.hook = null;
    }
  });
  await test('concurrent readers deduplicate, saves fence reads before/during save and duplicate save lock', async () => {
    const c = await client({ data: fixtures });
    await Promise.all(Array.from({ length: 12 }, () => c.api.apiGetStats()));
    assert.equal(c.calls.filter(x => x.name === 'getStats' && !x.data.identityOnly).length, 1);
    c.api.invalidateAccountCache();
    const read = deferred(), write = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' ? read.promise : name === 'addRecord' ? write.promise.then(next) : next();
    const beforeSave = assert.rejects(c.api.apiGetStats(), e => e.code === 'CACHE_INVALIDATED');
    await tick();
    const save = c.api.apiAddRecord('2026-10-23', 500, true); await tick();
    await assert.rejects(c.api.apiAddRecord('2026-10-23', 800, true), /正在保存/);
    const duringSave = assert.rejects(c.api.apiGetStats(), e => e.code === 'CACHE_INVALIDATED'); await tick();
    write.resolve(); await save;
    read.resolve({ success: true, data: { total: 1, month: 1, year: 1 }, period: { year: 2026, month: 10 } });
    await Promise.all([beforeSave, duringSave]);
    assert.deepEqual(c.store.get(KEY).entries, {});
    c.control.hook = null;
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
  });
  await test('explicit rejection retains valid cache; timeout after commit invalidates and stays uncached', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    c.control.hook = (name, data, next) => name === 'addRecord' ? { success: false, message: '拒绝保存' } : next();
    await assert.rejects(c.api.apiAddRecord('2026-10-23', 12, true));
    let count = c.calls.length; await c.api.apiGetStats(); assert.equal(c.calls.length, count);
    c.control.hook = async (name, data, next) => { const result = await next(); if (name === 'addRecord') throw Error('timeout after commit'); return result; };
    await assert.rejects(c.api.apiAddRecord('2026-10-23', 777, true), /timeout/);
    c.control.hook = null;
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    count = c.calls.length; await c.api.apiGetStats(); assert.equal(c.calls.length, count + 1);
    assert.equal(c.store.get(KEY).pending['2026-10-23'], true);
    const restarted = await client({ backend: c.server, store: c.store });
    await restarted.api.apiGetStats(); count = restarted.calls.length; await restarted.api.apiGetStats(); assert.equal(restarted.calls.length, count + 1);
    await restarted.api.apiAddRecord('2026-10-23', 888, true);
    await restarted.api.apiGetStats(); count = restarted.calls.length; await restarted.api.apiGetStats(); assert.equal(restarted.calls.length, count);
  });
  await test('cold cache hit, owner isolation, corrupted entries, clock rollback and storage failure fallback', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    const warm = await client({ data: fixtures, store: c.store }); await warm.api.apiGetStats(); assert.equal(warm.calls.length, 1);
    const other = await client({ data: fixtures, store: c.store, owner: 'u2' });
    assert.equal((await other.api.apiGetStats()).data.total, 999);
    const saved = c.store.get(KEY); saved.entries.total.value = 'wrong'; saved.entries.month = null;
    c.store.set(KEY, saved);
    const corrupt = await client({ data: fixtures, store: c.store, owner: 'u2' }); await corrupt.api.apiGetStats(); assert.equal(corrupt.calls.length, 2);
    const backwards = await client({ data: fixtures }); await backwards.api.apiGetStats(); backwards.control.now -= HOUR;
    assert.deepEqual(clean((await backwards.api.apiGetStats()).data), oracle(backwards.server.rows));
    backwards.control.failSet = true;
    await backwards.api.apiAddRecord('2026-10-23', 42, true); // storage failure must not turn confirmed save into failure
    let count = backwards.calls.length; await backwards.api.apiGetStats(); await backwards.api.apiGetStats(); assert.equal(backwards.calls.length, count + 2);
  });
  await test('query failure/malformed payload never cached as zero; expired calendar hides old amounts', async () => {
    const c = await client({ data: fixtures });
    await c.api.apiGetStats(); await c.api.apiGetMonthList(2026, 10);
    c.control.now += TTL;
    c.control.hook = () => { throw Error('offline'); };
    await assert.rejects(c.api.apiGetStats(), /offline/);
    await assert.rejects(c.api.apiGetMonthList(2026, 10), /offline/);
    assert.equal(c.store.get(KEY).entries.total, undefined);
    c.control.hook = () => ({ success: true, data: { total: '0', month: 0, year: 0 }, period: { year: 2026, month: 10 } });
    await assert.rejects(c.api.apiGetStats(), /统计返回格式异常/);
    c.control.hook = null;
    assert.deepEqual(clean((await c.api.apiGetStats()).data), oracle(c.server.rows));
    const { instance: calendar } = await c.page('pages/calendar/calendar.vue');
    await calendar.refresh(); assert.equal(calendar.hasData, true);
    c.api.invalidateAccountCache(); c.control.hook = () => { throw Error('offline'); };
    await calendar.refresh(); assert.equal(calendar.hasData, false); assert.equal(calendar.error, true);
    assert.deepEqual(clean(calendar.dateMap), {});
  });
  await test('unknown earlier write remains pending if a subsequent save is explicitly rejected', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    c.control.hook = (name, data, next) => { if (name === 'addRecord') throw Error('timeout'); return next(); };
    await assert.rejects(c.api.apiAddRecord('2026-10-23', 100, true));
    c.control.hook = (name, data, next) => name === 'addRecord' ? { success: false, message: 'rejected' } : next();
    await assert.rejects(c.api.apiAddRecord('2026-10-23', 200, true));
    assert.equal(c.store.get(KEY).pending['2026-10-23'], true);
  });
  await test('reset during save and process restart retain pending journal; cold expired cache refetches', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'addRecord' ? wait.promise.then(next) : next();
    const save = c.api.apiAddRecord('2026-10-23', 50, true); await tick();
    c.api.invalidateAccountCache();
    const restarted = await client({ backend: c.server, store: c.store });
    await restarted.api.apiGetStats(); const count = restarted.calls.length;
    await restarted.api.apiGetStats(); assert.equal(restarted.calls.length, count + 1);
    wait.resolve(); await save;
    assert.deepEqual(c.store.get(KEY).entries, {});
    await c.api.apiGetStats();
    const expired = await client({ backend: c.server, store: c.store, clock: c.control.now + TTL });
    await expired.api.apiGetStats(); assert.equal(expired.calls.length, 2);
  });
  await test('malformed save reply is uncertain, never shown as confirmed success', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    for (const reply of [{}, { success: true }, { success: true, date: '2026-09-01' }]) {
      c.control.hook = (name, data, next) => name === 'addRecord' ? reply : next();
      await assert.rejects(c.api.apiAddRecord('2026-10-23', 100, true));
      assert.equal(c.store.get(KEY).pending['2026-10-23'], true);
    }
  });
  await test('custom cumulative keys coexist; saves before/on/after start invalidate only matching ranges', async () => {
    const c = await client({ data: fixtures });
    const a = '2026-10-10', b = '2026-10-20';
    await c.api.apiGetStats(); await c.api.apiGetStats(a); await c.api.apiGetStats(b);
    const aTime = c.store.get(KEY).entries[`total:${a}`].fetchedAt;
    await c.api.apiAddRecord('2026-10-09', 10, true);
    assert.equal(c.store.get(KEY).entries[`total:${a}`].fetchedAt, aTime);
    assert.ok(c.store.get(KEY).entries[`total:${b}`]);
    assert.deepEqual(clean((await c.api.apiGetStats(a)).data), oracle(c.server.rows, '2026-10', a));
    assert.deepEqual(lastStats(c).data.scopes, ['month', 'year']);
    await c.api.apiAddRecord(a, 20, false); // start day is included
    assert.equal(c.store.get(KEY).entries[`total:${a}`], undefined);
    assert.ok(c.store.get(KEY).entries[`total:${b}`]);
    assert.deepEqual(clean((await c.api.apiGetStats(a)).data), oracle(c.server.rows, '2026-10', a));
    const count = c.calls.length;
    await c.api.apiGetStats(b); assert.equal(c.calls.length, count);
    await c.api.apiAddRecord('2026-10-21', 30, true);
    assert.equal(c.store.get(KEY).entries[`total:${a}`], undefined);
    assert.equal(c.store.get(KEY).entries[`total:${b}`], undefined);
    for (const start of [a, b]) assert.deepEqual(clean((await c.api.apiGetStats(start)).data), oracle(c.server.rows, '2026-10', start));
  });
  await test('custom ranges have independent expiry and survive restart; manual reset clears all', async () => {
    const c = await client({ data: fixtures });
    await c.api.apiGetStats('2026-10-10');
    const first = c.control.now;
    c.control.now += 10 * HOUR; await c.api.apiGetStats('2026-10-20');
    c.control.now = first + TTL;
    await c.api.apiGetStats('2026-10-10');
    const count = c.calls.length;
    await c.api.apiGetStats('2026-10-20'); assert.equal(c.calls.length, count);
    const restarted = await client({ data: fixtures, store: c.store, clock: c.control.now });
    await restarted.api.apiGetStats('2026-10-20'); assert.equal(restarted.calls.length, 1);
    restarted.api.invalidateAccountCache();
    assert.deepEqual(c.store.get(KEY).entries, {}); assert.equal(restarted.calls.length, 1);
  });
  await test('uncached in-flight custom range is fenced by an in-range save, unaffected by older save', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    const a = '2026-10-10', pause = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' ? pause.promise : next();
    const old = assert.rejects(c.api.apiGetStats(a), e => e.code === 'CACHE_INVALIDATED'); await tick();
    await c.api.apiAddRecord(a, 10, true);
    pause.resolve({ success: true, data: { total: -80 }, period: { year: 2026, month: 10 } }); await old;
    assert.equal(c.store.get(KEY).entries[`total:${a}`], undefined);
    c.control.hook = null; await c.api.apiGetStats();
    const b = '2026-10-20', older = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' ? older.promise.then(next) : next();
    const unaffected = c.api.apiGetStats(b); await tick();
    await c.api.apiAddRecord('2025-09-10', 100, false);
    older.resolve(); assert.equal((await unaffected).data.total, oracle(c.server.rows, '2026-10', b).total);
    assert.ok(c.store.get(KEY).entries[`total:${b}`]);
  });
  await test('pending uncertain writes block only custom ranges containing the day, including after restart', async () => {
    const c = await client({ data: fixtures });
    await c.api.apiGetStats('2026-10-01'); await c.api.apiGetStats('2026-10-20');
    c.control.hook = (name, data, next) => { if (name === 'addRecord') throw Error('timeout'); return next(); };
    await assert.rejects(c.api.apiAddRecord('2026-10-10', 10, true));
    assert.equal(c.store.get(KEY).entries['total:2026-10-01'], undefined);
    assert.ok(c.store.get(KEY).entries['total:2026-10-20']);
    const restarted = await client({ backend: c.server, store: c.store });
    await restarted.api.apiGetStats('2026-10-01');
    assert.equal(c.store.get(KEY).entries['total:2026-10-01'], undefined);
    await restarted.api.apiGetStats('2026-10-20');
    assert.deepEqual(lastStats(restarted).data.scopes, ['month', 'year']);
  });
  await test('switching ranges retains history/custom caches and their deadlines; revisits send no query', async () => {
    const c = await client({ data: fixtures });
    const { instance: home } = await c.page('pages/index/index.vue');
    await home.refresh();
    const historyTime = c.store.get(KEY).entries.total.fetchedAt;
    for (const start of ['2026-10-10', '2026-10-20']) {
      home.draftStartDate = start; home.applyRange();
      assert.equal(home.hasStats, false); // prior range's figure is not shown
      assert.equal(c.store.get(KEY).entries.total.fetchedAt, historyTime);
      await tick();
      assert.deepEqual(clean(home.stats), oracle(c.server.rows, '2026-10', start));
    }
    const count = c.calls.length;
    const entries = clone(c.store.get(KEY).entries);
    for (const start of ['2026-10-10', '', '2026-10-20', '']) {
      home.draftStartDate = start; home.applyRange(); await tick();
      assert.deepEqual(clean(home.stats), oracle(c.server.rows, '2026-10', start));
      assert.equal(c.calls.length, count);
    }
    assert.deepEqual(c.store.get(KEY).entries, entries);
  });
  await test('late response can cache its own valid range but cannot overwrite another displayed range', async () => {
    const c = await client({ data: fixtures });
    const { instance: home } = await c.page('pages/index/index.vue');
    const delayed = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' && !data.identityOnly && !data.startDate ? delayed.promise.then(next) : next();
    const historical = home.refresh(); await tick();
    home.statsStartDate = '2026-10-20';
    await home.refresh();
    const custom = clean(home.stats);
    assert.deepEqual(custom, oracle(c.server.rows, '2026-10', '2026-10-20'));
    delayed.resolve(); await historical;
    assert.deepEqual(clean(home.stats), custom);
    assert.ok(c.store.get(KEY).entries.total);
    assert.ok(c.store.get(KEY).entries['total:2026-10-20']);
    const count = c.calls.length;
    home.draftStartDate = ''; home.applyRange(); await tick();
    assert.deepEqual(clean(home.stats), oracle(c.server.rows));
    assert.equal(c.calls.length, count);
  });
  await test('month/year rollover and request completing across midnight use explicit period', async () => {
    const c = await client({ data: [row('2026-12-31', 30), row('2027-01-01', 40, 'r2')], clock: Date.parse('2026-12-31T15:59:59Z') });
    const pause = deferred();
    c.control.hook = (name, data, next) => data.identityOnly ? next() : pause.promise.then(next);
    const request = c.api.apiGetStats(); await tick(); c.control.now += 2000; pause.resolve();
    assert.equal((await request).data.month, 30);
    c.control.hook = null;
    assert.equal((await c.api.apiGetStats()).data.month, 40);
    assert.equal(lastStats(c).data.year, 2027);
    assert.deepEqual(lastStats(c).data.scopes, ['month', 'year']);
  });
  await test('randomized 180 save/read/reset sequences equal independent uncached sums', async () => {
    const c = await client({ data: fixtures });
    let seed = 91337;
    const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
    for (let i = 0; i < 180; i++) {
      const year = random(2) + 2025, month = random(10) + 1, day = random(22) + 1;
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (i % 3 !== 0) await c.api.apiAddRecord(date, random(100000), !!random(2));
      if (i % 11 === 0) c.api.invalidateAccountCache();
      if (i % 19 === 0) c.control.now += 4 * HOUR;
      const actual = clean((await c.api.apiGetStats()).data);
      assert.deepEqual(actual, oracle(c.server.rows));
      for (const start of ['2025-04-01', '2026-09-15', '2026-10-20']) {
        assert.deepEqual(clean((await c.api.apiGetStats(start)).data), oracle(c.server.rows, '2026-10', start));
      }
      const calendar = (await c.api.apiGetMonthList(year, month)).data;
      const expected = c.server.rows.filter(r => r._openid === 'u1' && r.date.startsWith(date.slice(0, 7))).sort((a, b) => a.date.localeCompare(b.date)).map(({ date, amount, isWin }) => ({ date, amount, isWin }));
      assert.deepEqual(clean(calendar), expected);
    }
  });
  await test('parallel home/calendar queries cannot overwrite the calendar monthly snapshot', async () => {
    const c = await client({ data: fixtures });
    const slow = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' && !data.identityOnly ? slow.promise : next();
    const stats = c.api.apiGetStats(); await tick();
    const days = (await c.api.apiGetMonthList(2026, 10)).data;
    const month = days.reduce((n, r) => n + (r.isWin ? r.amount : -r.amount), 0);
    slow.resolve({ success: true, data: { total: 1, month: 999, year: 2 }, period: { year: 2026, month: 10 } });
    assert.equal((await stats).data.month, month);
    assert.equal(c.store.get(KEY).entries['month:2026-10'].value, month);
  });
  await test('query-count comparison: 10 home + 10 calendar reads = 2 DB queries, cache reset itself = 0', async () => {
    const c = await client({ data: fixtures });
    for (let i = 0; i < 10; i++) await c.api.apiGetStats();
    for (let i = 0; i < 10; i++) await c.api.apiGetMonthList(2026, 10);
    assert.equal(c.server.calls.aggregate, 1);
    assert.equal(c.server.calls.get, 1);
    assert.equal(c.calls.length, 3); // 2 data calls plus one identity call without DB access
    const before = c.calls.length; c.api.invalidateAccountCache(); assert.equal(c.calls.length, before);
    await c.api.apiGetStats(); await c.api.apiGetMonthList(2026, 10);
    assert.equal(c.server.calls.aggregate + c.server.calls.get, 4);
  });
  await test('related statistics/month caches are committed in one atomic storage write', async () => {
    const c = await client({ data: fixtures });
    await c.api.apiGetStats();
    assert.equal(c.ui.storageWrites, 2); // owner initialization + one batch for 3 indicators
    const before = c.ui.storageWrites;
    await c.api.apiGetMonthList(2026, 10);
    assert.equal(c.ui.storageWrites, before + 1); // daily list and total committed together
    const entries = c.store.get(KEY).entries;
    assert.equal(entries['days:2026-10'].fetchedAt, entries['month:2026-10'].fetchedAt);
    assert.equal(entries['month:2026-10'].value, oracle(c.server.rows).month);
  });
  await test('calendar rejects future months through buttons, direct selection and restored targets', async () => {
    const c = await client({ data: fixtures });
    const { instance: calendar, definition } = await c.page('pages/calendar/calendar.vue');
    await calendar.refresh(); const count = c.calls.length;
    assert.equal(calendar.canGoNextMonth, false);
    calendar.changeMonth(1); calendar.selectMonth(2026, 12); calendar.selectMonth(2027, 1);
    await tick(); assert.equal(c.calls.length, count); assert.equal(calendar.month, 10);
    calendar.selectMonth(2025, 12); await tick(); assert.equal(calendar.canGoNextMonth, true);
    calendar.changeMonth(1); await tick(); assert.equal(calendar.year, 2026); assert.equal(calendar.month, 1);
    c.store.set('calendar_target_month', '2027-01-01'); calendar.year = 2028; calendar.month = 2;
    definition.onShow.call(calendar); await tick(); assert.equal(calendar.year, 2026); assert.equal(calendar.month, 10);
    assert.ok(!c.calls.some(x => x.name === 'getMonthList' && x.data.year >= 2027));
    c.control.now = Date.parse('2026-12-31T16:01:00Z');
    calendar.selectMonth(2026, 12); await tick(); assert.equal(calendar.canGoNextMonth, true);
    calendar.changeMonth(1); await tick(); assert.equal(calendar.month, 1); assert.equal(calendar.year, 2027);
    assert.equal(calendar.canGoNextMonth, false);
  });
  await test('calendar builds only complete weeks actually needed (28/35/42 cells)', async () => {
    const c = await client(); const storage = await c.load('utils/storage.js');
    for (const [year, month, expected] of [[2021, 2, 28], [2024, 2, 35], [2026, 8, 42]]) {
      const grid = storage.buildMonthGrid(year, month, {});
      assert.equal(grid.length, expected);
      const populated = grid.filter(x => !x.isEmpty);
      assert.equal(populated.length, new Date(year, month, 0).getDate());
      assert.equal(populated[0].day, 1);
      assert.equal(populated.at(-1).day, populated.length);
    }
  });
  await test('app preserves short absences and returns home only after more than 10 minutes', async () => {
    const c = await client(); const app = (await c.load('App.vue')).default;
    app.onShow(); assert.equal(c.ui.switches.length, 0); // cold launch already targets home
    c.ui.routes = [{ route: 'pages/record/record' }];
    const { instance: record } = await c.page('pages/record/record.vue'); record.amount = '123';
    app.onHide(); c.control.now += 600000; app.onShow();
    assert.equal(c.ui.switches.length, 0); assert.equal(record.amount, '123');
    app.onHide(); c.control.now += 600001; app.onShow();
    assert.equal(c.ui.switches.length, 1); assert.equal(c.ui.switches[0].url, '/pages/index/index');
    app.onShow(); assert.equal(c.ui.switches.length, 1); // same show is consumed once
    app.onHide(); c.control.now += 600001; app.onShow();
    assert.equal(c.ui.switches.length, 1); // already home, no redundant navigation
    c.ui.routes = [{ route: 'pages/calendar/calendar' }];
    for (const delay of [540000, 120000]) { app.onHide(); c.control.now += delay; app.onShow(); }
    assert.equal(c.ui.switches.length, 1); // separate short absences are not accumulated
  });
  await test('late successful save cannot override the home navigation after a long absence', async () => {
    const c = await client({ data: fixtures }); const app = (await c.load('App.vue')).default;
    const { instance: record, definition } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud(); record.amount = '50';
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'addRecord' ? wait.promise.then(next) : next();
    const saved = record.save(); await tick();
    c.ui.routes = [{ route: 'pages/record/record' }];
    definition.onHide.call(record); app.onHide(); c.control.now += 600001; app.onShow();
    // Even a racing page-onShow cannot let an old save steal the selected home page.
    definition.onShow.call(record); wait.resolve(); await saved;
    assert.equal(record.saved, true);
    assert.equal(c.store.has('calendar_target_month'), false);
    assert.equal(c.ui.switches.length, 1); assert.equal(c.ui.switches[0].url, '/pages/index/index');
    assert.equal((await c.direct('getRecord', { date: record.date })).data.amount, 50);
  });
  await test('save indicator starts only after confirmation and clears on cancellation, failure and success', async () => {
    const c = await client({ data: fixtures });
    const { instance: record } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud(); record.amount = '50';
    const confirm = deferred(), write = deferred();
    record.confirmOldDate = () => confirm.promise;
    c.control.hook = (name, data, next) => name === 'addRecord' ? write.promise.then(next) : next();
    const saved = record.save(); await tick();
    assert.equal(record.saving, true); assert.equal(record.writePending, false); assert.equal(record.canEdit, false);
    confirm.resolve(true); await tick();
    assert.equal(record.writePending, true); assert.equal(record.canEdit, false);
    await record.save(); assert.equal(c.calls.filter(item => item.name === 'addRecord').length, 1);
    write.resolve(); await saved; assert.equal(record.writePending, false); assert.equal(record.saved, true);
    const other = await client({ data: fixtures });
    const { instance: cancelled } = await other.page('pages/record/record.vue');
    cancelled.date = '2026-10-23'; await cancelled.loadFromCloud(); cancelled.amount = '40';
    cancelled.confirmOldDate = async () => false; await cancelled.save();
    assert.equal(cancelled.writePending, false); assert.equal(cancelled.saving, false);
    assert.equal(other.calls.filter(item => item.name === 'addRecord').length, 0);
    cancelled.confirmOldDate = async () => true;
    other.control.hook = (name, data, next) => { if (name === 'addRecord') throw Error('network'); return next(); };
    await cancelled.save(); assert.equal(cancelled.writePending, false); assert.equal(cancelled.saving, false);
    assert.ok(other.ui.toasts.some(item => item.title.includes('未确认保存结果')));
  });
  await test('save finishing in a short background absence does not restore an old month', async () => {
    const c = await client({ data: fixtures }); const app = (await c.load('App.vue')).default;
    const { instance: record, definition } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud(); record.amount = '50';
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'addRecord' ? wait.promise.then(next) : next();
    const saved = record.save(); await tick();
    definition.onHide.call(record); app.onHide();
    wait.resolve(); await saved;
    assert.equal(record.saved, true); assert.equal(c.store.has('calendar_target_month'), false);
    assert.equal(c.ui.switches.length, 0);
    c.control.now += 5000; app.onShow();
    const { instance: calendar, definition: calendarDefinition } = await c.page('pages/calendar/calendar.vue');
    calendarDefinition.onShow.call(calendar); await tick();
    assert.equal(calendar.year, 2026); assert.equal(calendar.month, 10);
  });
  await test('new-user development preview renders zero home without querying or changing account cache', async () => {
    const c = await client({ mode: 'development', previewNewUser: true, data: fixtures });
    const snapshot = { version: 1, owner: 'u1', entries: { total: { value: 12345, fetchedAt: c.control.now } }, pending: {}, lastNow: c.control.now };
    c.store.set(KEY, clone(snapshot)); c.store.set('stats_start_date', '2026-01-01');
    const { instance: home, definition } = await c.page('pages/index/index.vue');
    definition.onShow.call(home); await tick();
    assert.deepEqual(clean(home.stats), { total: 0, month: 0, year: 0 });
    assert.equal(home.hasStats, true); assert.equal(home.loading, false); assert.equal(home.error, false);
    assert.equal(home.statsStartDate, ''); assert.equal(home.amountClass(0), 'is-zero');
    definition.onPullDownRefresh.call(home); home.tapRedTile();
    home.draftStartDate = '2026-10-01'; home.applyRange(); await tick();
    home.goRecord(); assert.ok(c.ui.toasts.some(x => x.title.includes('关闭预览')));
    assert.equal(c.calls.length, 0); assert.deepEqual(c.store.get(KEY), snapshot);
    assert.equal(c.store.get('stats_start_date'), '2026-01-01');
    assert.match(fs.readFileSync(path.join(root, 'utils/dev-preview.js'), 'utf8'), /PREVIEW_NEW_USER = false/);
    const normalDev = await client({ mode: 'development', data: fixtures });
    const { instance: devHome } = await normalDev.page('pages/index/index.vue');
    await devHome.refresh(); assert.deepEqual(clean(devHome.stats), oracle(normalDev.server.rows));
    const production = await client({ previewNewUser: true, data: fixtures });
    const { instance: real } = await production.page('pages/index/index.vue');
    await real.refresh(); assert.deepEqual(clean(real.stats), oracle(production.server.rows));
    assert.ok(production.calls.length > 0);
  });
  await test('record keypad ignores loading/errors, handles rapid digits, zero, limit and deletion', async () => {
    const c = await client({ data: fixtures });
    const { instance: record } = await c.page('pages/record/record.vue');
    record.pressKey('8'); record.selectResult(false);
    assert.equal(record.amount, ''); assert.equal(record.isWin, true);
    record.date = '2026-10-23'; await record.loadFromCloud();
    record.pressKey('清空'); record.pressKey('0'); record.pressKey('0'); record.pressKey('1');
    assert.equal(record.amount, '1');
    for (const digit of '23456') record.pressKey(digit);
    assert.equal(record.amount, '12345'); assert.ok(c.ui.toasts.some(x => x.title.includes('5位')));
    record.pressKey('删除'); assert.equal(record.amount, '1234');
    record.selectResult(true); assert.equal(record.signedPrefix, '+');
    record.pressKey('清空'); record.pressKey('删除'); assert.equal(record.amount, '0');
    record.pressKey('0'); assert.equal(record.amount, '0'); assert.equal(record.signedPrefix, '');
    record.loadError = true; record.pressKey('9'); assert.equal(record.amount, '0');
  });
  await test('record date switches reject future days and ignore responses from previously selected dates', async () => {
    const c = await client({ data: fixtures }); await c.api.apiGetStats();
    const { instance: record } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud();
    const count = c.calls.length;
    record.onDateChange({ detail: { value: '2026-10-24' } });
    assert.equal(record.date, '2026-10-23'); assert.equal(c.calls.length, count);
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'getRecord' && data.date === '2026-10-01' ? wait.promise.then(next) : next();
    const loads = []; const load = record.loadFromCloud;
    record.loadFromCloud = () => { const pending = load(); loads.push(pending); return pending; };
    record.onDateChange({ detail: { value: '2026-10-01' } }); await tick();
    record.onDateChange({ detail: { value: '2026-10-23' } });
    await loads[1]; assert.equal(record.amount, '80'); assert.equal(record.loading, false);
    record.pressKey('清空'); record.pressKey('7');
    wait.resolve(); await loads[0];
    assert.equal(record.date, '2026-10-23'); assert.equal(record.amount, '7'); assert.equal(record.isWin, false);
    assert.equal(c.calls.filter(x => x.name === 'getMonthList').length, 0);
    record.resetDatePicker(); assert.equal(record.datePicker.columns[0].at(-1), '2026年');
    assert.equal(record.datePicker.columns[1].at(-1), '10月'); assert.equal(record.datePicker.columns[2].at(-1), '23日');
  });
  await test('record confirmation cancellation makes no write; duplicate save sends one write and zero remains valid', async () => {
    const c = await client({ data: fixtures });
    const { instance: record } = await c.page('pages/record/record.vue');
    record.date = '2026-10-01'; await record.loadFromCloud(); record.amount = '0';
    c.ui.confirm = false; await record.save();
    assert.equal(c.ui.modals.length, 1); assert.equal(record.saving, false); assert.equal(record.amount, '0');
    assert.equal(c.calls.filter(x => x.name === 'addRecord').length, 0);
    assert.equal(c.ui.modals[0].content, '您选择的日期是3天前的，确认保存吗？');
    c.ui.confirm = true; const wait = deferred();
    c.control.hook = (name, data, next) => name === 'addRecord' ? wait.promise.then(next) : next();
    const saved = record.save(); await tick();
    await record.save(); record.pressKey('9'); record.selectResult(false);
    assert.equal(record.amount, '0'); assert.equal(record.isWin, true);
    assert.equal(c.calls.filter(x => x.name === 'addRecord').length, 1);
    wait.resolve(); await saved;
    assert.equal(record.saved, true); assert.equal((await c.direct('getRecord', { date: record.date })).data.amount, 0);
    await record.save(); assert.equal(c.calls.filter(x => x.name === 'addRecord').length, 1);
  });
  await test('record failed query stays disabled until retry succeeds; short page resume preserves input', async () => {
    const c = await client({ data: fixtures }); const { instance: record, definition } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23';
    c.control.hook = () => { throw Error('offline'); };
    await record.loadFromCloud(); assert.equal(record.loadError, true); assert.equal(record.canEdit, false);
    record.pressKey('1'); await record.save(); assert.equal(record.amount, '');
    c.control.hook = null; await record.loadFromCloud();
    assert.equal(record.loadError, false); assert.equal(record.canEdit, true); assert.equal(record.amount, '80');
    record.pressKey('清空'); record.pressKey('3');
    const count = c.calls.length; definition.onHide.call(record); definition.onShow.call(record);
    assert.equal(record.amount, '3'); assert.equal(c.calls.length, count);
  });
  await test('2025 minimum is enforced by calendar, date picker, editor and cumulative range', async () => {
    const c = await client({ data: fixtures });
    const { instance: calendar, definition } = await c.page('pages/calendar/calendar.vue');
    calendar.selectMonth(2025, 1); await calendar.refresh();
    assert.equal(calendar.canGoPreviousMonth, false);
    const count = c.calls.length;
    calendar.changeMonth(-1); calendar.selectMonth(2024, 12);
    calendar.onCellTap({ date: '2024-12-31', isEmpty: false });
    assert.equal(calendar.year, 2025); assert.equal(calendar.month, 1); assert.equal(c.calls.length, count);
    c.store.set('calendar_target_month', '2024-12-01'); calendar.year = 2024; calendar.month = 12;
    definition.onShow.call(calendar); await tick();
    assert.equal(calendar.year, 2026); assert.equal(calendar.month, 10);
    const { instance: record } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud();
    assert.equal(record.datePicker.columns[0][0], '2025年');
    const before = c.calls.length;
    record.onDateChange({ detail: { value: '2024-12-31' } });
    assert.equal(record.date, '2026-10-23'); assert.equal(c.calls.length, before);
    record.date = '2024-12-31'; record.amount = '1'; await record.save();
    assert.equal(c.calls.length, before); assert.equal(record.saved, false);
    const { instance: home } = await c.page('pages/index/index.vue');
    home.draftStartDate = '2024-12-31'; home.rangeSettingsOpen = true; home.applyRange();
    assert.equal(home.statsStartDate, ''); assert.equal(home.rangeSettingsOpen, true); assert.equal(c.calls.length, before);
    const old = await c.direct('addRecord', { date: '2024-12-31', amount: 1, isWin: true });
    assert.equal(old.success, false);
    const min = await c.direct('addRecord', { date: '2025-01-01', amount: 0, isWin: true });
    assert.equal(min.success, true);
  });
  await test('calendar shows lunar month on day one, including leap months and winter/twelfth month', async () => {
    const c = await client(); const { instance: calendar } = await c.page('pages/calendar/calendar.vue');
    for (const [input, expected] of [['九月初一','九月'],['腊月初一','腊月'],['正月初一','正月'],['闰六月初一','闰六月'],['闰冬月初一','闰冬月'],['九月十五','十五'],['腊月三十','三十'],['','']]) {
      assert.equal(calendar.shortLunar(input), expected);
    }
    const storage = await c.load('utils/storage.js');
    const october = storage.buildMonthGrid(2026, 10, {});
    assert.equal(calendar.shortLunar(october.find(x => x.date === '2026-10-10').lunar), '九月');
    assert.equal(october.find(x => x.date === '2026-10-24').lunar, '九月十五');
  });
  await test('all 360 calendar months from 2025 through 2054 contain exactly the correct civil dates and weekdays', async () => {
    const c = await client(); const storage = await c.load('utils/storage.js'); let count = 0;
    for (let year = 2025; year <= 2054; year++) for (let month = 1; month <= 12; month++) {
      const grid = storage.buildMonthGrid(year, month, {});
      const first = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      assert.equal(grid.findIndex(cell => !cell.isEmpty), first);
      assert.equal(grid.length % 7, 0);
      const dates = grid.filter(cell => !cell.isEmpty);
      assert.equal(dates.length, days);
      for (let i = 0; i < days; i++) {
        assert.equal(dates[i].date, `${year}-${String(month).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`);
        assert.ok(dates[i].lunar && !dates[i].lunar.includes('undefined'));
        count++;
      }
    }
    assert.equal(count, 10957); assert.equal(c.calls.length, 0);
  });
  await test('range labels are allowlisted atomic preferences; tag-only updates and cancellations do not query or invalidate amounts', async () => {
    const c = await client({ data: fixtures }); const prefs = await c.load('utils/stats-range.js');
    c.store.set('stats_start_date', '2026-10-01');
    assert.deepEqual(clean(prefs.readStatsRange('2026-10-23')), { startDate: '2026-10-01', tagId: 'none' });
    const { instance: home } = await c.page('pages/index/index.vue');
    home.statsStartDate = '2026-10-01';
    await home.refresh(); const count = c.calls.length, snapshot = clone(c.store.get(KEY));
    home.openRangeSettings(); home.draftTagId = 'spring-festival';
    assert.equal(home.draftTagId, 'spring-festival'); assert.equal(home.rangeBadgeText, '2026年10月1日起');
    home.applyRange();
    assert.equal(home.rangeBadgeText, '春节团圆局'); assert.equal(home.hasStats, true);
    assert.equal(c.calls.length, count); assert.deepEqual(c.store.get(KEY), snapshot);
    assert.deepEqual(clean(prefs.readStatsRange('2026-10-23')), { startDate: '2026-10-01', tagId: 'spring-festival' });
    home.openRangeSettings(); home.draftTagId = 'friends'; home.draftStartDate = '2026-10-22';
    home.rangeSettingsOpen = false; home.openRangeSettings();
    assert.equal(home.draftTagId, 'spring-festival'); assert.equal(home.draftStartDate, '2026-10-01');
    home.draftStartDate = '2026-10-22'; home.applyRange(); await tick();
    assert.equal(home.statsStartDate, '2026-10-22'); assert.equal(home.statsTagId, 'spring-festival');
    assert.equal(lastStats(c).data.startDate, '2026-10-22');
    const afterDate = c.calls.length, cacheAfterDate = clone(c.store.get(KEY));
    home.openRangeSettings(); home.draftTagId = 'none'; home.applyRange();
    assert.equal(home.rangeBadgeText, '2026年10月22日起');
    assert.equal(c.calls.length, afterDate); assert.deepEqual(c.store.get(KEY), cacheAfterDate);
    c.control.failSet = true; home.openRangeSettings(); home.draftTagId = 'friends'; home.applyRange();
    assert.equal(home.statsTagId, 'none'); assert.equal(home.rangeSettingsOpen, true);
    assert.equal(prefs.readStatsRange('2026-10-23').tagId, 'none'); assert.equal(c.calls.length, afterDate);
    c.control.failSet = false;
    assert.throws(() => prefs.saveStatsRange('', 'unknown', '2026-10-23'));
    c.store.set('stats_range_settings_v1', { startDate: '2026-10-22', tagId: 'unknown' });
    assert.equal(prefs.readStatsRange('2026-10-23').tagId, 'none');
    assert.equal(prefs.isValidRangeDate('2026-02-30', '2026-10-23'), false);
    assert.equal(prefs.isValidRangeDate('2024-12-31', '2026-10-23'), false);
    home.statsStartDate = ''; home.statsTagId = 'none'; assert.equal(home.rangeBadgeText, '');
    assert.equal(prefs.STATS_RANGE_TAGS.length, 8);
    home.statsStartDate = '2026-10-22'; home.statsTagId = 'friends'; home.openRangeSettings();
    home.selectAllHistory(); assert.equal(home.draftTagId, 'none');
    home.selectRangeTag('friends'); assert.equal(home.draftTagId, 'none');
    home.applyRange(); await tick();
    assert.equal(home.statsStartDate, ''); assert.equal(home.statsTagId, 'none'); assert.equal(home.rangeBadgeText, '');
    c.store.set('stats_range_settings_v1', { startDate: '', tagId: 'friends' });
    assert.equal(prefs.readStatsRange('2026-10-23').tagId, 'none');
    prefs.saveStatsRange('', 'friends', '2026-10-23');
    assert.equal(c.store.get('stats_range_settings_v1').tagId, 'none');
  });
  await test('blessing taps do not interrupt pending statistics or dismiss query failures', async () => {
    const c = await client({ data: fixtures });
    const { instance: home } = await c.page('pages/index/index.vue');
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'getStats' && !data.identityOnly ? wait.promise.then(next) : next();
    const pending = home.refresh(); for (let i = 0; i < 10; i++) await tick();
    const request = home.statsRequestId, count = c.calls.length, stopped = c.ui.stopped;
    home.tapRedTile(); home.tapRedTile();
    assert.equal(home.statsRequestId, request); assert.equal(home.loading, true);
    assert.equal(c.calls.length, count); assert.equal(c.ui.stopped, stopped);
    wait.resolve(); await pending;
    assert.equal(home.hasStats, true); assert.deepEqual(clean(home.stats), oracle(c.server.rows));
    c.api.invalidateAccountCache();
    c.control.hook = (name, data, next) => { if (name === 'getStats' && !data.identityOnly) throw Error('offline'); return next(); };
    await home.refresh(); assert.equal(home.error, true);
    home.hideBlessing(); home.tapRedTile(); assert.equal(home.error, true);
  });
  await test('blessing preserves month caches while pull-to-refresh clears them and reads fresh totals', async () => {
    const c = await client({ data: fixtures });
    const { instance: home, definition } = await c.page('pages/index/index.vue');
    await home.refresh(); await c.api.apiGetMonthList(2026, 9);
    const cached = clone(c.store.get(KEY)), count = c.calls.length;
    home.tapRedTile(); assert.deepEqual(c.store.get(KEY), cached);
    await c.api.apiGetMonthList(2026, 9); assert.equal(c.calls.length, count);
    const oldTotal = home.stats.total;
    c.server.rows.find(item => item._openid === 'u1' && item.date === '2026-10-01').amount += 100;
    definition.onPullDownRefresh.call(home);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(home.stats.total, oldTotal + 100); assert.equal(home.loading, false);
    assert.equal(c.store.get(KEY).entries['days:2026-09'], undefined);
    assert.equal(c.store.get(KEY).entries['month:2026-09'], undefined);
  });
  await test('page wiring: red taps only show blessings and preserve cached balances; stable record layout', async () => {
    const c = await client({ data: fixtures });
    const { instance: home } = await c.page('pages/index/index.vue');
    await home.refresh();
    const count = c.calls.length, cached = clone(c.store.get(KEY));
    home.tapRedTile(); home.tapRedTile();
    assert.equal(c.calls.length, count);
    assert.equal(home.blessingVisible, true); assert.equal(home.loading, false);
    assert.deepEqual(c.store.get(KEY), cached);
    const { instance: calendar } = await c.page('pages/calendar/calendar.vue');
    await calendar.refresh(); assert.equal(calendar.hasData, true);
    const { instance: record } = await c.page('pages/record/record.vue');
    record.date = '2026-10-23'; await record.loadFromCloud();
    assert.equal(record.amount, '80'); assert.equal(record.isWin, false);
    c.control.failSet = true;
    record.amount = '50'; await record.save();
    assert.equal(record.saved, true);
    assert.ok(c.ui.toasts.some(x => x.title === '记好了'));
    assert.equal(c.ui.switches.length, 1);
    const source = fs.readFileSync(path.join(root, 'pages/record/record.vue'), 'utf8');
    assert.match(source, /min-height: calc\(1\.18em \+ 34rpx\)/); assert.match(source, /amount-status/);
  });
  await test('overview history crosses years, clamps at January 2026/current month and uses only required full weeks', async () => {
    const c = await client();
    const { overviewMonths, overviewGrid } = await c.load('utils/calendar-overview.js');
    const keys = date => clean(overviewMonths(date).map(item => item.key));
    assert.deepEqual(keys('2026-01-01'), ['2026-01']);
    assert.deepEqual(keys('2026-03-31'), ['2026-03', '2026-02', '2026-01']);
    assert.deepEqual(keys('2027-02-28').slice(0, 3), ['2027-02', '2027-01', '2026-12']);
    assert.equal(keys('2026-10-23').length, 10);
    assert.equal(keys('2026-10-23').at(-1), '2026-01');
    assert.deepEqual(keys('2025-12-31'), []);
    for (let year = 2025; year <= 2054; year++) for (let month = 1; month <= 12; month++) {
      const grid = overviewGrid(year, month), dates = grid.filter(cell => !cell.isEmpty);
      const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
      assert.equal(grid.length, Math.ceil((offset + new Date(Date.UTC(year, month, 0)).getUTCDate()) / 7) * 7);
      assert.equal(dates.length, new Date(Date.UTC(year, month, 0)).getUTCDate());
      assert.equal(grid.findIndex(cell => !cell.isEmpty), (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7);
      assert.equal(dates[0].day, 1); assert.equal(dates.at(-1).day, dates.length);
      assert.ok(dates.every(cell => !('lunar' in cell)));
    }
  });
  await test('overview measures visible rows before the first query, including large cards and safe fallback', async () => {
    const c = await client();
    const { overviewPageSize } = await c.load('utils/calendar-overview.js');
    assert.equal(overviewPageSize(650, 70, 290, 10), 4);
    assert.equal(overviewPageSize(700, 70, [290, 332, 290], 10), 4);
    assert.equal(overviewPageSize(713, 70, [290, 332, 290], 10), 6);
    assert.equal(overviewPageSize(650, 70, [], 10), 4);
    assert.equal(overviewPageSize(970, 70, 290, 10), 6);
    assert.equal(overviewPageSize(1000, 70, 290, 10), 8);
    assert.equal(overviewPageSize(370, 70, 290, 10), 2);
    assert.equal(overviewPageSize(371, 70, 290, 10), 4);
    assert.equal(overviewPageSize(650, 70, 600, 10), 2);
    assert.equal(overviewPageSize(650, 70, 0, 10), 4);
    assert.equal(overviewPageSize(undefined, 70, 290, 10), 4);
    const { instance: page, definition } = await c.page('pages/calendar-overview/calendar-overview.vue');
    definition.onShow.call(page); await tick(); assert.equal(c.calls.length, 0);
    await definition.onReachBottom.call(page); assert.equal(c.calls.length, 0);
    await page.prepareLayout();
    assert.equal(page.layoutReady, true); assert.equal(page.pageSize, 4);
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 4);
    const large = await client({ cardHeight: 600 });
    const largePage = (await large.page('pages/calendar-overview/calendar-overview.vue')).instance;
    await largePage.prepareLayout(); assert.equal(largePage.pageSize, 2);
    assert.equal(large.calls.filter(call => call.name === 'getMonthList').length, 2);
  });
  await test('overview loads only visible months, pages on user scroll, reuses cache and keeps exact amounts', async () => {
    const c = await client({ data: [...fixtures, row('2026-08-03', 0, 'zero')] });
    const { instance: page, definition } = await c.page('pages/calendar-overview/calendar-overview.vue');
    assert.equal(page.cards.length, 4);
    const gridSizes = clean(page.cards.map(card => card.grid.length));
    assert.deepEqual(gridSizes, [35, 35, 42, 42]);
    await page.prepareLayout();
    assert.deepEqual(clean(page.cards.map(card => card.grid.length)), gridSizes);
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 4);
    assert.equal(page.cards[0].total, 9720); assert.equal(page.cards[1].total, -120);
    assert.equal(page.cards[2].grid.find(cell => cell.date === '2026-08-03').record.signed, 0);
    assert.equal(page.resultText(0), '平'); assert.equal(page.cards[3].total, 0);
    assert.ok(page.cards[3].grid.every(cell => !cell.record));
    await definition.onReachBottom.call(page); assert.equal(page.cards.length, 4);
    await page.refresh(); assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 4);
    definition.onPageScroll.call(page, { scrollTop: 20 });
    const loading = definition.onReachBottom.call(page);
    await Promise.all([definition.onReachBottom.call(page), page.loadMore(), page.loadMore()]); await loading;
    assert.equal(page.cards.length, 8);
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 8);
    await definition.onReachBottom.call(page); assert.equal(page.cards.length, 8);
    definition.onPageScroll.call(page, { scrollTop: 100 });
    await definition.onReachBottom.call(page); assert.equal(page.cards.length, 10);
    assert.equal(page.cards.at(-1).key, '2026-01');
    while (page.shownCount < page.months.length) await page.loadMore();
    assert.equal(page.cards.length, 10); assert.equal(page.cards.at(-1).key, '2026-01');
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 10);
    await page.loadMore(); assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 10);
    await c.api.apiAddRecord('2026-09-15', 99999, true); await page.refresh();
    assert.equal(page.cards[1].total, 99999); assert.equal(page.cards[1].money.text, '+99999');
    assert.match(page.monthLabel(page.cards[1]), /净输赢\+99999元/);
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 11);
  });
  await test('mini-calendar totals show exact signed integer yuan for wins, losses, zero and six-digit totals', async () => {
    const c = await client({ data: [row('2026-10-01', 12300, 'win'), row('2026-09-01', -12300, 'loss'), row('2026-08-01', 0, 'zero'), row('2026-07-01', 99999, 'a'), row('2026-07-02', 99999, 'b')] });
    const { instance: page } = await c.page('pages/calendar-overview/calendar-overview.vue');
    await page.prepareLayout();
    assert.deepEqual(clean(page.cards.map(card => card.money.text)), ['+12300', '-12300', '0', '+199998']);
    assert.ok(page.cards.every(card => !page.monthLabel(card).includes('万')));
  });
  await test('overview remembers one user bottom event during the first batch, without eager prefetch', async () => {
    const c = await client();
    const { instance: page, definition } = await c.page('pages/calendar-overview/calendar-overview.vue');
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'getMonthList' ? wait.promise.then(next) : next();
    const pending = page.prepareLayout(); await tick();
    await definition.onReachBottom.call(page); assert.equal(page.pendingMore, false);
    definition.onPageScroll.call(page, { scrollTop: 20 });
    await definition.onReachBottom.call(page); await definition.onReachBottom.call(page);
    assert.equal(page.cards.length, 4); assert.equal(page.pendingMore, true);
    wait.resolve(); await pending;
    assert.equal(page.cards.length, 8); assert.equal(page.pendingMore, false);
    assert.equal(c.calls.filter(call => call.name === 'getMonthList').length, 8);
    assert.ok(page.cards.every(card => card.status === 'ready'));
  });
  await test('upward drag loads older months when a first screen cannot scroll, stopping at January 2026', async () => {
    const c = await client({ viewport: { windowWidth: 375, windowHeight: 670 } });
    const { instance: page } = await c.page('pages/calendar-overview/calendar-overview.vue');
    await page.prepareLayout(); assert.equal(page.cards.length, 4);
    page.beginScroll({ touches: [{ clientY: 400 }] }); page.allowPagination();
    page.finishScroll({ changedTouches: [{ clientY: 330 }] });
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.cards.length, 8);
    // A drag far from the current list end must not fetch another batch.
    page.beginScroll({ touches: [{ clientY: 400 }] }); page.allowPagination();
    page.finishScroll({ changedTouches: [{ clientY: 330 }] }); await tick();
    assert.equal(page.cards.length, 8);
    await page.loadMore(); assert.equal(page.cards.length, 10);
    assert.equal(page.cards.at(-1).key, '2026-01');
    const count = c.calls.length;
    page.beginScroll({ touches: [{ clientY: 400 }] }); page.allowPagination();
    page.finishScroll({ changedTouches: [{ clientY: 330 }] }); await page.loadMore();
    assert.equal(c.calls.length, count);
  });
  await test('overview failures stay unknown, retry only the failed month, and loading cards cannot navigate', async () => {
    const c = await client({ data: fixtures });
    const { instance: page } = await c.page('pages/calendar-overview/calendar-overview.vue');
    let fail = true;
    c.control.hook = (name, data, next) => { if (name === 'getMonthList' && data.month === 9 && fail) throw Error('offline'); return next(); };
    page.onMonthTap('2026-10'); assert.equal(c.ui.backs.length, 0);
    await page.prepareLayout();
    assert.equal(page.cards[1].status, 'error'); assert.equal(page.cards[1].total, null); assert.equal(page.cards[1].money, null);
    assert.equal(page.cards[0].status, 'ready');
    const count = c.calls.length; fail = false; await page.onMonthTap('2026-09');
    assert.equal(c.calls.length, count + 1); assert.equal(page.cards[1].total, -120);
    assert.equal(c.ui.backs.length, 0);
  });
  await test('overview refreshes and hidden pages reject stale requests', async () => {
    const c = await client({ data: fixtures });
    const { instance: page, definition } = await c.page('pages/calendar-overview/calendar-overview.vue');
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'getMonthList' && data.month === 7 ? wait.promise.then(next) : next();
    const old = page.prepareLayout();
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.loadingBatch, true);
    page.pageSize = 2; await page.refresh(true);
    assert.equal(page.cards.length, 2); assert.equal(page.loadingBatch, false);
    assert.ok(page.cards.every(card => card.status === 'ready'));
    wait.resolve(); await old;
    assert.equal(page.cards.length, 2); assert.equal(page.loadingBatch, false);
    c.api.invalidateAccountCache();
    const hiddenWait = deferred();
    c.control.hook = (name, data, next) => name === 'getMonthList' ? hiddenWait.promise.then(next) : next();
    const hidden = page.refresh(); await tick(); definition.onHide.call(page);
    hiddenWait.resolve(); await hidden;
    assert.ok(page.cards.every(card => card.status === 'loading'));
    assert.equal(page.loadingBatch, false);
    const hiddenCount = c.calls.length; await page.loadMore(); assert.equal(c.calls.length, hiddenCount);
    c.control.hook = null; definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.ok(page.cards.every(card => card.status === 'ready'));
    const absent = await client();
    const pendingPage = await absent.page('pages/calendar-overview/calendar-overview.vue');
    const sizeWait = deferred(); pendingPage.instance.measurePageSize = () => sizeWait.promise;
    const measuring = pendingPage.instance.prepareLayout();
    pendingPage.definition.onUnload.call(pendingPage.instance); sizeWait.resolve(4); await measuring;
    assert.equal(absent.calls.length, 0);
  });
  await test('calendar ordinary returns reset to this month while explicit month selections are consumed once', async () => {
    const c = await client({ data: fixtures });
    const { instance: page, definition } = await c.page('pages/calendar/calendar.vue');
    page.selectMonth(2026, 2); await tick();
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.year, 2026); assert.equal(page.month, 10);
    assert.equal(page.hasData, true); assert.equal(page.monthTotal, 9720);
    c.store.set('calendar_target_month', '2026-09');
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.month, 9); assert.equal(c.store.has('calendar_target_month'), false);
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.month, 10);
    c.control.now = Date.parse('2027-01-01T03:00:00Z');
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.year, 2027); assert.equal(page.month, 1);
  });
  await test('calendar resumes from floating/background at this month and ignores an older delayed query', async () => {
    const c = await client({ data: fixtures });
    const app = (await c.load('App.vue')).default;
    const { instance: page, definition } = await c.page('pages/calendar/calendar.vue');
    c.ui.routes = [{ route: 'pages/calendar/calendar' }];
    const wait = deferred();
    c.control.hook = (name, data, next) => name === 'getMonthList' && data.month === 4 ? wait.promise.then(next) : next();
    page.selectMonth(2026, 4); await tick();
    c.store.set('calendar_target_month', '2026-04');
    app.onHide(); c.control.now += 5000; app.onShow();
    assert.equal(c.store.has('calendar_target_month'), false);
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.year, 2026); assert.equal(page.month, 10);
    assert.equal(page.monthTotal, 9720); assert.equal(c.ui.switches.length, 0);
    wait.resolve(); for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.month, 10); assert.equal(page.monthTotal, 9720);
    c.control.hook = null;
    c.control.now = new Date(2026, 9, 31, 23, 59).getTime();
    app.onHide(); c.control.now += 120000; app.onShow();
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.year, 2026); assert.equal(page.month, 11);
  });
  await test('cold start clears persisted month intents but still permits a fresh explicit selection', async () => {
    const c = await client({ data: fixtures });
    c.store.set('calendar_target_month', '2026-04');
    const app = (await c.load('App.vue')).default;
    app.onLaunch();
    const { instance: page, definition } = await c.page('pages/calendar/calendar.vue');
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.month, 10); assert.equal(c.store.has('calendar_target_month'), false);
    c.store.set('calendar_target_month', '2026-09');
    definition.onShow.call(page);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(page.month, 9);
  });
  await test('overview returns to the selected single month, retaining arrows and handling navigation/storage failures', async () => {
    const c = await client({ data: fixtures });
    const { instance: page } = await c.page('pages/calendar-overview/calendar-overview.vue');
    const { instance: calendar, definition } = await c.page('pages/calendar/calendar.vue');
    calendar.openOverview(); assert.equal(c.ui.navigations[0].url, '/pages/calendar-overview/calendar-overview');
    await page.refresh(); page.onMonthTap('2026-09');
    assert.equal(c.store.get('calendar_target_month'), '2026-09'); assert.equal(c.ui.backs.length, 1);
    const count = c.calls.length; definition.onShow.call(calendar);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(calendar.year, 2026); assert.equal(calendar.month, 9); assert.equal(calendar.hasData, true);
    assert.equal(calendar.canGoNextMonth, true); assert.equal(c.calls.length, count);
    c.control.failSet = true; page.onMonthTap('2026-08'); assert.equal(c.ui.backs.length, 1);
    assert.ok(c.ui.toasts.some(item => /未能切换月份/.test(item.title)));
    c.control.failSet = false; c.ui.failBack = true; page.onMonthTap('2026-08');
    assert.equal(c.ui.switches.at(-1).url, '/pages/calendar/calendar');
  });
  console.log(`\n${passed} groups passed. All cloud calls use in-memory SDK doubles; no production data accessed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });

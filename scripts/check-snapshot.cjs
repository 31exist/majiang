// Run: node scripts/check-snapshot.cjs (relaunches with Node's VM-module flag if needed).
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
const SNAPSHOT_KEY = 'record_snapshot_v1:majiang-d9g4cxkof324a238d';
const clone = value => structuredClone(value);
const clean = value => JSON.parse(JSON.stringify(value));
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function client({ backend, data = [], store = new Map(), clock = Date.parse('2026-10-23T03:00:00Z') } = {}) {
  const control = { now: clock, hook: null, failSet: false, failRemove: false };
  const server = backend || runtime(data, { clock: () => control.now });
  const calls = [], functions = new Map(), modules = new Map();
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [control.now])); } static now() { return control.now; } }
  async function direct(name, payload) {
    if (!functions.has(name)) functions.set(name, server.load(name));
    return clean(await functions.get(name)(payload));
  }
  const uni = {
    getStorageSync(key) { return store.has(key) ? clone(store.get(key)) : ''; },
    setStorageSync(key, value) { if (control.failSet) throw new Error('disk write failed'); store.set(key, clone(value)); },
    removeStorageSync(key) { if (control.failRemove) throw new Error('disk remove failed'); store.delete(key); },
    $emit() {}
  };
  const context = vm.createContext({ Date: Clock, uni, console: { warn() {} },
    wx: { cloud: { callFunction({ name, data: payload, success, fail }) {
      calls.push(clone(payload));
      const load = () => direct(name, payload);
      Promise.resolve().then(() => control.hook ? control.hook(payload, load) : load()).then(result => success({ result }), fail);
    } } }
  });
  async function moduleFor(file) {
    if (modules.has(file)) return modules.get(file);
    let source = fs.readFileSync(file, 'utf8');
    source = source.replace(/\s*\/\/ #ifndef MP-WEIXIN[\s\S]*?\/\/ #endif/g, '');
    const module = new vm.SourceTextModule(source, { context, identifier: file });
    modules.set(file, module);
    await module.link((specifier, parent) => moduleFor(path.resolve(path.dirname(parent.identifier), specifier)));
    return module;
  }
  async function load(file) {
    const module = await moduleFor(path.join(root, file));
    await module.evaluate();
    return module.namespace;
  }
  return { calls, control, load, server, store };
}

function totals(rows, start = '') {
  const mine = rows.filter(item => item._openid === 'u1' && item.date >= '2026-01-01');
  const sum = list => list.reduce((value, item) => value + (item.isWin ? item.amount : -item.amount), 0);
  return {
    total: sum(mine.filter(item => !start || item.date >= start)),
    month: sum(mine.filter(item => item.date.startsWith('2026-10'))),
    year: sum(mine.filter(item => item.date.startsWith('2026')))
  };
}

(async () => {
  const fixtures = [row('2025-09-10', 500, 'a'), row('2026-09-15', -120, 'b'), row('2026-10-01', 9800, 'c'), row('2026-10-19', 20, 'd'), row('2026-10-20', 30, 'e'), row('2026-10-23', -80, 'f'), row('2026-10-23', 999, 'other', 'u2')];
  const first = await client({ data: fixtures });
  const storage = await first.load('utils/storage.js');
  assert.deepEqual(clean(await storage.getSnapshotStats()), totals(first.server.rows));
  assert.deepEqual(clean(await storage.getSnapshotStats('2026-10-20')), totals(first.server.rows, '2026-10-20'));
  assert.equal((await storage.getSnapshotStats('2026-10-20')).total, -50); // Includes the selected start day.
  assert.equal((await storage.getSnapshotStats('2026-01-01')).total, 9650); // Excludes only the 2025 record.
  assert.equal(first.calls.filter(call => call.action === 'getRecordSnapshot').length, 1);
  assert.equal(first.store.get(SNAPSHOT_KEY).recordSnapshotVersion, 1);
  (await first.load('utils/record-snapshot.js')).verifyRecordSnapshotVersion();
  await tick();
  assert.equal(first.calls.filter(call => call.action === 'checkRecordSnapshotVersion').length, 0);

  const reopened = await client({ backend: first.server, store: first.store });
  const reopenedStorage = await reopened.load('utils/storage.js');
  assert.deepEqual(clean(await reopenedStorage.getSnapshotStats()), totals(first.server.rows));
  assert.equal(reopened.calls.filter(call => call.action === 'getRecordSnapshot').length, 0);

  const staleStore = new Map([...first.store].map(([key, value]) => [key, clone(value)]));
  const staleDevice = await client({ backend: first.server, store: staleStore });
  const otherDevice = await client({ backend: first.server, store: new Map() });
  await (await otherDevice.load('utils/storage.js')).addRecord('2026-10-23', 4321, true);
  await (await staleDevice.load('utils/storage.js')).addRecord('2026-10-22', 77, false);
  assert.equal(staleStore.get(SNAPSHOT_KEY).recordSnapshotVersion, 3);
  assert.equal(staleStore.get(SNAPSHOT_KEY).records.find(record => record.date === '2026-10-23').amount, 4321);
  assert.equal(staleStore.get(SNAPSHOT_KEY).records.find(record => record.date === '2026-10-22').amount, 77);

  reopened.control.now += 61000;
  (await reopened.load('utils/record-snapshot.js')).verifyRecordSnapshotVersion();
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(reopened.store.get(SNAPSHOT_KEY).recordSnapshotVersion, 3);
  assert.equal(reopened.store.get(SNAPSHOT_KEY).records.find(record => record.date === '2026-10-23').amount, 4321);
  assert.equal(reopened.store.get(SNAPSHOT_KEY).records.find(record => record.date === '2026-10-22').amount, 77);

  const snapshot = await reopened.load('utils/record-snapshot.js');
  snapshot.invalidateRecordSnapshot();
  assert.equal(reopened.store.has(SNAPSHOT_KEY), false);
  await reopenedStorage.getSnapshotStats();
  assert.equal(reopened.calls.filter(call => call.action === 'getRecordSnapshot').length, 2);

  const memoryOnly = await client({ data: fixtures });
  memoryOnly.control.failSet = true;
  const memoryStorage = await memoryOnly.load('utils/storage.js');
  assert.deepEqual(clean(await memoryStorage.getSnapshotStats()), totals(memoryOnly.server.rows));
  assert.deepEqual(clean(await memoryStorage.getSnapshotStats()), totals(memoryOnly.server.rows));
  assert.equal(memoryOnly.calls.filter(call => call.action === 'getRecordSnapshot').length, 1);

  console.log('PASS: one persisted full snapshot powers totals and calendars, saves update it, cross-device version checks refresh it, and invalidation refetches it.');
})().catch(error => { console.error(error); process.exit(1); });

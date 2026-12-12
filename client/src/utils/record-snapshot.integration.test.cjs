const assert = require('node:assert/strict');
const vm = require('node:vm');
if (!vm.SourceTextModule) {
  const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
const { createFixture } = require('./api.test-fixture.cjs');
const clone = value => JSON.parse(JSON.stringify(value));
const count = (fixture, action) => fixture.calls.filter(call => call.path.split('?')[0].endsWith('/' + action)).length;
const fullCount = fixture => fixture.calls.filter(call => call.path.endsWith('/get_user_win_loss_list')).length;
const settle = () => new Promise(resolve => setImmediate(resolve));
async function modules(fixture) {
  return { data: await fixture.moduleFor('record-snapshot.js'), store: await fixture.moduleFor('storage.js'), config: await fixture.moduleFor('backend-config.js') };
}
async function until(predicate) { for (let index = 0; index < 100; index++) { if (predicate()) return; await settle(); } throw Error('fixture timed out'); }
(async () => {
  const fixture = await createFixture();
  fixture.control.records = [
    { play_date: '2025-12-31', amount: 999 }, { play_date: '2026-11-20', amount: -20 }, { play_date: '2026-12-01', amount: 200 },
  ];
  const { data, store, config } = await modules(fixture);
  await data.refreshRecordSnapshot();
  const key = config.recordSnapshotStorageKey('101'), first = fixture.storage.get(key), syncedAt = first.fetchedAt;
  assert.deepEqual(clone(await store.getSnapshotStats()), { total: 180, month: 200, year: 180 });
  assert.equal((await data.getRecordSnapshot()).records.length, 3); // 完整历史保留，显示口径自行筛选。
  assert.equal(fullCount(fixture), 1);
  await Promise.all([data.refreshRecordSnapshot(), data.refreshRecordSnapshot()]);
  assert.equal(count(fixture, 'get_user_win_loss_hash'), 2);
  await store.getMonthMap(2026, 11); await store.getSnapshotStats('2026-12-01');
  assert.equal(count(fixture, 'get_user_win_loss_hash'), 2);
  assert.equal(fullCount(fixture), 1);
  assert.equal(fixture.storage.get(key).fetchedAt, syncedAt);
  // 实时编辑不能修补完整快照，也不更新完整同步时间。
  fixture.control.records.find(row => row.play_date === '2026-12-01').amount = 250;
  const day = await store.getRecord('2026-12-01');
  assert.equal(day.amount, 250);
  assert.equal((await data.getRecordSnapshot()).records.find(row => row.date === '2026-12-01').amount, 200);
  assert.equal(fixture.storage.get(key).fetchedAt, syncedAt);
  await data.refreshRecordSnapshot();
  assert.equal((await store.getSnapshotStats()).month, 250);
  assert.equal(fullCount(fixture), 2);
  const baseAt = fixture.storage.get(key).fetchedAt;
  fixture.control.now += 1000;
  const zero = await store.addRecord('2026-12-12', 0, false);
  assert.equal(zero.stat, undefined, '保存不依赖后端统计返回');
  assert.equal(zero.data.updatedAt, null);
  assert.equal(fixture.calls.filter(call => call.path.endsWith('save_user_win_loss')).at(-1).data.amount, 0);
  assert.equal(fixture.storage.get(key).records.find(row => row.date === '2026-12-12').amount, 0);
  assert.equal(fixture.storage.get(key).records.find(row => row.date === '2026-12-12').isWin, true);
  assert.equal(fixture.storage.get(key).fetchedAt, baseAt);
  assert.equal(fullCount(fixture), 2);
  await store.addRecord('2026-12-12', 75, false);
  assert.equal(fixture.storage.get(key).records.length, 4);
  assert.equal((await store.getSnapshotStats()).month, 175);
  assert.equal(fixture.control.records.filter(row => row.play_date === '2026-12-12').length, 1);
  // 每次check通过即续期，过期但内容一致时无需全量。
  fixture.control.now += 86400000;
  await data.refreshRecordSnapshot();
  assert.equal(fullCount(fixture), 2);
  assert.equal(fixture.storage.get(key).fetchedAt, fixture.control.now);
  fixture.control.now = baseAt + 1000 + 30 * 86400000;
  await data.refreshRecordSnapshot();
  assert.equal(fullCount(fixture), 2);
  assert.equal(fixture.storage.get(key).fetchedAt, fixture.control.now);
  assert.equal(fixture.control.logins, 2); // 会话续期仍是原用户，无串账。
  // 缓存实际items被篡改，即使保存的hash未变也必须全量校准。
  const damaged = clone(fixture.storage.get(key)); damaged.records[0].amount = 1000; damaged.records[0].signed = 1000;
  fixture.storage.set(key, damaged);
  const reopened = await createFixture({ storage: fixture.storage, now: fixture.control.now });
  reopened.control.records = clone(fixture.control.records);
  const reopenedData = (await modules(reopened)).data;
  await reopenedData.refreshRecordSnapshot();
  assert.equal(fullCount(reopened), 1);
  assert.equal((await reopenedData.getRecordSnapshot()).records[0].amount, 999);
  // 首次没有任何记录时直接使用权威空账本，不取明细；零元记录属于非空。
  const empty = await createFixture(), emptyModules = await modules(empty);
  await emptyModules.data.refreshRecordSnapshot();
  assert.equal(fullCount(empty), 0);
  assert.equal((await emptyModules.data.getRecordSnapshot()).records.length, 0);
  await emptyModules.store.addRecord('2026-12-12', 0, true);
  assert.equal((await emptyModules.data.getRecordSnapshot()).records.length, 1);
  assert.equal((await emptyModules.data.getRecordSnapshot()).records.length, 1);
  assert.equal(fullCount(empty), 0);
  // 权威清空覆盖本地残留，即使旧缓存到期，也不再查询明细。
  empty.control.records = []; empty.control.now += 31 * 86400000;
  await emptyModules.data.refreshRecordSnapshot();
  assert.equal(fullCount(empty), 0);
  assert.equal((await emptyModules.data.getRecordSnapshot()).records.length, 0);
  const emptyAt = (await emptyModules.data.getRecordSnapshot()).fetchedAt;
  empty.control.now += 1000; await emptyModules.data.refreshRecordSnapshot();
  assert.equal((await emptyModules.data.getRecordSnapshot()).fetchedAt, empty.control.now);
  // 查询失败保留已有数据；没有基线时失败不能落盘为0。
  const failed = await createFixture(); failed.control.records = [{ play_date: '2026-12-12', amount: 123 }];
  const failedModules = await modules(failed); await failedModules.data.refreshRecordSnapshot();
  failed.control.hook = request => { throw Error('offline'); };
  await failedModules.data.refreshRecordSnapshot();
  assert.equal((await failedModules.store.getSnapshotStats()).total, 123);
  const unavailable = await createFixture(); unavailable.control.hook = () => { throw Error('offline'); };
  await assert.rejects((await modules(unavailable)).data.refreshRecordSnapshot());
  assert.equal([...unavailable.storage.keys()].some(value => value.includes('record_snapshot')), false);
  // 后端保存成功但响应丢失：只发送一次写入，核查后仍告知调用者结果未知。
  const uncertain = await createFixture(), uncertainModules = await modules(uncertain);
  await uncertainModules.data.refreshRecordSnapshot();
  uncertain.control.hook = async (request, next) => { const result = next(); if (request.path.endsWith('/save_user_win_loss')) throw Error('response lost'); return result; };
  await assert.rejects(uncertainModules.store.addRecord('2026-12-12', 88, false), error => !error.definiteRejection);
  assert.equal(count(uncertain, 'save_user_win_loss'), 1);
  assert.equal((await uncertainModules.store.getSnapshotStats()).total, -88);
  // 账户过期后发现已换微信，原表单不得写入新用户。
  const switched = await createFixture(), switchedModules = await modules(switched);
  switched.control.records = [{ play_date: '2026-12-12', amount: 33 }];
  await switchedModules.data.refreshRecordSnapshot();
  switched.control.now += 8 * 86400000; switched.control.uid = '202';
  await assert.rejects(switchedModules.store.addRecord('2026-12-12', 99, true), error => error.code === 'SESSION_CHANGED' && error.definiteRejection);
  assert.equal(count(switched, 'save_user_win_loss'), 0);
  assert.equal((await switchedModules.store.getSnapshotStats()).total, 0);
  assert.equal(switched.storage.has(switchedModules.config.recordSnapshotStorageKey('101')), true);
  assert.equal((await switchedModules.data.getRecordSnapshot()).owner, '202');
  // 迟到的全量响应不能覆盖刚保存的账目。
  const race = await createFixture(), raceModules = await modules(race);
  race.control.records = [{ play_date: '2026-12-01', amount: 10 }];
  await raceModules.data.refreshRecordSnapshot();
  let release;
  race.control.hook = (request, next) => {
    const result = next();
    if (request.path.endsWith('/get_user_win_loss_list')) return new Promise(resolve => { release = () => resolve(result); });
    return result;
  };
  const pendingFull = raceModules.data.reloadRecordSnapshot(); pendingFull.catch(() => {});
  await until(() => release);
  await raceModules.store.addRecord('2026-12-12', 20, false);
  release();
  await assert.rejects(pendingFull, error => error.code === 'SNAPSHOT_INVALIDATED');
  assert.equal((await raceModules.store.getSnapshotStats()).total, -10);
  // 不同日期的并发保存响应倒序到达，两个保存均为成功，采用最新权威快照。
  const ordered = await createFixture(), orderedModules = await modules(ordered);
  await orderedModules.data.refreshRecordSnapshot();
  let releaseOld;
  ordered.control.hook = (request, next) => {
    const result = next();
    if (request.path.endsWith('/save_user_win_loss') && request.data.play_date === '2026-12-01') return new Promise(resolve => { releaseOld = () => resolve(result); });
    return result;
  };
  const olderSave = orderedModules.store.addRecord('2026-12-01', 10, true);
  await until(() => releaseOld);
  await orderedModules.store.addRecord('2026-12-12', 30, true); await settle();
  releaseOld(); await olderSave; await settle();
  assert.equal((await orderedModules.store.getSnapshotStats()).total, 40);
  // 同日连点只产生一次写入，持久化失败仍保留本次内存快照。
  const duplicate = await createFixture();
  const results = await Promise.allSettled([duplicate.api.apiAddRecord('2026-12-12', 1, true), duplicate.api.apiAddRecord('2026-12-12', 2, true)]);
  assert.equal(results.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(count(duplicate, 'save_user_win_loss'), 1);
  const memory = await createFixture(); memory.control.failSet = true; memory.control.records = [{ play_date: '2026-12-12', amount: 5 }];
  const memoryModules = await modules(memory);
  await memoryModules.data.refreshRecordSnapshot(); await memoryModules.store.getSnapshotStats(); await memoryModules.store.getMonthMap(2026, 12);
  assert.equal(fullCount(memory), 1);
  // 保存成功先写正式缓存但不续期；check失败无感，过期数据也保留。
  const stale = await createFixture(); stale.control.records = [{ play_date: '2026-12-12', amount: 5 }];
  const sm = await modules(stale); await sm.data.refreshRecordSnapshot();
  const sk = sm.config.recordSnapshotStorageKey('101'), oldAt = stale.storage.get(sk).fetchedAt;
  stale.control.now += 31 * 86400000;
  await sm.store.addRecord('2026-12-12', 8, true);
  assert.equal(stale.storage.get(sk).fetchedAt, oldAt);
  assert.equal(stale.storage.get(sk).records[0].amount, 8);
  stale.control.hook = () => { throw Error('offline'); };
  await sm.data.refreshRecordSnapshot();
  assert.equal(stale.storage.get(sk).fetchedAt, oldAt);
  assert.equal((await sm.store.getSnapshotStats()).total, 8);
  stale.control.hook = null; await sm.data.refreshRecordSnapshot();
  assert.equal(stale.storage.get(sk).fetchedAt, stale.control.now);
  assert.equal(fullCount(stale), 1);
  // 他端插入导致摘要不一致时，回到页面check才全量纠正。
  const concurrent = await createFixture(); concurrent.control.records = [{ play_date: '2026-12-01', amount: 10 }];
  const cm = await modules(concurrent); await cm.data.refreshRecordSnapshot();
  concurrent.control.records.push({ play_date: '2026-12-02', amount: 20 });
  await cm.store.addRecord('2026-12-12', 30, true);
  assert.equal(fullCount(concurrent), 1, '保存不得提前拉全量');
  assert.equal((await cm.store.getSnapshotStats()).total, 40);
  await cm.data.refreshRecordSnapshot();
  assert.equal(fullCount(concurrent), 2);
  assert.equal((await cm.store.getSnapshotStats()).total, 60);
  // 无完整基线保存不得将单笔伪装成完整缓存；页面check补齐全量。
  const unprimed = await createFixture(); unprimed.control.records = [{ play_date: '2026-12-01', amount: 10 }];
  const um = await modules(unprimed); await um.store.addRecord('2026-12-12', 5, true);
  assert.equal(fullCount(unprimed), 0);
  assert.equal(unprimed.storage.has(um.config.recordSnapshotStorageKey('101')), false);
  await um.data.refreshRecordSnapshot();
  assert.equal(fullCount(unprimed), 1);
  assert.equal((await um.store.getSnapshotStats()).total, 15);
  console.log('PASS record-snapshot: hash/TTL、空与0、单日隔离、保存patch/未知结果、跨账号、并发乱序、磁盘失败及历史统计');
})().catch(error => { console.error(error); process.exitCode = 1; });

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const createLoader = require('../scripts/compiled-fixture.cjs');
const { createClient, backend, record } = require('../../qa/testkit/client.cjs');

test('小程序离开超过十分钟才返回首页，清除临时日历定位，旧页面导航失效', () => {
  let app,
    now = 1000;
  const calls = [],
    cleared = [];
  const load = createLoader({
    App(value) {
      app = value;
    },
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    getCurrentPages: () => [{ route: 'pages/record/record' }],
    wx: {
      removeStorageSync: (key) => cleared.push(key),
      switchTab: (options) => calls.push(options.url),
    },
  });
  load('app');
  app.onLaunch();
  app.onShow();
  app.onHide();
  now += 600000;
  app.onShow();
  assert.equal(calls.length, 0);
  app.onHide();
  now += 600001;
  app.onShow();
  app.onShow();
  assert.deepEqual(calls, ['/pages/index/index']);
  const {env, service} = require('../configs/targets.json').dev;
  const oldKey = 'majiang_auth_v1:' + JSON.stringify(['win-loss-hash-v1', 'wx-cloud', env, service]);
  assert.deepEqual(cleared, ['calendar_target_month', oldKey, 'calendar_target_month', 'calendar_target_month']);
  assert.equal(load('shared/app-session').currentNavigationVersion(), 1);
});

test('所有原生页面和组件的事件都有处理函数，分享使用固定图片且不包含账目', () => {
  const root = process.env.CLIENT_TEST_BUILD;
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const routes = JSON.parse(read('app.json')).pages;
  assert.deepEqual(routes, [
    'pages/index/index',
    'pages/record/record',
    'pages/calendar/calendar',
    'pages/calendar-overview/calendar-overview',
  ]);
  let registered;
  const components = new Set();
  const load = createLoader({
    Page(value) {
      registered = value;
    },
    Component(value) {
      registered = value;
    },
    wx: {},
  });
  for (const route of routes) {
    const config = JSON.parse(read(route + '.json'));
    for (const component of Object.values(config.usingComponents || {})) components.add(component.slice(1));
  }
  for (const route of [...routes, ...components]) {
    registered = undefined;
    load(route);
    assert.ok(registered, route);
    assert.doesNotThrow(() => JSON.stringify(registered.data));
    const handlers = components.has(route) ? registered.methods : registered;
    for (const [, name] of read(route + '.wxml').matchAll(/\s(?:bind|catch):?[\w-]+="(\w+)"/g)) {
      assert.equal(typeof handlers[name], 'function', route + ' missing ' + name);
    }
    if (components.has(route)) continue;
    const share = registered.onShareAppMessage();
    assert.equal(share.path, '/pages/index/index');
    assert.equal(share.imageUrl, '/static/share/calendar-cover.png');
    assert.ok(fs.statSync(path.join(root, share.imageUrl)).isFile());
  }
});

test('已发布版本的 schema 1 缓存先验身份再复用，30 天后仍可显示，核对成功才续期', async () => {
  const { env, service } = require('../configs/targets.json').dev;
  const scope = JSON.stringify(['win-loss-hash-v1', 'wx-cloud', env, service]);
  const key = 'majiang_record_snapshot_hash_v1:' + scope + ':1001';
  const records = [{ date: '2026-05-20', amount: 78, isWin: false, signed: -78, updatedAt: null }];
  const hash = crypto.createHash('sha256').update('2026-05-20|-78\n').digest('hex');
  const now = Date.parse('2026-12-12T00:00:00Z'),
    fetchedAt = now - 31 * 86400000;
  const storage = new Map([[key, { schema: 1, owner: '1001', hash, records, fetchedAt }]]);
  const server = backend([record('2026-05-20', -78)]);
  server.now = now;
  const f = createClient({ store: storage, server });
  const snapshots = f.load('features/win_loss/snapshot');
  assert.equal((await snapshots.getRecordSnapshot()).records[0].signed, -78);
  assert.equal(storage.get(key).fetchedAt, fetchedAt);
  assert.deepEqual(
    f.calls.map((c) => c.path),
    ['/api/auth/wechat_login']
  );
  await snapshots.refreshRecordSnapshot();
  assert.equal(storage.get(key).fetchedAt, now);
  assert.deepEqual([...storage.keys()], [key], '新登录凭据仅保留在当前会话内');
  assert.equal(Object.hasOwn(storage.get(key).records[0], 'updatedAt'), false);
  assert.deepEqual(
    f.calls.map((c) => c.path),
    ['/api/auth/wechat_login', '/api/user_win_loss/get_user_win_loss_hash']
  );
});

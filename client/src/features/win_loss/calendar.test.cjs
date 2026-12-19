const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = name => require(path.join(process.env.CLIENT_TEST_BUILD, name));
const { calendarNavigationMetrics } = load('utils/calendar-navigation');
const { calendarTarget, calendarView, shiftMonth, buildMonthGrid } = load('features/win_loss/calendar-model');
const { createCalendarController } = load('features/win_loss/calendar-controller');
const { overviewMonths, overviewCards, overviewPageSize, createOverviewController } = load('features/win_loss/calendar-overview');
const TODAY = '2026-12-19';
const point = (clientX, clientY = 0) => ({ clientX, clientY });
const nextTick = () => new Promise(resolve => setImmediate(resolve));
function rows(items) {
  return Object.fromEntries(Object.entries(items).map(([date, signed]) =>
    [date, { date, signed, isWin: signed >= 0, amount: Math.abs(signed), updatedAt: null }]));
}
function fixture(t, options = {}, create = createCalendarController) {
  let now = 0, checks = 0, refreshStops = 0;
  const views = [], opened = [], events = new Map();
  const subscribe = name => listener => {
    events.set(name, listener);
    return () => events.delete(name);
  };
  const c = create({
    today: () => TODAY, now: () => now, publish: view => views.push(view),
    open: date => opened.push(date), future: () => opened.push('future'),
    stopRefresh: () => refreshStops++, read: async () => ({}), check: async () => { checks++; },
    subscribeSnapshot: subscribe('snapshot'), subscribeIdentity: subscribe('identity'),
    ...options,
  });
  t.after(() => { c.dispose(); assert.equal(events.size, 0); });
  return {
    c, views, opened, view: () => views.at(-1), signal: name => events.get(name)(),
    checks: () => checks, stops: () => refreshStops, advance: ms => { now += ms; },
    async swipe(dx, dy = 0, ms = 50) {
      c.touchStart([point(150)]);
      now += ms;
      return c.touchEnd(point(150 + dx, dy));
    },
  };
}

test('日历导航对称避让胶囊，窄屏退让，坐标异常时保留安全区', () => {
  const m = calendarNavigationMetrics({windowWidth: 375, statusBarHeight: 44}, {top: 50, left: 280, width: 88, height: 32});
  assert.equal(m.titleSize, 22);
  assert.equal(m.totalHeight, 88);
  assert.equal((375 + m.titleWidth) / 2, 280 - 8);
  const narrow = calendarNavigationMetrics({windowWidth: 320, statusBarHeight: 24}, {top: 0, left: 0, width: 0, height: 0});
  assert.equal(narrow.top, 30);
  assert.equal(narrow.titleSize, 20);
});
test('单月补齐跨年首尾周，农历初一显示月份，未来日期可点，记账下限生效', () => {
  const grid = buildMonthGrid('2026-12', TODAY, '', {});
  assert.equal(grid.length, 35);
  assert.equal(grid[0].date, '2026-11-30');
  assert.equal(grid[9].lunar, '冬月');
  assert.equal(grid[19].isToday, true);
  assert.equal(grid[20].disabled, false);
  assert.equal(grid[20].classes, '');
  assert.equal(grid.at(-1).date, '2027-01-03');
  assert.equal(grid.at(-1).classes, 'outside-month');
  const january = buildMonthGrid('2026-01', TODAY, '', {});
  assert.equal(january[2].date, '2025-12-31');
  assert.equal(january[2].disabled, true);
  assert.equal(january[3].disabled, false);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});
test('单月保留 0 元和正负方向，格内万元两位，总计万元完整，已保存日期高亮', () => {
  const view = calendarView(TODAY, '2026-12', '2026-12-02', false,
    rows({ '2026-12-01': 0, '2026-12-02': -9800, '2026-12-03': 35225 }));
  assert.equal(view.grid[1].amount, '0');
  assert.equal(view.grid[1].classes, 'has-zero');
  assert.equal(view.grid[2].amount, '-9800');
  assert.equal(view.grid[2].classes, 'has-loss is-selected');
  assert.equal(view.grid[3].amount, '+3.52万');
  assert.equal(view.grid[3].classes, 'has-win');
  assert.deepEqual([view.whole, view.fraction, view.suffix], ['+2', '5425', '万']);
  assert.equal(view.showLunar, false);
});
test('保存目标按日定位，多月回跳只按月，异常跳转回本月', () => {
  assert.deepEqual(calendarTarget('2026-05', TODAY), {month:'2026-05', selected:''});
  assert.deepEqual(calendarTarget('2028-02-29', '2028-03-01'), {month:'2028-02', selected:'2028-02-29'});
  for (const bad of ['2025-12', '2026-02-29', '2026-12-20', '2027-01', {}, '']) {
    assert.deepEqual(calendarTarget(bad, TODAY), {month:'2026-12', selected:''});
  }
});
test('单月手势方向、最小位移、超时、多指、边界、滑后防误触和未来提醒', async t => {
  const f = fixture(t);
  await f.c.show('2026-11-15', false);
  assert.equal(f.view().showLunar, false);
  assert.equal(f.view().title, '2026年11月');
  f.c.setLunar(true);
  assert.equal(f.view().showLunar, true);
  await f.swipe(59);
  await f.swipe(60, 45);
  await f.swipe(-200, 0, 901);
  f.c.touchStart([point(0), point(50)]);
  await f.c.touchEnd(point(250));
  assert.ok(f.view().grid.some(cell => cell.classes.includes('is-selected')));
  await f.swipe(-60, 40);
  assert.equal(f.view().title, '2026年12月');
  assert.ok(!f.view().grid.some(cell => cell.classes.includes('is-selected')));
  f.c.tap('2026-12-01');
  f.advance(350);
  f.c.tap('2026-11-30');
  f.c.tap('2026-12-20');
  f.c.tap('2025-12-31');
  assert.deepEqual(f.opened, ['2026-11-30','future']);
  await f.swipe(-90);
  assert.equal(f.view().title, '2026年12月');
  await f.swipe(90);
  assert.equal(f.view().title, '2026年11月');
  await f.c.backToToday();
  assert.equal(f.view().title, '2026年12月');
  assert.equal(f.checks(), 1);
  await f.c.show('2026-01');
  await f.swipe(100);
  assert.equal(f.view().title, '2026年1月');
});
test('切月、换号和离页阻断迟到响应，旧请求不能结束新请求的等待', async t => {
  const reads = [];
  const f = fixture(t, { read: () => { const task = Promise.withResolvers(); reads.push(task); return task.promise; } });
  const first = f.c.show('2026-12-15');
  assert.equal(f.view().loading, true);
  const second = f.swipe(75);
  reads[0].resolve(rows({'2026-12-15': 800}));
  await first;
  assert.equal(f.view().loading, true);
  assert.equal(f.stops(), 0);
  reads[1].resolve(rows({'2026-11-01': -10}));
  await second;
  assert.equal(f.view().whole, '-10');
  f.signal('snapshot');
  f.signal('identity');
  assert.equal(f.view().whole, '--');
  reads[2].resolve(rows({'2026-11-01': 800}));
  await nextTick();
  assert.equal(f.view().whole, '--');
  f.c.hide();
  const count = f.views.length;
  reads[3].resolve({});
  await nextTick();
  assert.equal(f.views.length, count);
});
test('无缓存时失败可重试，有缓存时后台检查失败静默', async t => {
  let ready = false;
  const f = fixture(t, {
    read: async () => { if (!ready) throw Error('offline'); return rows({'2026-12-01': 70}); },
    check: async () => { throw Error('offline'); },
  });
  await f.c.show();
  assert.equal(f.view().error, true);
  assert.equal(f.view().whole, '--');
  ready = true;
  await f.c.refresh();
  assert.equal(f.view().whole, '+70');
  assert.equal(f.view().error, false);
  assert.equal(f.view().loading, false);
});
function overview(t, options = {}) {
  return fixture(t, {
    screen: () => ({ windowHeight: 580, windowWidth: 375 }),
    measure: async () => ({top: 90, height: 300}), bottom: async () => 600,
    read: async entries => Object.fromEntries(entries.map(entry => [entry.key, {}])),
    ...options,
  }, createOverviewController);
}
test('多月只展示本月日期，两列对齐、仅按需补周，金额及状态区分零与未知', () => {
  const months = overviewMonths(TODAY);
  assert.equal(months.length, 12);
  assert.equal(months.at(-1).key, '2026-01');
  const cards = overviewCards(months, {'2026-12':rows({'2026-12-01':0,'2026-12-02':1,'2026-12-03':-5})});
  for (let i = 0; i < months.length; i += 2) {
    const size = 7 * Math.max(months[i].rows, months[i+1].rows);
    assert.equal(cards[i].grid.length, size);
    assert.equal(cards[i+1].grid.length, size);
  }
  assert.deepEqual(cards[0].grid.slice(0,4).map(c => [c.day,c.result]), [['',''],[1,'平'],[2,'赢'],[3,'输']]);
  assert.equal(cards[0].amount, '-4元');
  assert.equal(cards[1].amount, '--');
  assert.equal(cards[1].status, 'loading');
  assert.equal(overviewPageSize(months, {windowHeight:410,windowWidth:375}, {top:100,height:300}), 2);
  assert.equal(overviewPageSize(months, {windowHeight:414,windowWidth:375}, {top:100,height:300}), 4);
});
test('多月短屏手势和触底分页仅读本地，重复触底不多翻，空月可点击返回', async t => {
  const f = overview(t);
  f.c.show();
  await f.c.prepare();
  assert.equal(f.view().length, 4);
  await f.c.nextPage();
  assert.equal(f.view().length, 4);
  f.c.beginGesture(100); f.c.moveGesture();
  await f.c.endGesture(50);
  assert.equal(f.view().length, 8);
  f.c.pageScroll(100);
  await f.c.nextPage();
  assert.equal(f.view().length, 12);
  f.c.open('2026-01');
  assert.deepEqual(f.opened, ['2026-01']);
  assert.equal(f.checks(), 1);
});
test('多月首次未查出金额时容纳上划，查询完成后补一页，切换账号丢弃旧批次', async t => {
  const reads = [];
  const f = overview(t, { read: entries => {
    const task = Promise.withResolvers();
    reads.push(money => task.resolve(Object.fromEntries(entries.map(e => [e.key, rows({[e.key+'-01']:money})]))));
    return task.promise;
  }});
  f.c.show();
  const first = f.c.prepare();
  await nextTick();
  f.c.moveGesture();
  f.c.nextPage();
  reads[0](1);
  await nextTick();
  reads[1](2);
  await nextTick();
  assert.equal(f.view().length, 8);
  assert.equal(f.view()[0].amount, '+2元');
  f.signal('identity');
  assert.equal(f.view()[0].amount, '--');
  reads[2](5);
  await first;
  assert.equal(f.view()[4].amount, '--');
  reads[3](-5);
  await nextTick();
  assert.equal(f.view()[4].amount, '-5元');
});
test('多月失败点卡片重试，加载不变更日期排布，离页不处理过期测量', async t => {
  let online = false;
  const f = overview(t, {
    read: async entries => {
      if (!online) throw Error('offline');
      return Object.fromEntries(entries.map(e => [e.key, {}]));
    },
  });
  f.c.show();
  const shape = () => f.view().map(c => c.grid.map(cell => cell.day));
  const original = shape();
  await f.c.prepare();
  assert.equal(f.view()[0].status,'error');
  online = true;
  await f.c.open('2026-12');
  assert.deepEqual(shape(), original);
  assert.equal(f.view()[0].amount,'0元');
  f.c.beginGesture(120); f.c.moveGesture();
  const pending = f.c.endGesture(50);
  f.c.hide();
  await pending;
  assert.equal(f.view().length, 4);
});
test('多月快照通知抢先于首次查询完成时仍兑现待翻页，空账本不等于接口缺少月份', async t => {
  const deferred = Promise.withResolvers();
  let reads = 0;
  const f = overview(t, {
    read: async entries => {
      if (++reads === 1) return deferred.promise;
      return Object.fromEntries(entries.map(e => [e.key, {}]));
    },
  });
  f.c.show();
  const first = f.c.prepare();
  await nextTick();
  f.c.moveGesture();
  await f.c.nextPage();
  f.signal('snapshot');
  await nextTick();
  deferred.resolve({});
  await first;
  assert.equal(f.view().length, 8);
  assert.ok(f.view().every(card => card.status === 'ready' && card.amount === '0元'));
  assert.equal(reads, 3);
  const missing = overview(t, {read: async () => ({})});
  missing.c.show();
  await missing.c.prepare();
  assert.ok(missing.view().every(card => card.status === 'error' && card.amount === '--'));
  assert.deepEqual(overviewMonths('2025-12-20'), []);
  assert.equal(overviewPageSize([], {windowHeight:0, windowWidth:0}), 4);
});
test('已有月卡时后台检查离线仍能继续翻页', async t => {
  const f = overview(t, {check: async () => {throw Error('offline');}});
  f.c.show();
  await f.c.prepare();
  assert.equal(f.view().length, 4);
  assert.ok(f.view().every(card => card.status === 'ready'));
  f.c.pageScroll(120);
  await f.c.nextPage();
  assert.equal(f.view().length, 8);
  assert.ok(f.view().every(card => card.status === 'ready'));
});

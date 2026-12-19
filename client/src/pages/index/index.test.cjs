const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHomeController, initialHomeView } = require(path.join(process.env.CLIENT_TEST_BUILD, 'features/home/controller.js'));

function fixture(overrides = {}) {
  let now = 0, id = 0;
  const timers = new Map();
  const notices = [];
  const view = initialHomeView();
  const controller = createHomeController({
    getStats: async () => ({ total: 0, month: 0, year: 0 }), check: async () => {},
    readRange: () => ({ startDate: '', tagId: 'none' }), saveRange: () => {},
    draw: () => ({ title: '今日打牌宜自摸一万', subtitle: '一万亲手摸，开门讨个喜' }),
    publish: patch => Object.assign(view, patch),
    stopRefresh() {}, notify: message => notices.push(message),
    schedule(fn, delay) { timers.set(++id, { fn, at: now + delay }); return id; },
    cancel: timer => timers.delete(timer),
    ...overrides
  });
  const advance = ms => {
    now += ms;
    for (const [key, timer] of timers) {
      if (timer.at <= now) { timers.delete(key); timer.fn(); }
    }
  };
  return { view, controller, advance, timers, notices };
}

test('首页未知和真实零分开，快速命中无转圈，慢请求在400ms后转圈', async () => {
  const fast = fixture();
  const ready = fast.controller.show();
  assert.equal(fast.view.total.known, false);
  assert.equal(fast.view.total.whole, '');
  assert.equal(fast.view.loading, false);
  await ready;
  fast.advance(500);
  assert.equal(fast.view.loading, false);
  assert.equal(fast.view.total.known, true);
  assert.equal(fast.view.total.whole, '0');
  assert.equal(fast.view.total.color, 'is-zero');
  fast.controller.dispose();
  assert.equal(fast.timers.size, 0);

  const wait = Promise.withResolvers();
  const slow = fixture({ getStats: () => wait.promise });
  const delayed = slow.controller.show();
  slow.advance(399);
  assert.equal(slow.view.loading, false);
  slow.advance(1);
  assert.equal(slow.view.loading, true);
  wait.resolve({ total: 123, month: 0, year: 123 });
  await delayed;
  assert.equal(slow.view.total.whole, '+123');
  assert.equal(slow.view.loading, false);
});

test('本地展示先于远程校验，有缓存时检查失败静默', async () => {
  let total = 10;
  const remote = Promise.withResolvers();
  const { view, controller, advance } = fixture({
    getStats: async () => ({ total, month: 0, year: 0 }),
    check: () => remote.promise
  });
  const show = controller.show();
  await Promise.resolve();
  advance(1000);
  assert.equal(view.loading, false);
  assert.equal(view.total.whole, '+10');
  total = 20;
  remote.resolve();
  await show;
  assert.equal(view.total.whole, '+20');
  const offline = fixture({ check: async () => { throw Error('offline'); } });
  await offline.controller.show();
  assert.equal(offline.view.total.whole, '0');
  assert.equal(offline.view.error, false);
});

test('无缓存失败可重试，账号切换和旧请求结束都不能污染当前视图', async () => {
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  let count = 0;
  const { controller, view, advance } = fixture({
    getStats: () => ++count === 1 ? first.promise : count === 2 ? second.promise : Promise.resolve({ total: 30, month: 0, year: 30 })
  });
  const original = controller.show();
  advance(100);
  const switched = controller.resetIdentity();
  first.resolve({ total: 999, month: 0, year: 999 });
  await original;
  assert.equal(view.total.known, false);
  advance(400);
  assert.equal(view.loading, true);
  second.reject(Error('offline'));
  await switched;
  assert.equal(view.loading, false);
  assert.equal(view.error, true);
  assert.equal(view.total.known, false);
  await controller.refresh(true);
  assert.equal(view.error, false);
  assert.equal(view.total.whole, '+30');
});

test('隐藏和卸载取消定时器，阻止迟到响应更新金额', async () => {
  for (const action of ['hide', 'dispose']) {
    const wait = Promise.withResolvers();
    const { controller, view, timers, advance } = fixture({ getStats: () => wait.promise });
    const started = controller.show();
    controller[action]();
    advance(1000);
    assert.equal(view.loading, false);
    assert.equal(timers.size, 0);
    wait.resolve({ total: 999, month: 1, year: 999 });
    await started;
    assert.equal(view.total.known, false);
  }
});

test('三项金额独立隐藏，后台更新时隐藏值不发给视图，恢复后显示最新精确值', async () => {
  const stats = { total: 10500, month: -500, year: 0 };
  const { controller, view } = fixture({ getStats: async () => ({ ...stats }) });
  await controller.show();
  assert.equal(view.total.fraction, '05');
  assert.equal(view.total.suffix, '万');
  controller.toggleMetric('total');
  assert.equal(view.total.hidden, true);
  assert.equal(view.total.whole, '');
  assert.equal(view.month.whole, '-500');
  assert.equal(view.year.whole, '0');
  controller.toggleMetric('month');
  controller.toggleMetric('year');
  stats.month = -12345;
  await controller.refresh();
  assert.equal(view.month.whole, '');
  controller.toggleMetric('month');
  assert.equal(view.month.whole, '-1');
  assert.equal(view.month.fraction, '2345');
  assert.equal(view.year.hidden, true);
  assert.equal(view.total.hidden, true);
});

test('统计范围设置日期和标签，取消、改标签不重读，失败保留草稿，历史所有清标签', async () => {
  const reads = [], saves = [];
  let fail = false;
  const { controller, view, notices } = fixture({
    getStats: async date => { reads.push(date); return { total: 5, month: 5, year: 5 }; },
    saveRange: (date, id) => { if (fail) throw Error('disk'); saves.push([date, id]); }
  });
  await controller.show();
  reads.length = 0;
  controller.openRangeSettings();
  controller.selectRangeTag('friends');
  assert.equal(view.draftTagId, 'none');
  controller.setDraftDate('2026-01-01');
  controller.selectRangeTag('friends');
  controller.closeRangeSettings();
  assert.equal(view.rangeBadgeText, '');
  assert.deepEqual(saves, []);
  controller.openRangeSettings();
  assert.equal(view.draftStartDate, '');
  controller.setDraftDate('2026-01-01');
  controller.selectRangeTag('friends');
  await controller.applyRange();
  assert.deepEqual(reads, ['2026-01-01']);
  assert.equal(view.rangeBadgeText, '好友切磋局');
  assert.match(controller.rangeInfo(), /好友切磋局.*\n当前从2026年1月1日/);
  controller.openRangeSettings();
  controller.selectRangeTag('none');
  await controller.applyRange();
  assert.equal(view.rangeBadgeText, '2026年1月1日起');
  assert.equal(reads.length, 1);
  controller.openRangeSettings();
  controller.setDraftDate('');
  fail = true;
  await controller.applyRange();
  assert.deepEqual(notices, ['设置未保存，请重试']);
  assert.equal(view.rangeSettingsOpen, true);
  assert.equal(view.rangeBadgeText, '2026年1月1日起');
  fail = false;
  await controller.applyRange();
  assert.equal(view.rangeSettingsOpen, false);
  assert.equal(view.rangeBadgeText, '');
  assert.deepEqual(reads, ['2026-01-01', '']);
  assert.deepEqual(saves, [['2026-01-01', 'friends'], ['2026-01-01', 'none'], ['', 'none']]);
});

test('每次进入2至3秒后提示，单击红中直接送福，重复点不重抽，超时关闭', async () => {
  let draws = 0;
  const { controller, view, timers, advance } = fixture({
    draw: () => { draws++; return { title: '今日打牌宜自摸一万', subtitle: '一万亲手摸，开门讨个喜' }; }
  });
  for (let i = 0; i < 2; i++) {
    await controller.show();
    advance(1999);
    assert.equal(view.redHintActive, false);
    advance(1001);
    assert.equal(view.redHintActive, true);
    controller.tapRedTile();
    controller.tapRedTile();
    assert.equal(view.redHintActive, false);
    assert.equal(view.blessingVisible, true);
    assert.equal(draws, i + 1);
    assert.deepEqual(view.blessingTitleParts, ['今日打牌宜', '自摸一万']);
    advance(180);
    assert.equal(view.redTapFeedback, false);
    advance(7020);
    assert.equal(view.blessingVisible, false);
    controller.hide();
    assert.equal(timers.size, 0);
  }
});

test('跨北京时间午夜重新进入，公历农历和统计设置上限一起更新', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-31T15:59:59Z'));
  const { controller, view } = fixture();
  await controller.show();
  const lunar = view.todayLunar;
  assert.equal(view.todayDate, '2026-12-31');
  controller.hide();
  Date.now.mock.mockImplementation(() => Date.parse('2026-12-31T16:00:00Z'));
  await controller.show();
  assert.equal(view.todayDate, '2027-01-01');
  assert.equal(view.todayCN, '1月1日');
  assert.notEqual(view.todayLunar, lunar);
  controller.openRangeSettings();
  controller.setDraftDate('2027-01-02');
  assert.equal(view.draftStartDate, '');
  controller.setDraftDate('2027-01-01');
  assert.equal(view.draftStartDate, '2027-01-01');
});

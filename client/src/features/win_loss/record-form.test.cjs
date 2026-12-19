const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRecordForm } = require(path.join(process.env.CLIENT_TEST_BUILD, 'features/win_loss/record-form.js'));
const { daysBefore, buildDatePicker } = require(path.join(process.env.CLIENT_TEST_BUILD, 'utils/date.js'));
const TODAY = '2028-03-01';
const YESTERDAY = '2028-02-29';

function fixture(t, date = TODAY) {
  const reads = [], writes = [], confirms = [], notices = [], navigations = [], views = [];
  let uid = '1000', generation = 1, listen, day = TODAY, navigation = 0;
  const form = createRecordForm({
    today: () => day,
    getRecord(date) {
      const task = Promise.withResolvers();
      reads.push({ date, ...task });
      return task.promise;
    },
    addRecord(date, amount, isWin) {
      const task = Promise.withResolvers();
      writes.push({ date, amount, isWin, ...task });
      return task.promise;
    },
    subscribeIdentity(listener) {
      listen = listener;
      return () => { listen = undefined; };
    },
    getIdentityScope: () => ({ uid, generation }),
    isCurrentIdentityScope: scope => scope.uid === uid && scope.generation === generation,
    currentNavigationVersion: () => navigation,
    confirm(content) {
      const task = Promise.withResolvers();
      confirms.push({ content, ...task });
      return task.promise;
    },
    notify(message) { notices.push(message); },
    openCalendar(date, failed) { navigations.push({ date, failed }); },
    publish(view) { views.push(view); }
  }, date);
  t.after(() => form.dispose());
  form.show();
  return {
    form, reads, writes, confirms, notices, navigations, views,
    current: () => views.at(-1), listening: () => !!listen,
    identity(next) { uid = next; generation++; listen(); },
    setDay(value) { day = value; },
    expireNavigation() { navigation++; },
    async finishRead(row = null, index = reads.length - 1) { reads[index].resolve(row); await reads[index].promise; }
  };
}

test('日期按北京时间的业务日处理，跨年、闰日和历史年份滚轮均正确', () => {
  assert.equal(daysBefore('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBefore('2028-02-28', TODAY), 2);
  assert.equal(buildDatePicker('2026-02-29', TODAY).date, '2026-02-28');
  assert.equal(buildDatePicker('2025-12-31', TODAY).date, '2026-01-01');
  const picker = buildDatePicker('2028-12-31', TODAY);
  assert.deepEqual(picker.columns.map(col => col.length), [3, 3, 1]);
  assert.equal(picker.date, TODAY);
  assert.equal(buildDatePicker(YESTERDAY, TODAY).columns[2].length, 29);
  assert.deepEqual(buildDatePicker('2026-01-31', TODAY).columns.map(col => col.length), [3, 12, 31]);
});

test('无效或越界路由日期回到今天', t => {
  for (const date of ['2025-12-31', '2026-02-29', '2028-03-02', '2028-2-3']) {
    const h = fixture(t, date);
    assert.equal(h.reads[0].date, TODAY);
    assert.equal(h.current().dateBadge, '今天');
  }
});

test('查询未结束时没有占位零，禁止输入。无记录默认零可直接保存，成功只跳转一次', async t => {
  const h = fixture(t);
  assert.equal(h.current().phase, 'loading');
  h.form.pressKey('8');
  h.form.selectResult(false);
  await h.form.save();
  assert.equal(h.writes.length, 0);
  assert.equal(h.current().amountText, '');
  await h.finishRead();
  assert.equal(h.current().isEdit, false);
  assert.equal(h.current().amountText, '0');
  const pending = h.form.save();
  assert.equal(h.current().phase, 'saving');
  h.form.confirmPicker([2, 1, 28]);
  await h.form.save();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].amount, 0);
  assert.equal(h.writes[0].date, TODAY);
  assert.equal(h.navigations.length, 0);
  h.writes[0].resolve();
  await pending;
  assert.equal(h.current().phase, 'saved');
  assert.deepEqual(h.navigations.map(n => n.date), [TODAY]);
});

test('已有平局与无记录区分，输入去前导零、正负切换、五位限制和清空', async t => {
  const h = fixture(t, YESTERDAY);
  await h.finishRead({amount: 0, isWin: true});
  assert.equal(h.current().dateBadge, '昨天');
  assert.equal(h.current().isEdit, true);
  assert.equal(h.current().amountText, '0');
  for (const digit of '00999996') h.form.pressKey(digit);
  assert.equal(h.current().amountText, '+99999');
  assert.equal(h.current().amountSmall, true);
  assert.deepEqual(h.notices, ['单日最多输入5位金额']);
  h.form.selectResult(false);
  h.form.pressKey('删除');
  assert.equal(h.current().amountText, '-9999');
  assert.equal(h.current().amountSmall, false);
  h.form.pressKey('清空');
  assert.equal(h.current().amountClass, 'neutral');
  assert.equal(h.current().amountText, '0');
});

test('日期滚轮收紧月份天数，取消和同日确认不丢草稿也不重查', async t => {
  const h = fixture(t, '2028-01-31');
  await h.finishRead();
  h.form.pressKey('5');
  h.form.changeColumn(1, 1);
  assert.deepEqual(h.current().pickerValue, [2, 1, 28]);
  h.form.changeColumn(0, 0);
  assert.deepEqual(h.current().pickerValue, [0, 1, 27]);
  h.form.resetPicker();
  h.form.confirmPicker([2, 0, 30]);
  assert.equal(h.reads.length, 1);
  assert.equal(h.current().amountText, '+5');
  h.form.confirmPicker([2, 1, 30]);
  assert.equal(h.reads[1].date, YESTERDAY);
  assert.equal(h.current().amountText, '');
});

test('连续换日 A→B→A 不接受旧响应，失败也不能冒充零，重试只取所选日', async t => {
  const h = fixture(t);
  h.form.confirmPicker([2, 1, 27]);
  assert.equal(h.current().dateBadge, '前天');
  h.form.confirmPicker([2, 2, 0]);
  await h.finishRead({amount: 2, isWin: true}, 0);
  h.reads[1].reject(new Error('旧请求'));
  await Promise.resolve();
  assert.equal(h.current().phase, 'loading');
  h.reads[2].reject(new Error('网络异常'));
  await Promise.resolve();
  assert.equal(h.current().phase, 'error');
  assert.equal(h.current().amountText, '');
  await h.form.save();
  assert.equal(h.writes.length, 0);
  h.form.retry();
  assert.equal(h.reads[3].date, TODAY);
  await h.finishRead({amount: 8, isWin: false});
  assert.equal(h.current().amountText, '-8');
});

test('三天前直接保存，更早提示实际天数，编辑同样生效', async t => {
  const recent = fixture(t, '2028-02-27');
  await recent.finishRead();
  assert.equal(recent.current().dateBadge, '3天前');
  const direct = recent.form.save();
  assert.equal(recent.confirms.length, 0);
  recent.writes[0].resolve();
  await direct;
  const h = fixture(t, '2028-01-19');
  await h.finishRead({amount: 83, isWin: false});
  assert.equal(h.current().dateBadge, '42天前');
  const first = h.form.save();
  assert.equal(h.confirms[0].content, '您选择的日期是42天前，确认保存吗？');
  await h.form.save();
  assert.equal(h.confirms.length, 1);
  h.confirms[0].resolve(false);
  await first;
  assert.equal(h.current().phase, 'ready');
  assert.equal(h.writes.length, 0);
  const second = h.form.save();
  h.confirms[1].resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.writes[0].amount, 83);
  assert.equal(h.writes[0].isWin, false);
  h.writes[0].resolve();
  await second;
  assert.equal(h.navigations[0].date, '2028-01-19');
});

test('确认期切后台或换号，不再发送旧保存，原账号草稿不带到新账号', async t => {
  const h = fixture(t, '2028-01-19');
  await h.finishRead({amount: 12, isWin: false});
  const pending = h.form.save();
  h.form.hide();
  h.form.show();
  h.confirms[0].resolve(true);
  await pending;
  assert.equal(h.writes.length, 0);
  assert.equal(h.current().amountText, '-12');
  const other = h.form.save();
  h.identity('1001');
  h.identity('1000');
  h.confirms[1].resolve(true);
  await other;
  assert.equal(h.writes.length, 0);
  assert.equal(h.current().amountText, '');
  await h.finishRead();
  assert.equal(h.current().amountText, '0');
});

test('明确拒绝和写入结果未知均保留草稿，绝不自动重放', async t => {
  const h = fixture(t);
  await h.finishRead({amount: 456, isWin: false});
  const one = h.form.save();
  h.writes[0].reject(Object.assign(Error('业务拒绝'), {definiteRejection: true}));
  await one;
  assert.equal(h.notices[0], '保存失败，内容已保留，请重试');
  const two = h.form.save();
  h.writes[1].reject(Error('超时'));
  await two;
  assert.equal(h.notices[1], '未确认保存结果，请查询后核对');
  assert.equal(h.current().amountText, '-456');
  assert.equal(h.current().phase, 'ready');
  assert.equal(h.writes.length, 2);
  assert.equal(h.navigations.length, 0);
});

test('写入期间离页、切后台、长时间返回首页或换账号，旧结果不触发跳转', async t => {
  for (const transition of [h => h.form.dispose(), h => h.form.hide(), h => h.expireNavigation(), h => h.identity('1001')]) {
    const h = fixture(t);
    await h.finishRead();
    const pending = h.form.save();
    transition(h);
    h.writes[0].resolve();
    await pending;
    assert.equal(h.navigations.length, 0);
    assert.equal(h.notices.length, 0);
  }
});

test('跨天恢复时更新日期提示，未完成的查询重取，离页后不再发布', async t => {
  const h = fixture(t);
  h.form.hide();
  h.setDay('2028-03-02');
  h.form.show();
  assert.equal(h.current().dateBadge, '昨天');
  assert.equal(h.reads.length, 2);
  await h.finishRead({amount: 456, isWin: false}, 0);
  assert.equal(h.current().phase, 'loading');
  const count = h.views.length;
  h.form.dispose();
  await h.finishRead();
  assert.equal(h.views.length, count);
  assert.equal(h.listening(), false);
});

test('保存时锁定日期，后台成功后恢复表单只查询当天，不重复保存或跳转', async t => {
  const h = fixture(t);
  await h.finishRead();
  h.form.pressKey('6');
  const pending = h.form.save();
  assert.equal(h.current().pickerDisabled, true);
  h.form.confirmPicker([2, 1, 28]);
  h.form.hide();
  h.writes[0].resolve();
  await pending;
  h.form.show();
  assert.equal(h.reads[1].date, TODAY);
  await h.finishRead({amount: 6, isWin: true});
  assert.equal(h.current().pickerDisabled, false);
  assert.equal(h.current().phase, 'ready');
  assert.equal(h.current().amountText, '+6');
  assert.equal(h.navigations.length, 0);
  assert.equal(h.writes.length, 1);
});

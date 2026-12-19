import { getIdentityScope, isCurrentIdentityScope } from '../../api/client';
import { getRecord, addRecord, subscribeIdentity } from '../../features/win_loss/repository';
import { createRecordForm, initialRecordForm, type RecordFormView } from '../../features/win_loss/record-form';
import { currentNavigationVersion } from '../../shared/app-session';
import { getShareAppMessage } from '../../shared/share';
import { today } from '../../utils/date';

const forms = new WeakMap<object, ReturnType<typeof createRecordForm>>();

function confirm(content: string) {
  return new Promise<boolean>(resolve => wx.showModal({
    title: '确认记账日期', content,
    confirmText: '确认保存', cancelText: '再看看',
    success: result => resolve(result.confirm),
    fail: () => resolve(false)
  }));
}

function openCalendar(date: string, failed: () => void) {
  // 只传定位日期。列表和金额仍取自账本。
  try { wx.setStorageSync('calendar_target_month', date); }
  catch { /* 记账已成功，定位失败也继续跳转。 */ }
  wx.showToast({title: '记好了', icon: 'success'});
  try { wx.switchTab({url: '/pages/calendar/calendar', fail: failed}); }
  catch { failed(); }
}

Page({
  data: {
    ...initialRecordForm(today()),
    keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '删除']
  },
  onLoad(options) {
    let previous: RecordFormView | undefined;
    const form = createRecordForm({
      today, getRecord, addRecord, subscribeIdentity,
      getIdentityScope, isCurrentIdentityScope, currentNavigationVersion,
      confirm, openCalendar,
      notify: title => wx.showToast({title, icon: 'none'}),
      publish: view => {
        // 数字键连按只更新金额展示，不重复下发日期滚轮。
        const patch: Record<string, unknown> = {};
        for (const key of Object.keys(view) as (keyof RecordFormView)[]) {
          if (previous?.[key] !== view[key]) patch[key] = view[key];
        }
        previous = view;
        if (Object.keys(patch).length) this.setData(patch);
      }
    }, options.date);
    forms.set(this, form);
  },
  onShow() { forms.get(this)?.show(); },
  onHide() { forms.get(this)?.hide(); },
  onUnload() {
    forms.get(this)?.dispose();
    forms.delete(this);
  },
  onShareAppMessage() { return getShareAppMessage(); },
  resetPicker() { forms.get(this)?.resetPicker(); },
  changeColumn(event: WechatMiniprogram.PickerColumnChange) {
    forms.get(this)?.changeColumn(event.detail.column, event.detail.value);
  },
  confirmPicker(event: WechatMiniprogram.CustomEvent<{value: number[]}>) {
    forms.get(this)?.confirmPicker(event.detail.value.map(Number));
  },
  chooseWin() { forms.get(this)?.selectResult(true); },
  chooseLoss() { forms.get(this)?.selectResult(false); },
  pressKey(event: WechatMiniprogram.BaseEvent) {
    forms.get(this)?.pressKey(String(event.currentTarget.dataset.key));
  },
  retry() { forms.get(this)?.retry(); },
  save() { void forms.get(this)?.save(); },
  blockInput() { /* 保存期间拦截遮罩上的触摸。 */ }
});

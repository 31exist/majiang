import { createCalendarController } from '../../features/win_loss/calendar-controller';
import { calendarView, type CalendarView } from '../../features/win_loss/calendar-model';
import { getMonthMap, refreshRecordSnapshot, subscribeIdentity, subscribeSnapshot } from '../../features/win_loss/repository';
import { today } from '../../utils/date';
import { getShareAppMessage } from '../../shared/share';

const controllers = new WeakMap<object, ReturnType<typeof createCalendarController>>();

Page({
  data: calendarView(today()),
  onLoad() {
    controllers.set(this, createCalendarController({
      today, now: Date.now, read: getMonthMap, check: refreshRecordSnapshot, subscribeIdentity, subscribeSnapshot,
      publish: view => {
        const patch: Partial<CalendarView> = {};
        // 相同快照后台检查通过时，不再向视图层重复发送整张月历。
        for (const [key, value] of Object.entries(view)) {
          const previous = this.data[key as keyof CalendarView];
          if (value !== previous && (!Array.isArray(value) || JSON.stringify(value) !== JSON.stringify(previous))) {
            Object.assign(patch, { [key]: value });
          }
        }
        if (Object.keys(patch).length) this.setData(patch);
      },
      stopRefresh: () => wx.stopPullDownRefresh(),
      open: date => wx.navigateTo({ url: '/pages/record/record?date=' + date }),
      future: () => wx.showModal({
        title: '记账日期提醒', content: '还没到这一天，暂时不能记账', showCancel: false, confirmText: '知道了',
      }),
    }));
  },
  onShow() {
    let target: unknown, showLunar: unknown;
    try {
      target = wx.getStorageSync('calendar_target_month');
      if (target) wx.removeStorageSync('calendar_target_month');
    } catch {}
    try { showLunar = wx.getStorageSync('calendar_showLunar'); } catch {}
    void controllers.get(this)?.show(target, showLunar);
  },
  onHide() { controllers.get(this)?.hide(); },
  onUnload() {
    controllers.get(this)?.dispose();
    controllers.delete(this);
  },
  onPullDownRefresh() { void controllers.get(this)?.refresh(); },
  onShareAppMessage() { return getShareAppMessage(); },
  retry() { void controllers.get(this)?.refresh(); },
  onCellTap(event: WechatMiniprogram.BaseEvent) {
    const date = event.currentTarget.dataset.date;
    if (typeof date === 'string') controllers.get(this)?.tap(date);
  },
  onCalendarTouchStart(event: WechatMiniprogram.Touch) { controllers.get(this)?.touchStart(event.touches); },
  onCalendarTouchEnd(event: WechatMiniprogram.Touch) { void controllers.get(this)?.touchEnd(event.changedTouches[0]); },
  cancelCalendarSwipe() { controllers.get(this)?.cancelSwipe(); },
  openOverview() { wx.navigateTo({ url: '/pages/calendar-overview/calendar-overview' }); },
  backToToday() { void controllers.get(this)?.backToToday(); },
  toggleLunar(event: WechatMiniprogram.SwitchChange) {
    controllers.get(this)?.setLunar(event.detail.value);
    try { wx.setStorageSync('calendar_showLunar', event.detail.value); }
    catch { wx.showToast({ title: '农历设置未保存', icon: 'none' }); }
  },
});

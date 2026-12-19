import { createOverviewController, initialCards, type Measurement, type OverviewCards } from '../../features/win_loss/calendar-overview';
import { weekNames } from '../../features/win_loss/calendar-model';
import { getMonthMaps, refreshRecordSnapshot, subscribeSnapshot, subscribeIdentity } from '../../features/win_loss/repository';
import { getShareAppMessage } from '../../shared/share';
import { today } from '../../utils/date';

const controllers = new WeakMap<object, ReturnType<typeof createOverviewController>>();
function screen() {
  try { return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync(); }
  catch { return { windowWidth: 375, windowHeight: 650 }; }
}

function measure(): Promise<Measurement | undefined> {
  return new Promise(resolve => {
    wx.createSelectorQuery().select('.month-grid').boundingClientRect().select('.mini-month').boundingClientRect()
      .exec(([grid, card]) => resolve(grid && card ? { top: grid.top, height: card.height } : undefined));
  });
}
function bottom(): Promise<number | undefined> {
  return new Promise(resolve => {
    wx.createSelectorQuery().select('.month-grid').boundingClientRect().exec(([grid]) => resolve(grid?.bottom));
  });
}
function back() {
  wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/calendar/calendar' }) });
}

Page({
  data: { cards: initialCards(today(), screen()), weekNames },
  onLoad() {
    const publish = (cards: OverviewCards) => {
      // 初次测量可能收短列表；翻页及后台检查只传新增或变化的月卡。
      if (cards.length < this.data.cards.length) { this.setData({ cards }); return; }
      const patch: Record<string, OverviewCards[number]> = {};
      cards.forEach((card, index) => {
        if (JSON.stringify(this.data.cards[index]) !== JSON.stringify(card)) patch['cards[' + index + ']'] = card;
      });
      if (Object.keys(patch).length) this.setData(patch);
    };
    controllers.set(this, createOverviewController({
      today, screen, measure, bottom, read: getMonthMaps, check: refreshRecordSnapshot,
      subscribeSnapshot, subscribeIdentity, publish, stopRefresh: () => wx.stopPullDownRefresh(),
      open(key) {
        try { wx.setStorageSync('calendar_target_month', key); }
        catch { wx.showToast({ title: '未能切换月份，请重试', icon: 'none' }); return; }
        back();
      },
    }));
  },
  onShow() { void controllers.get(this)?.show(); },
  onReady() { void controllers.get(this)?.prepare(); },
  onHide() { controllers.get(this)?.hide(); },
  onUnload() {
    controllers.get(this)?.dispose();
    controllers.delete(this);
  },
  onPullDownRefresh() { void controllers.get(this)?.refresh(); },
  onShareAppMessage() { return getShareAppMessage(); },
  onReachBottom() { void controllers.get(this)?.nextPage(); },
  onPageScroll({ scrollTop }) { controllers.get(this)?.pageScroll(scrollTop); },
  beginScroll(event: WechatMiniprogram.Touch) { controllers.get(this)?.beginGesture(event.touches[0]?.clientY); },
  allowPagination() { controllers.get(this)?.moveGesture(); },
  cancelScroll() { controllers.get(this)?.beginGesture(); },
  finishScroll(event: WechatMiniprogram.Touch) { void controllers.get(this)?.endGesture(event.changedTouches[0]?.clientY); },
  onMonthTap(event: WechatMiniprogram.BaseEvent) {
    const key = event.currentTarget.dataset.key;
    if (typeof key === 'string') void controllers.get(this)?.open(key);
  },
  goBack: back,
});

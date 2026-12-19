import { createHomeController, initialHomeView } from '../../features/home/controller';
import { readStatsRange, saveStatsRange } from '../../features/home/stats-range';
import { drawBlessing } from '../../features/home/easter-random';
import {
  getSnapshotStats, refreshRecordSnapshot, subscribeSnapshot, subscribeIdentity
} from '../../features/win_loss/repository';
import { today } from '../../utils/date';
import { getShareAppMessage } from '../../shared/share';

interface HomeContext {
  controller: ReturnType<typeof createHomeController>;
  unsubscribe(): void;
  openingRecord: boolean;
}
const contexts = new WeakMap<object, HomeContext>();

Page({
  data: initialHomeView(),
  onLoad() {
    const controller = createHomeController({
      getStats: getSnapshotStats, check: refreshRecordSnapshot,
      readRange: readStatsRange, saveRange: saveStatsRange, draw: drawBlessing,
      publish: patch => this.setData(patch),
      stopRefresh: () => wx.stopPullDownRefresh(),
      notify: title => wx.showToast({ title, icon: 'none' })
    });
    const offSnapshot = subscribeSnapshot(() => controller.refresh());
    const offIdentity = subscribeIdentity(() => controller.resetIdentity());
    contexts.set(this, {
      controller, openingRecord: false,
      unsubscribe() { offSnapshot(); offIdentity(); }
    });
  },
  onShow() {
    const context = contexts.get(this);
    if (!context) return;
    context.openingRecord = false;
    context.controller.show();
  },
  onHide() {
    const context = contexts.get(this);
    if (!context) return;
    context.openingRecord = false;
    context.controller.hide();
  },
  onUnload() {
    const context = contexts.get(this);
    context?.unsubscribe();
    context?.controller.dispose();
    contexts.delete(this);
  },
  onShareAppMessage() { return getShareAppMessage(); },
  onPullDownRefresh() { contexts.get(this)?.controller.refresh(true); },
  retry() { contexts.get(this)?.controller.refresh(true); },
  goRecord() {
    const context = contexts.get(this);
    if (!context || context.openingRecord) return;
    context.openingRecord = true;
    wx.navigateTo({
      url: '/pages/record/record?date=' + today(),
      fail: () => {
        if (!context.openingRecord || !contexts.has(this)) return;
        context.openingRecord = false;
        wx.showToast({ title: '页面暂时无法打开，请重试', icon: 'none' });
      }
    });
  },
  tapRedTile() { contexts.get(this)?.controller.tapRedTile(); },
  hideBlessing() { contexts.get(this)?.controller.hideBlessing(); },
  toggleMetric(event: WechatMiniprogram.BaseEvent) {
    contexts.get(this)?.controller.toggleMetric(event.currentTarget.dataset.key);
  },
  openRangeSettings() { contexts.get(this)?.controller.openRangeSettings(); },
  closeRangeSettings() { contexts.get(this)?.controller.closeRangeSettings(); },
  showRangeInfo() {
    const content = contexts.get(this)?.controller.rangeInfo();
    if (content) wx.showModal({ title: '累计输赢统计范围', content, showCancel: false, confirmText: '知道了' });
  },
  selectAllHistory() { contexts.get(this)?.controller.setDraftDate(''); },
  selectDate(event: WechatMiniprogram.PickerChange) {
    contexts.get(this)?.controller.setDraftDate(event.detail.value);
  },
  selectRangeTag(event: WechatMiniprogram.BaseEvent) {
    contexts.get(this)?.controller.selectRangeTag(event.currentTarget.dataset.id);
  },
  applyRange() { contexts.get(this)?.controller.applyRange(); },
  stopPropagation() { /* 阻止面板内部点击冒泡到遮罩。 */ }
});

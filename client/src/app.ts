import { markAppHidden, consumeReturnHome } from './shared/app-session';

function clearCalendarTarget() {
  try { wx.removeStorageSync('calendar_target_month'); }
  catch { console.warn('[app] 清理月份跳转失败'); }
}

App({
  onLaunch: clearCalendarTarget,
  onHide() {
    markAppHidden();
    clearCalendarTarget();
  },
  onShow() {
    if (!consumeReturnHome()) return;
    const pages = getCurrentPages();
    if (pages.length && pages[pages.length - 1].route !== 'pages/index/index') {
      wx.switchTab({ url: '/pages/index/index', fail: () => console.warn('[app] 返回首页失败') });
    }
  }
});

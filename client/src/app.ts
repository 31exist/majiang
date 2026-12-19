import { LEGACY_AUTH_STORAGE_KEY } from './config/backend';
import { markAppHidden, consumeReturnHome } from './shared/app-session';

function clearCalendarTarget() {
  try { wx.removeStorageSync('calendar_target_month'); }
  catch { console.warn('[app] 清理月份跳转失败'); }
}

App({
  onLaunch() {
    clearCalendarTarget();
    // 旧版会写入会话，但每次冷启动都重新登录。仅清理当前环境的旧凭据。
    try { wx.removeStorageSync(LEGACY_AUTH_STORAGE_KEY); } catch { /* 存储不可用不影响登录。 */ }
  },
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

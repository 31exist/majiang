<script>
	import { CLOUD_ENV } from './utils/cloud-config.js';
	import { markAppHidden, consumeReturnHome } from './utils/app-session.js';
	import { verifyRecordSnapshotVersion } from './utils/record-snapshot.js';
	function clearCalendarTarget() {
		try { uni.removeStorageSync('calendar_target_month'); }
		catch (error) { console.warn('[app] 清理月份跳转失败:', error); }
	}
	export default {
		onHide() { markAppHidden(); clearCalendarTarget(); },
		onShow() {
			setTimeout(() => verifyRecordSnapshotVersion(), 300);
			if (!consumeReturnHome()) return;
			const pages = getCurrentPages();
			if (!pages.length || pages[pages.length - 1].route === 'pages/index/index') return;
			uni.switchTab({ url: '/pages/index/index', fail: error => console.warn('[app] 返回首页失败:', error) });
		},
		onLaunch: function() {
			clearCalendarTarget();
			// #ifdef MP-WEIXIN
			try {
				if (typeof wx !== 'undefined' && wx.cloud) {
					wx.cloud.init({ env: CLOUD_ENV, traceUser: true });
				}
			} catch (e) {
				console.warn('[云开发] 初始化失败:', e);
			}
			// #endif
		}
	}
</script>

<style>
@import './styles/theme.css';
@import './styles/tag-font.css';
</style>

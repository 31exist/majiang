<script>
	import { markAppHidden, consumeReturnHome } from './utils/app-session.js';
	function clearCalendarTarget() {
		try { uni.removeStorageSync('calendar_target_month'); }
		catch (error) { console.warn('[app] 清理月份跳转失败:', error); }
	}
	export default {
		onHide() { markAppHidden(); clearCalendarTarget(); },
		onShow() {
			if (!consumeReturnHome()) return;
			const pages = getCurrentPages();
			if (!pages.length || pages[pages.length - 1].route === 'pages/index/index') return;
			uni.switchTab({ url: '/pages/index/index', fail: error => console.warn('[app] 返回首页失败:', error) });
		},
		onLaunch: function() {
			clearCalendarTarget();
		}
	}
</script>

<style>
@import './styles/theme.css';
@import './styles/tag-font.css';
</style>

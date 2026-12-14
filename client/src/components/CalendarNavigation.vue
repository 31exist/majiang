<template>
  <view class="navigation-spacer" :style="{ height: metrics.totalHeight + 'px' }">
    <view class="calendar-navigation" :style="{ height: metrics.totalHeight + 'px' }">
      <view class="navigation-row" :style="{ top: metrics.top + 'px', height: metrics.height + 'px' }">
        <button v-if="back" class="navigation-back" aria-label="返回单月日历" hover-class="navigation-back-pressed" @tap="goBack"><view class="back-chevron" /></button>
        <text class="navigation-title" :style="titleStyle" role="heading">{{ title }}</text>
      </view>
    </view>
  </view>
</template>
<script>
import { calendarNavigationMetrics } from '@/utils/calendar-navigation.js';
function readMetrics() {
  let info = {}, capsule = {};
  try { info = typeof uni.getWindowInfo === 'function' ? uni.getWindowInfo() : uni.getSystemInfoSync(); } catch (_) {}
  try { capsule = uni.getMenuButtonBoundingClientRect() || {}; } catch (_) {}
  return calendarNavigationMetrics(info, capsule);
}
export default {
  props: { title: { type: String, required: true }, back: Boolean },
  data() { return { metrics: readMetrics() }; },
  computed: {
    titleStyle() {
      const units = Array.from(this.title).reduce((sum, char) => sum + (/\d/.test(char) ? .6 : 1), 0);
      return { width: this.metrics.titleWidth + 'px', fontSize: Math.min(22, this.metrics.titleWidth / Math.max(units, 5.6)) + 'px' };
    }
  },
  methods: {
    goBack() { uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/calendar/calendar' }) }); }
  }
};
</script>
<style scoped>
.navigation-spacer { flex-shrink: 0; }
.calendar-navigation { position: fixed; top: 0; left: 0; right: 0; z-index: 30; background: var(--color-background, #fff); }
.navigation-row { position: absolute; left: 0; right: 0; display: flex; justify-content: center; align-items: center; }
.navigation-title { display: block; text-align: center; color: #25282d; font-weight: 600; line-height: 1.25; white-space: nowrap; }
.navigation-back { position: absolute; left: 8px; top: 50%; transform: translateY(-50%); width: 44px; height: 44px; margin: 0; padding: 0; display: flex; align-items: center; justify-content: center; background: transparent; border: 0; border-radius: 50%; }
.navigation-back::after { border: 0; }
.navigation-back-pressed { background: #f3f3f3; }
.back-chevron { width: 11px; height: 11px; border-left: 2px solid #25282d; border-bottom: 2px solid #25282d; transform: rotate(45deg); }
</style>

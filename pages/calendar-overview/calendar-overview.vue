<template>
  <view class="overview-page" @touchmove="allowPagination">
    <view class="overview-heading">
      <text class="overview-title">多月日历</text>
      <button class="back-button" hover-class="button-pressed" @tap="backToMonth">返回单月</button>
    </view>
    <view class="month-grid">
      <button v-for="card in cards" :key="card.key" class="mini-month" :aria-label="monthLabel(card)" :aria-busy="card.status === 'loading'" hover-class="month-pressed" @tap="onMonthTap(card.key)">
        <view class="mini-heading">
          <text class="mini-month-name"><text class="mini-year">{{ card.year }}年 </text>{{ card.month }}月</text>
          <text class="mini-total" :class="card.status === 'ready' ? amountClass(card.total) : 'neutral'">{{ card.status === 'ready' ? card.money.text + '元' : '--' }}</text>
        </view>
        <view class="mini-calendar">
          <view class="week-row"><text v-for="day in weekNames" :key="day" class="week-cell">{{ day }}</text></view>
          <view class="date-grid" aria-hidden="true">
            <view v-for="(cell, index) in card.grid" :key="index" class="date-slot">
              <view class="mini-cell" :class="cellClass(cell)">
                <text class="cell-day">{{ cell.day }}</text>
                <text class="cell-result" :class="cell.record ? amountClass(cell.record.signed) : ''">{{ cell.record ? resultText(cell.record.signed) : '' }}</text>
              </view>
            </view>
          </view>
          <view v-if="card.status !== 'ready'" class="month-status" aria-live="polite">
            <template v-if="card.status === 'loading'"><view class="query-spinner"></view><text>正在查询…</text></template>
            <template v-else><text>查询失败</text><text>点此重试</text></template>
          </view>
        </view>
      </button>
    </view>
  </view>
</template>

<script>
import { getMonthMap, today } from '@/utils/storage.js';
import { invalidateAccountCache, isCacheInvalidated } from '@/utils/api.js';
import { formatMoney } from '@/utils/money.js';
import { overviewMonths, overviewGrid, overviewPageSize } from '@/utils/calendar-overview.js';

function windowMetrics() {
  try { return typeof uni.getWindowInfo === 'function' ? uni.getWindowInfo() : uni.getSystemInfoSync(); }
  catch (error) { return { windowWidth: 375, windowHeight: 650 }; }
}

function estimatedPageSize() {
  const { windowWidth, windowHeight } = windowMetrics();
  const scale = windowWidth / 750;
  return overviewPageSize(windowHeight, 44 + 52 * scale, 228 + 124 * scale, 20 * scale);
}

export default {
  data() {
    const todayDate = today();
    const pageSize = estimatedPageSize();
    return {
      todayDate, weekNames: ['一', '二', '三', '四', '五', '六', '日'],
      months: overviewMonths(todayDate).map(item => ({ ...item, dateMap: {}, status: 'loading' })),
      pageSize, shownCount: pageSize, layoutReady: false, unloaded: false,
      requestId: 0, active: true, loadingBatch: false, pendingMore: false, scrollTop: 0, canLoadMore: false
    };
  },
  computed: {
    cards() {
      return this.months.slice(0, this.shownCount).map(item => {
        const total = item.status === 'ready' ? Object.values(item.dateMap).reduce((sum, record) => sum + record.signed, 0) : null;
        return { ...item, total, money: total === null ? null : formatMoney(total, true), grid: overviewGrid(item.year, item.month, item.dateMap) };
      });
    }
  },
  onShow() { this.active = true; if (this.layoutReady) this.refresh(); },
  onReady() { this.prepareLayout(); },
  onHide() { this.active = false; this.requestId++; this.loadingBatch = false; this.pendingMore = false; this.canLoadMore = false; },
  onUnload() { this.unloaded = true; this.active = false; this.requestId++; },
  onPageScroll({ scrollTop }) { if (scrollTop > this.scrollTop) this.canLoadMore = true; this.scrollTop = scrollTop; },
  onReachBottom() {
    if (!this.layoutReady || !this.canLoadMore || this.shownCount >= this.months.length) return;
    this.canLoadMore = false;
    if (this.loadingBatch) { this.pendingMore = true; return; }
    return this.loadMore();
  },
  onPullDownRefresh() { invalidateAccountCache(); if (this.layoutReady) this.refresh(); else uni.stopPullDownRefresh(); },
  methods: {
    allowPagination() { if (this.active && this.layoutReady) this.canLoadMore = true; },
    async prepareLayout() {
      const pageSize = await this.measurePageSize();
      if (this.unloaded) return;
      this.pageSize = pageSize; this.layoutReady = true;
      await this.refresh(true);
    },
    measurePageSize() {
      const fallback = estimatedPageSize();
      return new Promise(resolve => {
        if (typeof uni.createSelectorQuery !== 'function') { resolve(fallback); return; }
        try {
          const { windowWidth, windowHeight } = windowMetrics();
          uni.createSelectorQuery().in(this).select('.month-grid').boundingClientRect().select('.mini-month').boundingClientRect().exec(rects => {
            const [grid, card] = rects || [];
            resolve(grid && card ? overviewPageSize(windowHeight, grid.top, card.height, 20 * windowWidth / 750) : fallback);
          });
        } catch (error) { resolve(fallback); }
      });
    },
    isCurrent(request) { return this.active && request === this.requestId; },
    async refresh(reset = false) {
      if (!this.active) return;
      const request = ++this.requestId;
      this.pendingMore = false; this.canLoadMore = false;
      this.todayDate = today();
      const months = overviewMonths(this.todayDate);
      this.shownCount = Math.min(months.length, reset ? this.pageSize : Math.max(this.pageSize, this.shownCount));
      this.months = months.map((item, index) => ({ ...item, dateMap: {}, status: index < this.shownCount ? 'loading' : 'idle' }));
      this.loadingBatch = true;
      try { await this.fetchMonths(this.months.slice(0, this.shownCount), request); }
      finally {
        if (this.isCurrent(request)) { uni.stopPullDownRefresh(); await this.finishBatch(request); }
      }
    },
    async fetchMonths(entries, request) {
      let next = 0;
      const worker = async () => {
        while (next < entries.length && this.isCurrent(request)) {
          const entry = entries[next++];
          await this.fetchMonth(entry, request);
        }
      };
      // Reuse per-month cache/deduplication, with at most three batch queries in flight.
      await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker));
    },
    async fetchMonth(entry, request) {
      if (!this.isCurrent(request)) return;
      entry.status = 'loading'; entry.dateMap = {};
      try {
        const result = await getMonthMap(entry.year, entry.month);
        if (!this.isCurrent(request)) return;
        entry.dateMap = result; entry.status = 'ready';
      } catch (error) {
        if (!this.isCurrent(request)) return;
        entry.status = 'error';
        if (!isCacheInvalidated(error)) console.warn('[calendar-overview] getMonthList failed:', error);
      }
    },
    async loadMore() {
      if (!this.active || !this.layoutReady || this.loadingBatch || this.shownCount >= this.months.length) return;
      const request = this.requestId;
      const start = this.shownCount;
      this.shownCount = Math.min(start + this.pageSize, this.months.length);
      this.loadingBatch = true;
      try { await this.fetchMonths(this.months.slice(start, this.shownCount), request); }
      finally { await this.finishBatch(request); }
    },
    async finishBatch(request) {
      if (!this.isCurrent(request)) return;
      this.loadingBatch = false;
      // A fast scroll during loading must not lose the request for the next page.
      if (this.pendingMore) { this.pendingMore = false; await this.loadMore(); }
    },
    onMonthTap(key) {
      const entry = this.months.find(item => item.key === key);
      if (!entry || !this.active) return;
      if (entry.status === 'error') return this.fetchMonth(entry, this.requestId);
      if (entry.status !== 'ready') return;
      try { uni.setStorageSync('calendar_target_month', entry.key); }
      catch (error) { uni.showToast({ title: '未能切换月份，请重试', icon: 'none' }); return; }
      this.backToMonth();
    },
    backToMonth() {
      uni.navigateBack({ delta: 1, fail: () => uni.switchTab({ url: '/pages/calendar/calendar' }) });
    },
    monthLabel(card) {
      const label = `${card.year}年${card.month}月`;
      if (card.status === 'loading') return label + '，正在查询';
      if (card.status !== 'ready') return label + '，查询失败，点击重试';
      return label + '，净输赢' + formatMoney(card.total).text + '元，点击查看单月详情';
    },
    resultText(value) { return value > 0 ? '赢' : value < 0 ? '输' : '平'; },
    amountClass(value) { return value > 0 ? 'pos' : value < 0 ? 'neg' : 'zero'; },
    cellClass(cell) {
      return [cell.isEmpty ? 'empty-cell' : '', cell.date > this.todayDate ? 'future-cell' : '', cell.date === this.todayDate ? 'is-today' : '', cell.record ? cell.record.signed > 0 ? 'has-win' : cell.record.signed < 0 ? 'has-loss' : 'has-zero' : ''];
    }
  }
};
</script>

<style scoped>
.overview-page { box-sizing: border-box; min-height: 100vh; padding: 28rpx 24rpx 40rpx; background: var(--color-background); color: var(--color-text); }
button::after { border: 0; }
.overview-heading { display: flex; min-height: 44px; align-items: center; justify-content: space-between; gap: 16rpx; }
.overview-title { font-size: var(--font-month-title); font-weight: 700; }
.back-button { min-height: 44px; margin: 0; padding: 12rpx 20rpx; border: 2rpx solid #efd8c8; border-radius: 44rpx; font-size: var(--font-body); font-weight: 600; line-height: 1.5; color: #a3322b; background: #fae4d7; }
.button-pressed { opacity: .7; }
.month-grid { display: flex; flex-wrap: wrap; gap: 20rpx 16rpx; margin-top: 24rpx; }
.mini-month { box-sizing: border-box; width: calc((100% - 16rpx) / 2); min-width: 0; margin: 0; padding: 20rpx 10rpx 12rpx; border: 2rpx solid var(--color-border); border-radius: var(--radius-card); background: var(--color-surface); box-shadow: var(--shadow-card); color: var(--color-text); text-align: left; line-height: 1.3; }
.month-pressed { background: #fff0e3; }
.mini-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 4rpx; min-height: 56rpx; padding: 0 4rpx; }
.mini-month-name { flex-shrink: 0; font-size: 36rpx; font-weight: 700; }
.mini-year { font-size: 11px; font-weight: 400; color: var(--color-text-secondary); }
.mini-total { font-size: 12px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
.mini-calendar { position: relative; }
.week-row { display: flex; margin-bottom: 8rpx; }
.week-cell { width: 14.285714%; text-align: center; color: var(--color-text-secondary); font-size: 11px; line-height: 24px; }
.date-grid { display: flex; flex-wrap: wrap; }
.date-slot { width: 14.285714%; box-sizing: border-box; padding: 2rpx 1rpx; }
.mini-cell { box-sizing: border-box; min-height: 34px; display: flex; flex-direction: column; align-items: center; justify-content: center; border: 1px solid transparent; border-radius: 8rpx; font-variant-numeric: tabular-nums; }
.cell-day { font-size: 13px; line-height: 17px; font-weight: 600; }
.cell-result { height: 13px; font-size: 11px; line-height: 13px; font-weight: 600; }
.empty-cell { visibility: hidden; }
.future-cell { color: var(--color-disabled-text); }
.has-win { background: #fff1ed; }
.has-loss { background: #eef5eb; }
.has-zero { background: #f8f3ed; }
.is-today { border-color: #b77a45; }
.pos { color: var(--color-win); }
.neg { color: var(--color-loss); }
.zero { color: var(--color-zero); }
.neutral { color: var(--color-text-secondary); }
.month-status { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12rpx; border-radius: 16rpx; background: rgba(255,252,248,.9); color: #a64135; font-size: var(--font-caption); }
.query-spinner { width: 36rpx; height: 36rpx; box-sizing: border-box; border: 3rpx solid #eac8b8; border-top-color: var(--color-brand); border-radius: 50%; animation: query-spin .95s linear infinite; }
@keyframes query-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .query-spinner { animation: none; } }
</style>

<template>
  <view class="overview-page" @touchstart="beginScroll" @touchmove="allowPagination" @touchend="finishScroll" @touchcancel="cancelScroll">
    <view class="overview-heading">
      <text class="overview-title">多月日历</text>
      <button class="calendar-action" hover-class="calendar-action-pressed" @tap="backToMonth">返回单月</button>
    </view>
    <view class="month-grid">
      <button v-for="card in cards" :key="card.key" class="mini-month" :aria-label="monthLabel(card)" :aria-busy="card.status === 'loading'" hover-class="month-pressed" @tap="onMonthTap(card.key)">
        <view class="mini-heading">
          <text class="mini-month-name">{{ card.year }}年{{ card.month }}月</text>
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
import { getShareAppMessage } from '@/utils/share.js';
import { getMonthMaps, today, refreshRecordSnapshot } from '@/utils/storage.js';
import { overviewMonths, overviewGrid, overviewPageSize } from '@/utils/calendar-overview.js';

function monthAmountText(value) { return value > 0 ? '+' + value : String(value); }

function windowMetrics() {
  try { return typeof uni.getWindowInfo === 'function' ? uni.getWindowInfo() : uni.getSystemInfoSync(); }
  catch (error) { return { windowWidth: 375, windowHeight: 650 }; }
}

function pairHeights(months, scale, overhead) {
  const heights = [];
  for (let index = 0; index < months.length; index += 2) {
    const rows = Math.max(...months.slice(index, index + 2).map(item => overviewGrid(item.year, item.month).length / 7));
    heights.push(overhead + rows * (40 + 4 * scale));
  }
  return heights;
}

function estimatedPageSize() {
  const { windowWidth, windowHeight } = windowMetrics();
  const scale = windowWidth / 750;
  return overviewPageSize(windowHeight, 44 + 52 * scale, pairHeights(overviewMonths(today()), scale, 66 + 36 * scale), 20 * scale);
}

export default {
  data() {
    const todayDate = today();
    const pageSize = estimatedPageSize();
    return {
      todayDate, weekNames: ['一', '二', '三', '四', '五', '六', '日'],
      months: overviewMonths(todayDate).map(item => ({ ...item, dateMap: {}, status: 'loading' })),
      pageSize, shownCount: pageSize, layoutReady: false, unloaded: false,
      requestId: 0, active: true, loadingBatch: false, pendingMore: false, scrollTop: 0, canLoadMore: false, touchStartY: null
    };
  },
  computed: {
    cards() {
      const cards = this.months.slice(0, this.shownCount).map(item => {
        const total = item.status === 'ready' ? Object.values(item.dateMap).reduce((sum, record) => sum + record.signed, 0) : null;
        return { ...item, total, money: total === null ? null : { text: monthAmountText(total) }, grid: overviewGrid(item.year, item.month, item.dateMap) };
      });
      // Align each pair using dates known before amounts load; avoid unused full weeks.
      return cards.map((card, index) => {
        const partner = cards[index ^ 1];
        const length = Math.max(card.grid.length, partner ? partner.grid.length : 0);
        const padding = Array.from({ length: length - card.grid.length }, () => ({ isEmpty: true, date: '', day: '', record: null }));
        return { ...card, grid: card.grid.concat(padding) };
      });
    }
  },
  onShareAppMessage() { return getShareAppMessage(); },
  onLoad() {
    this.snapshotUpdatedHandler = () => { if (this.active && this.layoutReady) this.refresh(); };
    this.snapshotIdentityHandler = () => { this.requestId++; this.months = this.months.map(item => ({ ...item, dateMap: {}, status: 'loading' })); if (this.active && this.layoutReady) this.refresh(); };
    if (typeof uni.$on === 'function') { uni.$on('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$on('record-snapshot-identity-changed', this.snapshotIdentityHandler); }
  },
  onShow() { this.active = true; if (this.layoutReady) this.refresh(false, true); },
  onReady() { this.prepareLayout(); },
  onHide() { this.active = false; this.requestId++; this.loadingBatch = false; this.pendingMore = false; this.canLoadMore = false; },
  onUnload() { if (typeof uni.$off === 'function') { uni.$off('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$off('record-snapshot-identity-changed', this.snapshotIdentityHandler); } this.unloaded = true; this.active = false; this.requestId++; },
  onPageScroll({ scrollTop }) { if (scrollTop > this.scrollTop) this.canLoadMore = true; this.scrollTop = scrollTop; },
  onReachBottom() { return this.requestNextPage(); },
  onPullDownRefresh() { if (this.layoutReady) this.refresh(false, true); else uni.stopPullDownRefresh(); },
  methods: {
    allowPagination() { if (this.active && this.layoutReady) this.canLoadMore = true; },
    beginScroll(event) { this.touchStartY = event.touches?.[0]?.clientY ?? null; },
    cancelScroll() { this.touchStartY = null; },
    finishScroll(event) {
      const start = this.touchStartY, end = event.changedTouches?.[0]?.clientY;
      this.touchStartY = null;
      if (!this.active || !this.layoutReady || !Number.isFinite(start) || !Number.isFinite(end) || start - end < 24 || this.shownCount >= this.months.length) return;
      const request = this.requestId, shown = this.shownCount;
      // A short first screen may not overflow enough to emit native reach-bottom.
      // Only an upward user gesture near the list end can request another page.
      if (typeof uni.createSelectorQuery !== 'function') return;
      uni.createSelectorQuery().in(this).select('.month-grid').boundingClientRect().exec(rects => {
        const bottom = rects?.[0]?.bottom;
        if (!this.isCurrent(request) || shown !== this.shownCount || !Number.isFinite(bottom)) return;
        if (bottom <= windowMetrics().windowHeight + 50) this.requestNextPage();
      });
    },
    requestNextPage() {
      if (!this.active || !this.layoutReady || !this.canLoadMore || this.shownCount >= this.months.length) return;
      this.canLoadMore = false;
      if (this.loadingBatch) { this.pendingMore = true; return; }
      return this.loadMore();
    },
    async prepareLayout() {
      const pageSize = await this.measurePageSize();
      if (this.unloaded) return;
      this.pageSize = pageSize; this.layoutReady = true;
      await this.refresh(true, true);
    },
    measurePageSize() {
      const fallback = estimatedPageSize();
      return new Promise(resolve => {
        if (typeof uni.createSelectorQuery !== 'function') { resolve(fallback); return; }
        try {
          const { windowWidth, windowHeight } = windowMetrics();
          uni.createSelectorQuery().in(this).select('.month-grid').boundingClientRect().select('.mini-month').boundingClientRect().exec(rects => {
            const [grid, card] = rects || [];
            if (!grid || !card) { resolve(fallback); return; }
            const scale = windowWidth / 750;
            const rows = this.cards[0]?.grid.length / 7;
            const overhead = card.height - rows * (40 + 4 * scale);
            resolve(overviewPageSize(windowHeight, grid.top, pairHeights(this.months, scale, overhead), 20 * scale));
          });
        } catch (error) { resolve(fallback); }
      });
    },
    isCurrent(request) { return this.active && request === this.requestId; },
    async refresh(reset = false, checkRemote = false) {
      if (!this.active) return;
      const request = ++this.requestId;
      this.pendingMore = false; this.canLoadMore = false;
      this.todayDate = today();
      const months = overviewMonths(this.todayDate);
      this.shownCount = Math.min(months.length, reset ? this.pageSize : Math.max(this.pageSize, this.shownCount));
      const previous = new Map(this.months.map(item => [item.key, item]));
      this.months = months.map((item, index) => ({ ...item, dateMap: previous.get(item.key)?.dateMap || {}, status: previous.get(item.key)?.status === 'ready' ? 'ready' : index < this.shownCount ? 'loading' : 'idle' }));
      this.loadingBatch = true;
      const validation = checkRemote ? refreshRecordSnapshot() : null;
      if (validation) validation.catch(() => {});
      try {
        await this.fetchMonths(this.months.slice(0, this.shownCount), request);
        if (validation) { await validation; if (this.isCurrent(request)) await this.fetchMonths(this.months.slice(0, this.shownCount), request); }
      } catch (_) {
        if (this.isCurrent(request)) this.months.slice(0, this.shownCount).forEach(item => { if (item.status !== 'ready') item.status = 'error'; });
      } finally {
        if (this.isCurrent(request)) { uni.stopPullDownRefresh(); await this.finishBatch(request); }
      }
    },
    async fetchMonths(entries, request) {
      if (!this.isCurrent(request)) return;
      entries.forEach(entry => { if (entry.status !== 'ready') entry.status = 'loading'; });
      try {
        const month2Map = await getMonthMaps(entries);
        if (!this.isCurrent(request)) return;
        entries.forEach(entry => { entry.dateMap = month2Map[entry.key]; entry.status = 'ready'; });
      } catch (error) {
        if (!this.isCurrent(request)) return;
        entries.forEach(entry => { entry.status = 'error'; });
        console.warn('[calendar-overview] snapshot calculation failed:', error);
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
      if (entry.status === 'error') return this.refresh(false, true);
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
      return label + '，净输赢' + monthAmountText(card.total) + '元，点击查看单月详情';
    },
    resultText(value) { return value > 0 ? '赢' : value < 0 ? '输' : '平'; },
    amountClass(value) { return value > 0 ? 'pos' : value < 0 ? 'neg' : 'zero'; },
    cellClass(cell) {
      return [cell.isEmpty ? 'empty-cell' : '', cell.date > this.todayDate ? 'future-cell' : '', cell.record ? cell.record.signed > 0 ? 'has-win' : cell.record.signed < 0 ? 'has-loss' : 'has-zero' : ''];
    }
  }
};
</script>

<style scoped>
.overview-page { box-sizing: border-box; min-height: 100vh; padding: 32rpx 24rpx 40rpx; background: var(--color-background); color: var(--color-text); }
button::after { border: 0; }
.overview-heading { display: flex; min-height: 44px; align-items: center; justify-content: space-between; gap: 16rpx; }
.overview-title { font-size: 44rpx; font-weight: 500; }
.month-grid { display: flex; flex-wrap: wrap; gap: 20rpx 16rpx; margin-top: 20rpx; }
.mini-month { box-sizing: border-box; width: calc((100% - 16rpx) / 2); min-width: 0; margin: 0; padding: 16rpx 8rpx 10rpx; border: 1rpx solid #ece5dd; border-radius: 24rpx; background: var(--color-surface); box-shadow: none; color: var(--color-text); text-align: left; line-height: 1.3; }
.month-pressed { background: #fff8f1; }
.mini-heading { display: flex; flex-wrap: wrap; align-content: flex-start; align-items: baseline; justify-content: space-between; gap: 0 6rpx; min-height: 42px; padding: 0 4rpx; margin-bottom: 4rpx; }
.mini-month-name { flex-shrink: 0; font-size: 15px; font-weight: 500; color: #4f4138; }
.mini-total { margin-left: auto; font-size: 16px; font-weight: 600; white-space: nowrap; font-family: var(--font-numbers); font-variant-numeric: tabular-nums; }
.mini-calendar { position: relative; }
.week-row { display: flex; margin-bottom: 4rpx; }
.week-cell { width: 14.285714%; text-align: center; color: var(--color-text-secondary); font-size: 12px; line-height: 24px; }
.date-grid { display: flex; flex-wrap: wrap; }
.date-slot { width: 14.285714%; box-sizing: border-box; padding: 2rpx 1rpx; }
.mini-cell { box-sizing: border-box; min-height: 40px; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 8rpx; font-variant-numeric: tabular-nums; }
.cell-day { font-size: 16px; line-height: 20px; font-weight: 400; color: #6e6158; font-family: var(--font-numbers); letter-spacing: -.2px; }
.cell-result { height: 16px; font-size: 13px; line-height: 16px; font-weight: 400; }
.empty-cell { visibility: hidden; }
.future-cell .cell-day { color: var(--color-text-meta); }
.has-win { background: #fff8f6; }
.has-loss { background: #f5f8f4; }
.has-zero { background: #fcfaf6; }
.pos { color: var(--color-win); }
.neg { color: var(--color-loss); }
.zero { color: var(--color-zero); }
.cell-result.pos { color: #9c554e; }
.cell-result.neg { color: #496e58; }
.cell-result.zero { color: #7b6756; }
.neutral { color: var(--color-text-secondary); }
.month-status { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12rpx; border-radius: 16rpx; background: rgba(255,255,255,.94); color: var(--color-text-secondary); font-size: var(--font-caption); }
.query-spinner { width: 36rpx; height: 36rpx; box-sizing: border-box; border: 3rpx solid #eac8b8; border-top-color: var(--color-brand); border-radius: 50%; animation: query-spin .95s linear infinite; }
@keyframes query-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .query-spinner { animation: none; } }
@media screen and (max-width: 350px) { .cell-day { font-size: 15px; } }
</style>

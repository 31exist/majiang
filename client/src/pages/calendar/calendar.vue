<template>
  <CalendarNavigation :title="`${year}年${month}月`" />
  <view class="calendar-page">
    <view class="calendar-tools">
      <view class="calendar-actions">
        <button class="calendar-action" hover-class="calendar-action-pressed" @tap="openOverview">查看多月</button>
        <button class="calendar-action" hover-class="calendar-action-pressed" @tap="backToToday">回到今天</button>
      </view>
      <label class="lunar-control"><text>农历</text><view class="lunar-switch"><switch :checked="showLunar" color="#c9362e" @change="toggleLunar" aria-label="显示农历" /></view></label>
    </view>
    <view class="calendar-card" :aria-busy="loading" @touchstart="onCalendarTouchStart" @touchend="onCalendarTouchEnd" @touchcancel="cancelCalendarSwipe">
      <view v-if="loading" class="calendar-loading-mask" aria-live="polite" @tap.stop="">
        <view class="calendar-loading-panel"><view class="query-icon"><view class="query-spinner"></view></view><text class="query-title">正在查询账目…</text></view>
      </view>
      <view class="week-row"><text v-for="day in weekNames" :key="day" class="week-cell">{{ day }}</text></view>
      <view class="date-grid">
        <view v-for="(cell, index) in grid" :key="index" class="date-slot">
          <button v-if="!cell.isEmpty" class="date-cell" :disabled="!isRecordableDate(cell.date)" :class="cellClass(cell)" hover-class="cell-pressed" :aria-label="cellLabel(cell)" @tap="onCellTap(cell)">
            <view v-if="cell.date === todayDate" class="today-dot"></view>
            <text class="cell-day">{{ cell.day }}</text>
            <text v-if="showLunar" class="cell-lunar">{{ shortLunar(cell.lunar) }}</text>
            <!-- 仅用于稳定字号放大后的行高，占位文字不可见，也不参与账目计算。 -->
            <view class="cell-money"><text class="cell-amount cell-amount-reserve small-amount" aria-hidden="true">+9999</text>
            <text class="cell-amount cell-amount-value" :class="[cell.record ? numClass(cell.record.signed) : '', cell.money && (cell.money.text.length > 6 || (cell.money.suffix && cell.money.text.length > 5)) ? 'tiny-amount' : cell.money && cell.money.text.length > 4 ? 'small-amount' : '']"><template v-if="cell.money">{{ cell.money.whole }}<text v-if="cell.money.fraction">.</text>{{ cell.money.fraction }}{{ cell.money.suffix }}</template></text>
            </view>
          </button>
        </view>
      </view>
    </view>
    <view class="month-summary">
      <text class="summary-label">{{ summaryLabel }}</text>
      <view class="summary-value"><text class="summary-amount" :class="[hasData ? numClass(monthTotal) : 'neutral', formattedMonthTotal.text.length > 6 ? 'summary-small' : '']">{{ hasData ? formattedMonthTotal.whole : '--' }}<text v-if="hasData && formattedMonthTotal.fraction" class="decimal-dot">.</text><text v-if="hasData">{{ formattedMonthTotal.fraction }}{{ formattedMonthTotal.suffix }}</text></text><text class="summary-unit">元</text></view>
    </view>
    <view class="calendar-footer">
    <button v-if="!loading && error" class="retry-button" @tap="refresh(true)">查询失败，点此重试</button>
    <text v-else class="calendar-hint" :class="{ 'hint-loading': loading }" :aria-hidden="loading">左右滑动换月，点日期记账</text>
    </view>
  </view>
</template>

<script>
import CalendarNavigation from '@/components/CalendarNavigation.vue';
import { getShareAppMessage } from '@/utils/share.js';
import { getMonthMap, buildMonthGrid, today, refreshRecordSnapshot } from '@/utils/storage.js';
import { MIN_RECORD_DATE } from '@/utils/date-picker.js';
import { formatMoney } from '@/utils/money.js';
export default {
  components: { CalendarNavigation },
  data() {
    const [year, month] = today().split('-').map(Number);
    return { selectedDate: '', year, month, todayDate: today(), weekNames: ['一','二','三','四','五','六','日'], dateMap: {}, loadedMonthKey: '', showLunar: true, loading: false, error: false, hasData: false, requestId: 0, pageVisible: false };
  },
  computed: {
    canGoPreviousMonth() { return `${this.year}-${String(this.month).padStart(2, '0')}` > MIN_RECORD_DATE.slice(0, 7); },
    canGoNextMonth() { return `${this.year}-${String(this.month).padStart(2, '0')}` < this.todayDate.slice(0, 7); },
    summaryLabel() { return `${this.year}-${String(this.month).padStart(2, '0')}` === this.todayDate.slice(0, 7) ? '本月总输赢' : '当月总输赢'; },
    formattedMonthTotal() { return formatMoney(this.monthTotal); },
    grid() {
      return buildMonthGrid(this.year, this.month, this.dateMap).map(cell => ({ ...cell, money: cell.record ? formatMoney(cell.record.signed, true) : null }));
    },
    monthTotal() { return Object.values(this.dateMap).reduce((sum, item) => sum + item.signed, 0); }
  },
  onShareAppMessage() { return getShareAppMessage(); },
  onLoad() {
    this.snapshotUpdatedHandler = () => { if (this.pageVisible) this.refresh(); };
    this.snapshotIdentityHandler = () => { this.requestId++; this.selectedDate = ''; this.dateMap = {}; this.loadedMonthKey = ''; this.hasData = false; if (this.pageVisible) this.refresh(); };
    if (typeof uni.$on === 'function') { uni.$on('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$on('record-snapshot-identity-changed', this.snapshotIdentityHandler); }
  },
  onShow() {
    this.pageVisible = true;
    this.todayDate = today();
    // Normal returns start at this month; an explicit month selection is one-shot.
    [this.year, this.month] = this.todayDate.split('-').map(Number);
    this.selectedDate = '';
    const target = uni.getStorageSync('calendar_target_month');
    if (target) {
      const [year, month] = String(target).split('-').map(Number);
      if (Number.isInteger(year) && Number.isInteger(month) && year >= Number(MIN_RECORD_DATE.slice(0, 4)) && month >= 1 && month <= 12 && `${year}-${String(month).padStart(2, '0')}` <= this.todayDate.slice(0, 7)) {
        this.year = year; this.month = month;
        const date = String(target);
        const day = Number(date.slice(8));
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= MIN_RECORD_DATE && date <= this.todayDate && day >= 1 && day <= new Date(year, month, 0).getDate()) this.selectedDate = date;
      }
      uni.removeStorageSync('calendar_target_month');
    }
    if (`${this.year}-${String(this.month).padStart(2, '0')}` < MIN_RECORD_DATE.slice(0, 7) || `${this.year}-${String(this.month).padStart(2, '0')}` > this.todayDate.slice(0, 7)) {
      [this.year, this.month] = this.todayDate.split('-').map(Number);
    }
    const monthKey = `${this.year}-${String(this.month).padStart(2, '0')}`;
    if (this.loadedMonthKey !== monthKey) { this.dateMap = {}; this.hasData = false; }
    const saved = uni.getStorageSync('calendar_showLunar');
    this.showLunar = typeof saved === 'boolean' ? saved : true;
    this.refresh(true);
  },
  onHide() { this.pageVisible = false; this.requestId++; },
  onPullDownRefresh() { this.refresh(true); },
  onUnload() { if (typeof uni.$off === 'function') { uni.$off('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$off('record-snapshot-identity-changed', this.snapshotIdentityHandler); } this.requestId++; },
  methods: {
    cancelCalendarSwipe() { this.calendarSwipeStart = null; },
    onCalendarTouchStart(event) {
      const touches = event.touches || [];
      this.calendarSwipeStart = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY, at: Date.now() } : null;
    },
    onCalendarTouchEnd(event) {
      const start = this.calendarSwipeStart;
      this.cancelCalendarSwipe();
      const touch = event.changedTouches && event.changedTouches[0];
      if (!start || !touch || Date.now() - start.at > 900) return;
      const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      this.suppressDateTapUntil = Date.now() + 350;
      if (dx > 0 ? this.canGoPreviousMonth : this.canGoNextMonth) this.changeMonth(dx > 0 ? -1 : 1);
    },
    openOverview() { uni.navigateTo({ url: '/pages/calendar-overview/calendar-overview' }); },
    async refresh(checkRemote = false) {
      const request = ++this.requestId;
      const year = this.year, month = this.month;
      this.loading = !this.hasData; this.error = false;
      try {
        const validation = checkRemote ? refreshRecordSnapshot() : null;
        if (validation) validation.catch(() => {});
        const local = await getMonthMap(year, month);
        if (request !== this.requestId) return;
        this.dateMap = local; this.loadedMonthKey = `${year}-${String(month).padStart(2, '0')}`; this.hasData = true; this.loading = false;
        if (validation) await validation;
        const result = validation ? await getMonthMap(year, month) : local;
        if (request !== this.requestId) return;
        this.dateMap = result; this.loadedMonthKey = `${year}-${String(month).padStart(2, '0')}`; this.hasData = true;
      } catch (e) {
        if (request !== this.requestId) return;
        console.warn('[calendar] snapshot calculation failed:', e);
        if (!this.hasData) { this.dateMap = {}; this.loadedMonthKey = ''; }
        this.error = true;
      } finally {
        if (request === this.requestId) { this.loading = false; uni.stopPullDownRefresh(); }
      }
    },
    selectMonth(year, month) {
      this.todayDate = today();
      if (!Number.isInteger(year) || !Number.isInteger(month) || year < Number(MIN_RECORD_DATE.slice(0, 4)) || month < 1 || month > 12 || `${year}-${String(month).padStart(2, '0')}` > this.todayDate.slice(0, 7)) return;
      if (this.year !== year || this.month !== month) { this.selectedDate = ''; this.dateMap = {}; this.loadedMonthKey = ''; this.hasData = false; }
      this.year = year; this.month = month; this.refresh();
    },
    changeMonth(offset) {
      const date = new Date(this.year, this.month - 1 + offset, 1);
      this.selectMonth(date.getFullYear(), date.getMonth() + 1);
    },
    backToToday() {
      this.todayDate = today();
      const [year, month] = this.todayDate.split('-').map(Number);
      this.selectMonth(year, month);
    },
    toggleLunar(event) { this.showLunar = event.detail.value; uni.setStorageSync('calendar_showLunar', this.showLunar); },
    signedText(value) { return value > 0 ? '+' + value : String(value); },
    numClass(value) { return value > 0 ? 'pos' : value < 0 ? 'neg' : 'neutral'; },
    shortLunar(value) {
      if (!value) return '';
      const monthEnd = value.indexOf('月') + 1;
      const day = value.slice(monthEnd);
      return day === '初一' ? value.slice(0, monthEnd) : day;
    },
    isRecordableDate(date) { return date >= MIN_RECORD_DATE; },
    cellClass(cell) { return [cell.isOutsideMonth ? 'outside-month' : '', cell.date === this.todayDate ? 'is-today' : '', cell.record ? cell.record.signed > 0 ? 'has-win' : cell.record.signed < 0 ? 'has-loss' : 'has-zero' : '', !cell.isOutsideMonth && cell.date === this.selectedDate ? 'is-selected' : '']; },
    cellLabel(cell) { return cell.date + (cell.date === this.selectedDate ? '，刚保存的日期' : '') + (cell.isOutsideMonth ? '，非本月' : '') + (cell.record ? '，输赢' + this.signedText(cell.record.signed) + '元，点击修改' : '，点击记账'); },
    onCellTap(cell) {
      if (Date.now() < (this.suppressDateTapUntil || 0) || cell.isEmpty || cell.date < MIN_RECORD_DATE) return;
      if (cell.date > today()) {
        uni.showModal({ title: '记账日期提醒', content: '还没到这一天，暂时不能记账', showCancel: false, confirmText: '知道了' });
        return;
      }
      uni.navigateTo({ url: '/pages/record/record?date=' + cell.date });
    }
  }
};
</script>

<style scoped>
.calendar-page { box-sizing: border-box; padding: 40rpx 24rpx 32rpx; background: var(--color-background); color: var(--color-text); }
button::after { border: 0; }
.calendar-tools { display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 8px; margin: 0 8rpx 28rpx; }
.calendar-actions { display: flex; flex: 0 1 auto; min-width: 0; align-items: center; gap: 8px; }
.calendar-actions .calendar-action { flex: none; width: auto; min-width: 0; padding: 0 10px; min-height: 44px; border-radius: 12px; }
.lunar-control { min-height: 40px; display: flex; flex-shrink: 0; align-items: center; margin-left: auto; white-space: nowrap; font-size: 15px; font-weight: 500; line-height: 1.4; color: var(--calendar-action-text); }
.lunar-switch { display: flex; align-items: center; width: 52px; height: 40px; margin-left: 6px; }
.lunar-switch switch { flex-shrink: 0; transform: scale(.85); transform-origin: left center; }
@media (max-width: 350px) {
  .calendar-tools, .calendar-actions { gap: 6px; }
  .calendar-actions .calendar-action { padding: 0 8px; }
}
.calendar-card { position: relative; overflow: hidden; padding: 16rpx 0 12rpx; border-radius: 0; background: var(--color-surface); border: 0; box-shadow: none; }
.week-row { display: flex; margin-bottom: 16rpx; padding-bottom: 12rpx; border-bottom: 1rpx solid #eceef0; }
.week-cell { width: 14.285714%; text-align: center; font-size: var(--font-body); font-weight: 500; color: #62676e; line-height: 52rpx; }
.date-grid { display: flex; flex-wrap: wrap; }
.date-slot { width: 14.285714%; box-sizing: border-box; padding: 4rpx 3rpx; }
.date-cell { position: relative; width: 100%; min-height: 136rpx; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; padding: 8rpx 0; margin: 0; background: transparent; border: 2rpx solid transparent; border-radius: 18rpx; line-height: 1.2; transition: background-color .12s; }
.date-cell[disabled] { background: transparent; opacity: 1; }
.date-cell[disabled] .cell-day { color: #92979e; }
.date-cell[disabled] .cell-lunar { color: #8b9097; }
.outside-month .cell-day, .outside-month[disabled] .cell-day { color: #9aa1aa; font-weight: 500; }
.outside-month .cell-lunar, .outside-month[disabled] .cell-lunar { color: #9aa1aa; }
.cell-pressed { background: #e9ecf0; }
.cell-day { font-size: 48rpx; font-weight: 700; color: var(--color-text); line-height: 1.15; }
.cell-lunar { font-size: var(--font-caption); color: var(--color-text-meta); margin-top: 4rpx; line-height: 1.2; }
.cell-money { position: relative; width: 100%; margin-top: 3rpx; }
.cell-amount.cell-amount-reserve { line-height: 1.4; visibility: hidden; pointer-events: none; }
.cell-amount-value { position: absolute; top: 0; left: 0; }
.cell-amount { font-size: 30rpx; font-weight: 600; font-variant-numeric: tabular-nums; display: block; width: 100%; min-height: 1.2em; line-height: 1.2; letter-spacing: -1rpx; overflow-wrap: anywhere; word-break: break-all; }
.small-amount { font-size: 26rpx; letter-spacing: -1.5rpx; }
.has-win { background: #fcf0f0; }
.has-loss { background: #edf5f1; }
.has-zero { background: #f3f4f6; }
.is-today { border-color: #858d97; }
.date-cell.is-selected { border: 2px solid var(--color-brand); box-shadow: inset 0 0 0 2rpx rgba(201,54,46,.08); }
.date-cell.is-selected:not(.has-win):not(.has-loss):not(.has-zero) { background: #fcf0f0; }
.today-dot { position: absolute; width: 10rpx; height: 10rpx; right: 5rpx; top: 5rpx; border-radius: 50%; background: #606b78; }
.pos { color: var(--color-win); }
.neg { color: var(--color-loss); }
.neutral { color: var(--color-text-secondary); }
.month-summary { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; background: #f5f6f7; border: 0; border-radius: 24rpx; padding: 26rpx 28rpx; margin-top: 24rpx; gap: 12rpx; }
.summary-label { font-size: var(--font-body); color: #454b53; flex-shrink: 0; }
.summary-value { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: flex-end; max-width: 100%; min-width: 0; margin-left: auto; }
.summary-amount { font-size: 56rpx; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; letter-spacing: -1rpx; max-width: 100%; overflow-wrap: anywhere; }
.summary-small { font-size: 40rpx; }
.summary-unit { font-size: 30rpx; color: var(--color-text-secondary); margin-left: 6rpx; }
.calendar-footer { min-height: 88rpx; display: flex; align-items: center; justify-content: center; }
.calendar-hint { display: block; text-align: center; color: var(--color-text-secondary); font-size: var(--font-caption); }
.hint-loading { visibility: hidden; }
.retry-button { width: 100%; margin: 0; padding: 12rpx 20rpx; line-height: 1.5; color: #b63530; background: #fcf0f0; border-radius: 20rpx; font-size: var(--font-body); }
.decimal-dot { font-weight: 900; font-size: 1.2em; line-height: 0; padding: 0 1rpx; }
.tiny-amount { font-size: 20rpx; letter-spacing: -.8rpx; }
.calendar-loading-mask { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 5; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.9); border-radius: 30rpx; }
.calendar-loading-panel { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24rpx; padding: 32rpx; margin: 24rpx; }
.query-icon { width: 92rpx; height: 92rpx; display: flex; align-items: center; justify-content: center; border-radius: 50%; background: #f2f3f5; }
.query-spinner { width: 44rpx; height: 44rpx; box-sizing: border-box; border: 4rpx solid #dce0e5; border-top-color: #626b77; border-right-color: #929ba7; border-radius: 50%; animation: query-spin .95s linear infinite; }
.query-title { font-size: var(--font-field); font-weight: 500; line-height: 1.5; color: #454b53; letter-spacing: 1rpx; }
@keyframes query-spin { to { transform: rotate(360deg); } }
</style>

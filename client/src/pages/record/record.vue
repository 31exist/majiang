<template>
  <view class="record-page">
    <view class="page-intro"><text class="page-title">记一笔账</text><text class="page-caption">输赢记清楚，以后好回顾</text></view>
    <view class="date-card">
      <view class="date-label-row"><text>记账日期</text><text v-if="dateBadge" class="today-badge">{{ dateBadge }}</text></view>
      <picker mode="multiSelector" :range="datePicker.columns" :value="datePicker.value" :disabled="saving || saved" @tap="resetDatePicker" @columnchange="onDateColumnChange" @change="confirmDatePicker" @cancel="resetDatePicker">
        <view class="date-picker"><view class="date-inline"><text class="date-main">{{ dateCN }}</text><view class="date-divider"></view><text class="date-lunar">农历{{ dateLunar }}</text></view><text class="date-chevron">›</text></view>
      </picker>
    </view>
    <view class="entry-card" :aria-busy="loading">
      <view class="result-toggle">
        <button class="result-choice" :class="{ 'choice-win': isWin }" :disabled="!canEdit" hover-class="key-pressed" @tap="selectResult(true)"><text v-if="isWin" class="choice-check">✓ </text>赢了</button>
        <button class="result-choice" :class="{ 'choice-loss': !isWin }" :disabled="!canEdit" hover-class="key-pressed" @tap="selectResult(false)"><text v-if="!isWin" class="choice-check">✓ </text>输了</button>
      </view>
      <view class="amount-row">
        <!-- 用最大单日金额预留高度，查询与真实金额均不改变下方键盘位置。 -->
        <view class="amount-reserve" aria-hidden="true"><text class="amount-value amount-small">+99999</text><text class="amount-unit">元</text></view>
        <view v-if="!loading && !loadError" class="amount-content"><text class="amount-value" :class="[amountClass, amount.length > 4 ? 'amount-small' : '']">{{ signedPrefix }}{{ amount || '0' }}</text><text class="amount-unit">元</text></view>
        <view v-if="!loading && loadError" class="amount-status" aria-live="polite"><text class="query-title">账目查询失败</text><button class="retry-button" @tap="loadFromCloud">重新查询</button></view>
      </view>
      <text class="entry-note">{{ isEdit ? '这一天已有记录，保存后会替换原金额' : '每天记一笔，金额按整元填写' }}</text>
    </view>
    <view class="keypad">
      <view v-for="key in keys" :key="key" class="key-hit-area" @tap="pressKey(key)"><button class="number-key" :class="{ 'text-key': key === '清空' || key === '删除' }" :disabled="!canEdit" hover-class="key-pressed" :hover-start-time="0" :hover-stay-time="60">{{ key }}</button></view>
    </view>
    <button class="save-button" :disabled="!canEdit || amount === ''" hover-class="save-pressed" @tap="save">{{ saved ? '已保存' : saving ? '正在保存' : '保存这笔账' }}</button>
    <view v-if="(loading || writePending) && pageVisible" class="saving-mask" role="status" :aria-label="writePending ? '正在保存账目' : '正在查询账目'" aria-live="polite" @tap.stop @touchmove.stop.prevent>
      <view class="saving-panel"><view class="saving-spinner" aria-hidden="true"></view><text class="saving-title">{{ writePending ? '正在保存…' : '正在查询账目…' }}</text></view>
    </view>
  </view>
</template>

<script>
import { getIdentityScope, isCurrentIdentityScope } from '@/utils/http.js';
import { getShareAppMessage } from '@/utils/share.js';
import { addRecord, getRecord, today, formatDateCN } from '@/utils/storage.js';
import { solarStrToLunar } from '@/utils/lunar.js';
import { currentNavigationVersion } from '@/utils/app-session.js';
import { buildDatePicker, MIN_RECORD_DATE } from '@/utils/date-picker.js';
export default {
  data() { return { date: today(), todayDate: today(), datePicker: buildDatePicker(today(), today()), isWin: true, amount: '', isEdit: false, pageVisible: true, identityDirty: false, disposed: false, loading: true, loadError: false, saving: false, writePending: false, saved: false, requestId: 0, keys: ['1','2','3','4','5','6','7','8','9','清空','0','删除'] }; },
  computed: {
    dateBadge() {
      const [year, month, day] = this.todayDate.split('-').map(Number);
      const [selectedYear, selectedMonth, selectedDay] = this.date.split('-').map(Number);
      const daysAgo = (Date.UTC(year, month - 1, day) - Date.UTC(selectedYear, selectedMonth - 1, selectedDay)) / 86400000;
      return daysAgo === 0 ? '今天' : daysAgo === 1 ? '昨天' : daysAgo === 2 ? '前天' : '';
    },
    dateCN() { const [year] = this.date.split('-'); return year + '年' + formatDateCN(this.date); },
    dateLunar() { return solarStrToLunar(this.date); },
    canEdit() { return !this.loading && !this.loadError && !this.saving && !this.saved; },
    signedPrefix() { return Number(this.amount) ? this.isWin ? '+' : '-' : ''; },
    amountClass() { return Number(this.amount) ? this.isWin ? 'pos' : 'neg' : 'neutral'; }
  },
  onLoad(options) {
    this.snapshotIdentityHandler = scope => {
      if (!scope || scope.generation <= 1 || this.disposed) return;
      this.requestId++; this.amount = ''; this.saved = false; this.isEdit = false; this.identityDirty = true;
      if (this.pageVisible) { this.identityDirty = false; this.loadFromCloud(); }
    };
    if (typeof uni.$on === 'function') uni.$on('record-snapshot-identity-changed', this.snapshotIdentityHandler);
    const candidate = options.date;
    if (candidate && candidate >= MIN_RECORD_DATE && candidate <= today() && /^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
      const [year, month, day] = candidate.split('-').map(Number);
      const parsed = new Date(year, month - 1, day);
      if (year >= Number(MIN_RECORD_DATE.slice(0, 4)) && year <= 2099 && parsed.getMonth() === month - 1 && parsed.getDate() === day) this.date = candidate;
    }
    this.resetDatePicker();
    this.loadFromCloud();
  },
  onShareAppMessage() { return getShareAppMessage(); },
  onShow() { this.pageVisible = true; this.todayDate = today(); this.resetDatePicker(); if (this.identityDirty) { this.identityDirty = false; this.loadFromCloud(); } },
  onHide() { this.pageVisible = false; },
  onUnload() { if (typeof uni.$off === 'function') uni.$off('record-snapshot-identity-changed', this.snapshotIdentityHandler); this.pageVisible = false; this.disposed = true; this.requestId++; },
  methods: {
    resetDatePicker() {
      this.todayDate = today();
      this.datePicker = buildDatePicker(this.date, this.todayDate);
    },
    onDateColumnChange(event) {
      const { column, value } = event.detail;
      if (column < 0 || column > 2) return;
      const parts = this.datePicker.date.split('-').map(Number);
      const option = this.datePicker.columns[column][value];
      if (!option) return;
      parts[column] = parseInt(option, 10);
      this.datePicker = buildDatePicker(parts.join('-'), today());
    },
    confirmDatePicker(event) {
      if (this.saving || this.saved) return;
      const selected = event.detail.value.map((index, column) => {
        const options = this.datePicker.columns[column];
        return parseInt(options[Math.max(0, Math.min(index, options.length - 1))], 10);
      });
      const picker = buildDatePicker(selected.join('-'), today());
      this.datePicker = picker;
      this.onDateChange({ detail: { value: picker.date } });
    },
    async loadFromCloud() {
      const request = ++this.requestId;
      const date = this.date;
      this.loading = true; this.loadError = false; this.amount = ''; this.isEdit = false; this.isWin = true;
      try {
        const existing = await getRecord(date);
        if (request !== this.requestId) return;
        this.isEdit = !!existing;
        this.isWin = existing ? existing.isWin : true;
        this.amount = existing ? String(existing.amount) : '0';
      } catch (e) {
        if (request !== this.requestId) return;
        this.loadError = true;
        console.warn('[record] getRecord failed:', e);
      } finally { if (request === this.requestId) this.loading = false; }
    },
    onDateChange(event) {
      if (this.saving || this.saved || event.detail.value === this.date) return;
      this.todayDate = today();
      if (event.detail.value < MIN_RECORD_DATE) { uni.showToast({ title: '最早只能选择2026年1月1日', icon: 'none' }); return; }
      if (event.detail.value > this.todayDate) { uni.showToast({ title: '不能选择今天之后的日期', icon: 'none' }); return; }
      this.date = event.detail.value; this.loadFromCloud();
    },
    selectResult(isWin) { if (this.canEdit) this.isWin = isWin; },
    pressKey(key) {
      if (!this.canEdit) return;
      if (key === '清空') this.amount = '0';
      else if (key === '删除') this.amount = this.amount.slice(0, -1) || '0';
      else if (/^\d$/.test(key)) {
        if (this.amount.length >= 5) { uni.showToast({ title: '单日最多输入5位金额', icon: 'none' }); return; }
        this.amount = this.amount === '0' ? key : this.amount + key;
      }
    },
    oldDateMessage(date) {
      const [year, month, day] = today().split('-').map(Number);
      const cutoffDate = new Date(year, month - 1, day - 3);
      const cutoff = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, '0')}-${String(cutoffDate.getDate()).padStart(2, '0')}`;
      return date < cutoff ? '您选择的日期是3天前的，确认保存吗？' : '';
    },
    confirmOldDate(date) {
      const content = this.oldDateMessage(date);
      if (!content) return Promise.resolve(true);
      return new Promise(resolve => uni.showModal({
        title: '确认记账日期', content,
        confirmText: '确认保存', cancelText: '再看看',
        success: result => resolve(!!result.confirm), fail: () => resolve(false)
      }));
    },
    async save() {
      if (!this.canEdit || this.amount === '') return;
      const date = this.date, amount = Number(this.amount), isWin = this.isWin;
      if (date < MIN_RECORD_DATE) { uni.showToast({ title: '最早只能记录2026年1月1日', icon: 'none' }); return; }
      if (date > today()) { uni.showToast({ title: '不能记录今天之后的账目', icon: 'none' }); return; }
      if (!Number.isInteger(amount) || amount < 0 || amount > 99999) { uni.showToast({ title: '请输入0到99999的整元金额', icon: 'none' }); return; }
      this.saving = true;
      const navigation = currentNavigationVersion(), identityScope = getIdentityScope();
      try {
        if (!await this.confirmOldDate(date) || !isCurrentIdentityScope(identityScope)) return;
        this.writePending = true;
        await addRecord(date, amount, isWin);
        if (!isCurrentIdentityScope(identityScope)) return;
        this.saved = true;
        if (!this.pageVisible || this.disposed || navigation !== currentNavigationVersion() || !isCurrentIdentityScope(identityScope)) return;
        try {
          uni.setStorageSync('calendar_target_month', date);
        } catch (_) { /* save already succeeded */ }
        uni.showToast({ title: '记好了', icon: 'success' });
        // Return to the calendar with the saved month selected; duplicate saves stay disabled.
        uni.switchTab({ url: '/pages/calendar/calendar', fail: () => { this.saved = false; uni.showToast({ title: '已保存，请返回日历查看', icon: 'none' }); } });
      } catch (e) {
        console.warn('[record] addRecord failed:', e);
        if (!this.pageVisible || this.disposed || navigation !== currentNavigationVersion() || !isCurrentIdentityScope(identityScope)) return;
        uni.showToast({ title: this.saved ? '已保存，请返回日历查看' : e.definiteRejection ? '保存失败，内容已保留，请重试' : '未确认保存结果，请查询后核对', icon: 'none' });
      } finally { this.writePending = false; this.saving = false; }
    }
  }
};
</script>

<style scoped>
.record-page { box-sizing: border-box; min-height: 100vh; padding: 18rpx 36rpx; padding-bottom: calc(30rpx + env(safe-area-inset-bottom)); background: var(--color-background); color: var(--color-text); }
button::after { border: 0; }
.page-intro { margin: 0 4rpx 18rpx; }
.page-title { display: block; font-size: var(--font-page-title); line-height: 1.35; font-weight: 700; }
.page-caption { display: block; color: var(--color-text-meta); font-size: 30rpx; margin-top: 8rpx; }
.date-card { border: 2rpx solid var(--color-border); background: var(--color-surface); border-radius: var(--radius-card); padding: 18rpx 24rpx; }
.date-label-row { display: flex; align-items: center; gap: 14rpx; color: var(--color-text-meta); font-size: var(--font-caption); }
.today-badge { background: #fff0d7; color: #9b6335; border-radius: 16rpx; padding: 2rpx 12rpx; font-size: var(--font-caption); line-height: 1.4; }
.date-picker { display: flex; align-items: center; justify-content: space-between; min-height: 44px; gap: 10rpx; }
.date-inline { display: flex; align-items: center; flex-wrap: wrap; column-gap: 14rpx; row-gap: 4rpx; min-width: 0; }
.date-main { font-size: var(--font-field); font-weight: 600; line-height: 1.5; white-space: nowrap; }
.date-divider { width: 2rpx; height: 28rpx; background: #eed9c9; flex-shrink: 0; }
.date-lunar { font-size: var(--font-caption); color: var(--color-text-meta); white-space: nowrap; }
.date-chevron { flex-shrink: 0; font-size: 48rpx; color: #b17955; }
.retry-button { margin: 0; padding: 4rpx 24rpx; min-height: 56rpx; line-height: 48rpx; background: #fae5d8; color: #ae3028; font-size: var(--font-caption); border-radius: 16rpx; }
.entry-card { box-shadow: var(--shadow-card); background: var(--color-surface); border: 2rpx solid var(--color-border); border-radius: var(--radius-card); padding: 20rpx 24rpx 18rpx; margin-top: 18rpx; text-align: center; }
.result-toggle { display: flex; gap: 16rpx; }
.result-choice { min-height: 44px; flex: 1; margin: 0; padding: 14rpx 0; border: 2rpx solid #eedfd2; border-radius: var(--radius-control); transition: background-color .12s, border-color .12s; color: #87776d; background: #faf4ed; line-height: 1.6; font-size: 38rpx; font-weight: 600; }
.result-choice.choice-win { background: #fff1ed; color: var(--color-win); border-color: #dfa69e; }
.result-choice.choice-loss { background: #eef5eb; color: var(--color-loss); border-color: #a2bf9c; }
.result-choice[disabled] { opacity: 1; }
.choice-check { font-size: 30rpx; }
.amount-row { position: relative; box-sizing: border-box; font-size: 90rpx; min-height: calc(1.18em + 34rpx); display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; padding: 22rpx 0 12rpx; }
.amount-reserve, .amount-content { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; width: 100%; }
.amount-reserve { visibility: hidden; pointer-events: none; }
.amount-content { position: absolute; top: 0; right: 0; bottom: 0; left: 0; box-sizing: border-box; padding: 22rpx 0 12rpx; align-content: center; }
.amount-value { font-size: 90rpx; font-family: var(--font-numbers); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.15; letter-spacing: -2rpx; max-width: 100%; overflow-wrap: anywhere; word-break: break-all; }
.amount-small { font-size: 78rpx; }
.amount-unit { font-size: var(--font-field); color: var(--color-text-secondary); margin-left: 10rpx; }
.pos { color: var(--color-win); }.neg { color: var(--color-loss); }.neutral { color: var(--color-zero); }
.entry-note { min-height: 3em; display: block; color: var(--color-text-meta); font-size: var(--font-caption); line-height: 1.5; }
.keypad { display: flex; flex-wrap: wrap; margin: 12rpx -6rpx -6rpx; }
.key-hit-area { box-sizing: border-box; width: 33.333333%; padding: 6rpx; }
.number-key { box-sizing: border-box; width: 100%; height: 128rpx; display: flex; align-items: center; justify-content: center; line-height: 1.2; margin: 0; padding: 0; background: var(--color-surface); border: 2rpx solid var(--color-border); border-radius: var(--radius-control); transition: background-color .1s; box-shadow: 0 3rpx 0 rgba(134,91,57,.055); font-variant-numeric: tabular-nums; font-size: 56rpx; font-weight: 600; color: #503a2f; }
.number-key[disabled] { background: var(--color-disabled-background); color: var(--color-disabled-text); }
.text-key { background: #f8e9d9; color: #8a6246; font-size: 36rpx; font-weight: 400; }
.key-pressed { background: var(--color-pressed); }
.save-button { box-sizing: border-box; width: 100%; min-height: 104rpx; margin: 18rpx 0 0; padding: 20rpx; background: var(--color-brand); color: #fff5dc; border: 2rpx solid #bd382e; box-shadow: 0 8rpx 20rpx rgba(153,49,35,.12); transition: background-color .12s; border-radius: 28rpx; font-size: var(--font-action); font-weight: 700; line-height: 1.5; }
.save-button[disabled] { border-color: #e4cbbb; box-shadow: none; background: var(--color-disabled-background); color: var(--color-disabled-text); }
.save-pressed { background: var(--color-brand-pressed); }
.saving-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: rgba(57,42,36,.18); }
.saving-panel { box-sizing: border-box; min-width: 280rpx; max-width: calc(100% - 80rpx); padding: 40rpx; display: flex; flex-direction: column; align-items: center; gap: 28rpx; border: 2rpx solid var(--color-border); border-radius: var(--radius-card); background: var(--color-surface); box-shadow: 0 12rpx 40rpx rgba(57,42,36,.14); }
.saving-spinner { box-sizing: border-box; width: 64rpx; height: 64rpx; border: 6rpx solid #eac8b8; border-top-color: var(--color-brand); border-right-color: #d87560; border-radius: 50%; animation: query-spin .95s linear infinite; }
.saving-title { color: var(--color-text); font-size: var(--font-field); font-weight: 600; line-height: 1.5; }
@media (prefers-reduced-motion: reduce) { .saving-spinner { animation: none; } }
@media screen and (max-width: 360px) {
  .record-page { padding-left: 28rpx; padding-right: 28rpx; }
  .date-inline { column-gap: 10rpx; }
  .date-main { font-size: var(--font-body); }
}
.amount-status { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8rpx; background: rgba(255,255,255,.95); border-radius: 16rpx; }
.query-icon { display: flex; align-items: center; justify-content: center; width: 54rpx; height: 54rpx; border-radius: 50%; background: #fae9df; }
.query-spinner { box-sizing: border-box; width: 30rpx; height: 30rpx; border: 3rpx solid #eac8b8; border-top-color: var(--color-brand); border-right-color: #d87560; border-radius: 50%; animation: query-spin .95s linear infinite; }
.query-title { font-size: var(--font-caption); line-height: 1.5; color: #a64135; }
@keyframes query-spin { to { transform: rotate(360deg); } }
</style>

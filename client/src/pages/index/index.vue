<template>
  <view class="home-page">
    <view class="intro">
      <view class="intro-copy">
        <view class="intro-title"><text>打完一场</text><text>轻松记一笔</text></view>
        <text class="today">{{ todayCN }} · 农历{{ todayLunar }}</text>
      </view>
      <view class="hero-art" role="button" aria-label="点击红中，收下吉祥祝福" @tap="tapRedTile">
        <view class="tile-shadow"></view>
        <view class="red-tile-motion" :class="{ 'easter-hint': redHintActive && !blessingVisible, 'red-tap-feedback': redTapFeedback }" aria-hidden="true">
          <view class="red-ray red-ray-one"></view><view class="red-ray red-ray-two"></view>
          <image class="hero-red-tile" src="/static/home/red-dragon-home.png" mode="aspectFit" />
        </view>
      </view>
    </view>

    <view class="action-zone" :class="{ 'blessing-showing': blessingVisible }">
    <button class="record-action" hover-class="record-action-pressed" @tap="goRecord">
      <view class="action-copy">
        <text class="action-title">开始记账</text>
        <text class="action-caption">输赢随手记，账目更清晰</text>
      </view>
      <view class="action-plus" aria-hidden="true"><view></view><view></view></view>
    </button>

    <view class="section-heading">
      <text>我的战绩</text>
      <view class="stats-status" aria-live="polite">
        <button v-if="error" class="stats-retry" aria-label="查询失败，点击重试" hover-class="retry-pressed" @tap.stop="refresh">查询失败，重试</button>
      </view>
    </view>
    <view v-if="blessingVisible" class="blessing-banner" role="status" @tap="hideBlessing">
      <view class="blessing-heading-row"><text class="blessing-heading">红中送福 · 收下好彩头</text></view>
      <text class="blessing-title" :class="{ 'blessing-title-long': blessing.length > 12 }"><text v-for="(part, index) in blessingTitleParts" :key="index" class="blessing-phrase">{{ part }}</text></text>
      <text class="blessing-note"><text v-for="(part, index) in blessingNoteParts" :key="index" class="blessing-phrase">{{ part }}</text></text>
    </view>
    </view>
    <view class="stats-card" :aria-busy="loading">
      <view class="stats-card-heading">
        <text class="stat-label">累计输赢</text>
        <button v-if="rangeBadgeText" class="range-help" :aria-label="rangeBadgeText + '，点击查看累计输赢统计范围'" hover-class="range-help-pressed" @tap="showRangeInfo"><text class="range-help-text">{{ rangeBadgeText }}</text></button>
      </view>
      <view class="stats-top">
        <view class="total-copy">
          <view class="amount-line total-line" :aria-busy="loading" role="button" :aria-label="statsHidden.total ? '显示累计输赢' : '隐藏累计输赢'" @tap="toggleStatsVisibility('total')" :class="[numberSize('total'), { 'amount-pending': loading, 'zero-line': hasStats && stats.total === 0 && !statsHidden.total }]">
            <view v-if="loading" class="amount-loading" role="status" aria-label="累计输赢正在查询"><view class="stats-query-spinner" aria-hidden="true"></view></view>
            <view v-if="hasStats && statsHidden.total" class="privacy-mask" aria-label="累计金额已隐藏"><image v-for="n in 3" :key="n" class="privacy-dot" src="/static/home/privacy-dot.png" mode="aspectFit" aria-hidden="true" /></view><text v-else class="amount total-amount" :class="amountClass(stats.total)">{{ hasStats ? formattedStats.total.whole : '' }}<text v-if="hasStats && formattedStats.total.fraction" class="decimal-dot">.</text><text v-if="hasStats">{{ formattedStats.total.fraction }}{{ formattedStats.total.suffix }}</text></text>
            <text v-if="hasStats && !statsHidden.total" class="amount-unit">元</text>
          </view>
        </view>
        <button class="dot-art" aria-label="设置累计起始日期" :disabled="loading" @tap="openRangeSettings">
          <image class="peacock-tile" src="/static/home/peacock.png" mode="aspectFit" /><text class="range-edit-label">设置</text>
        </button>
      </view>
      <view class="stats-divider"></view>
      <view class="stats-bottom">
        <view class="period-stat">
          <text class="stat-label">本月</text>
          <view class="amount-line period-line" :aria-busy="loading" role="button" :aria-label="statsHidden.month ? '显示本月输赢' : '隐藏本月输赢'" @tap="toggleStatsVisibility('month')" :class="[numberSize('month'), { 'amount-pending': loading, 'zero-line': hasStats && stats.month === 0 && !statsHidden.month }]">
            <view v-if="loading" class="amount-loading" role="status" aria-label="本月输赢正在查询"><view class="stats-query-spinner" aria-hidden="true"></view></view>
            <view v-if="hasStats && statsHidden.month" class="privacy-mask privacy-mask-small" aria-label="本月金额已隐藏"><image v-for="n in 3" :key="n" class="privacy-dot" src="/static/home/privacy-dot.png" mode="aspectFit" aria-hidden="true" /></view><text v-else class="amount period-amount" :class="amountClass(stats.month)">{{ hasStats ? formattedStats.month.whole : '' }}<text v-if="hasStats && formattedStats.month.fraction" class="decimal-dot">.</text><text v-if="hasStats">{{ formattedStats.month.fraction }}{{ formattedStats.month.suffix }}</text></text>
            <text v-if="hasStats && !statsHidden.month" class="period-unit">元</text>
          </view>
        </view>
        <view class="period-separator"></view>
        <view class="period-stat second-stat">
          <text class="stat-label">今年</text>
          <view class="amount-line period-line" :aria-busy="loading" role="button" :aria-label="statsHidden.year ? '显示今年输赢' : '隐藏今年输赢'" @tap="toggleStatsVisibility('year')" :class="[numberSize('year'), { 'amount-pending': loading, 'zero-line': hasStats && stats.year === 0 && !statsHidden.year }]">
            <view v-if="loading" class="amount-loading" role="status" aria-label="今年输赢正在查询"><view class="stats-query-spinner" aria-hidden="true"></view></view>
            <view v-if="hasStats && statsHidden.year" class="privacy-mask privacy-mask-small" aria-label="今年金额已隐藏"><image v-for="n in 3" :key="n" class="privacy-dot" src="/static/home/privacy-dot.png" mode="aspectFit" aria-hidden="true" /></view><text v-else class="amount period-amount" :class="amountClass(stats.year)">{{ hasStats ? formattedStats.year.whole : '' }}<text v-if="hasStats && formattedStats.year.fraction" class="decimal-dot">.</text><text v-if="hasStats">{{ formattedStats.year.fraction }}{{ formattedStats.year.suffix }}</text></text>
            <text v-if="hasStats && !statsHidden.year" class="period-unit">元</text>
          </view>
        </view>
      </view>
    </view>
    <view v-if="rangeSettingsOpen" class="range-mask" @tap="rangeSettingsOpen = false">
      <view class="range-sheet" role="dialog" aria-label="累计输赢设置" @tap.stop>
        <view class="range-sheet-head">
          <text class="range-title">累计输赢设置</text>
          <text class="range-description">只调整累计输赢，本月和今年不受影响。</text>
        </view>
        <view class="range-sheet-content">
          <text class="range-step-title">从哪天开始统计</text>
          <button class="range-option" :class="{ 'range-selected': !draftStartDate }" @tap="selectAllHistory"><text>历史所有</text><text class="range-choice-mark" aria-hidden="true">{{ !draftStartDate ? '✓' : '' }}</text></button>
          <picker mode="date" :start="minRecordDate" :end="todayDate" :value="draftStartDate || todayDate" @change="draftStartDate = $event.detail.value">
            <view class="range-option" :class="{ 'range-selected': draftStartDate }"><text>{{ draftStartDate ? formatRangeDate(draftStartDate) + '起' : '选择开始日期' }}</text><text class="range-choice-mark" aria-hidden="true">›</text></view>
          </picker>
          <view class="range-tag-reveal" :class="{ 'range-tag-reveal-open': !!draftStartDate }" :aria-hidden="!draftStartDate">
          <text class="range-step-title range-tag-heading">给这段时间选个标签</text>
          <view class="range-tags">
            <view v-for="tag in rangeTags" :key="tag.id" class="range-tag-slot">
              <button class="range-tag" :disabled="!draftStartDate && tag.id !== 'none'" :class="{ 'range-tag-selected': draftTagId === tag.id }" :aria-label="tag.name + (draftTagId === tag.id ? '，已选中' : '')" hover-class="range-help-pressed" @tap="selectRangeTag(tag.id)"><text>{{ tag.name }}</text><text class="range-tag-check" aria-hidden="true">{{ draftTagId === tag.id ? '✓' : '' }}</text></button>
            </view>
          </view>
          </view>
        </view>
        <view class="range-sheet-footer">
          <button class="range-cancel" @tap="rangeSettingsOpen = false">取消</button>
          <button class="range-confirm" :disabled="loading" @tap="applyRange">确定</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
import { getShareAppMessage } from '@/utils/share.js';
import { getSnapshotStats, today, formatDateCN, refreshRecordSnapshot } from '@/utils/storage.js';
import { solarStrToLunar } from '@/utils/lunar.js';
import { formatMoney } from '@/utils/money.js';
import { isNewUserPreview } from '@/utils/dev-preview.js';
import { MIN_RECORD_DATE } from '@/utils/date-picker.js';
import { STATS_RANGE_TAGS, rangeTagName, isValidRangeDate, formatRangeDate, readStatsRange, saveStatsRange } from '@/utils/stats-range.js';
import { splitBlessingText } from '@/utils/blessing-layout.js';
import { drawBlessing } from '@/utils/easter-random.js';

export default {
  data() {
    return {
      minRecordDate: MIN_RECORD_DATE, todayDate: today(),
      statsHidden: { total: false, month: false, year: false },
      redTapFeedback: false, redHintActive: false, homeVisible: false, redHintNextAt: 0, blessingSubtitle: '', blessingVisible: false, blessing: '',
      statsStartDate: '', draftStartDate: '', statsTagId: 'none', draftTagId: 'none', rangeTags: STATS_RANGE_TAGS, rangeSettingsOpen: false,
      statsRequestId: 0,
      loading: false,
      statsLoadingTimer: null,
      error: false,
      hasStats: false,
      stats: { total: 0, month: 0, year: 0 }
    };
  },
  computed: {
    blessingTitleParts() { return splitBlessingText(this.blessing); },
    blessingNoteParts() { return splitBlessingText(this.blessingSubtitle); },
    rangeBadgeText() { return this.statsStartDate ? rangeTagName(this.statsTagId) || formatRangeDate(this.statsStartDate) + '起' : ''; },
    formattedStats() { return { total: formatMoney(this.stats.total), month: formatMoney(this.stats.month), year: formatMoney(this.stats.year) }; },
    todayCN() { return formatDateCN(this.todayDate); },
    todayLunar() { return solarStrToLunar(this.todayDate); }
  },
  onShareAppMessage() { return getShareAppMessage(); },
  onLoad() {
    this.snapshotUpdatedHandler = () => { if (this.homeVisible) this.refresh(); };
    this.snapshotIdentityHandler = () => { this.statsRequestId++; this.hasStats = false; this.stats = { total: 0, month: 0, year: 0 }; if (this.homeVisible) this.refresh(); };
    if (typeof uni.$on === 'function') { uni.$on('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$on('record-snapshot-identity-changed', this.snapshotIdentityHandler); }
  },
  onShow() {
    this.homeVisible = true; this.redHintNextAt = 0; this.scheduleRedHint(true);
    const saved = isNewUserPreview() ? { startDate: '', tagId: 'none' } : readStatsRange(today());
    this.statsStartDate = saved.startDate; this.statsTagId = saved.tagId;
    this.refresh(true);
  },
  onHide() { this.homeVisible = false; this.stopStatsLoading(); this.stopRedHint(); this.hideBlessing(); },
  onUnload() { if (typeof uni.$off === 'function') { uni.$off('record-snapshot-updated', this.snapshotUpdatedHandler); uni.$off('record-snapshot-identity-changed', this.snapshotIdentityHandler); } this.statsRequestId++; this.homeVisible = false; this.stopStatsLoading(); this.stopRedHint(); this.hideBlessing(); },
  onPullDownRefresh() { this.refresh(true); },
  methods: {
    toggleStatsVisibility(key) {
      if (['total', 'month', 'year'].includes(key)) this.statsHidden[key] = !this.statsHidden[key];
    },
    scheduleRedHint(first = false) {
      clearTimeout(this.redHintTimer);
      if (!this.homeVisible) return;
      const delay = this.redHintNextAt ? Math.max(0, this.redHintNextAt - Date.now()) : (first ? 2000 + Math.random() * 1000 : 180000 + Math.random() * 120000);
      this.redHintNextAt = Date.now() + delay;
      this.redHintTimer = setTimeout(() => {
        if (!this.homeVisible) return;
        if (!this.blessingVisible && !this.rangeSettingsOpen) {
          this.redHintActive = true;
          this.redHintEndTimer = setTimeout(() => { this.redHintActive = false; }, 960);
        }
        this.redHintNextAt = Date.now() + 180000 + Math.random() * 120000;
        this.scheduleRedHint();
      }, delay);
    },
    stopRedHint() { clearTimeout(this.redTapTimer); this.redTapFeedback = false; clearTimeout(this.redHintTimer); clearTimeout(this.redHintEndTimer); this.redHintActive = false; },
    tapRedTile() {
      if (this.blessingVisible || this.rangeSettingsOpen) return;
      this.redTapFeedback = true;
      clearTimeout(this.redTapTimer);
      this.redTapTimer = setTimeout(() => { this.redTapFeedback = false; }, 180);
      this.showBlessing();
    },
    showBlessing() {
      if (this.blessingVisible) return;
      const copy = drawBlessing();
      clearTimeout(this.blessingTimer);
      clearTimeout(this.redHintEndTimer);
      this.redHintActive = false;
      this.blessing = copy.title; this.blessingSubtitle = copy.subtitle;
      this.blessingVisible = true;
      this.blessingTimer = setTimeout(() => { this.hideBlessing(); }, 7200);
    },
    hideBlessing() {
      clearTimeout(this.blessingTimer);
      this.blessingTimer = null; this.blessingVisible = false;
    },
    formatRangeDate,
    showRangeInfo() {
      const label = rangeTagName(this.statsTagId);
      const scope = this.statsStartDate ? `当前从${formatRangeDate(this.statsStartDate)}开始统计，包含当天及之后的记录。` : '当前统计历史所有输赢。';
      uni.showModal({ title: '累计输赢统计范围', content: (label ? `标签：${label}。\n` : '') + scope + '本月和今年不受影响。点击旁边的幺鸡图标可以修改。', showCancel: false, confirmText: '知道了' });
    },
    openRangeSettings() {
      this.hideBlessing(); this.todayDate = today(); this.draftStartDate = this.statsStartDate;
      this.draftTagId = this.statsStartDate ? this.statsTagId : 'none'; this.rangeSettingsOpen = true;
    },
    selectAllHistory() { this.draftStartDate = ''; this.draftTagId = 'none'; },
    selectRangeTag(id) {
      if ((!this.draftStartDate && id !== 'none') || !STATS_RANGE_TAGS.some(tag => tag.id === id)) return;
      this.draftTagId = id;
    },
    applyRange() {
      if (!this.draftStartDate) this.draftTagId = 'none';
      if (this.loading || !isValidRangeDate(this.draftStartDate, today()) || !STATS_RANGE_TAGS.some(tag => tag.id === this.draftTagId)) return;
      const dateChanged = this.statsStartDate !== this.draftStartDate;
      const tagChanged = this.statsTagId !== this.draftTagId;
      if (dateChanged || tagChanged) {
        try {
          if (!isNewUserPreview()) saveStatsRange(this.draftStartDate, this.draftTagId, today());
        } catch (_) {
          uni.showToast({ title: '设置未保存，请重试', icon: 'none' });
          return;
        }
        this.statsStartDate = this.draftStartDate; this.statsTagId = this.draftTagId;
      }
      this.rangeSettingsOpen = false;
      // Labels are display preferences: only a changed date needs a statistics read.
      if (dateChanged) { this.hasStats = false; this.refresh(); }
    },
    amountClass(value) {
      if (!this.hasStats) return 'is-placeholder';
      return value > 0 ? 'is-win' : value < 0 ? 'is-loss' : 'is-zero';
    },
    numberSize(key) {
      if (this.statsHidden[key]) return '';
      const length = this.hasStats ? this.formattedStats[key].text.length : 1;
      if (key === 'total') return length > 9 ? 'total-extra-long' : length > 6 ? 'total-long' : '';
      return length > 8 ? 'period-extra-long' : length > 6 ? 'period-long' : '';
    },
    stopStatsLoading() {
      if (this.statsLoadingTimer !== null) clearTimeout(this.statsLoadingTimer);
      this.statsLoadingTimer = null;
      this.loading = false;
    },
    async refresh(checkRemote = false) {
      this.todayDate = today();
      const request = ++this.statsRequestId;
      this.stopStatsLoading();
      if (isNewUserPreview()) {
        this.stats = { total: 0, month: 0, year: 0 };
        this.hasStats = true;
        this.loading = false;
        this.error = false;
        uni.stopPullDownRefresh();
        return;
      }
      // 首帧金额留白，等待超过400毫秒才提示；已有金额时后台校验不转圈。
      this.error = false;
      if (!this.hasStats) {
        this.statsLoadingTimer = setTimeout(() => {
          this.statsLoadingTimer = null;
          if (request === this.statsRequestId && this.homeVisible && !this.hasStats && !this.error) this.loading = true;
        }, 400);
      }
      try {
        const validation = checkRemote ? refreshRecordSnapshot() : null;
        if (validation) validation.catch(() => {});
        const local = await getSnapshotStats(this.statsStartDate);
        if (request !== this.statsRequestId) return;
        this.stats = local; this.hasStats = true; this.stopStatsLoading();
        if (validation) await validation;
        const stats = validation ? await getSnapshotStats(this.statsStartDate) : local;
        if (request !== this.statsRequestId) return;
        this.stats = stats;
        this.hasStats = true;
      } catch (err) {
        if (request !== this.statsRequestId) return;
        console.warn('[home] snapshot calculation failed:', err);
        this.error = true;
      } finally {
        if (request === this.statsRequestId) { this.stopStatsLoading(); uni.stopPullDownRefresh(); }
      }
    },
    goRecord() {
      if (isNewUserPreview()) {
        uni.showToast({ title: '新用户预览中，请关闭预览后再记账', icon: 'none' });
        return;
      }
      uni.navigateTo({ url: '/pages/record/record?date=' + today() });
    }
  }
};
</script>

<style scoped>
.home-page {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 48rpx 36rpx 72rpx;
  background: var(--color-background);
  color: var(--color-text);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.intro { position: relative; min-height: 280rpx; display: flex; align-items: center; margin-bottom: 32rpx; }
.intro-copy { position: relative; z-index: 1; width: 100%; }
.intro-title { max-width: calc(100% - 190rpx); overflow-wrap: anywhere; display: block; font-size: 72rpx; font-weight: 700; line-height: 1.36; letter-spacing: -1rpx; white-space: normal; }
.intro-title text { display: block; }
.today { display: block; margin-top: 22rpx; color: var(--color-text-secondary); font-size: var(--font-body); line-height: 1.5; white-space: normal; }
.hero-art { z-index: 2; position: absolute; right: 10rpx; top: 20rpx; width: 190rpx; height: 209rpx; pointer-events: auto; }
.red-tile-motion { position: absolute; top: 0; left: 0; width: 190rpx; height: 209rpx; transform-origin: 50% 80%; }
.hero-red-tile { position: absolute; top: 0; left: 0; width: 190rpx; height: 204rpx; }
.red-ray { position: absolute; z-index: 1; width: 8rpx; border-radius: 9rpx; background: #f2ce49; }
.red-ray-one { top: -36rpx; left: 112rpx; height: 27rpx; transform: rotate(12deg); }
.red-ray-two { top: -21rpx; left: 144rpx; height: 23rpx; transform: rotate(45deg); }
.red-tap-feedback { filter: brightness(1.13); }
.tile-shadow { position: absolute; bottom: 0; left: 7rpx; width: 182rpx; height: 30rpx; border-radius: 50%; background: #eef0f2; }
.record-action { display: flex; align-items: center; justify-content: space-between; width: 100%; margin: 0; padding: 34rpx 38rpx; min-height: 190rpx; border-radius: var(--radius-card); background: var(--color-brand); border: 2rpx solid #bd382e; box-shadow: 0 8rpx 20rpx rgba(153, 49, 35, .12); color: #ffffff; text-align: left; line-height: 1.4; box-sizing: border-box; transition: background-color .15s, transform .15s; }
.record-action::after, .stats-retry::after { border: 0; }
.record-action-pressed { background: var(--color-brand-pressed); transform: scale(.99); }
.action-copy { min-width: 0; }
.action-title { display: block; font-size: 56rpx; line-height: 1.35; font-weight: 700; }
.action-caption { display: block; font-size: var(--font-body); margin-top: 10rpx; color: #ffffff; line-height: 1.55; }
.action-plus { width: 112rpx; height: 112rpx; flex-shrink: 0; border-radius: 50%; background: #a92922; margin-left: 16rpx; position: relative; }
.action-plus view { position: absolute; top: 50%; left: 50%; width: 48rpx; height: 6rpx; border-radius: 6rpx; background: #ffffff; transform: translate(-50%, -50%); }
.action-plus view:last-child { transform: translate(-50%, -50%) rotate(90deg); }
.section-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; min-height: 44px; gap: 16rpx; margin: 44rpx 0 20rpx; font-size: 42rpx; font-weight: 700; line-height: 1.5; }
.stats-card { position: relative; background: var(--color-surface); padding: 36rpx; border-radius: var(--radius-card); border: 2rpx solid var(--color-border); box-shadow: var(--shadow-card); }
.stats-top { display: flex; justify-content: space-between; align-items: center; min-height: 178rpx; }
.total-copy { flex: 1; min-width: 0; position: relative; z-index: 1; }
.stat-label { display: block; font-size: var(--font-body); color: var(--color-text-secondary); line-height: 1.5; }
.amount-line { position: relative; display: flex; flex-wrap: wrap; align-items: baseline; white-space: normal; min-width: 0; }
.total-line { margin-top: 14rpx; font-size: 100rpx; min-height: 1.2em; }
.amount { font-family: var(--font-numbers); font-variant-numeric: tabular-nums; font-weight: 700; line-height: 1.2; letter-spacing: -1.5rpx; min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: break-all; }
.total-amount { font-size: 100rpx; }
.amount-unit { margin-left: 10rpx; font-size: 36rpx; color: var(--color-text-secondary); }
.is-win { color: var(--color-win); }
.is-loss { color: var(--color-loss); }
.is-zero { color: var(--color-zero); }
.is-placeholder { color: #9299a2; }
.total-amount.is-zero { font-size: 88rpx; line-height: 1.2; font-weight: 600; letter-spacing: 0; }
.period-amount.is-zero { font-size: 50rpx; line-height: 1.2; font-weight: 600; letter-spacing: 0; }
.zero-line .amount-unit { margin-left: 14rpx; font-size: var(--font-body); color: var(--color-text-meta); }
.zero-line .period-unit { margin-left: 10rpx; color: var(--color-text-meta); }
.dot-art { padding: 0; margin-top: 0; margin-bottom: 0; margin-right: 0; position: relative; flex-shrink: 0; width: 150rpx; height: 150rpx; margin-left: 8rpx; background: #f3f5f4; border-radius: 50%; }
.stats-divider { height: 2rpx; margin: 30rpx 0 28rpx; background: #e9ecef; }
.stats-bottom { display: flex; align-items: stretch; }
.period-stat { flex: 1; min-width: 0; }
.second-stat { padding-left: 32rpx; }
.period-separator { width: 2rpx; background: #e9ecef; margin: 4rpx 0; }
.period-line { margin-top: 10rpx; font-size: 52rpx; min-height: 1.22em; }
.period-amount { font-size: 52rpx; }
.period-unit { font-size: var(--font-caption); color: var(--color-text-secondary); margin-left: 7rpx; }
.total-long .total-amount { font-size: 72rpx; }
.total-extra-long .total-amount { font-size: 46rpx; }
.period-long .period-amount { font-size: 40rpx; }
.period-extra-long .period-amount { font-size: var(--font-body); }
.stats-status { display: flex; align-items: center; justify-content: flex-end; margin-left: auto; min-width: 8em; height: calc(1.5em + 14rpx); min-height: 44px; font-size: var(--font-caption); font-weight: 400; color: var(--color-text-meta); }
.amount-loading { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; }
.amount-loading .stats-query-spinner { width: 44rpx; height: 44rpx; border-width: 4rpx; }
.amount-pending > .amount, .amount-pending > .privacy-mask, .amount-pending > .amount-unit, .amount-pending > .period-unit { visibility: hidden; }
.stats-query-spinner { box-sizing: border-box; flex-shrink: 0; width: 26rpx; height: 26rpx; border: 3rpx solid #dce0e5; border-top-color: var(--color-brand); border-radius: 50%; animation: stats-spin .95s linear infinite; }
@keyframes stats-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .stats-query-spinner { animation: none; } }
.stats-retry { box-sizing: border-box; min-height: 44px; margin: 0; padding: 6rpx 12rpx; display: flex; align-items: center; border: 1rpx solid #eceef0; border-radius: 14rpx; font-size: var(--font-caption); font-weight: 400; line-height: 1.5; white-space: nowrap; color: #ae3028; background: #fcf0f0; }
.retry-pressed { background: #f7e4e4; }
@media screen and (max-width: 350px) {
  .home-page { padding-left: 28rpx; padding-right: 28rpx; }
  .intro-title { font-size: 68rpx; }
  .today { font-size: 30rpx; }
  .action-title { font-size: 52rpx; }
  .action-caption { font-size: 29rpx; }
  .record-action { padding-left: 30rpx; padding-right: 30rpx; }
}
.peacock-tile { position: absolute; width: 136rpx; height: 136rpx; top: 7rpx; left: 7rpx; opacity: .82; }

.stats-card-heading { display: flex; align-items: center; justify-content: flex-start; gap: 10rpx; min-height: 60rpx; }
.stats-card-heading > .stat-label { flex-shrink: 0; }
.range-help { position: relative; display: flex; align-items: center; justify-content: flex-start; flex-shrink: 1; max-width: calc(100% - 144rpx); margin: 0; padding: 8rpx 0; border: 0; border-radius: 14rpx; background: transparent; line-height: 1.5; text-align: left; transform: translateY(-8rpx); }
.range-help::before { content: ''; position: absolute; left: 0; top: 50%; width: 3rpx; height: 22rpx; border-radius: 2rpx; background: #929aa5; transform: translateY(-50%); }
.range-help-text { display: block; padding: 4rpx 0 4rpx 18rpx; background: transparent; color: #535d6b; font-family: 'MahjongTagKai', 'Kaiti SC', 'STKaiti', 'KaiTi', serif; font-size: var(--font-caption); font-weight: 500; letter-spacing: .5rpx; line-height: 1.5; white-space: normal; overflow-wrap: anywhere; }
.range-help-pressed .range-help-text { color: #25282d; }
.range-help::after, .dot-art::after, .range-sheet button::after { border: 0; }
.range-edit-label { position: absolute; right: 0; bottom: -5rpx; border-radius: 14rpx; padding: 2rpx 14rpx; border: 1rpx solid #e6e9ed; background: #f1f3f5; color: #535d6b; font-size: var(--font-caption); line-height: 1.5; }
.range-mask { position: fixed; top: 0; bottom: 0; left: 0; right: 0; z-index: 120; background: rgba(24,30,39,.3); display: flex; align-items: center; justify-content: center; padding: 24rpx; box-sizing: border-box; }
.range-sheet { width: 100%; max-width: 720rpx; max-height: 86vh; display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; background: var(--color-background); box-shadow: 0 20rpx 60rpx rgba(24,30,39,.14); border-radius: var(--radius-card); }
.range-sheet-head { flex-shrink: 0; padding: 36rpx 32rpx 30rpx; }
.range-title { display: block; font-size: var(--font-page-title); line-height: 1.35; font-weight: 700; color: var(--color-text); }
.range-description { display: block; color: var(--color-text-meta); font-size: var(--font-body); line-height: 1.5; margin: 8rpx 0 0; }
.range-sheet-content { flex: 1; min-height: 0; overflow-y: auto; padding: 0 32rpx 24rpx; }
.range-step-title { position: relative; display: block; padding-left: 18rpx; font-size: var(--font-field); font-weight: 400; line-height: 1.5; color: #62676e; }
.range-step-title::before { content: ''; position: absolute; left: 0; top: .3em; width: 4rpx; height: .9em; border-radius: 3rpx; background: #929aa5; }
.range-option { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; box-sizing: border-box; width: 100%; min-height: 88rpx; margin: 14rpx 0; padding: 18rpx 22rpx; border: 2rpx solid #e6e9ed; border-radius: 18rpx; font-size: var(--font-field); line-height: 1.5; background: var(--color-surface); color: var(--color-text-secondary); text-align: left; }
.range-selected { border-color: #ce8884; color: #b63530; background: #fcf0f0; }
.range-choice-mark { flex-shrink: 0; min-width: 28rpx; text-align: center; }
.range-tag-reveal { max-height: 0; overflow: hidden; opacity: 0; visibility: hidden; pointer-events: none; transition: max-height 320ms ease, opacity 240ms ease, visibility 320ms; }
.range-tag-reveal-open { max-height: 1800rpx; opacity: 1; visibility: visible; pointer-events: auto; }
.range-tag-heading { margin-top: 30rpx; margin-bottom: 12rpx; }
.range-tags { display: flex; flex-wrap: wrap; margin: 0 -6rpx; }
.range-tag-slot { width: 50%; box-sizing: border-box; padding: 6rpx; }
.range-tag { position: relative; display: flex; align-items: center; justify-content: center; gap: 8rpx; box-sizing: border-box; width: 100%; min-height: 88rpx; padding: 18rpx 28rpx; margin: 0; border: 2rpx solid #e6e9ed; border-radius: 18rpx; font-size: var(--font-body); font-weight: 400; line-height: 1.5; color: #454b53; background: var(--color-surface); }
.range-tag-selected { border-color: #ce8884; background: #fcf0f0; color: #b63530; font-weight: 600; }
.range-tag[disabled] { color: var(--color-text-secondary); background: var(--color-surface); border-color: #e6e9ed; font-weight: 400; opacity: 1; }
.range-tag-check { position: absolute; right: 8rpx; top: 50%; margin-top: -.75em; width: 24rpx; line-height: 1.5; font-size: 24rpx; text-align: center; }
.range-sheet-footer { flex-shrink: 0; display: flex; gap: 20rpx; padding: 24rpx 32rpx 30rpx; border-top: 1rpx solid #eceef0; background: var(--color-background); }
.range-confirm, .range-cancel { flex: 1; min-width: 0; box-sizing: border-box; display: flex; align-items: center; justify-content: center; min-height: 96rpx; min-height: max(96rpx, 44px); padding: 18rpx 16rpx; margin: 0; line-height: 1.5; font-size: var(--font-field); font-weight: 600; border-radius: 18rpx; }
.range-confirm { background: var(--color-brand); color: #ffffff; border: 1rpx solid transparent; box-shadow: 0 4rpx 10rpx rgba(155, 45, 32, .1); }
.range-confirm[disabled] { background: var(--color-disabled-background); color: var(--color-disabled-text); }
.range-cancel { background: #f4f5f6; border: 1rpx solid #e6e9ed; color: var(--color-text-secondary); }

.action-zone { position: relative; display: flow-root; }
.action-zone > .record-action, .action-zone > .section-heading { transition: opacity .16s ease-out; }
.blessing-showing > .record-action, .blessing-showing > .section-heading { opacity: 0; pointer-events: none; }
.easter-hint { animation: red-nudge .46s ease-in-out 2; }
@keyframes red-nudge { 0%, 100% { transform: rotate(0) translateY(0) scale(1); filter: brightness(1); } 35% { transform: rotate(-6deg) translateY(-13rpx) scale(1.05); filter: brightness(1.2) drop-shadow(0 0 12rpx rgba(201,54,46,.35)); } 70% { transform: rotate(4deg) translateY(-4rpx) scale(1.02); filter: brightness(1.08); } }
.blessing-banner { box-sizing: border-box; position: absolute; z-index: 112; top: -18rpx; bottom: 24rpx; left: -4rpx; right: -4rpx; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; overflow-x: hidden; overflow-y: auto; border: 0; border-radius: var(--radius-card); padding: 24rpx 36rpx; text-align: center; background: linear-gradient(125deg, #b43b33, #a42f2e); color: #ffffff; box-shadow: 0 12rpx 28rpx -20rpx rgba(143,49,43,.45); }
.blessing-banner::after { content: ''; position: absolute; top: 0; right: 0; bottom: 0; left: 0; border-radius: inherit; border-top: 1rpx solid rgba(255,255,255,.16); pointer-events: none; }
.blessing-heading-row { margin-top: auto; display: flex; flex-shrink: 0; align-items: center; justify-content: center; width: 100%; }
.blessing-heading { font-size: 36rpx; font-weight: 600; color: #f8dfb8; letter-spacing: 2rpx; line-height: 1.4; white-space: normal; overflow-wrap: anywhere; }
.blessing-title { display: block; flex-shrink: 0; width: 100%; font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif; font-size: 50rpx; font-weight: 600; line-height: 1.4; letter-spacing: 0; margin: 20rpx 0 18rpx; overflow-wrap: break-word; }
.blessing-phrase { display: inline-block; max-width: 100%; vertical-align: top; white-space: normal; word-break: keep-all; overflow-wrap: break-word; }
.blessing-title-long { font-size: 42rpx; }
.blessing-note { margin-bottom: auto; display: block; width: 100%; flex-shrink: 0; font-size: var(--font-body); color: #ffffff; letter-spacing: 0; line-height: 1.45; }
@keyframes red-hint-glow { 0%, 100% { opacity: 1; } 35% { opacity: .68; } 70% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .easter-hint { animation: red-hint-glow .46s ease-in-out 2; } }
.decimal-dot { font-weight: 900; font-size: 1.2em; line-height: 0; padding: 0 1rpx; }
.privacy-mask { display: flex; align-items: center; gap: 22rpx; height: 120rpx; }
.privacy-dot { width: 54rpx; height: 54rpx; opacity: 1; }
.privacy-mask-small { gap: 16rpx; height: 63rpx; }
.privacy-mask-small .privacy-dot { width: 36rpx; height: 36rpx; }
</style>

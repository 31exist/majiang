import { formatDateCN, MIN_RECORD_DATE, today } from '../../utils/date';
import { solarStrToLunar } from '../../utils/lunar';
import { formatMoney } from '../../utils/money';
import { splitBlessingText } from './blessing-layout';
import type { drawBlessing } from './easter-random';
import {
  type StatsRange, STATS_RANGE_TAGS, rangeTagName, formatRangeDate, isValidRangeDate
} from './stats-range';

type Metric = 'total' | 'month' | 'year';
type Stats = Record<Metric, number>;

interface HomeDependencies {
  getStats(startDate: string): Promise<Stats>;
  check(): Promise<unknown>;
  readRange(limit: string): StatsRange;
  saveRange(date: string, tagId: string, limit: string): void;
  draw: typeof drawBlessing;
  publish(patch: Partial<HomeView>): void;
  stopRefresh(): void;
  notify(message: string): void;
  schedule?: typeof setTimeout;
  cancel?: typeof clearTimeout;
}

function dateHeader(date: string) {
  return { todayDate: date, todayCN: formatDateCN(date), todayLunar: solarStrToLunar(date) };
}

function metric(key: Metric, label: string, amount?: number, hidden = false) {
  const large = key === 'total';
  const base = { key, label, large, hidden };
  if (amount === undefined || hidden) {
    return { ...base, known: amount !== undefined, size: '', color: '', whole: '', fraction: '', suffix: '' };
  }
  const { whole, fraction, suffix, text } = formatMoney(amount);
  const prefix = large ? 'total' : 'period';
  const size = text.length > (large ? 9 : 8) ? prefix + '-extra-long' : text.length > 6 ? prefix + '-long' : '';
  const color = amount > 0 ? 'is-win' : amount < 0 ? 'is-loss' : 'is-zero';
  return { ...base, known: true, size, color, whole, fraction, suffix };
}

export function initialHomeView() {
  return {
    ...dateHeader(today()), minRecordDate: MIN_RECORD_DATE,
    total: metric('total', '累计输赢'), month: metric('month', '本月'), year: metric('year', '今年'),
    loading: false, error: false,
    rangeTags: STATS_RANGE_TAGS, rangeSettingsOpen: false, rangeBadgeText: '',
    draftStartDate: '', draftDateLabel: '', draftTagId: 'none',
    redHintActive: false, redTapFeedback: false, blessingVisible: false, blessingLong: false,
    blessingTitleParts: [] as string[], blessingNoteParts: [] as string[]
  };
}
export type HomeView = ReturnType<typeof initialHomeView>;

function badge(range: StatsRange) {
  return range.startDate ? rangeTagName(range.tagId) || formatRangeDate(range.startDate) + '起' : '';
}

export function createHomeController(deps: HomeDependencies) {
  const schedule = deps.schedule || setTimeout, cancel = deps.cancel || clearTimeout;
  let view = initialHomeView();
  let visible = false, disposed = false, request = 0;
  let range: StatsRange = { startDate: '', tagId: 'none' };
  let stats: Stats | undefined;
  const hidden = { total: false, month: false, year: false };
  let loadingTimer: number | undefined, hintTimer: number | undefined, hintEnd: number | undefined;
  let tapTimer: number | undefined, blessingTimer: number | undefined;

  function patch(next: Partial<HomeView>) {
    if (disposed) return;
    view = { ...view, ...next };
    deps.publish(next);
  }

  function amounts() {
    return {
      total: metric('total', '累计输赢', stats?.total, hidden.total),
      month: metric('month', '本月', stats?.month, hidden.month),
      year: metric('year', '今年', stats?.year, hidden.year)
    };
  }

  function stopLoading() {
    if (loadingTimer !== undefined) cancel(loadingTimer);
    loadingTimer = undefined;
    if (view.loading) patch({ loading: false });
  }

  function setStats(next: Stats) {
    stopLoading();
    if (stats && stats.total === next.total && stats.month === next.month && stats.year === next.year) return;
    stats = next;
    patch(amounts());
  }

  async function refresh(checkRemote = false) {
    if (!visible || disposed) return;
    const ticket = ++request;
    const day = today();
    if (day !== view.todayDate) patch(dateHeader(day));
    if (view.error) patch({ error: false });
    // 首次查询留白 400ms，已有数据后台检查时不清空金额。
    if (!stats && !view.loading && loadingTimer === undefined) {
      loadingTimer = schedule(() => {
        loadingTimer = undefined;
        if (visible && !stats && !view.error) patch({ loading: true });
      }, 400);
    }
    try {
      const verification = checkRemote ? deps.check() : null;
      // 本地读取可能先失败或被下一次请求替代，远程拒绝始终有人处理。
      verification?.catch(() => {});
      const local = await deps.getStats(range.startDate);
      if (ticket !== request) return;
      setStats(local);
      if (!verification) return;
      await verification;
      if (ticket !== request) return;
      const latest = await deps.getStats(range.startDate);
      if (ticket === request) setStats(latest);
    } catch {
      if (ticket === request && !stats) patch({ error: true });
    } finally {
      if (ticket === request) {
        stopLoading();
        deps.stopRefresh();
      }
    }
  }

  function scheduleHint(first: boolean) {
    const delay = first ? 2000 + Math.random() * 1000 : 180000 + Math.random() * 120000;
    hintTimer = schedule(() => {
      if (!visible) return;
      if (!view.blessingVisible && !view.rangeSettingsOpen) {
        patch({ redHintActive: true });
        hintEnd = schedule(() => patch({ redHintActive: false }), 960);
      }
      scheduleHint(false);
    }, delay);
  }

  function hideBlessing() {
    if (blessingTimer !== undefined) cancel(blessingTimer);
    blessingTimer = undefined;
    if (view.blessingVisible) patch({ blessingVisible: false });
  }

  function tapRedTile() {
    if (!visible || view.blessingVisible || view.rangeSettingsOpen) return;
    if (tapTimer !== undefined) cancel(tapTimer);
    if (hintEnd !== undefined) cancel(hintEnd);
    const copy = deps.draw();
    patch({
      redHintActive: false, redTapFeedback: true, blessingVisible: true,
      blessingLong: copy.title.length > 12, blessingTitleParts: splitBlessingText(copy.title),
      blessingNoteParts: splitBlessingText(copy.subtitle)
    });
    tapTimer = schedule(() => patch({ redTapFeedback: false }), 180);
    blessingTimer = schedule(hideBlessing, 7200);
  }

  function show() {
    if (disposed) return;
    visible = true;
    if (hintTimer !== undefined) cancel(hintTimer);
    scheduleHint(true);
    // Page 初值在模块加载时建立；跨日重新进入时以当前北京时间为准。
    const day = today();
    const saved = deps.readRange(day);
    if (range.startDate !== saved.startDate) stats = undefined;
    range = saved;
    patch({ ...dateHeader(day), rangeBadgeText: badge(range), ...(!stats ? amounts() : {}) });
    return refresh(true);
  }

  function hide() {
    if (!visible) return;
    visible = false;
    request++;
    stopLoading();
    for (const timer of [hintTimer, hintEnd, tapTimer]) if (timer !== undefined) cancel(timer);
    hintTimer = hintEnd = tapTimer = undefined;
    hideBlessing();
    if (view.redHintActive || view.redTapFeedback) patch({ redHintActive: false, redTapFeedback: false });
  }

  function resetIdentity() {
    request++;
    stats = undefined;
    stopLoading();
    patch({ ...amounts(), rangeSettingsOpen: false, error: false });
    return refresh();
  }

  function openRangeSettings() {
    if (!visible || view.loading) return;
    hideBlessing();
    patch({
      ...dateHeader(today()), rangeSettingsOpen: true, draftStartDate: range.startDate,
      draftDateLabel: formatRangeDate(range.startDate), draftTagId: range.tagId
    });
  }

  function setDraftDate(date: unknown) {
    if (!view.rangeSettingsOpen || !isValidRangeDate(date, today())) return;
    patch({ draftStartDate: date, draftDateLabel: formatRangeDate(date), draftTagId: date ? view.draftTagId : 'none' });
  }

  function selectRangeTag(id: unknown) {
    if (!view.rangeSettingsOpen || !view.draftStartDate || typeof id !== 'string') return;
    if (STATS_RANGE_TAGS.some(tag => tag.id === id)) patch({ draftTagId: id });
  }

  function applyRange() {
    if (!visible || !view.rangeSettingsOpen || view.loading) return;
    const startDate = view.draftStartDate;
    const tagId = startDate ? view.draftTagId : 'none';
    const dateChanged = startDate !== range.startDate;
    if (dateChanged || tagId !== range.tagId) {
      try { deps.saveRange(startDate, tagId, today()); }
      catch { deps.notify('设置未保存，请重试'); return; }
      range = { startDate, tagId };
    }
    // 仅改标签无需读取账本。日期改变后按已保存的新范围重算。
    if (dateChanged) stats = undefined;
    patch({ rangeSettingsOpen: false, rangeBadgeText: badge(range), ...(dateChanged ? amounts() : {}) });
    if (dateChanged) return refresh();
  }

  function rangeInfo() {
    const label = rangeTagName(range.tagId);
    const info = range.startDate ? '当前从' + formatRangeDate(range.startDate) + '开始统计，包含当天及之后的记录。' : '当前统计历史所有输赢。';
    return (label ? '标签：' + label + '。\n' : '') + info + '本月和今年不受影响。点击旁边的幺鸡图标可以修改。';
  }

  function toggleMetric(key: unknown) {
    if (key !== 'total' && key !== 'month' && key !== 'year') return;
    hidden[key] = !hidden[key];
    patch({ [key]: metric(key, view[key].label, stats?.[key], hidden[key]) });
  }

  return {
    show, hide, dispose() { disposed = true; hide(); }, refresh, resetIdentity,
    tapRedTile, hideBlessing, toggleMetric, openRangeSettings, rangeInfo, setDraftDate,
    selectRangeTag, applyRange, closeRangeSettings() { patch({ rangeSettingsOpen: false }); }
  };
}

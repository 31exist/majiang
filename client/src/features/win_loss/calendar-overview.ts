import { amountClass, firstMonth, monthInfo, monthTotal, recordClass, shiftMonth, signedText } from './calendar-model';
import type { DateMap } from './repository';

type Month = ReturnType<typeof monthInfo>;
export interface Screen { windowWidth: number; windowHeight: number }
export interface Measurement { top: number; height: number }

export function overviewMonths(today: string) {
  const [year, month] = today.split('-').map(Number);
  const [minYear, minMonth] = firstMonth.split('-').map(Number);
  const length = Math.max(0, (year - minYear) * 12 + month - minMonth + 1);
  return Array.from({ length }, (_, index) => monthInfo(shiftMonth(today.slice(0, 7), -index)));
}

function pairRows(months: Month[], index: number) {
  return Math.max(months[index].rows, months[index ^ 1]?.rows || 0);
}

// 一屏包含底部露出的卡片。首行等高，同排两个自然月按较高的周数估算。
export function overviewPageSize(months: Month[], screen: Screen, measured?: Measurement) {
  const scale = screen.windowWidth / 750;
  if (!months.length || !Number.isFinite(scale) || scale <= 0 || !Number.isFinite(screen.windowHeight) || screen.windowHeight <= 0) return 4;
  const dayHeight = 40 + 4 * scale;
  const usable = measured && Number.isFinite(measured.top) && Number.isFinite(measured.height) && measured.height > 0;
  const overhead = measured && usable ? measured.height - pairRows(months, 0) * dayHeight : 66 + 36 * scale;
  let top = measured && usable ? measured.top : 40 * scale;
  let count = 0;
  while (count < months.length && top < screen.windowHeight - .01) {
    top += overhead + pairRows(months, count) * dayHeight + 24 * scale;
    count += 2;
  }
  return Math.max(2, count);
}

export function overviewCards(months: Month[], maps: Record<string, DateMap>, failed = false) {
  return months.map((item, index) => {
    const { key, title, count, offset } = item;
    const map = maps[key];
    const total = map ? monthTotal(map) : 0;
    const status = map ? 'ready' : failed ? 'error' : 'loading';
    const amount = map ? signedText(total) + '元' : '--';
    const label = title + (map ? '，净输赢' + amount + '，点击查看单月详情' : failed ? '，查询失败，点击重试' : '，正在查询');
    const grid = Array.from({ length: pairRows(months, index) * 7 }, (_, id) => {
      const day = id - offset + 1;
      if (day < 1 || day > count) return { id, day: '', classes: 'empty-cell', result: '', tone: '' };
      const row = map?.[key + '-' + String(day).padStart(2, '0')];
      return {
        id, day,
        classes: row ? recordClass(row.signed) : '',
        result: row ? row.signed > 0 ? '赢' : row.signed < 0 ? '输' : '平' : '',
        tone: row ? amountClass(row.signed) : '',
      };
    });
    return { key, title, status, amount, tone: map ? amountClass(total) : 'neutral', label, grid };
  });
}
export type OverviewCards = ReturnType<typeof overviewCards>;

interface Dependencies {
  today(): string;
  screen(): Screen;
  measure(): Promise<Measurement | undefined>;
  bottom(): Promise<number | undefined>;
  read(entries: Month[]): Promise<Record<string, DateMap>>;
  check(): Promise<unknown>;
  subscribeSnapshot(listener: () => void): () => void;
  subscribeIdentity(listener: () => void): () => void;
  publish(cards: OverviewCards): void;
  stopRefresh(): void;
  open(key: string): void;
}

export function initialCards(today: string, screen: Screen) {
  const months = overviewMonths(today);
  return overviewCards(months.slice(0, overviewPageSize(months, screen)), {});
}

export function createOverviewController(deps: Dependencies) {
  let months = overviewMonths(deps.today()), maps: Record<string, DateMap> = {};
  let pageSize = overviewPageSize(months, deps.screen()), shown = pageSize;
  let active = false, disposed = false, ready = false, failed = false, request = 0;
  let busy = false, morePending = false, canLoad = false, scrollTop = 0, touchStart: number | undefined;

  function current(ticket: number) { return active && ticket === request; }
  function publish() {
    if (active) deps.publish(overviewCards(months.slice(0, shown), maps, failed));
  }

  // 翻页只读取同一账本中的新增月份，不再发起额外摘要检查。
  async function load(check: boolean, append = false, keepPagination = false) {
    if (!active || !ready) return;
    const ticket = ++request;
    const start = append ? shown : 0;
    if (!append) months = overviewMonths(deps.today());
    shown = Math.min(months.length, append ? shown + pageSize : Math.max(pageSize, shown));
    const entries = months.slice(start, shown);
    busy = true;
    failed = false;
    if (!keepPagination) canLoad = morePending = false;
    publish();

    async function read() {
      const fresh = await deps.read(entries);
      if (!current(ticket)) return;
      if (entries.some(item => !fresh[item.key])) throw new Error('月历数据缺失');
      maps = append ? { ...maps, ...fresh } : fresh;
      publish();
    }
    try {
      const validation = check ? deps.check() : null;
      validation?.catch(() => {});
      await read();
      if (current(ticket) && validation) {
        await validation;
        if (current(ticket)) await read();
      }
    } catch {
      if (current(ticket)) {
        failed = entries.some(item => !maps[item.key]);
        publish();
      }
    } finally {
      if (current(ticket)) {
        busy = false;
        if (!append) deps.stopRefresh();
        if (morePending && !failed && shown < months.length) await load(false, true);
      }
    }
  }

  // 首次全量返回时也会通知快照变化，不丢弃用户在加载期间的上划。
  const offSnapshot = deps.subscribeSnapshot(() => { void load(false, false, true); });
  const offIdentity = deps.subscribeIdentity(() => {
    request++;
    maps = {};
    if (ready) void load(false);
    else publish();
  });

  async function prepare() {
    const measured = await deps.measure().catch(() => undefined);
    if (disposed) return;
    pageSize = overviewPageSize(months, deps.screen(), measured);
    shown = pageSize;
    ready = true;
    return load(true);
  }
  function show() {
    if (disposed) return;
    active = true;
    if (ready) return load(true);
    publish();
  }
  function hide() {
    active = busy = morePending = canLoad = false;
    request++;
    touchStart = undefined;
  }
  function dispose() {
    hide();
    disposed = true;
    offSnapshot();
    offIdentity();
  }

  function nextPage() {
    if (!active || !ready || !canLoad || failed || shown >= months.length) return;
    canLoad = false;
    if (busy) { morePending = true; return; }
    return load(false, true);
  }
  async function endGesture(y?: number) {
    const start = touchStart;
    touchStart = undefined;
    if (!active || !ready || start === undefined || y === undefined || start - y < 24 || shown >= months.length) return;
    // 内容刚好不足一屏时不会触发 onReachBottom，手指上划且接近底部才补一页。
    const ticket = request;
    const bottom = await deps.bottom().catch(() => undefined);
    if (current(ticket) && bottom !== undefined && bottom <= deps.screen().windowHeight + 50) return nextPage();
  }
  function open(key: string) {
    if (!active || !months.slice(0, shown).some(item => item.key === key)) return;
    if (maps[key]) deps.open(key);
    else if (failed) return load(true);
  }
  return {
    show, prepare, hide, dispose, nextPage, endGesture, open,
    refresh() { if (!ready) deps.stopRefresh(); else return load(true); },
    pageScroll(top: number) { if (active && top > scrollTop) canLoad = true; scrollTop = top; },
    beginGesture(y?: number) { touchStart = y; },
    moveGesture() { if (active && ready) canLoad = true; },
  };
}

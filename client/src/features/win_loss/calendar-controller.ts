import { MIN_RECORD_DATE } from '../../utils/date';
import { calendarTarget, calendarView, firstMonth, monthInfo, shiftMonth, type CalendarView } from './calendar-model';
import type { DateMap } from './repository';

interface Point { clientX: number; clientY: number }
interface Dependencies {
  today(): string;
  now(): number;
  read(year: number, month: number): Promise<DateMap>;
  check(): Promise<unknown>;
  subscribeSnapshot(listener: () => void): () => void;
  subscribeIdentity(listener: () => void): () => void;
  publish(view: CalendarView): void;
  stopRefresh(): void;
  open(date: string): void;
  future(): void;
}

export function createCalendarController(deps: Dependencies) {
  let active = false, disposed = false, request = 0;
  let today = deps.today(), month = today.slice(0, 7), selected = '', showLunar = true;
  let map: DateMap | null = null, error = false;
  let start: { x: number; y: number; at: number } | null = null, suppressUntil = 0;

  function publish() {
    if (active) deps.publish(calendarView(today, month, selected, showLunar, map, error));
  }
  async function refresh(check = true) {
    if (!active) return;
    const ticket = ++request;
    const entry = monthInfo(month);
    const current = () => ticket === request && active;
    error = false;
    publish();
    try {
      // 已有缓存立即展示。只在进页、下拉和重试时做后台检查。
      const validation = check ? deps.check() : null;
      validation?.catch(() => {});
      const local = await deps.read(entry.year, entry.month);
      if (!current()) return;
      map = local;
      publish();
      if (validation) {
        await validation;
        if (!current()) return;
        const verified = await deps.read(entry.year, entry.month);
        if (!current()) return;
        map = verified;
        publish();
      }
    } catch {
      if (current() && !map) { error = true; publish(); }
    } finally {
      if (current()) deps.stopRefresh();
    }
  }

  const offSnapshot = deps.subscribeSnapshot(() => { void refresh(false); });
  const offIdentity = deps.subscribeIdentity(() => {
    request++;
    map = null;
    selected = '';
    void refresh(false);
  });

  function show(target: unknown, lunarPreference: unknown) {
    if (disposed) return;
    active = true;
    today = deps.today();
    const next = calendarTarget(target, today);
    if (month !== next.month) map = null;
    month = next.month;
    selected = next.selected;
    showLunar = typeof lunarPreference === 'boolean' ? lunarPreference : true;
    return refresh();
  }
  function hide() {
    active = false;
    request++;
    start = null;
    suppressUntil = 0;
  }
  function dispose() {
    hide();
    disposed = true;
    offIdentity();
    offSnapshot();
  }

  function chooseMonth(key: string) {
    if (!active) return;
    today = deps.today();
    if (key < firstMonth || key > today.slice(0, 7)) return;
    if (key !== month) {
      month = key;
      map = null;
      selected = '';
    }
    return refresh(false);
  }

  function setLunar(value: boolean) {
    if (!active || showLunar === value) return;
    showLunar = value;
    publish();
  }
  function touchStart(touches: Point[]) {
    start = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY, at: deps.now() } : null;
  }
  function touchEnd(point?: Point) {
    const from = start;
    start = null;
    if (!active || !from || !point || deps.now() - from.at > 900) return;
    const dx = point.clientX - from.x, dy = point.clientY - from.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    suppressUntil = deps.now() + 350;
    return chooseMonth(shiftMonth(month, dx > 0 ? -1 : 1));
  }
  function tap(date: string) {
    if (!active || deps.now() < suppressUntil || date < MIN_RECORD_DATE) return;
    if (date > deps.today()) deps.future();
    else deps.open(date);
  }
  return {
    show, hide, dispose, refresh, setLunar, touchStart, touchEnd, tap,
    cancelSwipe() { start = null; },
    backToToday() { return chooseMonth(deps.today().slice(0, 7)); },
  };
}

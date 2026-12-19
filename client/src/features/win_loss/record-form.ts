import type { IdentityScope } from '../../api/client';
import { buildDatePicker, daysBefore, formatDateCN, MIN_RECORD_DATE } from '../../utils/date';
import { solarStrToLunar } from '../../utils/lunar';
import { validRecordDate } from './hash';

type Phase = 'loading' | 'error' | 'ready' | 'confirming' | 'saving' | 'saved';
interface Dependencies {
  today(): string;
  getRecord(date: string): Promise<{ amount: number; isWin: boolean } | null>;
  addRecord(date: string, amount: number, isWin: boolean): Promise<unknown>;
  subscribeIdentity(listener: () => void): () => void;
  getIdentityScope(): IdentityScope;
  isCurrentIdentityScope(scope: IdentityScope): boolean;
  currentNavigationVersion(): number;
  confirm(content: string): Promise<boolean>;
  notify(message: string): void;
  openCalendar(date: string, failed: () => void): void;
  publish(value: RecordFormView): void;
}

function dateView(date: string, today: string) {
  const days = daysBefore(date, today);
  return {
    dateCN: date.slice(0, 4) + '年' + formatDateCN(date),
    dateBadge: days === 0 ? '今天' : days === 1 ? '昨天' : days === 2 ? '前天' : days > 2 ? days + '天前' : '',
    dateLunar: solarStrToLunar(date)
  };
}

function view(
  labels: ReturnType<typeof dateView>, picker: ReturnType<typeof buildDatePicker>,
  phase: Phase, amount: string, isWin: boolean, isEdit: boolean
) {
  const hasAmount = Number(amount) !== 0;
  return {
    ...labels,
    columns: picker.columns,
    pickerValue: picker.value,
    phase, isWin, isEdit,
    pickerDisabled: phase === 'confirming' || phase === 'saving' || phase === 'saved',
    amountText: (hasAmount ? isWin ? '+' : '-' : '') + amount,
    amountClass: hasAmount ? isWin ? 'pos' : 'neg' : 'neutral',
    amountSmall: amount.length > 4
  };
}
export type RecordFormView = ReturnType<typeof view>;

export function initialRecordForm(today: string): RecordFormView {
  return view(dateView(today, today), buildDatePicker(today, today), 'loading', '', true, false);
}

export function createRecordForm(deps: Dependencies, candidate?: string) {
  let today = deps.today();
  let date = validRecordDate(candidate) && candidate >= MIN_RECORD_DATE && candidate <= today ? candidate : today;
  let picker = buildDatePicker(date, today), labels = dateView(date, today);
  let amount = '', isWin = true, isEdit = false;
  let phase: Phase = 'loading', sequence = 0, visible = false, disposed = false;

  function publish() {
    if (!disposed && visible) deps.publish(view(labels, picker, phase, amount, isWin, isEdit));
  }

  function updateDate(next: string) {
    today = deps.today();
    date = next;
    labels = dateView(date, today);
    picker = buildDatePicker(date, today);
  }

  async function load() {
    const ticket = ++sequence;
    phase = 'loading';
    amount = '';
    isWin = true;
    isEdit = false;
    publish();
    if (!visible) return;
    try {
      const existing = await deps.getRecord(date);
      if (ticket !== sequence) return;
      isEdit = existing !== null;
      isWin = existing?.isWin ?? true;
      amount = existing ? String(existing.amount) : '0';
      phase = 'ready';
    } catch {
      if (ticket !== sequence) return;
      phase = 'error';
    }
    publish();
  }

  const unsubscribe = deps.subscribeIdentity(() => {
    if (!disposed) void load();
  });

  function show() {
    if (disposed || visible) return;
    visible = true;
    updateDate(date);
    // 保存成功时若处于后台，回到表单重新读取当天，避免停在禁用状态。
    if (phase === 'loading' || phase === 'saved') void load();
    else publish();
  }

  function hide() {
    visible = false;
    // 切后台时，读请求和未确认的操作失效。已发出的写入仍由账本层完成。
    if (phase === 'loading' || phase === 'confirming') {
      sequence++;
      if (phase === 'confirming') phase = 'ready';
    }
  }

  function dispose() {
    disposed = true;
    visible = false;
    sequence++;
    unsubscribe();
  }

  function canPick() {
    return visible && (phase === 'ready' || phase === 'loading' || phase === 'error');
  }

  function resetPicker() {
    if (!canPick()) return;
    updateDate(date);
    publish();
  }

  function changeColumn(column: number, index: number) {
    if (!canPick() || !picker.columns[column]?.[index]) return;
    const parts = picker.date.split('-').map(Number);
    parts[column] = parseInt(picker.columns[column][index], 10);
    picker = buildDatePicker(parts.join('-'), deps.today());
    publish();
  }

  function confirmPicker(indices: number[]) {
    if (!canPick() || indices.length !== 3 || !indices.every(Number.isInteger)) return;
    // 使用三列最终索引一次性还原，快速滚动后旧月份的日列可能尚未收紧。
    const [y, m, d] = indices;
    const selected = [Number(MIN_RECORD_DATE.slice(0, 4)) + y, m + 1, d + 1].join('-');
    const next = buildDatePicker(selected, deps.today()).date;
    if (next === date) return resetPicker();
    updateDate(next);
    void load();
  }

  function pressKey(key: string) {
    if (!visible || phase !== 'ready') return;
    if (key === '清空') amount = '0';
    else if (key === '删除') amount = amount.slice(0, -1) || '0';
    else if (/^\d$/.test(key)) {
      if (amount.length >= 5) return deps.notify('单日最多输入5位金额');
      amount = amount === '0' ? key : amount + key;
    } else return;
    publish();
  }

  function selectResult(win: boolean) {
    if (!visible || phase !== 'ready' || win === isWin) return;
    isWin = win;
    publish();
  }

  async function save() {
    if (!visible || phase !== 'ready' || !amount) return;
    const currentDate = deps.today(), value = Number(amount);
    if (date < MIN_RECORD_DATE) return deps.notify('最早只能记录2026年1月1日');
    if (date > currentDate) return deps.notify('不能记录今天之后的账目');
    if (!Number.isInteger(value) || value < 0 || value > 99999) return deps.notify('请输入0到99999的整元金额');

    const ticket = ++sequence;
    const scope = deps.getIdentityScope(), navigation = deps.currentNavigationVersion();
    const current = () => ticket === sequence && deps.isCurrentIdentityScope(scope);
    const active = () => current() && visible && navigation === deps.currentNavigationVersion();
    const days = daysBefore(date, currentDate);
    if (days > 3) {
      phase = 'confirming';
      publish();
      const accepted = await deps.confirm('您选择的日期是' + days + '天前，确认保存吗？').catch(() => false);
      if (!current()) return;
      if (!accepted || !active()) {
        phase = 'ready';
        publish();
        return;
      }
    }

    phase = 'saving';
    publish();
    try {
      await deps.addRecord(date, value, isWin);
    } catch (error) {
      if (!current()) return;
      phase = 'ready';
      publish();
      if (active()) {
        const rejected = (error as { definiteRejection?: boolean } | null)?.definiteRejection;
        deps.notify(rejected ? '保存失败，内容已保留，请重试' : '未确认保存结果，请查询后核对');
      }
      return;
    }
    if (!current()) return;
    phase = 'saved';
    publish();
    if (!active()) return;
    deps.openCalendar(date, () => {
      if (!active()) return;
      phase = 'ready';
      publish();
      deps.notify('已保存，请返回日历查看');
    });
  }

  function retry() {
    if (visible && phase === 'error') void load();
  }

  return { show, hide, dispose, retry, resetPicker, changeColumn, confirmPicker, selectResult, pressKey, save };
}

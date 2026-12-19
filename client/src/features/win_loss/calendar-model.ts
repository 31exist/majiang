import { MIN_RECORD_DATE } from '../../utils/date';
import { solarStrToLunar } from '../../utils/lunar';
import { formatMoney } from '../../utils/money';
import { validRecordDate } from './hash';
import type { DateMap } from './repository';

export const weekNames = ['一', '二', '三', '四', '五', '六', '日'];
export const firstMonth = MIN_RECORD_DATE.slice(0, 7);

export function calendarTarget(target: unknown, today: string) {
  const current = today.slice(0, 7);
  if (typeof target === 'string' && target >= firstMonth && target.slice(0, 7) <= current) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(target)) return { month: target, selected: '' };
    if (validRecordDate(target) && target <= today) return { month: target.slice(0, 7), selected: target };
  }
  return { month: current, selected: '' };
}

export function shiftMonth(key: string, offset: number) {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}

// 周一为首列。单月用真实相邻日期补齐首尾，多月只占位。
export function monthInfo(key: string) {
  const [year, month] = key.split('-').map(Number);
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { key, title: year + '年' + month + '月', year, month, offset, count, rows: Math.ceil((offset + count) / 7) };
}

export function monthTotal(map: DateMap) {
  return Object.values(map).reduce((sum, row) => sum + row.signed, 0);
}

export function signedText(value: number) {
  return value > 0 ? '+' + value : String(value);
}

export function amountClass(value: number) {
  return value > 0 ? 'pos' : value < 0 ? 'neg' : 'zero';
}

export function recordClass(value: number) {
  return value > 0 ? 'has-win' : value < 0 ? 'has-loss' : 'has-zero';
}

function shortLunar(date: string) {
  const lunar = solarStrToLunar(date);
  const split = lunar.indexOf('月') + 1;
  return lunar.endsWith('初一') ? lunar.slice(0, split) : lunar.slice(split);
}

export function buildMonthGrid(key: string, today: string, selected: string, map: DateMap | null) {
  const { year, month, offset, rows } = monthInfo(key);
  return Array.from({ length: rows * 7 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1, index - offset + 1)).toISOString().slice(0, 10);
    const outside = !date.startsWith(key);
    const row = !outside && map ? map[date] : null;
    const amount = row ? formatMoney(row.signed, true).text : '';
    const amountSize = amount.length > 6 || (amount.endsWith('万') && amount.length > 5)
      ? 'tiny-amount' : amount.length > 4 ? 'small-amount' : '';
    const classes = [
      outside ? 'outside-month' : '', date === today ? 'is-today' : '',
      row ? recordClass(row.signed) : '', date === selected && !outside ? 'is-selected' : '',
    ];
    const action = date < MIN_RECORD_DATE ? '，不可记账' : date > today ? '，未到记账日期'
      : row ? '，输赢' + signedText(row.signed) + '元，点击修改' : '，点击记账';
    const label = date + (date === selected ? '，刚保存的日期' : '') + (outside ? '，非本月' : '') + action;
    return {
      date, day: Number(date.slice(8)), lunar: shortLunar(date), isToday: date === today, disabled: date < MIN_RECORD_DATE,
      classes: classes.filter(Boolean).join(' '), label, amount, amountStyle: row ? amountClass(row.signed) + ' ' + amountSize : '',
    };
  });
}

export function calendarView(today: string, key = today.slice(0, 7), selected = '', showLunar = true, map: DateMap | null = null, error = false) {
  const total = map ? monthTotal(map) : 0;
  const money = formatMoney(total);
  return {
    weekNames, title: monthInfo(key).title, showLunar, loading: !map && !error, error,
    grid: buildMonthGrid(key, today, selected, map),
    summaryLabel: key === today.slice(0, 7) ? '本月总输赢' : '当月总输赢',
    summaryClass: (map ? amountClass(total) : 'zero') + (money.text.length > 6 ? ' summary-small' : ''),
    whole: map ? money.whole : '--', fraction: money.fraction, suffix: money.suffix,
  };
}

export type CalendarView = ReturnType<typeof calendarView>;

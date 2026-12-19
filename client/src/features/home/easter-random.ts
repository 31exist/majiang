import { EASTER_COPY } from './easter-copy';

const KEY = 'easter_copy_cycle_v1';
const VERSION = 5;
interface Cycle {
  version: number;
  order: string[];
  cursor: number;
  bags: Record<string, string[]>;
  last: Record<string, string>;
}

let memoryState: Cycle | undefined;
const copyById = new Map(EASTER_COPY.map(item => [item.id, item] as const));
const idsBySeries = new Map<string, string[]>();
for (const { id, series } of EASTER_COPY) {
  if (!idsBySeries.has(series)) idsBySeries.set(series, []);
  idsBySeries.get(series)!.push(id);
}
const seriesNames = [...idsBySeries.keys()];

function shuffle(values: string[], random: () => number) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function isValid(state: Cycle | undefined): state is Cycle {
  return !!state && state.version === VERSION && Array.isArray(state.order) &&
    state.order.length === seriesNames.length && new Set(state.order).size === seriesNames.length &&
    state.order.every(name => idsBySeries.has(name)) && Number.isInteger(state.cursor) &&
    state.cursor >= 0 && state.cursor < seriesNames.length && !!state.bags && !!state.last &&
    seriesNames.every(name => {
      const bag = state.bags[name];
      return Array.isArray(bag) && bag.length <= idsBySeries.get(name)!.length &&
        new Set(bag).size === bag.length && bag.every(id => copyById.get(id)?.series === name) &&
        (state.last[name] === '' || copyById.get(state.last[name])?.series === name);
    });
}

function newCycle(random: () => number): Cycle {
  const bags: Cycle['bags'] = {}, last: Cycle['last'] = {};
  for (const name of seriesNames) { bags[name] = []; last[name] = ''; }
  return { version: VERSION, order: shuffle(seriesNames, random), cursor: 0, bags, last };
}

export function drawBlessing(random = Math.random) {
  if (!memoryState) {
    let saved: Cycle | undefined;
    try { saved = wx.getStorageSync(KEY); } catch { /* 存储不可用时仅在本次会话轮换。 */ }
    memoryState = isValid(saved) ? saved : newCycle(random);
  }
  // 系列按次序轮换，每组独立洗牌；两轮交界时避免连续抽出同一条。
  const state = memoryState;
  const name = state.order[state.cursor];
  let bag = state.bags[name];
  if (!bag.length) {
    bag = shuffle(idsBySeries.get(name)!, random);
    if (bag.length > 1 && bag[bag.length - 1] === state.last[name]) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    state.bags[name] = bag;
  }
  const id = bag.pop()!;
  state.last[name] = id;
  state.cursor = (state.cursor + 1) % state.order.length;
  try { wx.setStorageSync(KEY, state); } catch { /* 继续使用内存中的轮换状态。 */ }
  return copyById.get(id)!;
}

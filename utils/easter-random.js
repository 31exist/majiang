import { EASTER_COPY } from './easter-copy.js';
const KEY = 'easter_copy_cycle_v1';
const VERSION = 5;
let memoryState = null;
const copyById = new Map(EASTER_COPY.map(item => [item.id, item]));
const seriesNames = [...new Set(EASTER_COPY.map(item => item.series))];
const idsBySeries = new Map(seriesNames.map(name => [name, EASTER_COPY.filter(item => item.series === name).map(item => item.id)]));
function shuffle(values, random) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function isValid(state) {
  return state && state.version === VERSION && Array.isArray(state.order) &&
    state.order.length === seriesNames.length && new Set(state.order).size === seriesNames.length &&
    state.order.every(name => idsBySeries.has(name)) && Number.isInteger(state.cursor) &&
    state.cursor >= 0 && state.cursor < seriesNames.length && state.bags && state.last &&
    seriesNames.every(name => {
      const bag = state.bags[name];
      return Array.isArray(bag) && bag.length <= idsBySeries.get(name).length &&
        new Set(bag).size === bag.length && bag.every(id => copyById.get(id)?.series === name) &&
        (state.last[name] === '' || copyById.get(state.last[name])?.series === name);
    });
}
export function drawBlessing(storage = uni, random = Math.random) {
  let state;
  try { state = storage.getStorageSync(KEY) || memoryState; } catch (_) { state = memoryState; }
  if (!isValid(state)) {
    state = { version: VERSION, order: shuffle(seriesNames, random), cursor: 0,
      bags: Object.fromEntries(seriesNames.map(name => [name, []])),
      last: Object.fromEntries(seriesNames.map(name => [name, ''])) };
  }
  // Series take turns; each series maintains its own independent shuffled cycle.
  const name = state.order[state.cursor];
  let bag = state.bags[name];
  if (!bag.length) {
    bag = shuffle(idsBySeries.get(name), random);
    if (bag.length > 1 && bag[bag.length - 1] === state.last[name]) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    state.bags[name] = bag;
  }
  const id = bag.pop();
  state.last[name] = id;
  state.cursor = (state.cursor + 1) % state.order.length;
  memoryState = state;
  try { storage.setStorageSync(KEY, state); } catch (_) { /* Keep working in memory when storage is unavailable. */ }
  return copyById.get(id);
}

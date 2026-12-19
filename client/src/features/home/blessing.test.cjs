const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const home = path.join(process.env.CLIENT_TEST_BUILD, 'features/home');
const { EASTER_COPY } = require(path.join(home, 'easter-copy.js'));
const { BLESSING_PHRASES, splitBlessingText } = require(path.join(home, 'blessing-layout.js'));

test('每条分行规则都能匹配当前祝福文案的完整分句', () => {
  const clauses = new Set(EASTER_COPY.flatMap(item => [item.title, item.subtitle])
    .filter(line => !line.startsWith('今日打牌宜'))
    .flatMap(line => line.split(/[，。！？；、]+/)));
  for (const [text, parts] of Object.entries(BLESSING_PHRASES)) {
    assert.ok(clauses.has(text), '分行规则已无对应文案 ' + text);
    assert.equal(parts.join(''), text);
  }
});

test('按短语排版且原文完整', () => {
  for (const entry of EASTER_COPY) {
    for (const line of [entry.title, entry.subtitle]) {
      const parts = splitBlessingText(line);
      assert.equal(parts.join(''), line);
      assert.equal(new Set(parts).size, parts.length, '同一行短语不能重复作为 WXML key ' + line);
    }
  }
  assert.deepEqual(splitBlessingText('今日打牌宜自摸一万'), ['今日打牌宜', '自摸一万']);
  assert.deepEqual(splitBlessingText('好牌来了，别飘'), ['好牌来了，别飘']);
});

test('每轮各系列只出现一次，系列不重抽，重启后接续抽签', t => {
  const prior = global.wx;
  t.after(() => { global.wx = prior; });
  let state;
  global.wx = {
    getStorageSync(key) { assert.equal(key, 'easter_copy_cycle_v1'); return structuredClone(state); },
    setStorageSync(key, data) { assert.equal(key, 'easter_copy_cycle_v1'); state = structuredClone(data); }
  };
  const file = path.join(home, 'easter-random.js');
  const allSeries = [...new Set(EASTER_COPY.map(item => item.series))];
  const groups = allSeries.map(series => EASTER_COPY.filter(item => item.series === series).length);
  const draws = new Map(allSeries.map(series => [series, []]));
  for (let round = 0; round <= Math.max(...groups); round++) {
    const seen = new Set();
    for (let i = 0; i < allSeries.length; i++) {
      if (round === 1 && i === 1) delete require.cache[require.resolve(file)];
      const item = require(file).drawBlessing(() => 0.42);
      seen.add(item.series);
      draws.get(item.series).push(item.id);
    }
    assert.equal(seen.size, allSeries.length);
  }
  for (const [i, series] of allSeries.entries()) {
    const ids = draws.get(series), size = groups[i];
    assert.equal(new Set(ids.slice(0, size)).size, size);
    assert.notEqual(ids[size - 1], ids[size]);
  }
});

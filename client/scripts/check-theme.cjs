// Static visual-contract and project-integrity checks; no device/browser claims.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../src');
const projectRoot = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const tokens = JSON.parse(read('config/ui-tokens.json'));
const pages = ['pages/index/index.wxss', 'pages/calendar/calendar.wxss', 'pages/record/record.wxss', 'pages/calendar-overview/calendar-overview.wxss'];
function luminance(hex) {
  const values = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return values.reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
const pairs = [];
for (const name of ['color-text', 'color-text-secondary', 'color-text-meta', 'color-zero', 'color-win', 'color-loss']) {
  for (const bg of ['color-background', 'color-surface']) pairs.push([tokens[name], tokens[bg], name]);
}
pairs.push([tokens['color-win'], '#fcf0f0', 'win selection'], [tokens['color-loss'], '#edf5f1', 'loss selection'], ['#ffffff', tokens['color-brand'], 'button text'], [tokens['color-text-meta'], '#f4f5f6', 'metadata on neutral surface']);
pairs.push([tokens['calendar-action-text'], tokens['calendar-action-background'], 'calendar action'], [tokens['calendar-action-text'], tokens['calendar-action-pressed'], 'calendar action pressed']);
// Read the actual mini-calendar fills so a later style change cannot bypass contrast checks.
const overviewSource = read(pages[3]);
const dayColor = overviewSource.match(/\.cell-day\s*\{[^}]*color:\s*(#[\da-f]{6})/i)?.[1];
assert.ok(dayColor, 'missing mini-calendar day text color');
for (const [name, state] of [['has-win', 'pos'], ['has-loss', 'neg'], ['has-zero', 'zero']]) {
  const rule = overviewSource.match(new RegExp('\\.' + name + '\\s*\\{([^}]+)\\}'));
  const background = rule && rule[1].match(/background:\s*(#[\da-f]{6})/i);
  assert.ok(background, `missing mini-calendar ${name} surface`);
  const resultRule = overviewSource.match(new RegExp('^\\s*\\.' + state + '\\s*\\{([^}]+)\\}', 'im'))?.[1];
  const rawColor = resultRule?.match(/color:\s*([^;]+)/)?.[1].trim();
  const tokenName = rawColor?.match(/^var\(--([\w-]+)\)$/)?.[1];
  const resultColor = tokenName ? tokens[tokenName] : rawColor;
  assert.ok(resultColor, `missing mini-calendar ${name} result color`);
  pairs.push([resultColor, background[1], `mini-calendar ${name} result`], [dayColor, background[1], `mini-calendar ${name} date`]);
}
pairs.push([dayColor, tokens['color-surface'], 'mini-calendar unrecorded date']);
for (const [fg, bg, label] of pairs) assert.ok(contrast(fg, bg) >= 4.5, `${label}: ${contrast(fg, bg).toFixed(2)} < 4.5`);
assert.equal(tokens['font-caption'], 'max(28rpx, 14px)'); assert.equal(tokens['font-body'], 'max(32rpx, 16px)');
for (const file of pages) {
  const source = read(file);
  for (const token of ['color-background', 'color-text', 'color-win', 'color-loss']) assert.ok(source.includes(`var(--${token})`), `${file} missing shared ${token}`);
}
assert.match(read('app.wxss'), /@import '\.\/styles\/theme\.wxss'/);
assert.match(read(pages[0]), /\.section-heading\s*\{[^}]*min-height: 44px/);
assert.doesNotMatch(read(pages[0]), /\.stats-status\s*\{[^}]*(?:position: absolute|inset:|background:)/);
assert.match(read(pages[1]), /\.calendar-loading-mask\s*\{[^}]*position: absolute/);
assert.match(read(pages[2]), /\.amount-status\s*\{[^}]*position: absolute/);
assert.match(read(pages[2]), /\.amount-row\s*\{[^}]*min-height: calc\(1\.18em \+ 34rpx\)/);
assert.match(read(pages[2]), /\.number-key\s*\{[^}]*height: 128rpx/);
const references = new Set();
for (const file of [...pages, ...pages.map(page=>page.replace('.wxss','.wxml')), 'app.json', 'shared/share.ts']) {
  for (const match of read(file).matchAll(/\/?static\/[\w./-]+\.(?:png|jpg|svg|webp)/g)) references.add(match[0].replace(/^\//, ''));
}
for (const file of references) assert.ok(fs.existsSync(path.join(root, file)), `missing resource ${file}`);
const assets = [];
function collectAssets(directory) {
  for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const file = directory + '/' + entry.name;
    if (entry.isDirectory()) collectAssets(file); else assets.push(file);
  }
}
collectAssets('static');
assert.deepEqual(new Set(assets), references, 'unreferenced or missing static resources');
// Inspect the embedded font itself: renamed labels must not silently fall back to a different font.
const fontCSS = read('styles/tag-font.wxss');
const fontData = fontCSS.match(/data:font\/woff;base64,([^"\)]+)/);
assert.ok(fontData, 'missing embedded label font');
const woff = Buffer.from(fontData[1], 'base64');
assert.equal(woff.toString('ascii', 0, 4), 'wOFF');
let cmap;
for (let i = 0; i < woff.readUInt16BE(12); i++) {
  const table = 44 + i * 20;
  if (woff.toString('ascii', table, table + 4) !== 'cmap') continue;
  const offset = woff.readUInt32BE(table + 4), length = woff.readUInt32BE(table + 8);
  const data = woff.subarray(offset, offset + length);
  cmap = length < woff.readUInt32BE(table + 12) ? require('node:zlib').inflateSync(data) : data;
}
assert.ok(cmap, 'label font has no character map');
const glyphs = new Set();
for (let i = 0; i < cmap.readUInt16BE(2); i++) {
  const entry = 4 + i * 8, platform = cmap.readUInt16BE(entry), encoding = cmap.readUInt16BE(entry + 2);
  if (platform !== 0 && !(platform === 3 && encoding === 1)) continue;
  const offset = cmap.readUInt32BE(entry + 4);
  if (cmap.readUInt16BE(offset) !== 4) continue;
  const segments = cmap.readUInt16BE(offset + 6) / 2;
  for (let segment = 0; segment < segments; segment++) {
    const end = cmap.readUInt16BE(offset + 14 + segment * 2);
    const start = cmap.readUInt16BE(offset + 16 + segments * 2 + segment * 2);
    const delta = cmap.readInt16BE(offset + 16 + segments * 4 + segment * 2);
    const rangePosition = offset + 16 + segments * 6 + segment * 2;
    const range = cmap.readUInt16BE(rangePosition);
    for (let code = start; code <= end && code < 0xffff; code++) {
      const glyph = range ? cmap.readUInt16BE(rangePosition + range + (code - start) * 2) : code;
      if ((!range || glyph) && ((glyph + delta) & 0xffff)) glyphs.add(code);
    }
  }
}
const labels = [...read('features/home/stats-range.ts').matchAll(/name: '([^']+)'/g)].map(match => match[1]);
assert.ok(labels.length >= 8, 'missing home labels');
for (const character of new Set(labels.join('') + '0123456789年月日起')) {
  assert.ok(glyphs.has(character.codePointAt(0)), `label font missing "${character}"; regenerate scripts/subset-tag-font.py`);
}
const usedTokens = new Set();
function inspect(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  assert.ok(entries.length, `empty source directory ${directory}`);
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) inspect(file);
    else if (entry.name.endsWith('.wxss')) {
      for (const [, key] of fs.readFileSync(file, 'utf8').matchAll(/var\(--([\w-]+)(?=\s*[,)])/g)) {
        assert.ok(tokens[key], file + ' undefined token ' + key);
        usedTokens.add(key);
      }
    }
  }
}
inspect(root);
for (const name of Object.keys(tokens)) assert.ok(usedTokens.has(name), 'unused theme token ' + name);
for (const match of fs.readFileSync(path.join(projectRoot, 'README.md'), 'utf8').matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
  if (!/^(?:https?:|#)/.test(match[1])) assert.ok(fs.existsSync(path.join(projectRoot, match[1].split('#')[0])), `broken README link ${match[1]}`);
}
assert.match(read(pages[3]), /\.month-status\s*\{[^}]*position: absolute/);
assert.match(read(pages[3]), /\.mini-heading\s*\{[^}]*min-height: 34px/);
console.log(`PASS: ${pairs.length} text/background contrast pairs >= 4.5:1; all ${pages.length} pages share defined tokens, stable loading regions, 128rpx keypad; ${assets.length} assets all referenced; label glyphs covered; no empty source folders or broken README links.`);

// Static visual-contract and project-integrity checks; no device/browser claims.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const theme = read('styles/theme.css');
const tokens = Object.fromEntries([...theme.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const pages = ['pages/index/index.vue', 'pages/calendar/calendar.vue', 'pages/record/record.vue'];
function luminance(hex) {
  const values = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return values.reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
const pairs = [];
for (const name of ['color-text', 'color-text-secondary', 'color-text-meta', 'color-zero', 'color-win', 'color-loss']) {
  for (const bg of ['color-background', 'color-surface']) pairs.push([tokens[name], tokens[bg], name]);
}
pairs.push([tokens['color-win'], '#fff1ed', 'win selection'], [tokens['color-loss'], '#eef5eb', 'loss selection'], ['#fff0dc', tokens['color-brand'], 'button caption'], ['#fff5dc', tokens['color-brand'], 'button text'], [tokens['color-text-meta'], '#fff0e6', 'metadata on warm surface']);
for (const [fg, bg, label] of pairs) assert.ok(contrast(fg, bg) >= 4.5, `${label}: ${contrast(fg, bg).toFixed(2)} < 4.5`);
assert.equal(tokens['font-caption'], '28rpx'); assert.equal(tokens['font-body'], '32rpx');
for (const file of pages) {
  const source = read(file);
  for (const match of source.matchAll(/var\(--([\w-]+)\)/g)) assert.ok(tokens[match[1]], `${file} undefined token ${match[1]}`);
  for (const token of ['color-background', 'color-text', 'color-win', 'color-loss']) assert.ok(source.includes(`var(--${token})`), `${file} missing shared ${token}`);
}
assert.match(read('App.vue'), /@import '\.\/styles\/theme\.css'/);
assert.match(read(pages[0]), /\.section-heading\s*\{[^}]*min-height: 44px/);
assert.doesNotMatch(read(pages[0]), /\.stats-status\s*\{[^}]*(?:position: absolute|inset:|background:)/);
assert.match(read(pages[1]), /\.calendar-loading-mask\s*\{[^}]*position: absolute/);
assert.match(read(pages[2]), /\.amount-status\s*\{[^}]*position: absolute/);
assert.match(read(pages[2]), /\.amount-row\s*\{[^}]*min-height: calc\(1\.18em \+ 34rpx\)/);
assert.match(read(pages[2]), /\.number-key\s*\{[^}]*height: 128rpx/);
const references = new Set();
for (const file of [...pages, 'pages.json']) {
  for (const match of read(file).matchAll(/\/?static\/[\w./-]+\.(?:png|jpg|svg|webp)/g)) references.add(match[0].replace(/^\//, ''));
}
for (const file of references) assert.ok(fs.existsSync(path.join(root, file)), `missing resource ${file}`);
const assets = fs.readdirSync(path.join(root, 'static/home')).filter(x => !x.startsWith('.')).map(x => 'static/home/' + x);
assert.deepEqual(new Set(assets), references, 'unreferenced or missing static resources');
function inspect(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  assert.ok(entries.length, `empty source directory ${directory}`);
  for (const entry of entries) {
    if (['unpackage', 'node_modules', '.git', '.hbuilderx'].includes(entry.name)) continue;
    if (entry.isDirectory()) inspect(path.join(directory, entry.name));
  }
}
inspect(root);
for (const match of read('README.md').matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
  if (!/^(?:https?:|#)/.test(match[1])) assert.ok(fs.existsSync(path.join(root, match[1].split('#')[0])), `broken README link ${match[1]}`);
}
console.log(`PASS: ${pairs.length} text/background contrast pairs >= 4.5:1; all 3 pages share defined tokens, stable loading regions, 128rpx keypad; ${assets.length} assets all referenced; no empty source folders or broken README links.`);

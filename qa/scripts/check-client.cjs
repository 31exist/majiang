// 只执行本地源码检查，不启动UI、微信或线上数据请求。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--full')) {
  console.error('用法：node qa/scripts/check-client.cjs [--full]');process.exit(1);
}
const files = [];
function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (/\.test\.cjs$/.test(entry.name) && (args[0] === '--full' || entry.name !== 'lunar.test.cjs')) files.push(file);
  }
}
collect(path.join(root, 'client/src'));
collect(path.join(root, 'qa/scenario'));
files.push(path.join(root, 'client/scripts/check-theme.cjs'));
for (const file of files) {
  console.log('\n运行 ' + path.relative(root, file));
  const result = spawnSync(process.execPath, [file], { cwd: root, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
console.log(`\n${files.length}项前端本地检查通过。`);

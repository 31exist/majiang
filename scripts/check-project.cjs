// Local checks only: no production database, UI automation or deployment.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args.length && !(args.length === 1 && ['--quick', '--help'].includes(args[0]))) {
  console.error('用法：node scripts/check-project.cjs [--quick | --help]');
  process.exit(1);
}
if (args[0] === '--help') {
  console.log('默认执行全部本地检查；--quick仅执行云函数、完整快照及静态样式/资源检查，跳过30年日期穷举。不会连接线上数据库或执行UI自动化。');
  process.exit(0);
}
const checks = ['check-cloud.cjs', 'check-record-api-contract.cjs', 'check-snapshot.cjs', 'check-stats-range.cjs', 'check-theme.cjs'];
if (args[0] !== '--quick') checks.push('check-lunar.cjs');
for (const file of checks) {
  console.log(`\n运行 ${file}`);
  const result = spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
console.log(`\n${checks.length}项本地检查通过。`);

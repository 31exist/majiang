// 统一通过原生编译入口执行，页面、接口、缓存和 QA 场景指向同一份产物。
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--full')) {
  console.error('用法：node qa/scripts/check-client.cjs [--full]');
  process.exit(1);
}
const cwd = path.resolve(__dirname, '../../client');
const result = spawnSync(process.execPath, ['scripts/test.mjs', ...(args.length ? [] : ['--quick'])], {cwd, stdio:'inherit'});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;

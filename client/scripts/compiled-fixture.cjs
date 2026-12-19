// 每个实例独立加载原生编译模块，复现冷启动；不替换任何业务源码。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
module.exports = function createLoader(platform) {
  const root = process.env.CLIENT_TEST_BUILD;
  if (!root || !path.isAbsolute(root)) throw new Error('请用 npm test 或 QA 入口编译后运行');
  const context = vm.createContext({setTimeout, clearTimeout, queueMicrotask, ...platform});
  const modules = new Map();
  function load(file) {
    const full = path.resolve(root, file.endsWith('.js') ? file : file + '.js');
    if (!full.startsWith(root + path.sep)) throw new Error('测试导入超出候选目录');
    if (modules.has(full)) return modules.get(full).exports;
    const mod = {exports: {}};
    modules.set(full, mod);
    const run = vm.compileFunction(fs.readFileSync(full, 'utf8'), ['require','exports','module'], {
      filename: full, parsingContext: context
    });
    run(spec => load(path.resolve(path.dirname(full), spec)), mod.exports, mod);
    return mod.exports;
  }
  return load;
};

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileSource, readTarget, files } from './build-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qa = path.resolve(root, '../qa');
export function compileTests() {
  const directory = path.join(root, '.local-data/tests');
  fs.mkdirSync(directory, { recursive: true });
  const compiled = path.join(fs.mkdtempSync(path.join(directory, 'native-')), 'compiled');
  compileSource(root, compiled, readTarget(root, 'dev'));
  return compiled;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const quick = process.argv.includes('--quick');
  const compiled = compileTests();
  const tests = [
    ...files(path.join(root, 'src')).filter(
      (file) => file.endsWith('.test.cjs') && !(quick && file.endsWith('/lunar.test.cjs'))
    ),
    ...files(path.join(root, 'scripts')).filter((file) => file.endsWith('.test.mjs')),
    ...files(path.join(qa, 'scenario')).filter((file) => file.endsWith('.test.cjs')),
    path.join(root, 'scripts/check-theme.cjs'),
  ];
  const result = spawnSync(process.execPath, ['--test', ...tests], {
    cwd: root,
    env: { ...process.env, CLIENT_TEST_BUILD: compiled },
    stdio: 'inherit',
  });
  console.log('CLIENT_TEST_BUILD=' + compiled);
  process.exitCode = result.status ?? 1;
}

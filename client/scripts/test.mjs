import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileSource, readTarget, files } from './build-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qa = path.resolve(root, '../qa');

export async function withTestBuild(run) {
  const directory = path.join(root, '.local-data/tests');
  fs.mkdirSync(directory, { recursive: true });
  const temp = fs.mkdtempSync(path.join(directory, 'native-'));
  try {
    const compiled = path.join(temp, 'compiled');
    compileSource(root, compiled, readTarget(root, 'dev'));
    return await run(compiled);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const quick = process.argv.includes('--quick');
  const tests = [
    ...files(path.join(root, 'src')).filter(
      (file) => file.endsWith('.test.cjs') && !(quick && file.endsWith('/lunar.test.cjs'))
    ),
    ...files(path.join(root, 'scripts')).filter((file) => file.endsWith('.test.mjs')),
    ...files(path.join(qa, 'scenario')).filter((file) => file.endsWith('.test.cjs')),
    path.join(root, 'scripts/check-theme.cjs'),
  ];
  await withTestBuild(compiled => {
    const result = spawnSync(process.execPath, ['--test', ...tests], {
      cwd: root,
      env: { ...process.env, CLIENT_TEST_BUILD: compiled },
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  });
}

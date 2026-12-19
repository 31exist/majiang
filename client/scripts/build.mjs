import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildCandidate } from './build-core.mjs';
try {
  const { values } = parseArgs({
    options: { target: { type: 'string' }, out: { type: 'string' }, 'base-url': { type: 'string' } },
  });
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  console.log(
    JSON.stringify(
      buildCandidate({ root, target: values.target, out: values.out, baseUrl: values['base-url'] }),
      null,
      2
    )
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

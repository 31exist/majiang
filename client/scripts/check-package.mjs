import path from 'node:path';
import { inspectPackage } from './build-core.mjs';
try {
  if (process.argv.length !== 3) throw Error('Usage: node scripts/check-package.mjs <candidate>');
  console.log(JSON.stringify(inspectPackage(path.resolve(process.argv[2])), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

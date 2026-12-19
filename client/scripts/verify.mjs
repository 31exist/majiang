import { verifyCandidate } from './build-core.mjs';
try {
  if (process.argv.length !== 3) throw Error('Usage: node scripts/verify.mjs <candidate>');
  console.log(JSON.stringify(verifyCandidate(process.argv[2]), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

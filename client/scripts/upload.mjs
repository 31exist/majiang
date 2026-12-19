import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { verifyCandidate, sourceManifest, readTarget } from './build-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function uploadArguments(candidate, description, client = root) {
  const directory = path.resolve(candidate),
    info = verifyCandidate(directory);
  if (!['dev', 'prod'].includes(info.target.target))
    throw Error('Only dev or prod candidates may be uploaded');
  const target = readTarget(client, info.target.target);
  if (sourceManifest(client, target).source_hash !== info.source_hash)
    throw Error('Source or configuration changed, build a fresh candidate');
  const version = info.target.clientVersion;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) || version.length > 32)
    throw Error('Candidate client version is missing or invalid');
  if (!description?.trim()) throw Error('Upload description is required');
  return ['upload', '--project', directory, '--version', version, '--desc', description];
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { values } = parseArgs({
      options: {
        candidate: { type: 'string' },
        port: { type: 'string' },
        desc: { type: 'string' },
        'info-output': { type: 'string' },
      },
    });
    if (!values.candidate) throw Error('--candidate is required');

    const args = uploadArguments(path.resolve(root, values.candidate), values.desc);
    if (values.port) args.push('--port', values.port);
    if (values['info-output']) args.push('--info-output', path.resolve(values['info-output']));
    const result = spawnSync(
      process.env.WECHAT_DEVTOOLS_CLI || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli',
      args,
      { stdio: 'inherit' }
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

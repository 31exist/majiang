import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyCandidate, readTarget, sourceManifest, artifactManifest, json } from './build-core.mjs';

// 开发者工具使用独立预览副本，避免本机调试和自动生成的配置改动待上传文件。
export function syncPreview(root, candidate) {
  const info = verifyCandidate(candidate);
  const target = readTarget(root, 'dev');
  if (info.target.target !== 'dev' || sourceManifest(root, target).source_hash !== info.source_hash) {
    throw Error('请选择用当前源码构建的 dev 候选包');
  }
  const project = json(path.join(root, 'project.config.json'));
  if (
    project.miniprogramRoot !== '.local-data/dev/' ||
    project.appid !== target.appId ||
    project.libVersion !== target.baseLibrary ||
    project.setting.urlCheck !== true
  ) {
    throw Error('开发者工具配置与 dev 目标不一致');
  }
  const directory = path.join(root, project.miniprogramRoot);
  const receipt = path.join(root, '.local-data/dev-preview.json');
  if (
    fs.existsSync(directory) &&
    (!fs.existsSync(receipt) ||
      fs.lstatSync(directory).isSymbolicLink() ||
      JSON.stringify(artifactManifest(directory)) !== JSON.stringify(json(receipt)))
  ) {
    throw Error('预览目录有其他内容，请先保留本地修改');
  }
  const staging = fs.mkdtempSync(path.join(root, '.local-data/preview-'));
  const previous = path.join(staging, 'previous');
  const next = path.join(staging, 'next');
  let success = false;
  try {
    fs.cpSync(candidate, next, { recursive: true });
    if (verifyCandidate(next).artifact_hash !== info.artifact_hash) throw Error('预览副本校验失败');
    for (const file of [
      'project.config.json',
      'artifact-manifest.json',
      'source-manifest.json',
      'build-info.json',
    ]) {
      fs.unlinkSync(path.join(next, file));
    }
    const manifest = path.join(staging, 'manifest.json');
    fs.writeFileSync(manifest, JSON.stringify(artifactManifest(next)));
    if (fs.existsSync(directory)) fs.renameSync(directory, previous);
    fs.renameSync(next, directory);
    try {
      fs.renameSync(manifest, receipt);
    } catch (error) {
      fs.renameSync(directory, next);
      throw error;
    }
    success = true;
  } catch (error) {
    if (fs.existsSync(previous)) fs.renameSync(previous, directory);
    throw error;
  } finally {
    if (success || !fs.existsSync(previous)) fs.rmSync(staging, { recursive: true, force: true });
  }
  return directory;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw Error('用法：npm run preview:dev -- <dev 候选包目录>');
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    console.log(syncPreview(root, path.resolve(process.argv[2])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

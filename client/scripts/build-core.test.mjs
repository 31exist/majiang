import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCandidate, verifyCandidate, json, readTarget } from './build-core.mjs';
import { syncPreview } from './preview-dev.mjs';
import { uploadArguments } from './upload.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('本机测试地址只能指向回环，云托管不接受地址覆盖', () => {
  assert.throws(() => readTarget(root, 'qa', 'http://localhost.example.com'), /loopback/);
  assert.throws(() => readTarget(root, 'dev', 'http://localhost'), /Only QA/);
  assert.throws(() => readTarget(root, 'prod', 'http://localhost'), /Only QA/);
  assert.equal(readTarget(root, 'qa', 'http://127.0.0.1:9000').baseUrl, 'http://127.0.0.1:9000');
  const migration = json(path.join(root, 'src/config/migration-status.json'));
  if (!migration.releaseReady) {
    assert.throws(() => buildCandidate({ root, target: 'prod' }), /releaseReady/);
  }
});

test('原生构建可核验，不覆盖候选包，上传排除 QA 并绑定构建版本', (t) => {
  const dir = path.join(root, '.local-data/candidates');
  fs.mkdirSync(dir, { recursive: true });
  const temp = fs.mkdtempSync(path.join(dir, 'build-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  for (const target of ['qa', 'dev']) {
    const out = path.join(temp, target);
    const info = buildCandidate({ root, target, out });
    const verified = verifyCandidate(out);
    assert.equal(verified.route_count, 4);
    assert.equal(info.artifact_hash, verified.artifact_hash);
    assert.equal(json(path.join(out, 'project.config.json')).setting.urlCheck, target === 'dev');
    const artifacts = json(path.join(out, 'artifact-manifest.json'));
    assert.ok(
      artifacts.every(
        (entry) => !/\.(?:test|spec)\.|(?:^|\/)(?:node_modules|common\/vendor|\.env)/.test(entry.path)
      )
    );
    assert.match(fs.readFileSync(path.join(out, 'styles/tokens.wxss'), 'utf8'), /--color-brand:/);
    assert.throws(() => buildCandidate({ root, target, out }), /Candidate exists/);
    if (target === 'qa') assert.throws(() => uploadArguments(out, 'description'), /Only dev or prod/);
    else {
      const version = json(path.join(root, 'package.json')).version;
      assert.deepEqual(uploadArguments(out, 'description'), [
        'upload',
        '--project',
        out,
        '--version',
        version,
        '--desc',
        'description',
      ]);
    }
    if (target === 'dev') {
      // 独立工程验证预览刷新，测试不改当前工作区的开发者工具预览。
      const project = path.join(temp, 'fixture');
      fs.mkdirSync(project);
      for (const name of [
        'src',
        'scripts',
        'configs',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'project.config.json',
      ]) {
        fs.cpSync(path.join(root, name), path.join(project, name), { recursive: true });
      }
      fs.mkdirSync(path.join(project, '.local-data'));
      const preview = syncPreview(project, out);
      assert.ok(fs.existsSync(path.join(preview, 'app.js')));
      assert.ok(!fs.existsSync(path.join(preview, 'build-info.json')));
      assert.equal(syncPreview(project, out), preview);
      fs.appendFileSync(path.join(preview, 'app.js'), '/* changed locally */');
      assert.throws(() => syncPreview(project, out), /预览目录有其他内容/);
      assert.equal(verifyCandidate(out).artifact_hash, info.artifact_hash);
    }
    fs.appendFileSync(path.join(out, 'app.js'), '\n');
    assert.throws(() => verifyCandidate(out), /artifact manifest/);
    assert.throws(() => uploadArguments(out, 'description'), /artifact manifest/);
  }
});

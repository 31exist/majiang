import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
const metadata = new Set(['build-info.json', 'source-manifest.json', 'artifact-manifest.json']);
export const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');
export const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const relative = (root, file) => path.relative(root, file).split(path.sep).join('/');
export function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      if (entry.name === '.DS_Store') return [];
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw Error('Symbolic links are not build inputs: ' + file);
      if (entry.isDirectory()) return files(file);
      if (!entry.isFile()) throw Error('Unsupported file: ' + file);
      return [file];
    });
}
export function readTarget(root, name, baseUrl) {
  if (!['dev', 'qa', 'prod'].includes(name)) throw Error('Explicit --target dev|qa|prod is required');
  const all = json(path.join(root, 'configs/targets.json'));
  if (!all[name]) throw Error('Target missing');
  const allowed = new Set(['appId', 'baseLibrary', 'transport', 'baseUrl', 'env', 'service']);
  if (Object.entries(all[name]).some(([key, value]) => !allowed.has(key) || typeof value !== 'string'))
    throw Error('Unexpected target configuration field; credentials are forbidden');
  const clientVersion = json(path.join(root, 'package.json')).version;
  if (
    typeof clientVersion !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(clientVersion) ||
    clientVersion.length > 32
  )
    throw Error('package.json version must be a release version up to 32 characters');
  const target = { target: name, ...all[name], clientVersion };
  if (baseUrl !== undefined) {
    if (name !== 'qa') throw Error('Only QA allows overrides');
    target.baseUrl = baseUrl;
  }
  const validAppId =
    /^wx[0-9a-f]{16}$/.test(target.appId) || (name === 'qa' && target.appId === 'touristappid');
  if (!validAppId || !/^\d+\.\d+\.\d+$/.test(target.baseLibrary))
    throw Error('Invalid AppID or base library; touristappid is QA-only');
  if (name === 'qa') {
    if (
      target.transport !== 'http' ||
      target.appId !== 'touristappid' ||
      !/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(target.baseUrl || '')
    )
      throw Error('QA requires a loopback HTTP origin and touristappid');
    new URL(target.baseUrl);
  } else if (
    target.transport !== 'wx-cloud' ||
    !/^[-a-z0-9]+$/.test(target.env || '') ||
    !/^[-a-z0-9]+$/.test(target.service || '') ||
    target.baseUrl !== undefined
  ) {
    throw Error('Cloud target requires explicit env and service');
  }
  return target;
}
export function sourceManifest(root, target) {
  const inputs = [
    ...files(path.join(root, 'src')),
    ...files(path.join(root, 'scripts')),
    ...files(path.join(root, 'configs')),
    ...['package.json', 'package-lock.json', 'tsconfig.json', 'project.config.json'].map((name) =>
      path.join(root, name)
    ),
  ];
  const identity = {
    target,
    compiler: { name: 'typescript', version: ts.version },
    files: inputs
      .sort()
      .map((file) => ({ path: relative(root, file), sha256: digest(fs.readFileSync(file)) })),
  };
  return { ...identity, source_hash: digest(JSON.stringify(identity)) };
}
const diagnostics = (values) =>
  ts.formatDiagnosticsWithColorAndContext(values, {
    getCurrentDirectory: () => process.cwd(),
    getCanonicalFileName: (file) => file,
    getNewLine: () => '\n',
  });
function generateUiTokens(source) {
  const tokens = json(path.join(source, 'config/ui-tokens.json'));
  const rules = Object.entries(tokens).map(([name, value]) => {
    if (!/^[a-z][a-z0-9-]*$/.test(name) || typeof value !== 'string' || !value.trim() || /[;{}]/.test(value))
      throw Error('Invalid UI token: ' + name);
    return '  --' + name + ': ' + value + ';';
  });
  if (!rules.length) throw Error('Empty UI tokens');
  fs.writeFileSync(path.join(source, 'styles/tokens.wxss'), ['page {', ...rules, '}', ''].join('\n'));
}
export function compileSource(root, destination, target) {
  const base = path.join(root, '.local-data/staging');
  fs.mkdirSync(base, { recursive: true });
  const stage = fs.mkdtempSync(path.join(base, 'build-'));
  try {
    const source = path.join(stage, 'src');
    fs.cpSync(path.join(root, 'src'), source, { recursive: true });
    const declaration = path.join(source, 'config/runtime-target.d.ts'),
      raw = fs.readFileSync(declaration, 'utf8');
    const pattern = /export\s+declare\s+const\s+runtimeTarget\s*:\s*RuntimeTarget\s*;/;
    if (!pattern.test(raw))
      throw Error('runtime-target.d.ts must export declare const runtimeTarget: RuntimeTarget');
    fs.unlinkSync(declaration);
    fs.writeFileSync(
      path.join(source, 'config/runtime-target.ts'),
      raw.replace(pattern, 'export const runtimeTarget: RuntimeTarget = ' + JSON.stringify(target) + ';')
    );
    generateUiTokens(source);
    const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
    if (config.error) throw Error(diagnostics([config.error]));
    const parsed = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      root,
      {},
      path.join(root, 'tsconfig.json')
    );
    if (parsed.errors.length) throw Error(diagnostics(parsed.errors));
    const names = files(source).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));
    const program = ts.createProgram(names, {
      ...parsed.options,
      rootDir: source,
      outDir: destination,
      noEmit: false,
      noEmitOnError: true,
    });
    const errors = ts.getPreEmitDiagnostics(program);
    if (errors.length) throw Error(diagnostics(errors));
    const result = program.emit();
    if (result.emitSkipped) throw Error(diagnostics(result.diagnostics));
    for (const file of files(source)) {
      const name = relative(source, file);
      if (
        /\.(?:ts|cjs|mjs)$/.test(file) ||
        /\.(?:test|spec)\./.test(file) ||
        name === 'config/ui-tokens.json'
      )
        continue;
      if (!/\.(?:wxss|wxml|json|png|jpg|webp|wxs|txt)$/.test(name))
        throw Error('Unsupported source file: ' + name);
      const dest = path.join(destination, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file, dest);
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
export function artifactManifest(directory) {
  return files(directory)
    .filter((file) => !metadata.has(relative(directory, file)))
    .map((file) => ({
      path: relative(directory, file),
      bytes: fs.statSync(file).size,
      sha256: digest(fs.readFileSync(file)),
    }));
}
export function inspectPackage(directory) {
  const app = json(path.join(directory, 'app.json')),
    subs = app.subPackages || app.subpackages || [],
    routes = [
      ...(app.pages || []),
      ...subs.flatMap((group) => (group.pages || []).map((page) => group.root + '/' + page)),
    ];
  if (!routes.length || new Set(routes).size !== routes.length)
    throw Error('Route list must be nonempty and unique');
  const owner = (file) => subs.find((group) => file.startsWith(group.root + '/'))?.root || 'main';
  const required = (name) => {
    if (!fs.statSync(path.join(directory, name), { throwIfNoEntry: false })?.isFile())
      throw Error('Missing package file: ' + name);
  };
  function resolve(from, spec) {
    const dest = spec.startsWith('/')
      ? path.posix.normalize(spec.slice(1))
      : path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    if (dest === '..' || dest.startsWith('../')) throw Error('Dependency escapes package');
    if (owner(dest) !== 'main' && owner(from) !== owner(dest))
      throw Error('Cross-subpackage dependency: ' + from + ' -> ' + dest);
    return dest;
  }
  for (const route of routes) {
    if (!/^[a-zA-Z0-9_/-]+$/.test(route) || route.split('/').includes('..')) throw Error('Invalid route');
    for (const ext of ['.js', '.json', '.wxml', '.wxss']) required(route + ext);
  }
  for (const file of ['app.js', 'app.wxss', 'project.config.json']) required(file);

  const entries = artifactManifest(directory),
    sizes = new Map([['main', 0], ...subs.map((group) => [group.root, 0])]);
  for (const entry of entries) {
    if (/(?:^|\/)\.env(?:\.|$)|\.(?:pem|key|p12)$/i.test(entry.path))
      throw Error('Credential-like file in package: ' + entry.path);
    if (entry.path === 'common/vendor.js' || /\.(?:test|spec)\.|\.(?:vue|ts|cjs|mjs|map)$/.test(entry.path))
      throw Error('Non-native runtime file: ' + entry.path);
    sizes.set(owner(entry.path), (sizes.get(owner(entry.path)) || 0) + entry.bytes);
    if (entry.path.endsWith('.json'))
      for (const spec of Object.values(json(path.join(directory, entry.path)).usingComponents || {})) {
        if (spec.startsWith('plugin://')) continue;
        const dest = resolve(entry.path, spec);
        for (const ext of ['.js', '.json', '.wxml', '.wxss']) required(dest + ext);
        if (json(path.join(directory, dest + '.json')).component !== true)
          throw Error('Registered component lacks component:true: ' + dest);
      }
    if (entry.path.endsWith('.wxss'))
      for (const match of fs
        .readFileSync(path.join(directory, entry.path), 'utf8')
        .matchAll(/@import\s+['"]([^'"]+)['"]/g))
        required(resolve(entry.path, match[1]));
    if (entry.path.endsWith('.wxml'))
      for (const match of fs
        .readFileSync(path.join(directory, entry.path), 'utf8')
        .matchAll(/<(?:import|include|wxs|image)\b[^>]*\bsrc=['"]([^'"]+)['"]/g)) {
        const spec = match[1];
        if (spec.includes('{{') || /^(https?:|data:|cloud:)/.test(spec)) continue;
        required(resolve(entry.path, spec));
      }
    if (entry.path.endsWith('.js'))
      for (const match of fs
        .readFileSync(path.join(directory, entry.path), 'utf8')
        .matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const spec = match[1];
        if (/\.json$/i.test(spec))
          throw Error(
            'Runtime JSON require is unsupported by WeChat; generate a JS module: ' +
              entry.path +
              ' -> ' +
              spec
          );
        if (!spec.startsWith('.') && !spec.startsWith('/'))
          throw Error('Runtime npm imports require explicit packaging: ' + spec);
        const dest = resolve(entry.path, spec);
        const actual = dest.endsWith('.js') ? dest : dest + '.js';
        const absolute = path.join(directory, actual);
        if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile())
          throw Error(
            'Missing JS import or unsupported directory import; use an explicit file path: ' + dest
          );
      }
  }
  if (app.tabBar) {
    const tabs = app.tabBar.list;
    if (
      !Array.isArray(tabs) ||
      tabs.length < 2 ||
      tabs.length > 5 ||
      new Set(tabs.map((tab) => tab.pagePath)).size !== tabs.length
    )
      throw Error('Tab list must contain two to five unique real main pages');
    if (app.tabBar.custom) {
      for (const ext of ['.js', '.json', '.wxml', '.wxss']) required('custom-tab-bar/index' + ext);
      if (json(path.join(directory, 'custom-tab-bar/index.json')).component !== true)
        throw Error('Custom tab bar lacks component:true');
    }
    for (const tab of tabs) {
      if (!(app.pages || []).includes(tab.pagePath)) throw Error('Tab must be in main package');
      for (const key of ['iconPath', 'selectedIconPath']) if (tab[key]) required(tab[key]);
    }
  }
  for (const [name, bytes] of sizes)
    if (bytes >= 2 * 1024 * 1024) throw Error('Package reaches 2 MiB budget: ' + name);
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  if (total >= 30 * 1024 * 1024) throw Error('Total reaches 30 MiB budget');
  return {
    routes,
    route_count: routes.length,
    packages: Object.fromEntries(sizes),
    total_bytes: total,
    note: 'Local budget; no upload or phone validation implied',
  };
}
function migrationStatus(root) {
  const value = json(path.join(root, 'src/config/migration-status.json'));
  if (
    typeof value.stage !== 'string' ||
    typeof value.releaseReady !== 'boolean' ||
    !Array.isArray(value.remaining) ||
    value.remaining.some((item) => typeof item !== 'string')
  )
    throw Error('Invalid explicit migration status');
  if (value.releaseReady && value.remaining.length)
    throw Error('Release-ready migration cannot have remaining modules');
  return value;
}
function projectUrlCheck(target) {
  // Only the isolated QA HTTP loopback mock may bypass the DevTools domain list.
  // Always derive this setting from the target so a source false cannot leak into prod.
  const localQaHttp =
    target.target === 'qa' &&
    target.transport === 'http' &&
    ['127.0.0.1', 'localhost'].includes(new URL(target.baseUrl).hostname);
  return !localQaHttp;
}
export function buildCandidate({ root, target: name, out, baseUrl }) {
  root = path.resolve(root);
  const target = readTarget(root, name, baseUrl),
    directory = path.resolve(root, out || ''),
    migration = migrationStatus(root);
  if (name === 'prod' && !migration.releaseReady)
    throw Error('Production build blocked: migration is not releaseReady');
  const rel = path.relative(path.join(root, '.local-data/candidates'), directory);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel))
    throw Error('Output must be a new child of client/.local-data/candidates');
  if (fs.existsSync(directory)) throw Error('Candidate exists; use a fresh output directory');
  const before = sourceManifest(root, target);
  fs.mkdirSync(path.dirname(directory), { recursive: true });
  const work = fs.mkdtempSync(path.join(path.dirname(directory), '.building-'));
  try {
    compileSource(root, work, target);
    const project = {
      ...json(path.join(root, 'project.config.json')),
      appid: target.appId,
      libVersion: target.baseLibrary,
      miniprogramRoot: './',
    };
    project.setting = { ...project.setting, urlCheck: projectUrlCheck(target) };
    project.packOptions = {
      ...project.packOptions,
      ignore: [
        ...(project.packOptions?.ignore || []).filter((entry) => !metadata.has(entry.value)),
        ...[...metadata].map((value) => ({ type: 'file', value })),
      ],
    };
    fs.writeFileSync(path.join(work, 'project.config.json'), JSON.stringify(project, null, 2) + '\n');
    const checks = inspectPackage(work),
      artifacts = artifactManifest(work),
      artifact_hash = digest(JSON.stringify(artifacts));
    if (sourceManifest(root, target).source_hash !== before.source_hash)
      throw Error('Source changed while building');
    const info = {
      schema_version: 1,
      built_at: new Date().toISOString(),
      source_hash: before.source_hash,
      artifact_hash,
      target,
      compiler: before.compiler,
      migration,
      ...checks,
    };
    for (const [name, value] of [
      ['source-manifest.json', before],
      ['artifact-manifest.json', artifacts],
      ['build-info.json', info],
    ])
      fs.writeFileSync(path.join(work, name), JSON.stringify(value, null, 2) + '\n');
    fs.renameSync(work, directory);
    return { directory, ...info };
  } catch (error) {
    fs.rmSync(work, { recursive: true, force: true });
    throw error;
  }
}
export function verifyCandidate(directory) {
  directory = path.resolve(directory);
  const info = json(path.join(directory, 'build-info.json')),
    recorded = json(path.join(directory, 'artifact-manifest.json')),
    actual = artifactManifest(directory);
  if (
    JSON.stringify(recorded) !== JSON.stringify(actual) ||
    digest(JSON.stringify(actual)) !== info.artifact_hash
  )
    throw Error('Candidate no longer matches artifact manifest');
  const sources = json(path.join(directory, 'source-manifest.json')),
    { source_hash, ...identity } = sources;
  if (
    source_hash !== info.source_hash ||
    digest(JSON.stringify(identity)) !== source_hash ||
    JSON.stringify(sources.target) !== JSON.stringify(info.target) ||
    JSON.stringify(sources.compiler) !== JSON.stringify(info.compiler)
  )
    throw Error('Build source/target identity mismatch');
  if (
    JSON.stringify(json(path.join(directory, 'config/migration-status.json'))) !==
    JSON.stringify(info.migration)
  )
    throw Error('Migration status and artifact differ');
  const project = json(path.join(directory, 'project.config.json'));
  if (
    project.appid !== info.target.appId ||
    project.libVersion !== info.target.baseLibrary ||
    project.setting.urlCheck !== projectUrlCheck(info.target)
  )
    throw Error('Project and target differ');
  return {
    directory,
    source_hash: info.source_hash,
    artifact_hash: info.artifact_hash,
    target: info.target,
    ...inspectPackage(directory),
  };
}

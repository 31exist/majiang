import { runtimeTarget } from './runtime-target';

export const BACKEND_CONFIG = Object.freeze({
  kind: runtimeTarget.transport,
  baseUrl: runtimeTarget.baseUrl || '',
  cloudEnv: runtimeTarget.env || '',
  cloudService: runtimeTarget.service || ''
});

// 与已发布版本使用同一键。构建版本、登录续期都不改变账本归属。
const {kind, baseUrl, cloudEnv, cloudService} = BACKEND_CONFIG;
const scope = JSON.stringify(['win-loss-hash-v1', kind, kind === 'http' ? baseUrl : cloudEnv, kind === 'http' ? '' : cloudService]);
export const LEGACY_AUTH_STORAGE_KEY = 'majiang_auth_v1:' + scope;
export const recordSnapshotStorageKey = (uid: string) => 'majiang_record_snapshot_hash_v1:' + scope + ':' + uid;

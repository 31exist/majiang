// 不同部署环境、服务和API结构绝不共享账本缓存。
export const BACKEND_CONFIG = Object.freeze({
  kind: import.meta.env.VITE_API_TRANSPORT || 'wx-cloud',
  baseUrl: import.meta.env.VITE_API_BASE_URL || '',
  cloudEnv: import.meta.env.VITE_WX_CLOUD_ENV || '',
  cloudService: import.meta.env.VITE_WX_CLOUD_SERVICE || '',
});
export const API_CACHE_SCOPE = JSON.stringify(['win-loss-hash-v1', BACKEND_CONFIG.kind, BACKEND_CONFIG.kind === 'http' ? BACKEND_CONFIG.baseUrl : BACKEND_CONFIG.cloudEnv, BACKEND_CONFIG.kind === 'http' ? '' : BACKEND_CONFIG.cloudService]);
export const AUTH_STORAGE_KEY = `majiang_auth_v1:${API_CACHE_SCOPE}`;
export const RECORD_SNAPSHOT_STORAGE_KEY = `majiang_record_snapshot_hash_v1:${API_CACHE_SCOPE}`;

export const recordSnapshotStorageKey = uid => `${RECORD_SNAPSHOT_STORAGE_KEY}:${uid}`;

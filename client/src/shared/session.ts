import type { Transport, TransportRequest } from '../utils/transport';

export interface IdentityScope { uid: string; generation: number }
interface Session { uid: string; token: string; expire_at: string }
interface Dependencies {
  transport: Transport;
  getWechatCode: () => Promise<string>;
  storage: { setStorageSync(key: string, session: Session): void; removeStorageSync(key: string): void };
  storageKey: string;
  now?: () => number;
}

export class ApiError extends Error {
  readonly definiteRejection: boolean;
  constructor(readonly status: number, message: string, readonly code: number | null = null) {
    super(message);
    this.definiteRejection = status === 401 || (status === 200 && code !== null && code !== 0);
  }
}

export function sessionChangedError() {
  return Object.assign(new Error('账号已变化，请重新打开页面'), { code: 'SESSION_CHANGED' });
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readSession(value: unknown, now: number): Session {
  if (!isObject(value) || typeof value.uid !== 'string' || !/^[1-9]\d*$/.test(value.uid) ||
      typeof value.token !== 'string' || !value.token || typeof value.expire_at !== 'string' ||
      !(Date.parse(value.expire_at) > now)) throw new Error('登录响应格式异常');
  return {uid: value.uid, token: value.token, expire_at: value.expire_at};
}

// 冷启动必须先确认微信身份。同 UID 续期复用缓存，换号后隔离旧请求（包括 A→B→A）。
export function createSessionClient({transport, getWechatCode, storage, storageKey, now = Date.now}: Dependencies) {
  let session: Session | null = null;
  let pending: Promise<IdentityScope> | null = null;
  let uid = '', generation = 0;
  const listeners = new Set<(identity: IdentityScope) => void>();
  function scope(): IdentityScope { return {uid, generation}; }
  function isCurrent(expected: IdentityScope) {
    return !!expected && expected.uid === uid && expected.generation === generation;
  }
  function verifyScope(expected: IdentityScope) {
    if (!isCurrent(expected)) throw sessionChangedError();
  }
  function credential(): Session | null {
    return session && Date.parse(session.expire_at) > now() ? session : null;
  }
  function clearCredential() {
    session = null;
    try { storage.removeStorageSync(storageKey); } catch { /* 本次内存凭据已经作废。 */ }
  }

  async function send(path: string, method: TransportRequest['method'], data: TransportRequest['data'], token: string) {
    const header: Record<string, string> = {};
    if (token) header.Authorization = 'Bearer ' + token;
    if (method === 'POST') header['Content-Type'] = 'application/json';
    const {statusCode, data: raw} = await transport({path, method, data, header});
    const body = isObject(raw) ? raw : {};
    const code = typeof body.code === 'number' && Number.isInteger(body.code) ? body.code : null;
    if (statusCode === 200) {
      if (code === 0 && Object.prototype.hasOwnProperty.call(body, 'data')) return body.data;
      if (!code) throw new Error('接口响应格式异常，请稍后重试');
    }
    throw new ApiError(statusCode, typeof body.message === 'string' && body.message ? body.message : '暂时无法获取数据，请重试', code);
  }

  async function ensureIdentity(rejectedToken?: string): Promise<IdentityScope> {
    const current = credential();
    if (current && current.token !== rejectedToken) return scope();
    if (pending) return pending;
    const before = scope();
    const operation = Promise.resolve().then(async () => {
      verifyScope(before);
      clearCredential();
      const code = await getWechatCode();
      verifyScope(before);
      if (typeof code !== 'string' || !code) throw new Error('无法获取微信登录凭据，请重试');
      const value = readSession(await send('/api/auth/wechat_login', 'POST', {code}, ''), now());
      verifyScope(before);
      session = value;
      try { storage.setStorageSync(storageKey, value); } catch { /* 有效会话仍留在内存。 */ }
      if (uid !== value.uid) {
        uid = value.uid;
        generation++;
        for (const listener of listeners) listener(scope());
      }
      return scope();
    });
    pending = operation;
    try { return await operation; }
    finally { if (pending === operation) pending = null; }
  }

  async function request(path: string, method: TransportRequest['method'] = 'GET', data?: TransportRequest['data']) {
    const before = scope();
    const ready = await ensureIdentity();
    if (before.uid) verifyScope(before);
    // 仅明确 401 表明服务端尚未开始写入，允许同账号续期后重试一次。
    for (let attempt = 0; ; attempt++) {
      verifyScope(ready);
      if (!session) throw sessionChangedError();
      const token = session.token;
      try {
        const value = await send(path, method, data, token);
        verifyScope(ready);
        return {data: value, scope: ready};
      } catch (error) {
        verifyScope(ready);
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        if (attempt > 0) {
          if (session?.token === token) clearCredential();
          throw error;
        }
        await ensureIdentity(token);
      }
    }
  }

  return {
    request, ensureIdentity, scope, isCurrent,
    verifiedUid: () => credential()?.uid || '',
    onIdentityChange(listener: (identity: IdentityScope) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    }
  };
}

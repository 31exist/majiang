export class ApiError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
    // 只有明确的业务拒绝或鉴权拒绝才可确认本次未写入。
    this.definiteRejection = (status === 200 && Number.isInteger(code) && code !== 0) || status === 401;
  }
}
export function sessionChangedError() {
  const error = new Error('账号已变化，请重新打开页面');
  error.code = 'SESSION_CHANGED';
  return error;
}
const validUid = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);

// 每次进程冷启动先用真实wx.login确认当前微信账号，而不是信任磁盘里的旧账号。
// 同UID续期不改变账号代次；新token不触发重新下载完整账本。
export function createSessionClient({ transport, getWechatCode, storage, storageKey, now = Date.now }) {
  let session = null, verified = false, pending = null, uid = '', generation = 0;
  const listeners = new Set();
  function scope() { return { uid, generation }; }
  function isCurrent(expected) { return !!expected && expected.uid === uid && expected.generation === generation; }
  function verifyScope(expected) { if (!isCurrent(expected)) throw sessionChangedError(); }
  function validCredential() { return !!session?.token && Number.isFinite(Date.parse(session.expire_at)) && Date.parse(session.expire_at) > now(); }
  function clearCredential() {
    verified = false; session = null;
    try { storage.removeStorageSync(storageKey); } catch (_) { /* 本次内存凭据已经作废。 */ }
  }
  async function send(path, method, data, token) {
    const header = token ? { Authorization: `Bearer ${token}` } : {};
    if (method === 'POST') header['Content-Type'] = 'application/json';
    const response = await transport({ path, method, data, header });
    const body = response?.data;
    if (response?.statusCode === 200 && body && body.code === 0 && Object.prototype.hasOwnProperty.call(body, 'data')) return body.data;
    if (response?.statusCode === 200 && (!body || !Number.isInteger(body.code))) throw new Error('接口响应格式异常，请稍后重试');
    throw new ApiError(response?.statusCode || 0, typeof body?.message === 'string' && body.message ? body.message : '暂时无法获取数据，请重试', Number.isInteger(body?.code) ? body.code : null);
  }
  function publish(value) {
    const nextUid = value.uid;
    if (uid !== nextUid) {
      uid = nextUid; generation++;
      for (const listener of listeners) listener(scope());
    }
    session = value; verified = true;
    try { storage.setStorageSync(storageKey, value); } catch (_) { /* 有效会话仍可在本次进程使用。 */ }
  }
  async function ensureIdentity(rejectedToken) {
    if (verified && validCredential() && session.token !== rejectedToken) return scope();
    if (pending) return pending;
    const before = scope();
    const operation = Promise.resolve().then(async () => {
      verifyScope(before);
      clearCredential();
      const code = await getWechatCode();
      verifyScope(before);
      if (typeof code !== 'string' || !code) throw new Error('无法获取微信登录凭据，请重试');
      const value = await send('/api/auth/wechat_login', 'POST', { code }, '');
      verifyScope(before);
      if (!value || typeof value.token !== 'string' || !value.token || !validUid(value.uid) || typeof value.expire_at !== 'string' || !Number.isFinite(Date.parse(value.expire_at)) || Date.parse(value.expire_at) <= now()) throw new Error('登录响应格式异常');
      publish(value);
      return scope();
    });
    pending = operation;
    try { return await operation; }
    finally { if (pending === operation) pending = null; }
  }
  async function request(path, method = 'GET', data) {
    const before = scope();
    const ready = await ensureIdentity();
    // 首次登录可以建立身份；已有身份的操作不能跨账号继续。
    if (before.uid) verifyScope(before);
    const used = session.token;
    verifyScope(ready);
    try {
      const result = await send(path, method, data, used);
      verifyScope(ready);
      return { data: result, scope: ready };
    } catch (error) {
      verifyScope(ready);
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      // 401说明写入尚未开始，可以续期一次；网络超时和500从不自动重试写请求。
      await ensureIdentity(used);
      verifyScope(ready);
      const renewed = session.token;
      try {
        const result = await send(path, method, data, renewed);
        verifyScope(ready);
        return { data: result, scope: ready };
      } catch (retryError) {
        verifyScope(ready);
        if (retryError instanceof ApiError && retryError.status === 401 && session?.token === renewed) clearCredential();
        throw retryError;
      }
    }
  }
  return {
    request, ensureIdentity, scope, isCurrent,
    verifiedUid: () => verified && validCredential() ? uid : '',
    onIdentityChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

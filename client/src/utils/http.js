import { BACKEND_CONFIG, AUTH_STORAGE_KEY } from './backend-config.js';
import { createTransport } from './transport.js';
import { createSessionClient } from './session.js';

let transport;
function sendTransport(request) {
  if (!transport) {
    const cloud = typeof wx === 'undefined' ? undefined : wx.cloud;
    transport = createTransport(BACKEND_CONFIG, {
      cloud,
      http: options => new Promise((resolve, reject) => uni.request({ ...options,
        success: response => resolve({ statusCode: response.statusCode, data: response.data }),
        fail: () => reject(new Error('暂时无法连接，请重试')),
      })),
    });
  }
  return transport(request);
}
function getWechatCode() {
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    uni.login({ provider: 'weixin', success: value => value.code ? resolve(value.code) : reject(new Error('微信登录失败，请重试')), fail: () => reject(new Error('微信登录失败，请重试')) });
    // #endif
    // #ifndef MP-WEIXIN
    reject(new Error('请使用微信小程序登录，浏览器预览不伪造微信身份'));
    // #endif
  });
}
const sessions = createSessionClient({ transport: sendTransport, getWechatCode, storageKey: AUTH_STORAGE_KEY,
  storage: {
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
    removeStorageSync: key => uni.removeStorageSync(key),
  },
});
export const request = (path, method, data) => sessions.request(path, method, data);
export const ensureVerifiedIdentity = () => sessions.ensureIdentity();
export const getVerifiedUid = () => sessions.verifiedUid();
export const getIdentityScope = () => sessions.scope();
export const isCurrentIdentityScope = scope => sessions.isCurrent(scope);
export const onIdentityChange = listener => sessions.onIdentityChange(listener);

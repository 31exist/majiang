import { BACKEND_CONFIG, AUTH_STORAGE_KEY } from '../config/backend';
import { createTransport, type Transport } from '../utils/transport';
import { createSessionClient } from '../shared/session';
export type { IdentityScope } from '../shared/session';

let transport: Transport | undefined;
const sessions = createSessionClient({
  transport(request) {
    if (!transport) {
      transport = createTransport(BACKEND_CONFIG, {
        cloud: wx.cloud,
        http: options => new Promise((resolve, reject) => wx.request({
          ...options,
          success: ({statusCode, data}) => resolve({statusCode, data}),
          fail: () => reject(new Error('暂时无法连接，请重试'))
        }))
      });
    }
    return transport(request);
  },
  getWechatCode: () => new Promise((resolve, reject) => wx.login({
    success: ({code}) => resolve(code),
    fail: () => reject(new Error('微信登录失败，请重试'))
  })),
  storageKey: AUTH_STORAGE_KEY,
  storage: {
    setStorageSync: (key, value) => wx.setStorageSync(key, value),
    removeStorageSync: key => wx.removeStorageSync(key)
  }
});
export const {
  request, ensureIdentity: ensureVerifiedIdentity, scope: getIdentityScope,
  isCurrent: isCurrentIdentityScope, onIdentityChange
} = sessions;

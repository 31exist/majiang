export interface TransportRequest {
  path: string;
  method: 'GET' | 'POST';
  header: Record<string, string>;
  data?: Record<string, unknown>;
}
export interface TransportResponse { statusCode: number; data: unknown }
export type Transport = (request: TransportRequest) => Promise<TransportResponse>;
interface Target { kind: 'http' | 'wx-cloud'; baseUrl: string; cloudEnv: string; cloudService: string }
interface Platform {
  cloud?: Pick<typeof wx.cloud, 'init' | 'callContainer'>;
  http: (options: Omit<TransportRequest, 'path'> & {url: string; timeout: number}) => Promise<TransportResponse>;
}

// 传输目标在构建时固定。云托管调用失败不携带凭据切换到其他地址。
export function createTransport(config: Target, dependencies: Platform): Transport {
  if (config.kind === 'wx-cloud') {
    if (!config.cloudEnv?.trim() || !config.cloudService?.trim()) throw new Error('云托管环境和服务尚未配置');
  } else if (config.kind !== 'http' || !config.baseUrl) {
    throw new Error('API传输配置无效');
  }
  const timeout = 10000;
  let initialized = false;
  return async ({path, method, data, header}) => {
    if (!path.startsWith('/api/')) throw new Error('接口路径无效');
    if (config.kind === 'http') {
      return dependencies.http({url: config.baseUrl.replace(/\/+$/, '') + path, method, data, header, timeout});
    }
    const {cloud} = dependencies;
    if (!cloud?.init || !cloud.callContainer) throw new Error('当前微信版本不支持云托管，请更新微信');
    if (!initialized) {
      cloud.init({env: config.cloudEnv});
      initialized = true;
    }
    try {
      return await cloud.callContainer({
        config: {env: config.cloudEnv}, path, method, data, timeout,
        header: {...header, 'X-WX-SERVICE': config.cloudService}
      });
    } catch {
      throw new Error('暂时无法连接，请重试');
    }
  };
}

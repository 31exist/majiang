// 只负责传输；云托管失败不会携带凭据改走另一个公网环境。
export function createTransport(config, dependencies) {
  if (!['http', 'wx-cloud'].includes(config.kind)) throw new Error('API传输方式无效');
  if (config.kind === 'wx-cloud' && (!config.cloudEnv.trim() || !config.cloudService.trim())) throw new Error('云托管环境和服务尚未配置');
  const root = config.kind === 'http' ? config.baseUrl.replace(/\/+$/, '') : '';
  let initialized = false;
  return async request => {
    if (!request.path.startsWith('/api/')) throw new Error('接口路径无效');
    const header = { ...request.header };
    if (config.kind === 'http') return dependencies.http({ url: root + request.path, method: request.method, data: request.data, header, timeout: 10000 });
    const cloud = dependencies.cloud;
    if (!cloud || typeof cloud.init !== 'function' || typeof cloud.callContainer !== 'function') throw new Error('当前微信版本不支持云托管，请更新微信');
    if (!initialized) { cloud.init({ env: config.cloudEnv }); initialized = true; }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('暂时无法连接，请重试')), 10000);
      Promise.resolve().then(() => cloud.callContainer({ config: { env: config.cloudEnv }, path: request.path, method: request.method, data: request.data, header: { ...header, 'X-WX-SERVICE': config.cloudService } }))
        .then(resolve, () => reject(new Error('暂时无法连接，请重试'))).finally(() => clearTimeout(timer));
    });
  };
}

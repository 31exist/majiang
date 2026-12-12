import { defineConfig, loadEnv } from 'vite';
import uniModule from '@dcloudio/vite-plugin-uni';
const uni = uniModule.default || uniModule;

export default defineConfig(({ mode, command }) => {
  const file = loadEnv(mode, process.cwd(), 'VITE_');
  const value = key => (process.env[key] ?? file[key] ?? '').trim();
  const transport = value('VITE_API_TRANSPORT') || 'wx-cloud';
  const baseUrl = value('VITE_API_BASE_URL');
  const cloudEnv = value('VITE_WX_CLOUD_ENV');
  const cloudService = value('VITE_WX_CLOUD_SERVICE');
  if (!['http', 'wx-cloud'].includes(transport)) throw new Error('VITE_API_TRANSPORT只允许http或wx-cloud');
  if (transport === 'wx-cloud' && (!cloudEnv || !cloudService)) throw new Error('请设置本项目的VITE_WX_CLOUD_ENV和VITE_WX_CLOUD_SERVICE，未配置时不能构建云托管客户端');
  if (transport === 'http') {
    let address;
    try { address = new URL(baseUrl); } catch (_) { throw new Error('HTTP模式必须显式设置VITE_API_BASE_URL'); }
    if (!['http:', 'https:'].includes(address.protocol) || address.pathname !== '/' || address.search || address.hash || address.username || address.password) throw new Error('VITE_API_BASE_URL只填写协议、主机和端口');
    if (mode === 'production' && address.protocol !== 'https:') throw new Error('发行HTTP模式只允许HTTPS正式地址');
    if (process.env.UNI_PLATFORM === 'mp-weixin' && /^(localhost|127\..*|0\.0\.0\.0|\[?::1\]?)$/i.test(address.hostname)) throw new Error('微信小程序不能使用电脑回环地址，请配置手机可访问的地址或云托管');
  }
  return {
    plugins: [uni()],
    define: {
      'import.meta.env.VITE_API_TRANSPORT': JSON.stringify(transport),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(command === 'serve' && process.env.UNI_PLATFORM === 'h5' ? '' : baseUrl),
      'import.meta.env.VITE_WX_CLOUD_ENV': JSON.stringify(cloudEnv),
      'import.meta.env.VITE_WX_CLOUD_SERVICE': JSON.stringify(cloudService),
    },
    server: { host: '127.0.0.1', proxy: { '/api': value('VITE_API_PROXY_TARGET') || baseUrl || 'http://127.0.0.1:8080' } },
    build: process.env.UNI_PLATFORM === 'mp-weixin' ? { terserOptions: { mangle: false } } : undefined,
  };
});

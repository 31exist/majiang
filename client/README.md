# 打完麻将记个账 · 微信原生前端

使用微信原生 Page、Component、TypeScript、WXML 和 WXSS。日常只编辑 `src/`。项目不依赖 Vue、uni-app、HBuilderX 或浏览器运行环境。安装依赖需要 Node.js 22，仅安装 TypeScript 和微信类型声明。

## 工程结构

| 位置 | 职责 |
| --- | --- |
| `src/app.*` | 启动和切后台、页面注册、底部导航、全局样式 |
| `src/pages/` | 四个页面的模板、样式、页面配置、事件和生命周期 |
| `src/components/ui/navigation-bar/` | 单月与多月共用的胶囊区导航，按屏幕和胶囊位置计算布局 |
| `src/features/home/` | 首页指标显隐、累计设置、红中送福文案与轮换 |
| `src/features/win_loss/` | 记账表单、日历计算、分页、账本读取、缓存和摘要 |
| `src/api/`、`src/shared/`、`src/utils/` | 接口与登录、会话与分享、传输和日期金额等纯计算 |
| `src/config/ui-tokens.json`、`src/styles/` | 页面共用颜色、字号、间距和字体授权 |
| `configs/targets.json`、`scripts/` | 环境配置、编译、测试、包核验、预览和上传 |

页面只向视图传可序列化的数据。计时器、订阅和在途请求放在页面实例对应的控制器内，卸载时释放。切月、翻页和金额输入尽量只传变化的内容。主题变量和目标配置在独立构建目录内生成，不回写源码。

## 页面与迁移验收

原版对照基准为 Git 提交 `861a7c1` 的 `client/`。旧版仅供对照。页面路径和底部导航不变，所有页面分享都回到首页并使用固定日历封面。

| 路径 | 需要保持的行为 |
| --- | --- |
| `pages/index/index` | 三个金额分别点击隐藏或恢复，保留累计起点与标签、红中单击送福、自动提示和下拉刷新 |
| `pages/record/record` | 只查所选日，金额区原位加载，0 元可直接保存，早于三天前显示真实天数，同日修改后定位至日历 |
| `pages/calendar/calendar` | 滑动切月、农历、回到今天、跨月日期可点、未来日期拦截、刚保存日期高亮 |
| `pages/calendar-overview/calendar-overview` | 双列月卡、相邻月留空、按屏幕高度加载、上滑翻页、选月返回 |

账本沿用[现有接口和缓存契约](../contracts/http/README.md)。冷启动先验证微信身份，再按部署目标和用户读取本地账本。登录凭据只存在内存中，启动时移除当前环境遗留的旧凭据，保留账本和用户设置。保存成功只更新已有完整账本，返回页面核对摘要，核对成功后续期 30 天。超过 30 天仍保留可用账本，后台核对失败时继续展示，不续期。录入中切换账号或快速换日时丢弃旧响应。离开超过十分钟回首页。

## 构建与上传

在 `client/` 下执行。每次构建使用全新目录，已有候选包不会被覆盖。

```sh
npm ci
npm run type-check
npm test
candidate=".local-data/candidates/dev-$(date +%Y%m%d-%H%M%S)"
npm run build -- --target dev --out "$candidate"
npm run verify -- "$candidate"
npm run check:package -- "$candidate"
npm run preview:dev -- "$candidate"
```

微信开发者工具导入 `client/`。开发者工具读取 `.local-data/dev/` 的独立预览副本，构建后重新执行预览命令即可刷新。直接改预览目录会导致下一次同步被拒绝。开发版连接真实云托管，手动保存会写入当前账号。

- `dev` 使用小程序本身的 AppID、云托管环境和服务。与正式版指向同一后端。
- `qa` 使用 touristappid 和回环 HTTP。支持 `--base-url http://127.0.0.1:8080`，仅用于本机隔离测试。禁止上传。
- `prod` 需完成真机视觉和交互验收，再更新 `src/config/migration-status.json` 中的 `remaining` 和 `releaseReady`。当前待验收的重点是小屏大字号、日期滚轮与键盘、手势翻页、祝福卡和分享预览。

候选目录保存源码清单、逐文件产物清单和构建信息。包检查核对路由、组件、图片、WXSS 引用、JS 导入及包大小。上传前再次核对源码、目标与产物。版本号以 `package.json` 为准，更新时同步锁文件。通过官方微信开发者工具上传开发版的命令如下。

```sh
npm run upload -- --candidate "$candidate" --desc "微信原生前端" --info-output "$PWD/.local-data/upload-$(date +%Y%m%d-%H%M%S).json"
```

上传回执仅代表开发版本上传。体验版、提审和正式发布状态以微信平台为准。自动测试和本机 Go / MySQL 联调范围见 [QA 说明](../qa/README.md)。

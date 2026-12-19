# 打完麻将记个账 · majiang

面向中老年用户的微信麻将输赢记账小程序。工程采用 **微信原生小程序（TypeScript、WXML、WXSS）+ Go/Gin + GORM/MySQL 8 + 微信云托管**，工程组织、登录会话及缓存机制参考雀力桌。

本仓库仅维护当前新工程，主分支为 `main`。旧微信云开发实现停止维护，源码历史保留在 Git 提交中；旧线上服务不随代码替换而修改。正式工作目录为 `/Users/jiaobao/Documents/vibecoding/majiang`。

## 导航

| 目录/文档 | 内容 |
|---|---|
| [微信原生前端](client/README.md) | 页面与业务模块、构建、预览、验收和上传 |
| [server/](server/) | Go后端、逐表DDL、Dockerfile及离线迁移工具 |
| [qa/](qa/README.md) | 跨模块及真实本机HTTP/MySQL场景 |
| [数据库设计](docs/database.md) | 三张表、字段、索引、时间及事务 |
| [接口与缓存契约](contracts/http/README.md) | 四个业务接口、会话、完整账目缓存 |
| [本地开发与部署](docs/deployment.md) | 环境变量、构建及云托管 |
| [历史账目迁移](docs/migration.md) | 导出、转换、导入及独立对账 |
| [协作边界](AGENTS.md) | 当前工程约定 |

## 业务

保留首页、单月日历、记一笔账、多月日历及原分享能力。每个用户每天一笔，金额为带正负的整数元，录入范围-99999至99999；0元可直接保存且计入记录数。同日保存覆盖金额，保留创建时间。

界面、录入和当前统计以2026-01-01为下限；完整快照与迁移保留更早历史，不按界面下限删除源账目。历史旧amount/isWin转换为带符号amount，0统一为平。

数据库只有user、user_session、user_win_loss三张表。user.win_loss_hash只保存SHA-256字符串；累计、本月、今年和日历汇总由同一完整快照派生。

缓存按部署和用户隔离。保存只返回成功，前端先更新完整正式缓存并重算hash，返回页面统一check实际hash；check一致或全量校验通过后续期30天。普通读取和保存本地更新不续期，过期缓存保留展示；有缓存时检查失败无感，无缓存才显示失败入口。单日编辑只实时回填表单。

## 本地运行

后端参照server/.env.example填写被忽略的server/.env。APP_ENV选择dev/prod完整分组，不跨组回退；服务不自动建表或导入数据。

```sh
cd server
make run
```

前端使用 Node.js 22。构建完成后在微信开发者工具中导入 `client/`，再次构建使用新的候选目录。

```sh
cd client
npm ci
npm run type-check
candidate=".local-data/candidates/dev-$(date +%Y%m%d-%H%M%S)"
npm run build -- --target dev --out "$candidate"
npm run verify -- "$candidate"
npm run preview:dev -- "$candidate"
```

开发版和正式版指向同一云托管服务，手动记账会写入真实账号。隔离测试与上传流程见[前端说明](client/README.md)。

## 检查

```sh
# 前端逻辑、跨模块缓存、资源/主题检查；不启动UI或录屏
node qa/scripts/check-client.cjs
# 后端及离线迁移工具
make -C server check
# 已准备独立本机测试库时运行真实HTTP/MySQL场景
make -C qa integration
```

[QA说明](qa/README.md)区分合成HTTP替身、真实本机MySQL、编译和手机真机范围；测试不连接生产库。真实迁移使用旧环境完整users/records导出，按[迁移工具说明](server/tools/cloud_import/README.md)离线审阅，再在最终停止写入后重新导出、导入并独立逐条对账；预备导出及本地合成测试不能代替最终迁移验收。

前端检查通过后按约定上传微信开发版。提交审核、正式发布、后端部署和生产数据操作分别确认。

# 本地开发、配置与云托管

## 后端配置

server/.env是被Git及Docker忽略的私有文件，参照server/.env.example配置。APP_ENV为dev/prod，DEV_/PROD_必须完整，不跨组回退；进程同名变量优先。AppSecret、数据库密码不写入文档、日志或前端。

生产数据库名为majiang；连接凭据仅保存在本机私有配置和目标云托管环境变量。本机默认APP_ENV=dev，防止误启动生产模式；独立QA只读取qa/.env。生产数据库操作及发布按用户具体授权执行。

云托管启动时配置APP_ENV=prod，PROD_HTTP_ADDRESS=0.0.0.0:8080，以及该组完整数据库/微信参数。TLS以实例实际支持方式配置，DB连接使用北京时间+08:00和毫秒精度，隔离级别沿用数据库实例默认值，不在连接参数、TxOptions或SET语句中额外声明。完整账本快照通过单条LEFT JOIN的一致性读保证 win_loss_hash 与明细配套；启动校验配置和连接，失败不继续接流。

新库三张表已建立；生产变更与验证结果以私有操作回执为准。表定义按server/database/schema三份DDL维护，服务不自动建表或迁移。微信AppID保持原小程序wxfe76876567e9fdc1，AppSecret仅在后端填写；不能复制雀力桌的真实配置。

## 前端配置与构建

[微信原生前端](../client/README.md)使用严格 TypeScript 和原生 WXML、WXSS。构建参数来自 [targets.json](../client/configs/targets.json)，版本取自 client/package.json。这里只保存可公开的传输参数。AppSecret、数据库凭据和上传授权不得进入前端目录。

开发版和正式版都通过 wx.cloud.callContainer 指向本小程序云托管服务。请求指定 X-WX-SERVICE，业务身份仍由原有 Bearer 会话确认。云托管失败不会切换到其他地址。仅 qa 允许回环 HTTP 地址，不能上传。前端迁移沿用原接口、原身份体系和账本摘要，无需重建数据库或重新导入数据。

在 client 下运行 npm ci、npm run type-check 和 npm test，再按[构建与上传步骤](../client/README.md#构建与上传)生成新的候选包。核验源码、目标和包内容后，用官方开发者工具上传该候选包，回执另存本地。手机交互和视觉验收待完成时仅构建开发或测试包，正式构建状态记录在 client/src/config/migration-status.json。

## 容器

Docker构建上下文为server。镜像使用分阶段Go构建、非root运行、CA与tzdata，监听8080；.dockerignore排除私密.env、导出与本地产物。

```sh
cd server
docker build -t majiang:local .
```

在微信云托管的golang-x9jo服务中配置server为构建目录/上下文，端口8080，使用平台端口探测（TCP 8080），不配置HTTP /healthz探针；注入完整PROD_配置。端口探测只表示进程监听，不替代登录、数据库和历史账目验收。

## 发布边界

发布前核对生产配置、网络和接口兼容性。已有真实账目不得重复导入或清空；当前采用时间点复制，旧云开发服务已停用。新的导入批次仅在单独授权后操作空目标库，核验期间停止目标写入。开发者工具上传、提交审核和正式发布是不同步骤，分别保留平台回执。平台“服务正常”和本地编译通过均不能代替数据迁移验收；没有手机真机覆盖时应如实注明。实际生产操作回执保存在被忽略的.local-data目录，不写入私密凭据或用户账目到公开文档。

## 摘要字段统一

后端使用 `user.win_loss_hash`，接口返回 `win_loss_hash`；表和接口路径 `user_win_loss` 保持不变。生产已于2026-12-13由用户将 `win_lose_hash` 改名为 `win_loss_hash`，后端 `golang-x9jo-013` 已完成全量发布。前后端只读写 `win_loss_hash`，旧字段回退已移除；摘要算法、本地缓存key和有效期保持不变。

用户已确认前后端上线并要求清理兼容分支；以下为已执行的字段改名DDL，仅作操作记录，无需重复执行：

```sql
ALTER TABLE `user` RENAME COLUMN `win_lose_hash` TO `win_loss_hash`;
```

当前配套后端平台发布已完成，数据库全部账目摘要只读核验通过；真实前端模块→Go HTTP→隔离MySQL集成测试已通过，本次发布未进行微信真机端到端复测。DDL和后端必须配套，旧后端无法读取改名后的字段。失败时仅按实际阶段回退后端和反向列名，保持摘要及账目不变，不重放保存。旧云开发服务保持停用。平台回执仅代表后端发布状态，小程序审核和正式发布状态以微信后台及用户确认为准。

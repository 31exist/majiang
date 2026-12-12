# 本地验证

本目录维护跨模块源码场景和真实HTTP/MySQL场景，不启动UI自动化、微信或录屏，不连接线上数据库。单元测试跟随client/src、server实际模块。

## 前端源码场景

```sh
node qa/scripts/check-client.cjs
```

运行会话、传输、SHA-256黄金值、缓存、统计口径和资源/主题检查。qa/testkit/client.cjs将真实前端模块运行在Node VM中，HTTP由合成后端替代，摘要由Node标准库独立生成；这证明前端行为，不等同于Go/MySQL或微信真机。

场景覆盖2026年前历史保留、当前统计范围、真实0元、同日覆盖、保存success-only后预期更新、不续期；check一致续期30天、过期缓存和离线静默回退、单日表单回源、换号及迟到回包、跨设备摘要变化、失败非0、未知写入不重放、存储失败、磁盘损坏。完整公历/农历穷举可额外运行同命令的--full，仅日期模块变化时使用。

## 后端

```sh
make -C server check
```

包括全包gofmt、vet、单测和build，迁移工具也在内。Service事务/查询、请求/路由、会话缓存、hash/JSON codec的测试中使用sqlmock或合成依赖时，不称为真实数据库测试。

## 隔离MySQL与HTTP场景

仅允许127.0.0.1上的majiang_test数据库与专用majiang_qa账号，配置在被忽略的qa/.env，参照.env.example。该账号只授予测试库权限；不用server/.env或参考项目数据库。

在本机独立MySQL实例中人工创建全新空majiang_test库与专用账号后，显式运行：

```sh
# 只允许全新空测试库；执行当前三份DDL，不覆盖或自动迁移已有表
make -C qa setup
# 真实HTTP入口、会话、Service、Dao、MySQL
make -C qa integration
```

未设置RUN_DB_INTEGRATION=1的普通go test会明确跳过；显式开启后缺配置、连不上或没准备表一律失败。运行测试不执行DDL、不使用AutoMigrate。

场景还由Node运行真实前端storage/api/session/snapshot模块，通过本机HTTP贯通Go和MySQL，并独立回读数据库确认保存值；仅云托管SDK传输与微信外部code交换使用测试适配。本项目自己的登录、随机会话、鉴权、SQL和事务均真实执行。覆盖重复登录/大小写身份、跨用户归属、0元及同日保存、请求类型与日期边界、废弃接口404、历史与毫秒往返、创建时间保持、事务取消回滚、并发保存和完整快照一致性，以及并发与回滚时的摘要一致性。

测试合成用户独立创建，结束按本用例uid清理，不借用真实用户。编译构建、真实本机MySQL、云托管部署和微信手机真机覆盖分别报告。前端生产编译通过不意味着云端已部署、表已建好或真实数据已导入。

## 迁移CLI的真实SQL场景

`TestCloudImportCliAndDatabase`在同一隔离本机库验证默认离线prepare、绑定canonical SHA的apply、提交后回读、旧历史/正负/零元/空用户/大小写身份/毫秒时间、附带SQL的真实JSON导出和离线verify，以及非空目标重复导入拒绝。数据只在合成身份下创建并按这些身份清理，不执行DDL。运行`make integration`会同时包含该场景。

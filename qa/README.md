# 本地验证

本目录维护跨模块源码场景和真实HTTP/MySQL场景，不启动UI自动化、微信或录屏，不连接线上数据库。单元测试跟随client/src、server实际模块。

## 原生前端场景

使用 Node.js 22，首次运行先在仓库根目录执行 `npm --prefix client ci`。

```sh
node qa/scripts/check-client.cjs
# 加上 2025 至 2054 年公历、农历和选择器逐日校验
node qa/scripts/check-client.cjs --full
```

先严格编译 client/src 到独立临时目录，再运行页面事件绑定、业务逻辑、会话、传输、缓存、统计、主题与候选包校验。前端测试和跨模块场景共用 qa/testkit/client.cjs，在 Node VM 内加载编译后的前端模块，合成后端使用 Node 标准库独立计算摘要。异步场景由 Node 测试运行器跟踪，未完成的请求会使测试失败。测试和本机联调结束后清理本次临时编译目录。页面注册和事件绑定检查不渲染屏幕。

场景覆盖2026年前历史保留、当前统计范围、真实 0 元、同日覆盖和连续保存。保存成功只更新已有完整缓存，核对成功续期 30 天。另覆盖过期缓存离线展示、单日表单回源、换号及迟到回包、跨设备摘要变化、查询失败不显示假零元、写入结果未知时不重放、存储失败和磁盘损坏。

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

场景还由Node运行原生前端编译后的 repository、api、session 和 snapshot 模块，通过本机HTTP贯通Go和MySQL，并独立回读数据库确认保存值；仅云托管SDK传输与微信外部code交换使用测试适配。本项目自己的登录、随机会话、鉴权、SQL和事务均真实执行。覆盖重复登录/大小写身份、跨用户归属、0元及同日保存、请求类型与日期边界、废弃接口404、历史与毫秒往返、创建时间保持、事务取消回滚、并发保存和完整快照一致性，以及并发与回滚时的摘要一致性。

测试合成用户独立创建，结束按本用例uid清理，不借用真实用户。编译构建、真实本机MySQL、云托管部署和微信手机真机覆盖分别报告。前端生产编译通过不意味着云端已部署、表已建好或真实数据已导入。

## 迁移CLI的真实SQL场景

`TestCloudImportCliAndDatabase`在同一隔离本机库验证默认离线prepare、绑定canonical SHA的apply、提交后回读、旧历史/正负/零元/空用户/大小写身份/毫秒时间、附带SQL的真实JSON导出和离线verify，以及非空目标重复导入拒绝。数据只在合成身份下创建并按这些身份清理，不执行DDL。运行`make integration`会同时包含该场景。

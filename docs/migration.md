# 历史账目迁移

旧云开发服务与源工程保持不变。当前采用时间点复制，允许新旧数据分叉；不重新导入或覆盖已有真实账目的新库。

旧源为`/Users/jiaobao/Desktop/vibe coding/HBuilderProjects/majiang`，本地main基准193dd8f。禁止运行旧临时删除脚本。完整导出和私有回执保存在被忽略目录，不能把本地合成测试称为生产迁移证明。

| 原数据 | 新MySQL |
|---|---|
| users._openid | user.open_id，精确比较大小写 |
| records._openid | 按OpenID映射user.id，写入user_win_loss.uid |
| records.date | DATE原日保存到play_date |
| records.amount / isWin | 带正负整数amount，真实0元保留 |
| 全部真实账目 | 计算user.win_loss_hash，64位小写SHA-256字符串 |
| createdAt / updatedAt | Unix毫秒精确转换为北京时间DATETIME(3) |

旧账本版本忽略，不迁移到新表。全部合法历史保留，UI的2026下限不用于过滤迁移。保持同一个小程序AppID，不能复制雀力桌的真实身份、配置或数据。会话不从旧云开发迁移。

新批次仅在另行授权下导入明确的空目标库：先完整导出和离线核验，审阅规范化计划及canonical SHA，再停止新目标接流，显式apply；提交后独立回读，并用目标JSON导出离线逐条verify。重复身份/日期、缺用户、无效金额/日期或时间不精确均停止。不能只对条数或总金额；提交结果未知不得盲目重试。

普通保存由DB默认值维护时间；历史导入显式保留原时刻和毫秒。DATE不做时区平移，连接保持北京时间，沿用平台默认隔离级别。

现有新库JSON元信息转标量摘要的维护说明见[数据库](database.md)。完整CLI与只读导出SQL见[迁移工具](../server/tools/cloud_import/README.md)。

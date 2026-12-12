# 数据库设计

生产 MySQL 8.0（CynosDB），本地隔离验证可使用 MySQL 8.4；InnoDB，表级utf8mb4 / utf8mb4_0900_ai_ci。生产库名为majiang；DDL在server/database/schema按表维护，应用启动不执行建表、不使用AutoMigrate、不建立外键。

## user

| 字段 | 类型 | 含义 |
|---|---|---|
| id | BIGINT UNSIGNED AUTO_INCREMENT | 用户主键，从1000起 |
| open_id | VARBINARY(255) | 精确区分大小写的微信OpenID，唯一索引 |
| win_lose_hash | CHAR(64) | 完整真实账目的SHA-256字符串 |
| create_at / update_at | DATETIME(3) | 北京时间审计字段 |

用户 `id` 从1000开始，关联表 `uid` 使用相同值；不得只改用户表主键而遗漏账目或会话关联。2026-12-12 已将35个存量用户按旧ID升序映射为1000–1034，同步440条账目与13条会话，下一自增值1035；除用户编号及关联UID外的内容和时间均保持不变。私有映射、备份与核验回执位于 `.local-data/uid-renumber-20261212/`。

AppID仅后端配置，不存用户列。登录和迁移必须保持原小程序AppID，不能使用参考工程AppID；相同自然人在不同AppID下的OpenID不同。

win_lose_hash直接保存64位小写SHA-256字符串；空账本为`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`。不再保存JSON、账本版本或记录条数。

hash为完整真实账目的SHA-256，日期升序，逐行`YYYY-MM-DD|金额\n`，正金额不加+，0无符号和前导零，最后一行含换行。不包含ID或审计时间；0元行和2026年前真实记录参与，无记录日期不补行。条数需要时由实际记录计算，不再存入元信息。

## user_session

| 字段 | 类型 | 含义 |
|---|---|---|
| id | BIGINT UNSIGNED AUTO_INCREMENT | 会话主键 |
| uid | BIGINT UNSIGNED | 逻辑关联user.id |
| token_hash | CHAR(64) | 随机会话凭证的SHA-256，唯一索引 |
| expire_at | DATETIME(3) | 固定七天期限，不滑动续期 |
| create_at / update_at | DATETIME(3) | 北京时间审计字段 |

不保存原始token、session_key或旧云函数身份凭据。多设备各有独立会话。后端使用有界进程缓存保存已验证身份，最多1小时且不超过真实expire_at；hash不放该缓存。

## user_win_loss

| 字段 | 类型 | 含义 |
|---|---|---|
| id | BIGINT UNSIGNED AUTO_INCREMENT | 每日账目主键 |
| uid | BIGINT UNSIGNED | 逻辑关联user.id |
| play_date | DATE | 打牌日期，不做时区平移 |
| amount | INT | 带正负的整数元，0为平；录入限制-99999至99999 |
| create_at / update_at | DATETIME(3) | 北京时间审计字段 |

唯一索引(uid,play_date)支持同日覆盖、按日/范围和完整用户账目读取，不追加重复uid索引。不保存is_win、台费、场次或重复月/年汇总。

## 事务与时间

保存事务先SELECT用户行FOR UPDATE取得同用户写入顺序，再写明细、读取全量、重算hash、回写字符串并提交。各Dao共用事务context，不做CAS或自动重放。即使同金额重复保存摘要不变，用户行锁仍保证并发保存一致。


数据库隔离级别沿用实例默认值，应用不通过连接参数、TxOptions或SET语句声明/覆盖隔离级别，也不要求实例必须使用REPEATABLE READ。完整快照由专用UserWinLossSnapshotDao以一条固定LEFT JOIN同时读取user元信息和user_win_loss明细，uid使用参数绑定、日期升序。默认READ COMMITTED下每条语句具有独立一致性读视图，因此不把两次SELECT的结果拼成快照，也无需额外读事务、锁或重试。无用户返回未授权；存在用户但没有明细时返回对应win_lose_hash及空数组，实际0元记录由非空明细id保留。普通区间查询只读明细，摘要接口只读用户摘要。

create_at由数据库DEFAULT维护，update_at由真实字段变更的ON UPDATE维护；关闭GORM自动时间赋值。重复保存同一金额摘要不变，不会伪造新的更新时间。

旧createdAt/updatedAt是Unix毫秒，导入显式转换为北京时间DATETIME(3)，保留原始时刻与毫秒。例如2026-12-11T16:00:00.123Z存为2026-12-12 00:00:00.123，读回仍对应同一Unix毫秒。DATE原日保存，不能先按UTC午夜再平移。

## 已有新库的字段转换

在新云托管服务维护期间，备份用户表与账目，新增可空win_lose_hash列，从旧JSON的hash复制字符串，逐用户按真实账目核对并确认审计时间未变，再删除旧JSON列、将新列改为CHAR(64) NOT NULL。MySQL DDL有隐式提交，按分步回执核验，不将多条DDL声称为一个可回滚事务。转换不改UID、OpenID、金额、会话或原审计时间，旧服务不动。服务不在启动时自动迁移。

2026-12-12 已由用户在平台完成字段转换，并由维护程序独立回读核验：37个用户、462条账目，旧JSON列已删除，win_lose_hash为CHAR(64) NOT NULL；摘要与真实账目及迁移前备份一致，UID、身份、金额和原审计时间未变。原应用账号无ALTER权限，仍保持原权限，未扩大应用账号权限。私有备份及核验回执见 `.local-data/hash-only-20261212/`。

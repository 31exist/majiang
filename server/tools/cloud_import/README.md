# 历史账目导入与独立对账

默认只离线核验，不访问数据库，不建表、不部署、不修改源文件。现有真实新库不得重复导入；旧服务保持运行，当前按时间点复制，允许新旧数据分叉。

## 数据

users._openid映射user.open_id；records按OpenID关联新用户，date原日保存、amount/isWin合成正负整数，0元和更早历史保留。旧账本版本忽略。createdAt/updatedAt按Unix毫秒转换为北京时间DATETIME(3)，原时间不重写。

新用户数据为`{open_id,win_lose_hash,create_at_ms,update_at_ms}`，摘要为64位小写SHA-256字符串；完整记录按日期升序，以`YYYY-MM-DD|整数金额\n`编码，最后一行也有换行，正数不写+，0元参与。空账本为空字符串的摘要。

计划格式标识只描述工具文件结构，不是账本版本。报告按用户/月/年核对条数、正负金额、摘要和时间，不输出明文OpenID；计划及导出为私密数据，输出文件0600且不覆盖已有文件。

## 离线准备

从server目录执行，原件放被忽略的exports目录。输入支持数组、users/records包装对象和JSONL，空集合仍提供[]。

```sh
go run ./tools/cloud_import \
  --users ../exports/users.json --records ../exports/records.json \
  --app-id wxfe76876567e9fdc1 \
  --report ../import-output/report.json --plan ../import-output/plan.json
```

重复键/身份/同日记录、非法日期/金额、缺失或不精确的原时间均拒绝。缺旧用户默认拒绝，确有原因且另行确认后可加--allow-derived-users，推导用户明确标记并保留真实最早/最晚时间。

## 显式导入

仅在用户授权、目标专用空库已按当前DDL建表、新目标停止接流后执行。凭据通过独立MAJIANG_IMPORT_DSN提供，不读取server/.env。数据库名与DSN、实际DATABASE()严格一致，禁止系统库和参考工程库。

```sh
go run ./tools/cloud_import \
  --users ../exports/users.json --records ../exports/records.json \
  --apply --confirm-database majiang \
  --expected-sha256 '已审阅报告中的canonical_sha256'
```

三张目标表必须为空。单事务严格新增、核对后提交，随后独立只读回读。工具不覆盖、不忽略冲突、不执行DDL。提交未知或回读失败时停止切流、保留目标导出并核对，不盲目再次apply。

## 独立核验

目标导出格式包含users和records，用户字段为`{id,open_id,win_lose_hash,create_at,update_at}`，账目字段为`{uid,play_date,amount,create_at,update_at}`。ID可用规范十进制字符串，hash仅接受字符串。裸DATETIME按北京时间，原时刻和毫秒必须精确。

按[export_target.sql](export_target.sql)只读导出为私有target.json，再执行：

```sh
go run ./tools/cloud_import \
  --users ../exports/users.json --records ../exports/records.json \
  --verify ../exports/target.json
```

逐条比较身份、归属、摘要、日期、正负金额和原审计时间，ID不同不影响逻辑对账；条数或总金额相同不能替代逐条比较。测试范围见[qa](../../../qa/README.md)。

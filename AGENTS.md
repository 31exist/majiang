# 麻将记账工程约定

本工程是桌面旧版麻将记账的独立重构，参考`quelizhuo`工程组织，遵循全局`go-backend-design`和`frontend-interaction`技能。仅维护当前有效约定，不追加迭代流水。

## 边界

- 唯一新工程：`/Users/jiaobao/Documents/vibecoding/majiang`。旧工程`/Users/jiaobao/Desktop/vibe coding/HBuilderProjects/majiang`只作为迁移来源，不修改、不清库、不运行其临时删除脚本。基准为旧工程本地`main`的`193dd8f`，不是2026年10月的旧工作副本。
- `quelizhuo`只供工程参考，不复制其真实配置、账号、数据库或专属训练/支付业务，不改动其工作区。
- 默认仅本地修改与检查。未经用户明确要求，不初始化/提交/推送Git，不访问GitHub远端、不建PR、不合并，不部署云托管、不运行生产SQL或导入真实数据。
- 用户已要求前端修改检查通过后自动上传小程序开发版本，不再逐次询问；上传不等于提交审核或正式上线，交付时明确平台实际状态。
- 用户已暂停UI自动化和录屏；不要操作用户微信。必要检查使用本地逻辑、HTTP/数据库测试及编译，区分模拟、真实MySQL、容器与手机真机覆盖。
- 用户要求先看方案时不修改代码；已确认的页面配色、字号、布局、分享与交互保持不变。

- 代码仓库为公开的`31exist/majiang`；按用户最新决定，后续统一使用`main`开发、提交和推送，不再默认使用`develop`。保留Git历史，不强推。

## 工程职责

- `client/`：微信原生 Page/Component + TypeScript + WXML + WXSS，唯一前端源码在`client/src/`，开发、构建及验收见[前端说明](client/README.md)。
- `server/`：Go/Gin/GORM/MySQL后端；Handler处理HTTP适配，Service编排业务，Dao默认访问所属单表；完整账本快照仅由专用UserWinLossSnapshotDao使用固定LEFT JOIN跨user和user_win_loss读取，不提供任意联表接口。不为简单业务增加Application、BaseDao或管理后台。
- `qa/`：跨模块场景检查与合成夹具。单元/组件测试跟随对应源码。
- `contracts/`：当前HTTP协议；`docs/`：部署、时间及数据迁移说明。
- Go包名与目录一致，多词snake_case，注释中文，使用gofmt、jsoniter及具名请求响应。按后端skill维护Model、Dao、ctx_param、gin_http_adpt和显式初始化。
- 数据库、会话、Uid、事务及logid从标准context传递，无全局DB回退、伪造身份或开发免登录。配置启动加载一次，dev/prod按完整分组读取，不跨组回退。

- 2026-12-13经用户批准完成生产摘要列改名及配套后端部署，当前生产字段为win_loss_hash；前后端只使用win_loss_hash，不保留旧字段回退，不自动执行数据库DDL。

## 数据与接口

- 数据库为user、user_session、user_win_loss三张表。user仅以open_id唯一识别用户，不存wechat_app_id；OpenID使用VARBINARY(255)精确比较。user.win_loss_hash是CHAR(64)，仅保存完整账目的SHA-256字符串；不另存累计、月、年金额或引入通用属性表。
- 每用户每日一条，user_win_loss.play_date是DATE，amount是带正负的INT整数元，当前录入范围-99999～99999，0表示平；不保存is_win。新增和编辑范围为2026-01-01至北京时间今天；迁移和完整快照保留更早真实历史，当前界面与统计沿用2026年下限。
- 保存明细和完整账目hash必须在同一事务。先SELECT用户行FOR UPDATE串行同用户保存，然后upsert、读取全量、重算并更新hash；不做版本递增、CAS或自动重放。0元和更早真实历史参与摘要，ID和审计时间不参与；完整快照用一条固定LEFT JOIN同时读取items和win_loss_hash，区间只读明细。沿用数据库默认隔离级别，不在DSN、TxOptions或SET中额外声明/覆盖。
- 云托管仅负责传输，业务鉴权使用微信code换取独立Bearer会话。数据库只存token哈希；不信任客户端Uid/OpenID或可伪造的HTTP身份头。
- 接口仅GET/POST、动作式路径、snake_case，统一code/message/data，详见contracts/http/README.md。Uid为十进制字符串；amount为JSON整数。保存success-only，全量附带持久化win_loss_hash字符串，单日和区间不附带。摘要检查接口get_user_win_loss_hash只读用户表，不临时计算。不存在账本版本或元信息JSON。
- 会话固定7天不滑动续期；Ristretto只缓存已验证会话身份，token SHA-256为key，最多1小时且不超过实际到期，命中不续TTL。账目摘要直接读持久化值，不放长时缓存。
- MySQL单数表名、无外键、禁止AutoMigrate，完整DDL按表放`server/database/schema/`。用户身份比较大小写敏感。
- DATE是业务日，不做时区平移；时间为北京时间DATETIME(3)，字段create_at/update_at，正常由DB默认值及ON UPDATE维护，历史导入显式保留原毫秒时间。

## 前端与迁移

- 页面仅绑定原生事件和生命周期，显示数据通过 setData 增量更新。业务按 features 划分，接口和身份统一走 api、shared，页面不直接调用云托管。样式变量维护在 client/src/config/ui-tokens.json。
- 使用 Node.js 22，严格编译和测试实际产物。构建时显式选择 qa、dev 或 prod，仅上传已核验且与当前源码一致的候选包。调试使用独立预览副本，不能将配置密钥、测试或未编译源文件打入包内。

- 冷启动确认当前真实微信身份后才能读本地账本；部署、用户、账号代次隔离缓存与在途响应。续期不得把旧用户保存重放给新用户；保存网络异常不自动重试。
- 前端缓存与保存以contracts/http/README.md为准：保存成功先更新完整正式缓存并重算hash，不续期；返回页面统一check，只比较摘要，一致或全量校验成功后续期30天。有缓存时检查失败静默，过期保留展示，无缓存才显示失败。保留请求与账号代次保护，不猜测版本。
- 请求和保存状态不改变页面布局。页面过期响应保护、显隐、日期确认、分享、红中送福等保持桌面最新版行为。
- 真实账目导入只按明确授权执行。先导出records和users，校验身份、重复日、金额及原始时间；保留OpenID、历史时间和0元记录。迁移后必须逐条及汇总对账，不能仅凭条数判断成功。

## 验证与交付

- 按实际改动选择检查，不因小改动反复跑全套。改接口/身份/保存/摘要时覆盖并发、失败、跨用户和旧响应；时间转换覆盖毫秒、北京时间及跨日。
- 运行记录写清实际覆盖。没有真实导出数据、云托管配置或测试MySQL时明确说明，不声称已完成真实迁移/上线验收。
- 只有用户要求查看远端改动时才访问GitHub并提供diff，用户自行复制到Chrome，不主动打开浏览器。

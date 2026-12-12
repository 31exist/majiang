-- 当前完整建表定义，仅用于新空库；应用启动不执行DDL。
CREATE TABLE `user_session` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '会话主键',
  `uid` BIGINT UNSIGNED NOT NULL COMMENT '所属用户，无外键',
  `token_hash` CHAR(64) NOT NULL COMMENT '会话凭证SHA-256，不存明文',
  `expire_at` DATETIME(3) NOT NULL COMMENT '固定七天到期，北京时间',
  `create_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间，北京时间',
  `update_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '修改时间，北京时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_session_token_hash` (`token_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

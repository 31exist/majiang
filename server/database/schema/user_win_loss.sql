-- 当前完整建表定义；仅用于新空库，服务不会自动执行DDL。
CREATE TABLE `user_win_loss` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '每日账目主键',
  `uid` BIGINT UNSIGNED NOT NULL COMMENT '所属用户，逻辑关联user.id',
  `play_date` DATE NOT NULL COMMENT '北京时间记账日期',
  `amount` INT NOT NULL COMMENT '带正负的整数元，允许零',
  `create_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间，北京时间',
  `update_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '修改时间，北京时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_win_loss_uid_date` (`uid`, `play_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

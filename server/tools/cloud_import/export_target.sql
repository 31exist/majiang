-- 仅在明确选择的新目标库执行，用于提交后的独立JSON导出与离线verify。
-- 使用mysql --batch --raw --skip-column-names读取本文件，并把stdout写入私密target.json。
-- 不导出或复用登录会话；不修改任何业务数据。
SET time_zone = '+08:00';
START TRANSACTION READ ONLY;
SELECT JSON_OBJECT(
  'users', COALESCE((
    SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'id', CAST(id AS CHAR),
      'open_id', CAST(open_id AS CHAR CHARACTER SET utf8mb4),
      'win_lose_hash', win_lose_hash,
      'create_at', DATE_FORMAT(create_at, '%Y-%m-%d %H:%i:%s.%f'),
      'update_at', DATE_FORMAT(update_at, '%Y-%m-%d %H:%i:%s.%f')
    )) FROM `user`
  ), JSON_ARRAY()),
  'records', COALESCE((
    SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'uid', CAST(uid AS CHAR),
      'play_date', DATE_FORMAT(play_date, '%Y-%m-%d'),
      'amount', amount,
      'create_at', DATE_FORMAT(create_at, '%Y-%m-%d %H:%i:%s.%f'),
      'update_at', DATE_FORMAT(update_at, '%Y-%m-%d %H:%i:%s.%f')
    )) FROM `user_win_loss`
  ), JSON_ARRAY())
);
COMMIT;

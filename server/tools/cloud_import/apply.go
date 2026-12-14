package main

import (
	"context"
	"database/sql"
	"fmt"
	"regexp"
	"strings"
	"time"

	mysql_driver "github.com/go-sql-driver/mysql"
)

// ApplySource仅供显式维护命令使用；服务必须停止接流，目标须是已建表的专用新空库。
func ApplySource(ctx context.Context, source Dataset, dsn, confirmDatabase string) error {
	if err := validateDataset(source, time.Now()); err != nil {
		return err
	}
	if err := validateDatabase(dsn, confirmDatabase); err != nil {
		return err
	}
	cfg, _ := mysql_driver.ParseDSN(dsn)
	cfg.ParseTime, cfg.Loc, cfg.MultiStatements = true, beijing, false
	cfg.Timeout, cfg.ReadTimeout, cfg.WriteTimeout = 5*time.Second, 30*time.Second, 30*time.Second
	if cfg.Params == nil {
		cfg.Params = make(map[string]string)
	}
	cfg.Params["charset"], cfg.Params["time_zone"] = "utf8mb4", "'+08:00'"
	database, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		return fmt.Errorf("无法初始化迁移数据库连接，不输出DSN或凭据")
	}
	defer database.Close()
	database.SetMaxOpenConns(1)
	if err := database.PingContext(ctx); err != nil {
		return fmt.Errorf("无法连接已确认的新目标库；未修改任何数据")
	}
	var actualDatabase string
	if err := database.QueryRowContext(ctx, "SELECT DATABASE()").Scan(&actualDatabase); err != nil || actualDatabase != confirmDatabase {
		return fmt.Errorf("实际数据库与--confirm-database不符，拒绝导入")
	}
	tx, err := database.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("无法开始导入事务")
	}
	defer tx.Rollback()
	if err := importTransaction(ctx, tx, source); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("导入COMMIT结果未确认；不要盲目重试，请先导出目标库并执行离线verify")
	}
	// 提交后开启独立只读事务回读，不能把事务内看到的自身写入当作持久化证明。
	verified, err := readCommittedDataset(ctx, database, source.AppId)
	if err != nil {
		return fmt.Errorf("导入已提交，但提交后独立回读失败；请停止切流并离线verify，不要重复apply")
	}
	if err := CompareDatasets(source, verified); err != nil {
		return fmt.Errorf("导入已提交，但提交后独立对账不一致；请停止切流并保留目标导出，不要重复apply")
	}
	return nil
}
func validateDatabase(dsn, confirmation string) error {
	if dsn == "" || confirmation == "" {
		return fmt.Errorf("显式导入必须同时提供MAJIANG_IMPORT_DSN和--confirm-database；不读取服务.env")
	}
	cfg, err := mysql_driver.ParseDSN(dsn)
	if err != nil {
		return fmt.Errorf("MAJIANG_IMPORT_DSN格式无效，不输出原值")
	}
	if cfg.DBName != confirmation || !regexp.MustCompile(`^[A-Za-z0-9_]+$`).MatchString(confirmation) {
		return fmt.Errorf("DSN数据库名与显式确认名称不符")
	}
	for _, prohibited := range []string{"mysql", "sys", "information_schema", "performance_schema", "quelizhuo"} {
		if strings.EqualFold(confirmation, prohibited) {
			return fmt.Errorf("禁止导入系统库或参考工程数据库")
		}
	}
	return nil
}
func importTransaction(ctx context.Context, tx *sql.Tx, source Dataset) error {
	for _, table := range []string{"user", "user_session", "user_win_loss"} {
		var count uint64
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM `"+table+"`").Scan(&count); err != nil {
			return fmt.Errorf("目标三张表未按正式DDL准备完整；事务回滚")
		}
		if count != 0 {
			return fmt.Errorf("目标%s表不为空，拒绝覆盖、合并或重复导入；事务回滚", table)
		}
	}
	openid2Uid := make(map[string]int64)
	for index, user := range source.Users {
		result, err := tx.ExecContext(ctx, "INSERT INTO `user` (`open_id`,`win_loss_hash`,`create_at`,`update_at`) VALUES (?,?,?,?)", user.OpenId, user.WinLossHash, formatTimestamp(user.CreateAt), formatTimestamp(user.UpdateAt))
		if err != nil {
			return fmt.Errorf("写入第%d个用户失败；事务回滚，不执行覆盖写入", index+1)
		}
		uid, err := result.LastInsertId()
		if err != nil || uid <= 0 {
			return fmt.Errorf("读取目标用户主键失败；事务回滚")
		}
		openid2Uid[user.OpenId] = uid
	}
	for index, record := range source.Records {
		uid := openid2Uid[record.OpenId]
		if uid == 0 {
			return fmt.Errorf("记录缺少已导入用户；事务回滚")
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO `user_win_loss` (`uid`,`play_date`,`amount`,`create_at`,`update_at`) VALUES (?,?,?,?,?)", uid, record.PlayDate, record.Amount, formatTimestamp(record.CreateAt), formatTimestamp(record.UpdateAt))
		if err != nil {
			return fmt.Errorf("写入第%d条账目失败；事务回滚，不跳过异常记录", index+1)
		}
	}
	target, err := readTransaction(ctx, tx, source.AppId)
	if err != nil {
		return err
	}
	return CompareDatasets(source, target)
}
func readCommittedDataset(ctx context.Context, database *sql.DB, appId string) (Dataset, error) {
	tx, err := database.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Dataset{}, err
	}
	defer tx.Rollback()
	result, err := readTransaction(ctx, tx, appId)
	if err != nil {
		return Dataset{}, err
	}
	if err := tx.Commit(); err != nil {
		return Dataset{}, err
	}
	return result, nil
}
func readTransaction(ctx context.Context, tx *sql.Tx, appId string) (Dataset, error) {
	result := Dataset{PlanVersion: planVersion, AppId: appId, Users: make([]ImportUser, 0), Records: make([]ImportRecord, 0)}
	rows, err := tx.QueryContext(ctx, "SELECT id,open_id,win_loss_hash,create_at,update_at FROM `user` ORDER BY id")
	if err != nil {
		return Dataset{}, fmt.Errorf("回读用户失败")
	}
	uid2Openid := make(map[uint64]string)
	for rows.Next() {
		var uid uint64
		var raw []byte
		var user ImportUser
		var created, updated time.Time
		if err := rows.Scan(&uid, &user.OpenId, &raw, &created, &updated); err != nil {
			rows.Close()
			return Dataset{}, fmt.Errorf("回读用户格式异常")
		}
		user.WinLossHash, err = decodeWinLossHash(raw)
		if err != nil || uid == 0 || uid2Openid[uid] != "" {
			rows.Close()
			return Dataset{}, fmt.Errorf("回读用户元数据或身份异常")
		}
		user.CreateAt, user.UpdateAt = created.UnixMilli(), updated.UnixMilli()
		uid2Openid[uid] = user.OpenId
		result.Users = append(result.Users, user)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return Dataset{}, fmt.Errorf("回读用户不完整")
	}
	rows.Close()
	rows, err = tx.QueryContext(ctx, "SELECT uid,play_date,amount,create_at,update_at FROM `user_win_loss` ORDER BY uid,play_date")
	if err != nil {
		return Dataset{}, fmt.Errorf("回读账目失败")
	}
	defer rows.Close()
	for rows.Next() {
		var uid uint64
		var record ImportRecord
		var date, created, updated time.Time
		if err := rows.Scan(&uid, &date, &record.Amount, &created, &updated); err != nil || uid2Openid[uid] == "" {
			return Dataset{}, fmt.Errorf("回读账目格式或用户归属异常")
		}
		record.OpenId, record.PlayDate = uid2Openid[uid], date.Format("2006-01-02")
		record.CreateAt, record.UpdateAt = created.UnixMilli(), updated.UnixMilli()
		result.Records = append(result.Records, record)
	}
	if err := rows.Err(); err != nil {
		return Dataset{}, fmt.Errorf("回读账目不完整")
	}
	sortDataset(&result)
	if err := validateDataset(result, time.Now()); err != nil {
		return Dataset{}, err
	}
	return result, nil
}

package dao

import (
	"context"
	"fmt"
	"time"

	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils/ctx_param"
)

type UserWinLossSnapshotDao struct{}

type UserWinLossSnapshot struct {
	WinLossHash string
	Records     []model.UserWinLoss
}

func NewUserWinLossSnapshotDao() *UserWinLossSnapshotDao {
	return &UserWinLossSnapshotDao{}
}

// QueryByUid专用于完整账本快照；单条一致性读使元信息和明细来自同一语句视图。
// 此处按工程约定例外跨表，不改变实例或连接的默认隔离级别，读取不增加锁或重试。
func (snapshotDao *UserWinLossSnapshotDao) QueryByUid(ctx context.Context, uid uint64) (*UserWinLossSnapshot, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := database.Raw("SELECT u.win_loss_hash, r.id, r.play_date, r.amount, r.update_at "+
		"FROM `user` AS u LEFT JOIN user_win_loss AS r ON r.uid = u.id "+
		"WHERE u.id = ? ORDER BY r.play_date ASC", uid).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var snapshot *UserWinLossSnapshot
	for rows.Next() {
		var hash string
		var id *uint64
		var day, updateAt *time.Time
		var amount *int32
		if err := rows.Scan(&hash, &id, &day, &amount, &updateAt); err != nil {
			return nil, err
		}
		if snapshot == nil {
			snapshot = &UserWinLossSnapshot{WinLossHash: hash, Records: make([]model.UserWinLoss, 0)}
		}
		// LEFT JOIN的空账本仍有用户行；实际0元记录由非空id区分。
		if id == nil {
			continue
		}
		if day == nil || amount == nil || updateAt == nil {
			return nil, fmt.Errorf("账本快照明细存在空字段")
		}
		snapshot.Records = append(snapshot.Records, model.UserWinLoss{
			Id:       *id,
			Uid:      uid,
			PlayDate: *day,
			Amount:   *amount,
			UpdateAt: *updateAt,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return snapshot, nil
}

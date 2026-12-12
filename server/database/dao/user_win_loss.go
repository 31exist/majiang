package dao

import (
	"context"
	"time"

	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils/ctx_param"
)

type UserWinLossDao struct{}

type UpsertUserWinLossDto struct {
	Uid      uint64
	PlayDate time.Time
	Amount   int32
}

func NewUserWinLossDao() *UserWinLossDao {
	return &UserWinLossDao{}
}

// UpsertByUidAndDate由同用户行锁保证顺序，唯一键限定每日一笔。
func (userWinLossDao *UserWinLossDao) UpsertByUidAndDate(ctx context.Context, dto UpsertUserWinLossDto) error {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return err
	}
	return database.Exec(`INSERT INTO user_win_loss (uid, play_date, amount)
  VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = ?`, dto.Uid, dto.PlayDate, dto.Amount, dto.Amount).Error
}

func (userWinLossDao *UserWinLossDao) QueryByUid(ctx context.Context, uid uint64) ([]model.UserWinLoss, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]model.UserWinLoss, 0)
	err = database.Where("uid = ?", uid).Order("play_date ASC").Find(&rows).Error
	return rows, err
}

func (userWinLossDao *UserWinLossDao) QueryByDateRange(ctx context.Context, uid uint64, startDate, endDate string) ([]model.UserWinLoss, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]model.UserWinLoss, 0)
	err = database.Where("uid = ? AND play_date >= ? AND play_date <= ?", uid, startDate, endDate).Order("play_date ASC").Find(&rows).Error
	return rows, err
}

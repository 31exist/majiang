package dao

import (
	"context"
	"errors"

	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type UserDao struct{}

func NewUserDao() *UserDao {
	return &UserDao{}
}

func (userDao *UserDao) QueryOne(ctx context.Context, filter map[string]any) (*model.User, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	var row model.User
	err = database.Where(filter).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (userDao *UserDao) Create(ctx context.Context, row *model.User) error {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return err
	}
	return database.Create(row).Error
}

// QueryOneForUpdate在保存事务中锁定用户行，串行同用户的账目与摘要写入。
func (userDao *UserDao) QueryOneForUpdate(ctx context.Context, uid uint64) (*model.User, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	var row model.User
	err = database.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", uid).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (userDao *UserDao) UpdateById(ctx context.Context, id uint64, changes map[string]any) (int64, error) {
	database, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return 0, err
	}
	result := database.Model(&model.User{}).Where("id = ?", id).Updates(changes)
	return result.RowsAffected, result.Error
}

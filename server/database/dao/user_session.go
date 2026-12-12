package dao

import (
	"context"
	"errors"
	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"gorm.io/gorm"
)

type UserSessionDao struct{}

func NewUserSessionDao() *UserSessionDao {
	return &UserSessionDao{}
}
func (userSessionDao *UserSessionDao) QueryOne(ctx context.Context, filter map[string]any) (*model.UserSession, error) {
	db, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return nil, err
	}
	var row model.UserSession
	err = db.Where(filter).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}
func (userSessionDao *UserSessionDao) Create(ctx context.Context, row *model.UserSession) error {
	db, err := ctx_param.GetDatabase(ctx)
	if err != nil {
		return err
	}
	return db.Create(row).Error
}

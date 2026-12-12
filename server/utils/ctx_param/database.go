// Package ctx_param 在标准上下文中传递数据库及事务句柄，不使用全局数据库。
package ctx_param

import (
	"context"
	"database/sql"
	"errors"

	"gorm.io/gorm"
)

var ErrMissingDatabase = errors.New("上下文未注入数据库句柄")

var ErrNestedTransaction = errors.New("不支持嵌套业务事务")

// 只用于执行入口或事务派生；不修改父上下文，不创建连接池。
func WithDatabase(ctx context.Context, database *gorm.DB) context.Context {
	return context.WithValue(ctx, databaseKey, database)
}

// 获取当前执行范围的句柄，并绑定当前取消和超时信息。
func GetDatabase(ctx context.Context) (*gorm.DB, error) {
	if ctx == nil {
		return nil, ErrMissingDatabase
	}
	database, ok := ctx.Value(databaseKey).(*gorm.DB)
	if !ok || database == nil {
		return nil, ErrMissingDatabase
	}
	return database.WithContext(ctx), nil
}

// 统一管理事务生命周期；业务回调只调用具名业务方法。
// 已有外层事务时明确拒绝，避免无意改变提交边界。
func Transaction(ctx context.Context, business func(context.Context) error, options ...*sql.TxOptions) error {
	database, err := GetDatabase(ctx)
	if err != nil {
		return err
	}
	if active, _ := ctx.Value(transactionKey).(bool); active {
		return ErrNestedTransaction
	}
	return database.Transaction(func(tx *gorm.DB) error {
		return runTransaction(ctx, tx, business)
	}, options...)
}

func runTransaction(ctx context.Context, tx *gorm.DB, business func(context.Context) error) error {
	txCtx := context.WithValue(WithDatabase(ctx, tx), transactionKey, true)
	return business(txCtx)
}

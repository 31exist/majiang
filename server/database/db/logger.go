package db

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm/logger"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/utils"
)

type sqlLogger struct {
	level logger.LogLevel
}

func newLogger() logger.Interface {
	return &sqlLogger{level: logger.Warn}
}

func (l *sqlLogger) LogMode(level logger.LogLevel) logger.Interface {
	return &sqlLogger{level: level}
}

func (l *sqlLogger) Info(ctx context.Context, msg string, args ...interface{}) {
	if l.level >= logger.Info {
		utils.CtxInfo(ctx, msg, args...)
	}
}

func (l *sqlLogger) Warn(ctx context.Context, msg string, args ...interface{}) {
	if l.level >= logger.Warn {
		utils.CtxWarn(ctx, msg, args...)
	}
}

func (l *sqlLogger) Error(ctx context.Context, msg string, args ...interface{}) {
	if l.level >= logger.Error {
		utils.CtxError(ctx, msg, args...)
	}
}

func (l *sqlLogger) Trace(ctx context.Context, begin time.Time, query func() (string, int64), err error) {
	if l.level <= logger.Silent {
		return
	}
	elapsed := time.Since(begin)
	slow := elapsed > consts.DatabaseSlowQueryThreshold
	if err != nil && !errors.Is(err, logger.ErrRecordNotFound) && l.level >= logger.Error {
		// 所有执行失败均记录完整SQL，不能受慢查询阈值影响。
		sql, rows := query()
		utils.CtxError(ctx, "database query failed", "elapsed_ms", elapsed.Milliseconds(), "sql", sql, "rows", rows)
	} else if slow && l.level >= logger.Warn {
		sql, rows := query()
		utils.CtxWarn(ctx, "slow database query", "elapsed_ms", elapsed.Milliseconds(), "sql", sql, "rows", rows)
	} else if l.level >= logger.Info {
		_, rows := query()
		utils.CtxInfo(ctx, "database query", "elapsed_ms", elapsed.Milliseconds(), "rows", rows)
	}
}

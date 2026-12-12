package utils

import (
	"context"
	"log/slog"
	"os"

	"github.com/31exist/majiang/server/utils/ctx_param"
)

// 初始化标准输出JSON日志，并设置进程默认日志器。
func InitLogger() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
}

func CtxInfo(ctx context.Context, message string, args ...any) {
	ctxLog(ctx, slog.LevelInfo, message, args...)
}

func CtxWarn(ctx context.Context, message string, args ...any) {
	ctxLog(ctx, slog.LevelWarn, message, args...)
}

func CtxError(ctx context.Context, message string, args ...any) {
	ctxLog(ctx, slog.LevelError, message, args...)
}

// 请求标识与鉴权身份随ctx传递，后台日志不附加空字段。
func ctxLog(ctx context.Context, level slog.Level, message string, args ...any) {
	if ctx == nil {
		ctx = context.Background()
	}
	logger := slog.Default()
	if !logger.Enabled(ctx, level) {
		return
	}
	fields := make([]any, 0, len(args)+4)
	logid := ctx_param.GetLogid(ctx)
	uid, _ := ctx_param.GetUid(ctx)
	if logid != "" {
		fields = append(fields, "logid", logid)
	}
	if uid != 0 {
		fields = append(fields, "uid", uid)
	}
	// 上下文中的系统字段统一输出一次，其余业务字段保留。
	for i := 0; i < len(args); i++ {
		if key, ok := args[i].(string); ok && i+1 < len(args) {
			if key == "logid" && logid != "" || key == "uid" && uid != 0 {
				i++
				continue
			}
			fields = append(fields, args[i], args[i+1])
			i++
			continue
		}
		fields = append(fields, args[i])
	}
	logger.Log(ctx, level, message, fields...)
}

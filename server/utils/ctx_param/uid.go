package ctx_param

import (
	"context"

	"github.com/31exist/majiang/server/consts"
)

// 仅由可信身份验证入口写入，不接收客户端自报uid。
func WithUid(ctx context.Context, uid uint64) context.Context {
	return context.WithValue(ctx, uidKey, uid)
}

func GetUid(ctx context.Context) (uint64, error) {
	uid, ok := ctx.Value(uidKey).(uint64)
	if !ok || uid == 0 {
		return 0, consts.ErrUnauthorized
	}
	return uid, nil
}

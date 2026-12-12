package ctx_param

import "context"

func WithLogid(ctx context.Context, logid string) context.Context {
	return context.WithValue(ctx, logidKey, logid)
}

func GetLogid(ctx context.Context) string {
	logid, _ := ctx.Value(logidKey).(string)
	return logid
}

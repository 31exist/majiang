package middleware

import (
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
	"github.com/gin-gonic/gin"
	"time"
)

// 请求摘要不采集Authorization、登录code或账目正文，避免凭据进入日志。
func RequestLogMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		begin := time.Now()
		c.Next()
		fields := []any{"method", c.Request.Method, "path", c.Request.URL.Path, "status", c.Writer.Status(), "elapsed_ms", time.Since(begin).Milliseconds()}
		if code, ok := gin_http_adpt.ResponseCode(c); ok {
			fields = append(fields, "code", code)
		}
		utils.CtxInfo(c.Request.Context(), "HTTP请求", fields...)
	}
}

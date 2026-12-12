package middleware

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/31exist/majiang/server/utils/ctx_param"
)

// 在认证、日活和业务处理之前注入同一请求的数据库。
func InjectDatabaseMiddleware(database *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request = c.Request.WithContext(ctx_param.WithDatabase(c.Request.Context(), database))
		c.Next()
	}
}

package middleware

import (
	"github.com/gin-gonic/gin"

	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/ctx_param"
)

func LogidMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		id, err := utils.NewUuid()
		if err != nil {
			panic(err)
		}
		c.Request = c.Request.WithContext(ctx_param.WithLogid(c.Request.Context(), id))
		c.Header("logid", id)
		c.Next()
	}
}

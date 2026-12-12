package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

func RecoveryMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if recover() != nil {
				// 异常内容可能包含输入或凭据，因此不直接记录异常值。
				utils.CtxError(c.Request.Context(), "http panic recovered")
				gin_http_adpt.Error(c, http.StatusInternalServerError, consts.ResponseCodeMsg_InternalError)
			}
		}()
		c.Next()
	}
}

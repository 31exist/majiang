package middleware

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/cache"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
	"github.com/gin-gonic/gin"
)

const userSessionCacheTtl = time.Hour

// 公开入口必须同时匹配方法和注册路径，额外查询参数不能改变鉴权。
var methodPath2Public = map[string]struct{}{
	http.MethodPost + " /api/auth/wechat_login": {},
}

func UserSessionMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.FullPath()
		if path == "" {
			c.Next()
			return
		}
		if _, public := methodPath2Public[c.Request.Method+" "+path]; public {
			c.Next()
			return
		}
		header := c.GetHeader("Authorization")
		if !strings.HasPrefix(header, "Bearer ") || len(header) != 50 {
			gin_http_adpt.Error(c, 401, consts.ResponseCodeMsg_Unauthorized)
			return
		}
		token := strings.TrimPrefix(header, "Bearer ")
		hash := sha256.Sum256([]byte(token))
		tokenHash := hex.EncodeToString(hash[:])
		key := fmt.Sprintf(consts.UserSessionCacheKeyFormat, tokenHash)
		identity, cached := cache.Get[service.CurrentIdentity](key)
		var err error
		if !cached {
			identity, err = service.GetCurrentIdentity(c.Request.Context(), token)
		}
		// 慢查询返回后及每次命中仍核对真实到期时间，不延长7天会话。
		if err == nil && (identity.Uid == 0 || !identity.ExpireAt.After(utils.BeijingNow())) {
			cache.Delete(key)
			err = consts.ErrUnauthorized
		}
		if err != nil {
			if errors.Is(err, consts.ErrUnauthorized) {
				gin_http_adpt.Error(c, 401, consts.ResponseCodeMsg_Unauthorized)
				return
			}
			utils.CtxError(c.Request.Context(), "会话验证失败", "error", err)
			gin_http_adpt.Error(c, 500, consts.ResponseCodeMsg_AuthUnavailable)
			return
		}
		if !cached {
			cache.Set(key, identity, min(userSessionCacheTtl, time.Until(identity.ExpireAt)))
		}
		c.Request = c.Request.WithContext(ctx_param.WithUid(c.Request.Context(), identity.Uid))
		c.Next()
	}
}

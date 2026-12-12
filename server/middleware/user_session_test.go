package middleware

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/cache"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/gin-gonic/gin"
)

func TestSessionCacheRetainsVerifiedUid(t *testing.T) {
	engine, token, key := sessionEngine(t)
	cache.Set(key, service.CurrentIdentity{Uid: 42, ExpireAt: time.Now().Add(time.Hour)}, time.Hour)
	response := sessionRequest(engine, token)
	if response.Code != http.StatusOK || response.Body.String() != "42" {
		t.Fatal("已验证身份应从缓存读取，不因伪造查询参数改变", response.Code, response.Body.String())
	}
	// 身份缓存只包含Uid及真实到期；不接触账目摘要。
}

func TestSessionCacheCannotPassRealExpiry(t *testing.T) {
	engine, token, key := sessionEngine(t)
	cache.Set(key, service.CurrentIdentity{Uid: 42, ExpireAt: time.Now().Add(-time.Millisecond)}, time.Hour)
	response := sessionRequest(engine, token)
	if response.Code != http.StatusUnauthorized {
		t.Fatal("缓存存在不能越过真实会话到期时间", response.Code)
	}
	if _, found := cache.Get[service.CurrentIdentity](key); found {
		t.Fatal("已过期会话缓存应删除")
	}
}

func TestSessionFailureIsNotCached(t *testing.T) {
	engine, token, key := sessionEngine(t)
	response := sessionRequest(engine, token)
	if response.Code != http.StatusInternalServerError {
		t.Fatal("数据库依赖缺失不能伪装成会话401", response.Code)
	}
	if _, found := cache.Get[service.CurrentIdentity](key); found {
		t.Fatal("验证失败不能缓存成功身份")
	}
}

func sessionEngine(t *testing.T) (*gin.Engine, string, string) {
	t.Helper()
	if err := cache.InitCache(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cache.Close)
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(UserSessionMiddleware())
	engine.GET("/owned", func(c *gin.Context) {
		uid, err := ctx_param.GetUid(c.Request.Context())
		if err != nil {
			t.Fatal(err)
		}
		c.String(http.StatusOK, "%d", uid)
	})
	token := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	hash := sha256.Sum256([]byte(token))
	key := fmt.Sprintf(consts.UserSessionCacheKeyFormat, hex.EncodeToString(hash[:]))
	return engine, token, key
}

func sessionRequest(engine http.Handler, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodGet, "/owned?uid=999&open_id=spoof", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	return response
}

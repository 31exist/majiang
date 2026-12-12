package router

import (
	"fmt"
	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/middleware"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func NewRouter(database *gorm.DB) (*gin.Engine, error) {
	if database == nil {
		return nil, fmt.Errorf("路由未配置数据库")
	}
	gin.SetMode(gin.ReleaseMode)
	engine := gin.New()
	if err := engine.SetTrustedProxies(nil); err != nil {
		return nil, err
	}
	engine.RedirectTrailingSlash = false
	engine.Use(middleware.LogidMiddleware(), middleware.RequestLogMiddleware(), middleware.RecoveryMiddleware(), middleware.InjectDatabaseMiddleware(database), middleware.UserSessionMiddleware())
	engine.NoRoute(func(c *gin.Context) { gin_http_adpt.Error(c, 404, consts.ResponseCodeMsg_NotFound) })
	registerApi(engine.Group("/api"))
	return engine, nil
}

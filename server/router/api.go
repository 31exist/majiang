package router

import (
	"github.com/31exist/majiang/server/handler/auth"
	"github.com/31exist/majiang/server/handler/user_win_loss"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
	"github.com/gin-gonic/gin"
)

func registerApi(api *gin.RouterGroup) {
	authService := service.NewUserAuthService()
	api.POST("/auth/wechat_login", gin_http_adpt.ResponsePostWith(auth.WechatLogin, authService, nil))
	api.GET("/user_win_loss/get_user_win_loss_hash", gin_http_adpt.ResponseGet(user_win_loss.GetUserWinLossHash))
	api.GET("/user_win_loss/get_user_win_loss_list", gin_http_adpt.ResponseGet(user_win_loss.GetUserWinLossList))
	api.POST("/user_win_loss/save_user_win_loss", gin_http_adpt.ResponsePost(user_win_loss.SaveUserWinLoss))
}

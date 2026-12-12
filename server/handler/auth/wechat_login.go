package auth

import (
	"context"
	"errors"
	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

type WechatLoginHttpReq struct {
	Code string `json:"code"`
}
type WechatLoginHttpResp struct {
	Token    string `json:"token"`
	ExpireAt string `json:"expire_at"`
	Uid      string `json:"uid"`
}

func WechatLogin(ctx context.Context, req WechatLoginHttpReq, authService *service.UserAuthService) (WechatLoginHttpResp, error) {
	response, err := authService.WechatLogin(ctx, service.WechatLoginReq{Code: req.Code})
	if err == nil {
		return WechatLoginHttpResp{Token: response.Token, ExpireAt: response.ExpireAt, Uid: response.Uid}, nil
	}
	if errors.Is(err, consts.ErrWechatCode) {
		return WechatLoginHttpResp{}, gin_http_adpt.NewHttpError(200, consts.ResponseCodeMsg_WechatCode)
	}
	utils.CtxError(ctx, "微信登录失败", "error_type", fmtErrorType(err))
	return WechatLoginHttpResp{}, gin_http_adpt.NewHttpError(500, consts.ResponseCodeMsg_AuthUnavailable)
}

// 返回分类而非可能包含凭据的下游错误正文。
func fmtErrorType(err error) string {
	if errors.Is(err, consts.ErrWechatUnavailable) {
		return "wechat_unavailable"
	}
	return "internal"
}

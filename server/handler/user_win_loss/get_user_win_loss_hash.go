package user_win_loss

import (
	"context"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

type GetUserWinLossHashHttpReq struct{}

type GetUserWinLossHashHttpResp struct {
	service.UserWinLossHash
}

func GetUserWinLossHash(ctx context.Context, req GetUserWinLossHashHttpReq) (GetUserWinLossHashHttpResp, error) {
	uid, err := ctx_param.GetUid(ctx)
	if err != nil {
		return GetUserWinLossHashHttpResp{}, gin_http_adpt.NewHttpError(401, consts.ResponseCodeMsg_Unauthorized)
	}
	response, err := service.NewUserWinLossService().GetUserWinLossHash(ctx, service.GetUserWinLossHashReq{Uid: uid})
	return GetUserWinLossHashHttpResp{UserWinLossHash: response.UserWinLossHash}, adaptUserWinLossError(ctx, err)
}

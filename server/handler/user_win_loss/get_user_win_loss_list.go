package user_win_loss

import (
	"context"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

type GetUserWinLossListHttpReq struct {
	StartDate *string `form:"start_date" json:"start_date,omitempty"`
	EndDate   *string `form:"end_date" json:"end_date,omitempty"`
}

type GetUserWinLossListHttpResp struct {
	Items       []service.UserWinLossItem `json:"items"`
	WinLoseHash *string                   `json:"win_lose_hash,omitempty"`
}

func GetUserWinLossList(ctx context.Context, req GetUserWinLossListHttpReq) (GetUserWinLossListHttpResp, error) {
	uid, err := ctx_param.GetUid(ctx)
	if err != nil {
		return GetUserWinLossListHttpResp{}, gin_http_adpt.NewHttpError(401, consts.ResponseCodeMsg_Unauthorized)
	}
	listReq := service.GetUserWinLossListReq{Uid: uid, StartDate: req.StartDate, EndDate: req.EndDate}
	response, err := service.NewUserWinLossService().GetUserWinLossList(ctx, listReq)
	return GetUserWinLossListHttpResp{Items: response.Items, WinLoseHash: response.WinLoseHash}, adaptUserWinLossError(ctx, err)
}

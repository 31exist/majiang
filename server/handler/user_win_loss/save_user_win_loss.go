package user_win_loss

import (
	"context"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

type SaveUserWinLossHttpReq struct {
	PlayDate string `json:"play_date"`
	Amount   *int64 `json:"amount,omitempty"`
}

type SaveUserWinLossHttpResp struct{}

func SaveUserWinLoss(ctx context.Context, req SaveUserWinLossHttpReq) (SaveUserWinLossHttpResp, error) {
	if req.Amount == nil {
		return SaveUserWinLossHttpResp{}, gin_http_adpt.NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
	}
	uid, err := ctx_param.GetUid(ctx)
	if err != nil {
		return SaveUserWinLossHttpResp{}, gin_http_adpt.NewHttpError(401, consts.ResponseCodeMsg_Unauthorized)
	}
	saveReq := service.SaveUserWinLossReq{Uid: uid, PlayDate: req.PlayDate, Amount: *req.Amount}
	_, err = service.NewUserWinLossService().SaveUserWinLoss(ctx, saveReq)
	return SaveUserWinLossHttpResp{}, adaptUserWinLossError(ctx, err)
}

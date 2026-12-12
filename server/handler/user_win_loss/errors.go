package user_win_loss

import (
	"context"
	"errors"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/gin_http_adpt"
)

func adaptUserWinLossError(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, consts.ErrInvalidRecord) {
		return gin_http_adpt.NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
	}
	if errors.Is(err, consts.ErrUnauthorized) {
		return gin_http_adpt.NewHttpError(401, consts.ResponseCodeMsg_Unauthorized)
	}
	utils.CtxError(ctx, "账目操作失败", "error", err)
	return gin_http_adpt.NewHttpError(500, consts.ResponseCodeMsg_InternalError)
}

package consts

import (
	"errors"
	"time"
)

var (
	ErrUnauthorized      = errors.New("登录已失效，请重新登录")
	ErrWechatCode        = errors.New("微信登录凭证已失效，请重试")
	ErrWechatUnavailable = errors.New("微信登录暂不可用，请稍后重试")
	ErrInvalidRecord     = errors.New("记账日期或金额不合法")
	ErrInvalidSnapshot   = errors.New("账目摘要异常，请核对数据库")
)

type ResponseCodeMsg struct {
	Code    int
	Message string
}

var (
	ResponseCodeMsg_Success          = ResponseCodeMsg{0, ""}
	ResponseCodeMsg_ParameterInvalid = ResponseCodeMsg{10001, "请求参数不合法"}
	ResponseCodeMsg_Unauthorized     = ResponseCodeMsg{10002, "登录已失效，请重新登录"}
	ResponseCodeMsg_WechatCode       = ResponseCodeMsg{10004, "微信登录凭证已失效，请重试"}
	ResponseCodeMsg_NotFound         = ResponseCodeMsg{10005, "接口不存在"}
	ResponseCodeMsg_InternalError    = ResponseCodeMsg{50001, "服务暂不可用，请稍后重试"}
	ResponseCodeMsg_AuthUnavailable  = ResponseCodeMsg{50002, "登录服务暂不可用"}
)

const MinRecordDate = "2026-01-01"

const DatabaseSlowQueryThreshold = 200 * time.Millisecond

package gin_http_adpt

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/31exist/majiang/server/consts"
)

const responseCodeKey = "response_code"

type Envelope struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

// 只包含可公开的响应信息，不将内部错误细节发送给客户端。
type HttpError struct {
	Status  int
	Code    int
	Message string
}

// 覆盖文案只作用于本次响应，不修改全局错误定义。
func NewHttpError(status int, definition consts.ResponseCodeMsg, message ...string) *HttpError {
	text := definition.Message
	if len(message) > 0 {
		text = message[0]
	}
	return &HttpError{Status: status, Code: definition.Code, Message: text}
}

// 将具名响应与错误统一适配为Gin处理器。
func Response[T any](handler func(*gin.Context) (T, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		data, err := handler(c)
		if err != nil {
			var responseError *HttpError
			if errors.As(err, &responseError) && responseError != nil {
				Error(c, responseError.Status, consts.ResponseCodeMsg{Code: responseError.Code, Message: responseError.Message})
				return
			}
			Error(c, http.StatusInternalServerError, consts.ResponseCodeMsg_InternalError)
			return
		}
		Success(c, data)
	}
}

func (e *HttpError) Error() string {
	return e.Message
}

func Success(c *gin.Context, data any) {
	c.Set(responseCodeKey, consts.ResponseCodeMsg_Success.Code)
	c.JSON(http.StatusOK, Envelope{Code: consts.ResponseCodeMsg_Success.Code, Message: consts.ResponseCodeMsg_Success.Message, Data: data})
}

func Error(c *gin.Context, status int, definition consts.ResponseCodeMsg, message ...string) {
	err := NewHttpError(status, definition, message...)
	c.Set(responseCodeKey, err.Code)
	c.AbortWithStatusJSON(status, Envelope{Code: err.Code, Message: err.Message, Data: nil})
}

// 供请求摘要读取实际业务码；非统一响应不虚构成功码。
func ResponseCode(c *gin.Context) (int, bool) {
	value, exists := c.Get(responseCodeKey)
	code, ok := value.(int)
	return code, exists && ok
}

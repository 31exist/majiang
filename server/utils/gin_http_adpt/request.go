package gin_http_adpt

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/url"
	"reflect"
	"strconv"

	"github.com/gin-gonic/gin"

	"github.com/31exist/majiang/server/consts"
)

// 查询字段按form标签映射到具名Req；每个请求独立创建，不写入ctx。
func ResponseGet[Q, T any](handler func(context.Context, Q) (T, error)) gin.HandlerFunc {
	return Response(func(c *gin.Context) (T, error) {
		var request Q
		var zero T
		if c.Request.ContentLength != 0 || len(c.Request.URL.RawQuery) > 8192 {
			return zero, NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
		}
		formName2Values, err := url.ParseQuery(c.Request.URL.RawQuery)
		if err != nil || bindQuery(formName2Values, &request) != nil {
			return zero, NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
		}
		c.Header("Cache-Control", "no-store")
		return handler(c.Request.Context(), request)
	})
}

// 仅处理当前查询契约使用的字符串、整数及重复字符串参数，不推断嵌套结构。
func bindQuery(formName2Values url.Values, out any) error {
	value := reflect.ValueOf(out).Elem()
	if value.Kind() != reflect.Struct {
		return fmt.Errorf("查询DTO必须为结构体")
	}
	formName2FieldIndex := map[string]int{}
	for i := 0; i < value.NumField(); i++ {
		field := value.Type().Field(i)
		name := field.Tag.Get("form")
		if name == "" || name == "-" {
			continue
		}
		formName2FieldIndex[name] = i
	}
	for name, rows := range formName2Values {
		index, ok := formName2FieldIndex[name]
		if !ok {
			continue
		}
		field := value.Field(index)
		if err := setQueryValue(field, rows); err != nil {
			return err
		}
	}
	return nil
}

func setQueryValue(field reflect.Value, rows []string) error {
	if field.Kind() == reflect.Slice && field.Type().Elem().Kind() == reflect.String {
		result := reflect.MakeSlice(field.Type(), len(rows), len(rows))
		for i, row := range rows {
			result.Index(i).SetString(row)
		}
		field.Set(result)
		return nil
	}
	if len(rows) != 1 {
		return fmt.Errorf("重复查询参数")
	}
	if field.Kind() == reflect.Pointer {
		field.Set(reflect.New(field.Type().Elem()))
		return setQueryValue(field.Elem(), rows)
	}
	raw := rows[0]
	switch field.Kind() {
	case reflect.String:
		field.SetString(raw)
	case reflect.Int:
		n, err := strconv.ParseInt(raw, 10, field.Type().Bits())
		if err != nil || strconv.FormatInt(n, 10) != raw {
			return fmt.Errorf("整数参数无效")
		}
		field.SetInt(n)
	case reflect.Uint32, reflect.Uint64:
		n, err := strconv.ParseUint(raw, 10, field.Type().Bits())
		if err != nil || strconv.FormatUint(n, 10) != raw {
			return fmt.Errorf("ID参数无效")
		}
		field.SetUint(n)
	default:
		return fmt.Errorf("查询DTO字段类型不支持")
	}
	return nil
}

// 普通业务JSON请求统一限制为64 KiB。
const MaxRequestBodyBytes int64 = 64 << 10

// 在请求适配入口解析DTO，通过参数交给Handler，不写入ctx。
func ResponsePost[Q, T any](handler func(context.Context, Q) (T, error)) gin.HandlerFunc {
	return responsePost(handler, nil)
}

func responsePost[Q, T any](handler func(context.Context, Q) (T, error), after func(*gin.Context, T) error) gin.HandlerFunc {
	return Response(func(c *gin.Context) (T, error) {
		var request Q
		var zero T
		if c.ContentType() != "application/json" {
			return zero, NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
		}
		raw, err := io.ReadAll(io.LimitReader(c.Request.Body, MaxRequestBodyBytes+1))
		if err != nil || int64(len(raw)) > MaxRequestBodyBytes {
			return zero, NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
		}
		raw = bytes.TrimSpace(raw)
		if len(raw) == 0 || raw[0] != '{' || DecodeRequestJson(raw, &request) != nil {
			return zero, NewHttpError(200, consts.ResponseCodeMsg_ParameterInvalid)
		}
		c.Header("Cache-Control", "no-store")
		out, err := handler(c.Request.Context(), request)
		if err == nil && after != nil {
			err = after(c, out)
		}
		return out, err
	})
}

func ResponsePostWith[D, Q, T any](handler func(context.Context, Q, D) (T, error), dependency D, after func(*gin.Context, T) error) gin.HandlerFunc {
	return responsePost(func(ctx context.Context, request Q) (T, error) { return handler(ctx, request, dependency) }, after)
}

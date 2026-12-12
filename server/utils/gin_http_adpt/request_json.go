package gin_http_adpt

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"reflect"
	"strings"

	jsoniter "github.com/json-iterator/go"
)

// 普通请求只映射DTO中已声明的字段；未知字段忽略，已知字段重复仍拒绝。
func DecodeRequestJson(raw []byte, out any) error {
	filtered, err := requestJsonFields(raw, reflect.TypeOf(out))
	if err != nil {
		return err
	}
	return jsoniter.Unmarshal(filtered, out)
}

func requestJsonFields(raw []byte, typ reflect.Type) ([]byte, error) {
	for typ.Kind() == reflect.Pointer {
		typ = typ.Elem()
	}
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return raw, nil
	}
	if typ.Kind() == reflect.Slice && typ.Elem().Kind() != reflect.Uint8 {
		var rows []json.RawMessage
		if err := jsoniter.Unmarshal(raw, &rows); err != nil {
			return nil, err
		}
		for i, row := range rows {
			if row == nil {
				row = []byte("null")
			}
			next, err := requestJsonFields(row, typ.Elem())
			if err != nil {
				return nil, err
			}
			rows[i] = next
		}
		return jsoniter.Marshal(rows)
	}
	if typ.Kind() != reflect.Struct {
		return raw, nil
	}
	jsonName2FieldType := map[string]reflect.Type{}
	for field := range typ.Fields() {
		if !field.IsExported() {
			continue
		}
		name, _, _ := strings.Cut(field.Tag.Get("json"), ",")
		if name == "-" {
			continue
		}
		if name == "" {
			name = field.Name
		}
		jsonName2FieldType[name] = field.Type
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	token, err := d.Token()
	if err != nil || token != json.Delim('{') {
		return nil, fmt.Errorf("JSON对象格式错误")
	}
	result := map[string]json.RawMessage{}
	for d.More() {
		token, err = d.Token()
		if err != nil {
			return nil, err
		}
		name := token.(string)
		var fieldRaw json.RawMessage
		if err = d.Decode(&fieldRaw); err != nil {
			return nil, err
		}
		fieldType, known := jsonName2FieldType[name]
		if !known {
			continue
		}
		if _, exists := result[name]; exists {
			return nil, fmt.Errorf("JSON字段重复")
		}
		next, err := requestJsonFields(fieldRaw, fieldType)
		if err != nil {
			return nil, err
		}
		result[name] = next
	}
	if _, err = d.Token(); err != nil {
		return nil, err
	}
	if _, err = d.Token(); err != io.EOF {
		return nil, fmt.Errorf("JSON尾随内容")
	}
	return jsoniter.Marshal(result)
}

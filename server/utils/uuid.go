package utils

import (
	"crypto/rand"
	"encoding/hex"
)

// 使用安全随机源生成32位小写、无连字符的UUID v4。
func NewUuid() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	return hex.EncodeToString(value[:]), nil
}

// 校验32位小写、无连字符的UUID v4。
func ValidUuid(value string) bool {
	if len(value) != 32 {
		return false
	}
	for _, c := range value {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return value[12] == '4' && (value[16] == '8' || value[16] == '9' || value[16] == 'a' || value[16] == 'b')
}

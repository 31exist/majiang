package utils

import (
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/joho/godotenv"
)

// 只提供被选中环境的值，不将另一个环境回退混入。
type EnvironmentProfile struct {
	Name         string
	envKey2Value map[string]string
}

func LoadEnvironmentProfile(path string) (EnvironmentProfile, error) {
	envKey2Value, err := godotenv.Read(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return EnvironmentProfile{}, fmt.Errorf("读取.env失败，请检查格式")
	}
	name := envKey2Value["APP_ENV"]
	if v, ok := os.LookupEnv("APP_ENV"); ok {
		name = v
	}
	if name != "dev" && name != "prod" {
		return EnvironmentProfile{}, fmt.Errorf("APP_ENV只允许dev或prod")
	}
	return EnvironmentProfile{Name: name, envKey2Value: envKey2Value}, nil
}

func (p EnvironmentProfile) Value(key string) string {
	key = strings.ToUpper(p.Name) + "_" + key
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return p.envKey2Value[key]
}

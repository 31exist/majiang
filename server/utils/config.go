package utils

import (
	"fmt"
	"net"
	"strconv"
	"strings"
)

type Config struct {
	Environment   string
	ListenAddress string
	Database      DatabaseConfig
	Auth          AuthConfig
}
type DatabaseConfig struct {
	Host     string
	Port     int
	Name     string
	User     string
	Password string
	Tls      string
	MaxOpen  int
	MaxIdle  int
}
type AuthConfig struct {
	AppId     string
	AppSecret string
}

var cfg Config

func InitConfig() error {
	loaded, err := LoadConfigFrom(".env")
	if err != nil {
		return err
	}
	cfg = loaded
	return nil
}
func GetConfig() Config {
	return cfg
}

// 配置值不进入错误消息，同名进程变量仅覆盖所选环境。
func LoadConfigFrom(path string) (Config, error) {
	profile, err := LoadEnvironmentProfile(path)
	if err != nil {
		return Config{}, err
	}
	read := profile.Value
	prefix := strings.ToUpper(profile.Name) + "_"
	for _, key := range []string{"HTTP_ADDRESS", "DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD", "WECHAT_APP_ID", "WECHAT_APP_SECRET"} {
		if read(key) == "" {
			return Config{}, fmt.Errorf("%s%s不能为空", prefix, key)
		}
	}
	_, port, err := net.SplitHostPort(read("HTTP_ADDRESS"))
	if err != nil {
		return Config{}, fmt.Errorf("%sHTTP_ADDRESS需要host:port格式", prefix)
	}
	if _, err = parseConfigInt(prefix+"HTTP_ADDRESS端口", port, 1, 65535); err != nil {
		return Config{}, err
	}
	dbPort, err := parseConfigInt(prefix+"DB_PORT", read("DB_PORT"), 1, 65535)
	if err != nil {
		return Config{}, err
	}
	maxOpen, err := parseConfigInt(prefix+"DB_MAX_OPEN_CONNS", read("DB_MAX_OPEN_CONNS"), 1, 100)
	if err != nil {
		return Config{}, err
	}
	maxIdle, err := parseConfigInt(prefix+"DB_MAX_IDLE_CONNS", read("DB_MAX_IDLE_CONNS"), 0, maxOpen)
	if err != nil {
		return Config{}, err
	}
	tls := read("DB_TLS")
	if tls != "true" && tls != "false" {
		return Config{}, fmt.Errorf("%sDB_TLS只允许true或false", prefix)
	}
	appId := read("WECHAT_APP_ID")
	if !strings.HasPrefix(appId, "wx") || len(appId) != 18 {
		return Config{}, fmt.Errorf("%sWECHAT_APP_ID格式不正确", prefix)
	}
	return Config{Environment: profile.Name, ListenAddress: read("HTTP_ADDRESS"), Database: DatabaseConfig{Host: read("DB_HOST"), Port: dbPort, Name: read("DB_NAME"), User: read("DB_USER"), Password: read("DB_PASSWORD"), Tls: tls, MaxOpen: maxOpen, MaxIdle: maxIdle}, Auth: AuthConfig{AppId: appId, AppSecret: read("WECHAT_APP_SECRET")}}, nil
}
func parseConfigInt(name, value string, min, max int) (int, error) {
	n, err := strconv.Atoi(value)
	if err != nil || n < min || n > max {
		return 0, fmt.Errorf("%s必须是%d到%d之间的整数", name, min, max)
	}
	return n, nil
}

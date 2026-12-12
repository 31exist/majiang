package utils

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestConfigUsesOnlySelectedEnvironment(t *testing.T) {
	path := writeEnvironmentFixture(t)
	t.Setenv("APP_ENV", "prod")
	t.Setenv("DEV_DB_NAME", "must-not-leak-from-dev")
	t.Setenv("PROD_DB_NAME", "")
	if _, err := LoadConfigFrom(path); err == nil || !strings.Contains(err.Error(), "PROD_DB_NAME") {
		t.Fatal("不能从开发组回退补齐生产配置", err)
	}
	t.Setenv("PROD_DB_NAME", "fixture_prod")
	cfg, err := LoadConfigFrom(path)
	if err != nil || cfg.Environment != "prod" || cfg.Database.Name != "fixture_prod" {
		t.Fatal(cfg.Environment, err)
	}
}

func TestEnvironmentKeepsQuotedPasswordLiteral(t *testing.T) {
	path := writeEnvironmentFixture(t)
	t.Setenv("APP_ENV", "dev")
	cfg, err := LoadConfigFrom(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Database.Password != "fixture&$#@%literal" {
		t.Fatal("带特殊符号的引号内密码必须原样读取")
	}
	if cfg.Auth.AppId != "wx0000000000000000" {
		t.Fatal("测试必须仅使用独立合成配置")
	}
}

func writeEnvironmentFixture(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "fixture.env")
	var source strings.Builder
	source.WriteString("APP_ENV=dev\n")
	for _, prefix := range []string{"DEV_", "PROD_"} {
		for _, line := range []string{
			"HTTP_ADDRESS=127.0.0.1:8080", "DB_HOST=127.0.0.1", "DB_PORT=3306", "DB_NAME=fixture", "DB_USER=fixture", "DB_PASSWORD='fixture&$#@%literal'", "DB_TLS=false", "DB_MAX_OPEN_CONNS=10", "DB_MAX_IDLE_CONNS=5", "WECHAT_APP_ID=wx0000000000000000", "WECHAT_APP_SECRET=fixture-secret",
		} {
			source.WriteString(prefix + line + "\n")
		}
	}
	if err := os.WriteFile(path, []byte(source.String()), 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

// Package testkit 提供只连隔离本机库的工程级测试基础能力。
package testkit

import (
	"context"
	"database/sql"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	mysql_driver "github.com/go-sql-driver/mysql"
	"github.com/joho/godotenv"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"github.com/31exist/majiang/server/utils"
)

type DatabaseConfig struct {
	Host     string
	Port     int
	Name     string
	User     string
	Password string
}

// Root 依据源码位置定位QA，避免工作目录变化时误读正式server/.env。
func Root() string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Dir(filepath.Dir(file))
}

func LoadDatabaseConfig() (DatabaseConfig, error) {
	values, err := godotenv.Read(filepath.Join(Root(), ".env"))
	if err != nil {
		return DatabaseConfig{}, fmt.Errorf("需要独立qa/.env，参照qa/.env.example")
	}
	read := func(key string) string {
		if value, exists := os.LookupEnv(key); exists {
			return value
		}
		return values[key]
	}
	port, err := strconv.Atoi(read("MAJIANG_QA_DB_PORT"))
	if err != nil || port < 1 || port > 65535 {
		return DatabaseConfig{}, fmt.Errorf("测试数据库端口无效")
	}
	cfg := DatabaseConfig{
		Host: read("MAJIANG_QA_DB_HOST"), Port: port,
		Name: read("MAJIANG_QA_DB_NAME"), User: read("MAJIANG_QA_DB_USER"),
		Password: read("MAJIANG_QA_DB_PASSWORD"),
	}
	if cfg.Host != "127.0.0.1" || cfg.Name != "majiang_test" || !strings.HasPrefix(cfg.User, "majiang_qa") || cfg.Password == "" {
		return DatabaseConfig{}, fmt.Errorf("QA仅允许127.0.0.1上的majiang_test库、专用majiang_qa账号及非空密码")
	}
	return cfg, nil
}

func OpenDatabase(cfg DatabaseConfig) (*gorm.DB, *sql.DB, error) {
	driverCfg := mysql_driver.NewConfig()
	driverCfg.Net, driverCfg.Addr = "tcp", net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	driverCfg.User, driverCfg.Passwd, driverCfg.DBName = cfg.User, cfg.Password, cfg.Name
	driverCfg.ParseTime, driverCfg.Loc = true, utils.BeijingLocation()
	driverCfg.Timeout, driverCfg.ReadTimeout, driverCfg.WriteTimeout = 3*time.Second, 10*time.Second, 10*time.Second
	driverCfg.Params = map[string]string{"charset": "utf8mb4", "time_zone": "'+08:00'"}
	pool, err := sql.Open("mysql", driverCfg.FormatDSN())
	if err != nil {
		return nil, nil, fmt.Errorf("无法打开测试数据库")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err = pool.PingContext(ctx); err != nil {
		pool.Close()
		return nil, nil, fmt.Errorf("无法连接隔离测试数据库: %w", err)
	}
	pool.SetMaxOpenConns(16)
	pool.SetMaxIdleConns(8)
	database, err := gorm.Open(mysql.New(mysql.Config{Conn: pool}), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		pool.Close()
		return nil, nil, fmt.Errorf("无法初始化测试数据库映射")
	}
	return database, pool, nil
}

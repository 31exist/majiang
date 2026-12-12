package db

import (
	"context"
	"fmt"
	"net"
	"strconv"
	"time"

	driver "github.com/go-sql-driver/mysql"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"

	"github.com/31exist/majiang/server/utils"
)

type Config struct {
	Host           string
	Port           int
	Name           string
	User           string
	Password       string
	Tls            string
	MaxOpen        int
	MaxIdle        int
	ConnectTimeout time.Duration
}

// InitDatabase 显式初始化并返回数据库句柄，不保存全局连接。
func InitDatabase(cfg Config) (*gorm.DB, error) {
	conn := driver.NewConfig()
	conn.Net, conn.Addr = "tcp", net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	conn.User, conn.Passwd, conn.DBName = cfg.User, cfg.Password, cfg.Name
	conn.ParseTime, conn.Loc, conn.TLSConfig = true, utils.BeijingLocation(), cfg.Tls
	conn.Timeout, conn.ReadTimeout, conn.WriteTimeout = cfg.ConnectTimeout, 10*time.Second, 10*time.Second
	conn.Params = map[string]string{"charset": "utf8mb4", "time_zone": "'+08:00'"}
	if err := conn.Apply(driver.TimeTruncate(time.Millisecond)); err != nil {
		return nil, fmt.Errorf("configure MySQL time precision: %w", err)
	}
	precision := 3
	database, err := gorm.Open(mysql.New(mysql.Config{DSN: conn.FormatDSN(), DefaultDatetimePrecision: &precision}), &gorm.Config{
		DisableForeignKeyConstraintWhenMigrating: true,
		DisableAutomaticPing:                     true,
		NowFunc:                                  utils.BeijingNow,
		Logger:                                   newLogger(),
	})
	if err != nil {
		return nil, fmt.Errorf("initialize MySQL: %w", err)
	}
	pool, err := database.DB()
	if err != nil {
		return nil, fmt.Errorf("open database pool: %w", err)
	}
	pool.SetMaxOpenConns(cfg.MaxOpen)
	pool.SetMaxIdleConns(cfg.MaxIdle)
	pool.SetConnMaxLifetime(30 * time.Minute)
	pool.SetConnMaxIdleTime(5 * time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), cfg.ConnectTimeout)
	defer cancel()
	if err := pool.PingContext(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("connect MySQL: %w", err)
	}
	return database, nil
}

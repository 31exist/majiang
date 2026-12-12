package main

import (
	"context"
	database_db "github.com/31exist/majiang/server/database/db"
	"github.com/31exist/majiang/server/router"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/cache"
	"net/http"
	"os"
	"time"
)

func main() {
	utils.InitLogger()
	if err := utils.InitConfig(); err != nil {
		utils.CtxError(context.Background(), "启动配置无效", "error", err)
		os.Exit(1)
	}
	if err := run(); err != nil {
		utils.CtxError(context.Background(), "服务停止", "error", err)
		os.Exit(1)
	}
}
func run() error {
	if err := cache.InitCache(); err != nil {
		return err
	}
	defer cache.Close()
	cfg := utils.GetConfig()
	databaseConfig := database_db.Config{Host: cfg.Database.Host, Port: cfg.Database.Port, Name: cfg.Database.Name, User: cfg.Database.User, Password: cfg.Database.Password, Tls: cfg.Database.Tls, MaxOpen: cfg.Database.MaxOpen, MaxIdle: cfg.Database.MaxIdle, ConnectTimeout: 5 * time.Second}
	database, err := database_db.InitDatabase(databaseConfig)
	if err != nil {
		return err
	}
	pool, err := database.DB()
	if err != nil {
		return err
	}
	defer pool.Close()
	engine, err := router.NewRouter(database)
	if err != nil {
		return err
	}
	server := http.Server{Addr: cfg.ListenAddress, Handler: engine, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	utils.CtxInfo(context.Background(), "服务启动", "address", cfg.ListenAddress, "environment", cfg.Environment)
	return server.ListenAndServe()
}

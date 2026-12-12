// 仅为已明确指定的本机全新空测试库执行完整DDL；测试运行不执行DDL。
package main

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/31exist/majiang/qa/testkit"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	if os.Getenv("RUN_DB_INTEGRATION") != "1" {
		return fmt.Errorf("初始化测试库必须显式设置RUN_DB_INTEGRATION=1")
	}
	cfg, err := testkit.LoadDatabaseConfig()
	if err != nil {
		return err
	}
	_, pool, err := testkit.OpenDatabase(cfg)
	if err != nil {
		return err
	}
	defer pool.Close()
	var count int
	if err = pool.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?", cfg.Name).Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return fmt.Errorf("目标测试库必须全新且为空；不覆盖、不自动迁移现有表")
	}
	for _, name := range []string{"user", "user_session", "user_win_loss"} {
		file := filepath.Join(testkit.Root(), "..", "server", "database", "schema", name+".sql")
		raw, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		if _, err = pool.Exec(string(raw)); err != nil {
			return fmt.Errorf("初始化%s失败: %w", name, err)
		}
	}
	fmt.Println("已按当前显式DDL初始化隔离测试库；不会创建或修改业务数据库。")
	return nil
}

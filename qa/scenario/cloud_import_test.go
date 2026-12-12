package scenario

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	mysql_driver "github.com/go-sql-driver/mysql"
	jsoniter "github.com/json-iterator/go"

	"github.com/31exist/majiang/qa/testkit"
)

// 本场景调用真实迁移CLI与专用本机MySQL；不执行DDL、不读取server/.env。
func TestCloudImportCliAndDatabase(t *testing.T) {
	if os.Getenv("RUN_DB_INTEGRATION") != "1" {
		t.Skip("需要RUN_DB_INTEGRATION=1及独立qa/.env；未运行真实迁移数据库场景")
	}
	cfg, err := testkit.LoadDatabaseConfig()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Port != 23316 {
		t.Fatal("迁移空库场景仅允许已授权的127.0.0.1:23316独立测试实例")
	}
	_, pool, err := testkit.OpenDatabase(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	assertImportTableCounts(t, pool, 0, 0, 0)
	prefix := fmt.Sprintf("qa_import_%d_", time.Now().UnixNano())
	openids := []string{prefix + "Case", prefix + "case", prefix + "Empty"}
	t.Cleanup(func() { cleanCloudImportUsers(t, pool, openids) })
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	dir := t.TempDir()
	serverDir := filepath.Join(filepath.Dir(testkit.Root()), "server")
	binary := filepath.Join(dir, "cloud_import")
	build := exec.CommandContext(ctx, filepath.Join(runtime.GOROOT(), "bin", "go"), "build", "-o", binary, "./tools/cloud_import")
	build.Dir, build.Env = serverDir, importCommandEnv("")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("构建真实迁移CLI失败: %v\n%s", err, redactImportOutput(output, cfg.Password))
	}
	recordsPath, usersPath := filepath.Join(dir, "records.json"), filepath.Join(dir, "users.json")
	const createdMs int64 = 1735689600123
	const updatedMs int64 = 1735689600456
	users := []map[string]any{
		{"_openid": openids[0], "createdAt": createdMs, "updatedAt": updatedMs},
		{"_openid": openids[1], "createdAt": createdMs, "updatedAt": updatedMs},
		{"_openid": openids[2], "createdAt": createdMs, "updatedAt": updatedMs},
	}
	records := []map[string]any{
		{"_openid": openids[0], "date": "2024-02-29", "amount": 200, "isWin": true, "createdAt": createdMs, "updatedAt": updatedMs},
		{"_openid": openids[0], "date": "2025-12-31", "amount": 90, "isWin": false, "createdAt": createdMs, "updatedAt": updatedMs},
		{"_openid": openids[1], "date": "2026-01-01", "amount": 0, "isWin": false, "createdAt": createdMs, "updatedAt": updatedMs},
	}
	writeImportJson(t, usersPath, users)
	writeImportJson(t, recordsPath, records)
	reportPath, planPath := filepath.Join(dir, "report.json"), filepath.Join(dir, "plan.json")
	common := []string{"--users", usersPath, "--records", recordsPath}
	prepareArgs := append(append([]string{}, common...), "--report", reportPath, "--plan", planPath)
	stdout, stderr, err := runCloudImport(ctx, binary, serverDir, "", prepareArgs...)
	if err != nil {
		t.Fatalf("离线prepare失败: %v\n%s", err, redactImportOutput(stderr, cfg.Password))
	}
	var report struct {
		Sha256      string `json:"canonical_sha256"`
		UserCount   int    `json:"user_count"`
		RecordCount int    `json:"record_count"`
		TotalNet    int64  `json:"total_net"`
	}
	if err := jsoniter.Unmarshal(stdout, &report); err != nil || len(report.Sha256) != 64 || report.UserCount != 3 || report.RecordCount != 3 || report.TotalNet != 110 {
		t.Fatalf("离线报告不符: %v", err)
	}
	for _, file := range []string{reportPath, planPath} {
		info, err := os.Stat(file)
		if err != nil || info.Mode().Perm() != 0600 {
			t.Fatal("离线输出未以私密权限创建")
		}
	}
	// prepare不带DSN仍正常，并且没有写入任何表。
	assertImportTableCounts(t, pool, 0, 0, 0)
	dsnCfg := mysql_driver.NewConfig()
	dsnCfg.Net, dsnCfg.Addr = "tcp", net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	dsnCfg.User, dsnCfg.Passwd, dsnCfg.DBName = cfg.User, cfg.Password, cfg.Name
	dsn := dsnCfg.FormatDSN()
	applyArgs := append(append([]string{}, common...), "--apply", "--confirm-database", cfg.Name, "--expected-sha256", report.Sha256)
	_, stderr, err = runCloudImport(ctx, binary, serverDir, dsn, applyArgs...)
	if err != nil {
		t.Fatalf("真实CLI导入失败: %v\n%s", err, redactImportOutput(stderr, cfg.Password))
	}
	assertImportTableCounts(t, pool, 3, 0, 3)
	assertImportedRows(t, pool, openids, createdMs, updatedMs)
	targetBefore := exportImportTarget(t, ctx, pool, serverDir)
	targetPath := filepath.Join(dir, "target.json")
	if err := os.WriteFile(targetPath, targetBefore, 0600); err != nil {
		t.Fatal(err)
	}
	verifyArgs := append(append([]string{}, common...), "--verify", targetPath)
	_, stderr, err = runCloudImport(ctx, binary, serverDir, "", verifyArgs...)
	if err != nil || !strings.Contains(string(stderr), "离线逐条对账通过") {
		t.Fatalf("真实目标JSON离线verify失败: %v\n%s", err, redactImportOutput(stderr, cfg.Password))
	}
	// 复用同一源/SHA对非空库再次apply必须拒绝，且没有产生部分覆盖。
	_, stderr, err = runCloudImport(ctx, binary, serverDir, dsn, applyArgs...)
	if err == nil || !strings.Contains(string(stderr), "不为空") {
		t.Fatalf("非空目标必须拒绝重复导入: %v\n%s", err, redactImportOutput(stderr, cfg.Password))
	}
	targetAfter := exportImportTarget(t, ctx, pool, serverDir)
	var before, after any
	beforeDecoder := jsoniter.ConfigCompatibleWithStandardLibrary.NewDecoder(bytes.NewReader(targetBefore))
	beforeDecoder.UseNumber()
	afterDecoder := jsoniter.ConfigCompatibleWithStandardLibrary.NewDecoder(bytes.NewReader(targetAfter))
	afterDecoder.UseNumber()
	if err := beforeDecoder.Decode(&before); err != nil {
		t.Fatal(err)
	}
	if err := afterDecoder.Decode(&after); err != nil {
		t.Fatal(err)
	}
	normalizedBefore, _ := jsoniter.ConfigCompatibleWithStandardLibrary.Marshal(before)
	normalizedAfter, _ := jsoniter.ConfigCompatibleWithStandardLibrary.Marshal(after)
	if !bytes.Equal(normalizedBefore, normalizedAfter) {
		t.Fatal("重复导入被拒绝后目标数据发生变化")
	}
	assertImportedRows(t, pool, openids, createdMs, updatedMs)
	t.Log("真实MySQL迁移CLI：离线prepare→事务apply及提交后回读→只读JSON导出→离线verify→非空拒绝且不变，全部通过")
}

func assertImportTableCounts(t *testing.T, pool *sql.DB, users, sessions, records int) {
	t.Helper()
	for _, entry := range []struct {
		table string
		want  int
	}{{"user", users}, {"user_session", sessions}, {"user_win_loss", records}} {
		var got int
		if err := pool.QueryRow("SELECT COUNT(*) FROM `" + entry.table + "`").Scan(&got); err != nil || got != entry.want {
			t.Fatalf("独立测试表%s数量应为%d、实际%d；不清空其他数据，error=%v", entry.table, entry.want, got, err)
		}
	}
}

func assertImportedRows(t *testing.T, pool *sql.DB, openids []string, createdMs, updatedMs int64) {
	t.Helper()
	openid2Canonical := map[string]string{openids[0]: "2024-02-29|200\n2025-12-31|-90\n", openids[1]: "2026-01-01|0\n", openids[2]: ""}
	uid2Openid := make(map[uint64]string)
	rows, err := pool.Query("SELECT id,open_id,win_lose_hash,create_at,update_at FROM `user` WHERE open_id IN (?,?,?)", openids[0], openids[1], openids[2])
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var uid uint64
		var openid string
		var raw []byte
		var created, updated time.Time
		if err := rows.Scan(&uid, &openid, &raw, &created, &updated); err != nil {
			rows.Close()
			t.Fatal(err)
		}
		actual := string(raw)
		digest := sha256.Sum256([]byte(openid2Canonical[openid]))
		if actual != hex.EncodeToString(digest[:]) || created.UnixMilli() != createdMs || updated.UnixMilli() != updatedMs || created.Format("2006-01-02 15:04:05.000") != "2025-01-01 08:00:00.123" {
			rows.Close()
			t.Fatal("独立SQL回读的hash/条数或北京时间毫秒不符")
		}
		uid2Openid[uid] = openid
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		t.Fatal(err)
	}
	rows.Close()
	if len(uid2Openid) != 3 {
		t.Fatal("大小写身份或空用户被丢失/合并")
	}
	expected := map[string]int64{openids[0] + "|2024-02-29": 200, openids[0] + "|2025-12-31": -90, openids[1] + "|2026-01-01": 0}
	rows, err = pool.Query("SELECT uid,play_date,amount,create_at,update_at FROM user_win_loss ORDER BY uid,play_date")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var uid uint64
		var date, created, updated time.Time
		var amount int64
		if err := rows.Scan(&uid, &date, &amount, &created, &updated); err != nil {
			t.Fatal(err)
		}
		key := uid2Openid[uid] + "|" + date.Format("2006-01-02")
		wanted, exists := expected[key]
		if !exists || amount != wanted || created.UnixMilli() != createdMs || updated.UnixMilli() != updatedMs {
			t.Fatal("独立SQL回读的旧历史、正负/零金额或原时间不符")
		}
		delete(expected, key)
		count++
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if count != 3 || len(expected) != 0 {
		t.Fatal("真实账目有遗漏")
	}
}

func exportImportTarget(t *testing.T, ctx context.Context, pool *sql.DB, serverDir string) []byte {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(serverDir, "tools", "cloud_import", "export_target.sql"))
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	start := strings.Index(text, "SELECT JSON_OBJECT(")
	if start < 0 {
		t.Fatal("只读导出SQL缺少SELECT JSON_OBJECT主体")
	}
	ending := strings.Index(text[start:], ";")
	if ending < 0 {
		t.Fatal("只读导出SQL主体不完整")
	}
	query := text[start : start+ending]
	tx, err := pool.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var target []byte
	if err := tx.QueryRowContext(ctx, query).Scan(&target); err != nil {
		t.Fatal("真实MySQL只读JSON导出失败", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return target
}

func cleanCloudImportUsers(t *testing.T, pool *sql.DB, openids []string) {
	t.Helper()
	for _, openid := range openids {
		var uid uint64
		err := pool.QueryRow("SELECT id FROM `user` WHERE open_id = ?", openid).Scan(&uid)
		if err == sql.ErrNoRows {
			continue
		}
		if err != nil {
			t.Errorf("查询本用例待清理身份失败: %v", err)
			continue
		}
		for _, query := range []string{"DELETE FROM user_session WHERE uid = ?", "DELETE FROM user_win_loss WHERE uid = ?"} {
			if _, err := pool.Exec(query, uid); err != nil {
				t.Errorf("清理本用例合成数据失败: %v", err)
			}
		}
		if _, err := pool.Exec("DELETE FROM `user` WHERE id = ? AND open_id = ?", uid, openid); err != nil {
			t.Errorf("清理本用例合成用户失败: %v", err)
		}
	}
	assertImportTableCounts(t, pool, 0, 0, 0)
	t.Log("迁移CLI场景合成用户/账目已按明确OpenID及uid清理，三张测试表均为空")
}

func writeImportJson(t *testing.T, path string, value any) {
	t.Helper()
	raw, err := jsoniter.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
}
func importCommandEnv(dsn string) []string {
	env := make([]string, 0, len(os.Environ())+1)
	for _, value := range os.Environ() {
		if !strings.HasPrefix(value, "MAJIANG_IMPORT_DSN=") {
			env = append(env, value)
		}
	}
	if dsn != "" {
		env = append(env, "MAJIANG_IMPORT_DSN="+dsn)
	}
	return env
}
func runCloudImport(ctx context.Context, binary, serverDir, dsn string, args ...string) ([]byte, []byte, error) {
	command := exec.CommandContext(ctx, binary, args...)
	command.Dir, command.Env = serverDir, importCommandEnv(dsn)
	var stdout, stderr bytes.Buffer
	command.Stdout, command.Stderr = &stdout, &stderr
	err := command.Run()
	return stdout.Bytes(), stderr.Bytes(), err
}
func redactImportOutput(raw []byte, password string) string {
	output := string(raw)
	if password != "" {
		output = strings.ReplaceAll(output, password, "[REDACTED]")
	}
	return output
}

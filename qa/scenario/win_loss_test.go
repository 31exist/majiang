package scenario

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	jsoniter "github.com/json-iterator/go"
	"gorm.io/gorm"

	"github.com/31exist/majiang/qa/testkit"
	"github.com/31exist/majiang/server/router"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/cache"
	"github.com/31exist/majiang/server/utils/ctx_param"
)

const ledgerPath = "/api/user_win_loss/"

// 本场景通过真实HTTP适配/会话/Service/Dao/MySQL；仅微信外部code交换使用替身。
// 缺省明确跳过；开启后配置、连接或表缺失都失败，运行测试不会执行DDL。
func TestWinLossHttpAndDatabase(t *testing.T) {
	if os.Getenv("RUN_DB_INTEGRATION") != "1" {
		t.Skip("需要RUN_DB_INTEGRATION=1及独立qa/.env；未运行真实数据库场景")
	}
	cfg, err := testkit.LoadDatabaseConfig()
	if err != nil {
		t.Fatal(err)
	}
	database, pool, err := testkit.OpenDatabase(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	for _, table := range []string{"user", "user_session", "user_win_loss"} {
		var count int
		if err := pool.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = ?", cfg.Name, table).Scan(&count); err != nil || count != 1 {
			t.Fatalf("测试表%s未准备；需先运行独立setup，error=%v", table, err)
		}
	}
	configureApp(t, cfg)
	utils.InitLogger()
	if err := utils.InitConfig(); err != nil {
		t.Fatal(err)
	}
	if err := cache.InitCache(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cache.Close)
	oldTransport := http.DefaultTransport
	prefix := fmt.Sprintf("qa_%d_", time.Now().UnixNano())
	http.DefaultTransport = wechatTransport{prefix: prefix}
	t.Cleanup(func() { http.DefaultTransport = oldTransport })
	engine, err := router.NewRouter(database)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(engine)
	t.Cleanup(server.Close)
	client := &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: 15 * time.Second}
	t.Cleanup(func() { client.CloseIdleConnections() })
	call := func(method, path, token string, body any) (wireEnvelope, int, error) {
		return callApi(client, server.URL, method, path, token, body)
	}
	var uids []string
	t.Cleanup(func() {
		for _, uid := range uids {
			for _, query := range []string{"DELETE FROM user_session WHERE uid = ?", "DELETE FROM user_win_loss WHERE uid = ?", "DELETE FROM `user` WHERE id = ?"} {
				if _, err := pool.Exec(query, uid); err != nil {
					t.Errorf("清理本用例合成数据失败: %v", err)
				}
			}
		}
	})
	login := func(code string) loginResult {
		response := mustCall(t, call, "POST", "/api/auth/wechat_login", "", map[string]any{"code": code})
		var result loginResult
		decode(t, response.Data, &result)
		if len(result.Token) != 43 || result.Uid == "" {
			t.Fatalf("登录没有返回有效的随机会话和字符串uid")
		}
		return result
	}
	a := login("a")
	uids = append(uids, a.Uid)
	a2 := login("a")
	b := login("b")
	uids = append(uids, b.Uid)
	upper := login("A")
	uids = append(uids, upper.Uid)
	if a.Uid != a2.Uid || a.Token == a2.Token || a.Uid == b.Uid || a.Uid == upper.Uid {
		t.Fatal("重复登录应复用用户、生成独立会话，OpenID大小写不同不得合并")
	}
	expiry, err := time.Parse(time.RFC3339Nano, a.ExpireAt)
	if err != nil || time.Until(expiry) < 7*24*time.Hour-time.Minute || time.Until(expiry) > 7*24*time.Hour+time.Minute {
		t.Fatal("登录期限应为固定七天")
	}
	readHash := func(t *testing.T, token string) wireHash {
		response := mustCall(t, call, "GET", ledgerPath+"get_user_win_loss_hash", token, nil)
		var value wireHash
		decode(t, response.Data, &value)
		return value
	}
	snapshot := func(t *testing.T, token string) wireList {
		response := mustCall(t, call, "GET", ledgerPath+"get_user_win_loss_list", token, nil)
		var list wireList
		decode(t, response.Data, &list)
		assertSnapshot(t, list)
		return list
	}
	save := func(t *testing.T, date string, amount int32) wireHash {
		response := mustCall(t, call, "POST", ledgerPath+"save_user_win_loss", a.Token, map[string]any{"play_date": date, "amount": amount, "uid": b.Uid, "unknown": "ignored"})
		var result map[string]any
		decode(t, response.Data, &result)
		if result == nil || len(result) != 0 {
			t.Fatal("保存接口不得返回统计信息", result)
		}
		return readHash(t, a.Token)
	}

	t.Run("登录_归属_空账本_0元与同日修改", func(t *testing.T) {
		initial := readHash(t, a.Token)
		if initial.Hash != digest("") {
			t.Fatalf("新用户摘要错误: %+v", initial)
		}
		if len(snapshot(t, a.Token).Items) != 0 {
			t.Fatal("空账本应返回空数组")
		}
		zero := save(t, "2026-01-02", 0)
		if zero.Hash != digest("2026-01-02|0\n") {
			t.Fatalf("0元仍是一条真实记录: %+v", zero)
		}
		changed := save(t, "2026-01-02", -200)
		if changed.Hash != digest("2026-01-02|-200\n") {
			t.Fatalf("修改同一天不增加条数: %+v", changed)
		}
		same := save(t, "2026-01-02", -200)
		if same.Hash != changed.Hash {
			t.Fatal("同金额确认保存不改变摘要或记录条数")
		}
		if len(snapshot(t, b.Token).Items) != 0 {
			t.Fatal("客户端自报uid不得改变账目归属")
		}
		if readHash(t, a2.Token) != same {
			t.Fatal("同账号另一会话应读到最新摘要，不能缓存旧摘要")
		}
		day := mustCall(t, call, "GET", ledgerPath+"get_user_win_loss_list?start_date=2026-01-02&end_date=2026-01-02", a.Token, nil)
		var list wireList
		decode(t, day.Data, &list)
		if list.Hash != nil || len(list.Items) != 1 || list.Items[0].Amount != -200 {
			t.Fatal("按日查询只返回真实明细，不附带完整账本摘要")
		}
		missing := mustCall(t, call, "GET", ledgerPath+"get_user_win_loss_list?start_date=2026-01-03&end_date=2026-01-03", a.Token, nil)
		decode(t, missing.Data, &list)
		if list.Items == nil || len(list.Items) != 0 {
			t.Fatal("无记录与0元不同，应返回[]")
		}
	})

	t.Run("请求类型_日期边界_鉴权_废弃接口", func(t *testing.T) {
		before := readHash(t, a.Token)
		future := utils.BeijingNow().AddDate(0, 0, 1).Format("2006-01-02")
		bodies := []json.RawMessage{
			[]byte(`{"play_date":"2026-01-02"}`),
			[]byte(`{"play_date":"2026-01-02","amount":null}`),
			[]byte(`{"play_date":"2026-01-02","amount":"0"}`),
			[]byte(`{"play_date":"2026-01-02","amount":true}`),
			[]byte(`{"play_date":"2026-01-02","amount":1.5}`),
			[]byte(`{"play_date":"2026-01-02","amount":100000}`),
			[]byte(`{"play_date":"2026-01-02","amount":-100000}`),
			[]byte(`{"play_date":"2026-02-29","amount":0}`),
			[]byte(`{"play_date":"2025-12-31","amount":0}`),
			[]byte(`{"play_date":"2026-01-02","amount":1,"amount":2}`),
			[]byte(fmt.Sprintf(`{"play_date":%q,"amount":0}`, future)),
		}
		for _, body := range bodies {
			response, status, err := call("POST", ledgerPath+"save_user_win_loss", a.Token, body)
			if err != nil || status != 200 || response.Code == 0 {
				t.Fatalf("非法保存必须业务拒绝，不应成功: %s, status=%d code=%d err=%v", body, status, response.Code, err)
			}
		}
		for _, query := range []string{"?start_date=2026-01-01", "?end_date=2026-01-02", "?start_date=&end_date=", "?start_date=2026-02-02&end_date=2026-02-01", "?start_date=2025-12-31&end_date=2026-01-01"} {
			response, status, err := call("GET", ledgerPath+"get_user_win_loss_list"+query, a.Token, nil)
			if err != nil || status != 200 || response.Code == 0 {
				t.Fatalf("非法范围未拒绝: %s status=%d err=%v", query, status, err)
			}
		}
		if after := readHash(t, a.Token); after != before {
			t.Fatal("拒绝操作不能改变摘要或记录")
		}
		for _, item := range []struct {
			method, path, token string
			status              int
		}{
			{"GET", ledgerPath + "get_user_win_loss_hash", "", 401},
			{"GET", ledgerPath + "get_user_win_loss_hash", "invalid", 401},
			{"GET", "/api/record/get_record_snapshot", "", 404},
			{"GET", "/api/auth/get_current_user", "", 404},
			{"POST", ledgerPath + "get_user_win_loss_list", "", 404},
		} {
			_, status, err := call(item.method, item.path, item.token, map[string]any{})
			if err != nil || status != item.status {
				t.Fatalf("方法/身份/旧入口状态错误: %s %s status=%d err=%v", item.method, item.path, status, err)
			}
		}
	})

	t.Run("历史日期_北京时间毫秒_创建时间不重写", func(t *testing.T) {
		created := "2025-12-31 23:59:59.123"
		updated := "2026-01-01 00:00:00.987"
		if _, err := pool.Exec("INSERT INTO user_win_loss(uid,play_date,amount,create_at,update_at) VALUES(?,?,?,?,?)", a.Uid, "2025-12-31", 321, created, updated); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec("UPDATE user_win_loss SET create_at = ? WHERE uid = ? AND play_date = '2026-01-02'", "2026-01-02 00:00:00.123", a.Uid); err != nil {
			t.Fatal(err)
		}
		raw := digest("2025-12-31|321\n2026-01-02|-200\n")
		if _, err := pool.Exec("UPDATE `user` SET win_loss_hash = ? WHERE id = ?", raw, a.Uid); err != nil {
			t.Fatal(err)
		}
		list := snapshot(t, a.Token)
		if len(list.Items) != 2 || list.Items[0].PlayDate != "2025-12-31" {
			t.Fatalf("完整历史或原时间丢失: %+v", list)
		}
		save(t, "2026-01-02", 500)
		assertSnapshot(t, snapshot(t, a.Token))
		var actualCreate time.Time
		if err := pool.QueryRow("SELECT create_at FROM user_win_loss WHERE uid = ? AND play_date = '2026-01-02'", a.Uid).Scan(&actualCreate); err != nil || actualCreate.Format("2006-01-02 15:04:05.000") != "2026-01-02 00:00:00.123" {
			t.Fatalf("修改不应重写原创建时间: %v", err)
		}
		var legacyUpdate time.Time
		if err := pool.QueryRow("SELECT update_at FROM user_win_loss WHERE uid = ? AND play_date = '2025-12-31'", a.Uid).Scan(&legacyUpdate); err != nil || legacyUpdate.UnixMilli() != time.Date(2026, 1, 1, 0, 0, 0, 987000000, utils.BeijingLocation()).UnixMilli() {
			t.Fatal("旧Unix毫秒对应的北京时间必须精确往返")
		}
	})

	t.Run("事务取消回滚_摘要与账目同时恢复", func(t *testing.T) {
		before := readHash(t, a.Token)
		uid, _ := strconv.ParseUint(a.Uid, 10, 64)
		ctx, cancel := context.WithCancel(ctx_param.WithDatabase(context.Background(), database))
		defer cancel()
		canceled := false
		name := "qa_cancel_after_hash"
		if err := database.Callback().Update().After("gorm:update").Register(name, func(tx *gorm.DB) {
			if !canceled && tx.Error == nil && strings.Contains(tx.Statement.SQL.String(), "win_loss_hash") {
				canceled = true
				cancel()
			}
		}); err != nil {
			t.Fatal(err)
		}
		defer database.Callback().Update().Remove(name)
		_, err := service.NewUserWinLossService().SaveUserWinLoss(ctx, service.SaveUserWinLossReq{Uid: uid, PlayDate: "2026-01-03", Amount: 777})
		if !canceled || err == nil {
			t.Fatal("摘要更新后取消事务必须失败")
		}
		if after := readHash(t, a.Token); after != before {
			t.Fatal("事务失败不能留下已修改摘要")
		}
		var count int
		if err := pool.QueryRow("SELECT COUNT(*) FROM user_win_loss WHERE uid = ? AND play_date = '2026-01-03'", a.Uid).Scan(&count); err != nil || count != 0 {
			t.Fatal("事务取消不应留下记录")
		}
	})

	t.Run("多会话并发保存_快照原子一致", func(t *testing.T) {
		const writes = 8
		errors := make(chan error, 64)
		successes := make(chan struct{}, writes)
		var group sync.WaitGroup
		for i := 0; i < writes; i++ {
			group.Add(1)
			go func(index int) {
				defer group.Done()
				response, status, err := call("POST", ledgerPath+"save_user_win_loss", a2.Token, map[string]any{"play_date": fmt.Sprintf("2026-02-%02d", index+1), "amount": index*20 - 50})
				if err != nil || status != 200 || response.Code != 0 {
					errors <- fmt.Errorf("并发保存失败 status=%d code=%d err=%v", status, response.Code, err)
					return
				}
				var result map[string]any
				if err := jsoniter.Unmarshal(response.Data, &result); err != nil || result == nil || len(result) != 0 {
					errors <- fmt.Errorf("保存应仅返回空data: %s", response.Data)
					return
				}
				successes <- struct{}{}
			}(i)
		}
		for i := 0; i < 2; i++ {
			group.Add(1)
			go func() {
				defer group.Done()
				for j := 0; j < 8; j++ {
					response, status, err := call("GET", ledgerPath+"get_user_win_loss_list", a.Token, nil)
					if err != nil || status != 200 || response.Code != 0 {
						errors <- fmt.Errorf("并发快照失败 status=%d err=%v", status, err)
						return
					}
					var list wireList
					if err := jsoniter.Unmarshal(response.Data, &list); err != nil {
						errors <- err
						return
					}
					if err := validateSnapshot(list); err != nil {
						errors <- err
						return
					}
				}
			}()
		}
		group.Wait()
		close(errors)
		close(successes)
		for err := range errors {
			t.Error(err)
		}
		if len(successes) != writes {
			t.Fatal("部分并发保存未成功")
		}
		final := snapshot(t, a.Token)
		if len(final.Items) != 10 {
			t.Fatalf("并发保存丢记录、摘要错配或多算条数: %+v", final.Hash)
		}
	})

	t.Run("真实前端模块贯通Go与MySQL", func(t *testing.T) {
		t.Cleanup(func() {
			var uid string
			if err := pool.QueryRow("SELECT id FROM `user` WHERE open_id = ?", prefix+"fixture-code").Scan(&uid); err == nil {
				uids = append(uids, uid)
			}
		})
		node, err := exec.LookPath("node")
		if err != nil {
			t.Fatal("真实前端贯通场景需要Node.js")
		}
		command := exec.Command(node, filepath.Join(testkit.Root(), "scenario", "frontend_go_mysql.cjs"), server.URL)
		result, err := command.CombinedOutput()
		if err != nil {
			t.Fatalf("真实前端贯通失败: %v\n%s", err, result)
		}
		t.Log(strings.TrimSpace(string(result)))
		var actual int32
		query := "SELECT amount FROM user_win_loss WHERE uid = (SELECT id FROM `user` WHERE open_id = ?) AND play_date = '2026-10-20'"
		if err := pool.QueryRow(query, prefix+"fixture-code").Scan(&actual); err != nil || actual != -248 {
			t.Fatal("前端保存后的数据库独立回读不符")
		}
	})

}

type wireEnvelope struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

type wireHash struct {
	Hash string `json:"win_loss_hash"`
}

type wireItem struct {
	PlayDate string `json:"play_date"`
	Amount   int32  `json:"amount"`
}

type wireList struct {
	Items []wireItem `json:"items"`
	Hash  *string    `json:"win_loss_hash"`
}

type loginResult struct {
	Token    string `json:"token"`
	ExpireAt string `json:"expire_at"`
	Uid      string `json:"uid"`
}

type apiCall func(string, string, string, any) (wireEnvelope, int, error)

func configureApp(t *testing.T, cfg testkit.DatabaseConfig) {
	t.Helper()
	for key, value := range map[string]string{
		"APP_ENV": "dev", "DEV_HTTP_ADDRESS": "127.0.0.1:18080", "DEV_DB_HOST": cfg.Host,
		"DEV_DB_PORT": strconv.Itoa(cfg.Port), "DEV_DB_NAME": cfg.Name, "DEV_DB_USER": cfg.User,
		"DEV_DB_PASSWORD": cfg.Password, "DEV_DB_TLS": "false", "DEV_DB_MAX_OPEN_CONNS": "16",
		"DEV_DB_MAX_IDLE_CONNS": "8", "DEV_WECHAT_APP_ID": "wxfe76876567e9fdc1", "DEV_WECHAT_APP_SECRET": "qa-external-stub-only",
	} {
		t.Setenv(key, value)
	}
}

func callApi(client *http.Client, base, method, path, token string, body any) (wireEnvelope, int, error) {
	var encoded []byte
	var err error
	if body != nil {
		encoded, err = jsoniter.Marshal(body)
		if err != nil {
			return wireEnvelope{}, 0, err
		}
	}
	request, err := http.NewRequest(method, base+path, bytes.NewReader(encoded))
	if err != nil {
		return wireEnvelope{}, 0, err
	}
	if method == "POST" {
		request.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := client.Do(request)
	if err != nil {
		return wireEnvelope{}, 0, fmt.Errorf("测试HTTP请求失败")
	}
	defer response.Body.Close()
	var envelope wireEnvelope
	if err := jsoniter.NewDecoder(response.Body).Decode(&envelope); err != nil {
		return wireEnvelope{}, response.StatusCode, err
	}
	if response.Header.Get("logid") == "" {
		return wireEnvelope{}, response.StatusCode, fmt.Errorf("响应缺少logid")
	}
	return envelope, response.StatusCode, nil
}

func mustCall(t *testing.T, call apiCall, method, path, token string, body any) wireEnvelope {
	t.Helper()
	result, status, err := call(method, path, token, body)
	if err != nil || status != 200 || result.Code != 0 {
		t.Fatalf("%s %s失败 status=%d code=%d message=%s err=%v", method, path, status, result.Code, result.Message, err)
	}
	return result
}

func decode(t *testing.T, raw []byte, value any) {
	t.Helper()
	if err := jsoniter.Unmarshal(raw, value); err != nil {
		t.Fatal(err)
	}
}

func assertSnapshot(t *testing.T, list wireList) {
	t.Helper()
	if err := validateSnapshot(list); err != nil {
		t.Fatal(err)
	}
}

// 独立重算HTTP实际返回的记录，不调用被测Service的摘要方法。
func validateSnapshot(list wireList) error {
	if list.Hash == nil || list.Items == nil {
		return fmt.Errorf("完整快照缺少摘要或明细数组")
	}
	var canonical strings.Builder
	previous := ""
	for _, item := range list.Items {
		if _, err := time.Parse("2006-01-02", item.PlayDate); err != nil || item.PlayDate <= previous {
			return fmt.Errorf("完整快照日期格式、唯一性或顺序无效")
		}
		previous = item.PlayDate
		fmt.Fprintf(&canonical, "%s|%d\n", item.PlayDate, item.Amount)
	}
	if *list.Hash != digest(canonical.String()) {
		return fmt.Errorf("同一快照的明细与hash不一致")
	}
	return nil
}

func digest(value string) string {
	result := sha256.Sum256([]byte(value))
	return hex.EncodeToString(result[:])
}

type wechatTransport struct{ prefix string }

func (transport wechatTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.URL.Host != "api.weixin.qq.com" || request.URL.Path != "/sns/jscode2session" || request.URL.Query().Get("js_code") == "" {
		return nil, fmt.Errorf("测试不允许真实外部网络调用")
	}
	value := map[string]any{"openid": transport.prefix + request.URL.Query().Get("js_code"), "errcode": 0}
	raw, err := jsoniter.Marshal(value)
	if err != nil {
		return nil, err
	}
	return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(raw)), Request: request}, nil
}

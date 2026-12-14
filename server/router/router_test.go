package router

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/handler/auth"
	"github.com/31exist/majiang/server/handler/user_win_loss"
	"github.com/31exist/majiang/server/service"
	"github.com/31exist/majiang/server/utils/cache"
	"github.com/DATA-DOG/go-sqlmock"
	jsoniter "github.com/json-iterator/go"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestRouterKeepsFourBusinessActionsAndAuthBoundary(t *testing.T) {
	engine, _, _ := routerFixture(t)
	cases := []struct {
		method string
		path   string
		status int
	}{
		{http.MethodGet, "/healthz", 404},
		{http.MethodPost, "/healthz", 404},
		{http.MethodGet, "/api/auth/wechat_login", 404},
		{http.MethodGet, "/api/user_win_loss/get_user_win_loss_hash?uid=999", 401},
		{http.MethodGet, "/api/user_win_loss/get_user_win_loss_list", 401},
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", 401},
		{http.MethodPost, "/api/user_win_loss/get_user_win_loss_list", 404},
		{http.MethodGet, "/api/record/get_record_snapshot", 404},
		{http.MethodGet, "/api/auth/get_current_user", 404},
	}
	for _, scenario := range cases {
		request := httptest.NewRequest(scenario.method, scenario.path, nil)
		response := httptest.NewRecorder()
		engine.ServeHTTP(response, request)
		if response.Header().Get("logid") == "" {
			t.Errorf("%s %s: 缺少logid响应头", scenario.method, scenario.path)
		}
		if response.Code != scenario.status {
			t.Errorf("%s %s: got %d want %d", scenario.method, scenario.path, response.Code, scenario.status)
		}
	}
}

func TestKnownRequestTypesAreStrictAndUnknownFieldsIgnored(t *testing.T) {
	engine, mock, token := routerFixture(t)
	cases := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01"}`},
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01","amount":null}`},
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01","amount":"0"}`},
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01","amount":0.5}`},
		{http.MethodPost, "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01","amount":0,"amount":1}`},
		{http.MethodGet, "/api/user_win_loss/get_user_win_loss_list?start_date=&end_date=", ""},
		{http.MethodGet, "/api/user_win_loss/get_user_win_loss_list?start_date=2026-01-01", ""},
		{http.MethodGet, "/api/user_win_loss/get_user_win_loss_list?start_date=2026-01-01&start_date=2026-01-02&end_date=2026-01-03", ""},
	}
	for _, scenario := range cases {
		response := ownedRouterRequest(engine, token, scenario.method, scenario.path, scenario.body)
		var result struct {
			Code int `json:"code"`
		}
		if err := jsoniter.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if response.Code != 200 || result.Code != consts.ResponseCodeMsg_ParameterInvalid.Code {
			t.Fatalf("已定义类型错误应业务拒绝且不执行SQL：%s %s %s", scenario.path, scenario.body, response.Body.String())
		}
	}
	// 合法查询的额外字段忽略，实际UID仍取会话；只查询当前日，不查询元信息。
	mock.ExpectQuery("SELECT .* FROM `user_win_loss`").WithArgs(uint64(42), "2026-01-01", "2026-01-01").WillReturnRows(sqlmock.NewRows([]string{"id", "uid", "play_date", "amount"}))
	response := ownedRouterRequest(engine, token, http.MethodGet, "/api/user_win_loss/get_user_win_loss_list?start_date=2026-01-01&end_date=2026-01-01&uid=999&extra=ignored", "")
	if response.Code != 200 || !strings.Contains(response.Body.String(), `"items":[]`) || (strings.Contains(response.Body.String(), `"stat"`) || strings.Contains(response.Body.String(), `"win_loss_hash"`)) {
		t.Fatal("单日空结果应为空列表且无stat", response.Body.String())
	}
}

func routerFixture(t *testing.T) (http.Handler, sqlmock.Sqlmock, string) {
	t.Helper()
	pool, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	database, err := gorm.Open(mysql.New(mysql.Config{Conn: pool, SkipInitializeWithVersion: true}), &gorm.Config{DisableAutomaticPing: true, Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err := cache.InitCache(); err != nil {
		t.Fatal(err)
	}
	engine, err := NewRouter(database)
	if err != nil {
		t.Fatal(err)
	}
	token := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	hash := sha256.Sum256([]byte(token))
	key := fmt.Sprintf(consts.UserSessionCacheKeyFormat, hex.EncodeToString(hash[:]))
	cache.Set(key, service.CurrentIdentity{Uid: 42, ExpireAt: time.Now().Add(time.Hour)}, time.Hour)
	t.Cleanup(func() {
		cache.Close()
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		pool.Close()
	})
	return engine, mock, token
}

func ownedRouterRequest(engine http.Handler, token, method, path, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	return response
}

func TestSaveReturnsSuccessWithoutStat(t *testing.T) {
	engine, mock, token := routerFixture(t)
	mock.ExpectBegin()
	mock.ExpectQuery("SELECT .* FROM `user`.*FOR UPDATE").WillReturnRows(sqlmock.NewRows([]string{"id", "win_loss_hash"}).AddRow(42, model.EmptyWinLossHash))
	mock.ExpectExec("INSERT INTO user_win_loss").WillReturnResult(sqlmock.NewResult(11, 1))
	day := time.Date(2026, 1, 1, 0, 0, 0, 0, time.FixedZone("CST", 8*3600))
	mock.ExpectQuery("SELECT .* FROM `user_win_loss`").WillReturnRows(sqlmock.NewRows([]string{"id", "uid", "play_date", "amount"}).AddRow(11, 42, day, 0))
	mock.ExpectExec("UPDATE `user` SET `win_loss_hash`=").WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()
	response := ownedRouterRequest(engine, token, "POST", "/api/user_win_loss/save_user_win_loss", `{"play_date":"2026-01-01","amount":0}`)
	var body struct {
		Code int            `json:"code"`
		Data map[string]any `json:"data"`
	}
	if err := jsoniter.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if response.Code != 200 || body.Code != 0 || body.Data == nil || len(body.Data) != 0 {
		t.Fatal("保存仅应在提交后返回成功空data", response.Body.String())
	}
}

// 防止已精简的公开协议重新带回数据库字段或多余包装。
func TestPublicResponseShapes(t *testing.T) {
	cases := []struct {
		name     string
		value    any
		expected string
	}{
		{"登录身份平铺", auth.WechatLoginHttpResp{Token: "token", ExpireAt: "expires", Uid: "9007199254740993"}, `{"token":"token","expire_at":"expires","uid":"9007199254740993"}`},
		{"账目仅日期金额", service.UserWinLossItem{PlayDate: "2026-12-12", Amount: 0}, `{"play_date":"2026-12-12","amount":0}`},
		{"校验仅摘要", service.UserWinLossHash{WinLossHash: "digest"}, `{"win_loss_hash":"digest"}`},
	}
	cases = append(cases,
		struct {
			name     string
			value    any
			expected string
		}{"全量附带持久化元信息", user_win_loss.GetUserWinLossListHttpResp{Items: []service.UserWinLossItem{}, WinLossHash: hashPointer("digest")}, `{"items":[],"win_loss_hash":"digest"}`},
		struct {
			name     string
			value    any
			expected string
		}{"区间不附带元信息", user_win_loss.GetUserWinLossListHttpResp{Items: []service.UserWinLossItem{}}, `{"items":[]}`},
	)

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			raw, err := jsoniter.MarshalToString(c.value)
			if err != nil || raw != c.expected {
				t.Fatalf("公开协议不一致: %s %v", raw, err)
			}
		})
	}
}

func hashPointer(value string) *string { return &value }

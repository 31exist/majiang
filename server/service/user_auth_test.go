package service

import (
	"context"
	"errors"
	"github.com/31exist/majiang/server/consts"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestWechatExchangeUsesConfiguredIdentityAndNeverFollowsRedirect(t *testing.T) {
	scenarios := []struct {
		name     string
		status   int
		body     string
		expected string
		want     error
	}{
		{"case-sensitive open id", 200, `{"openid":"OpenID_AaBb","session_key":"not-persisted"}`, "OpenID_AaBb", nil},
		{"invalid code", 200, `{"errcode":40029}`, "", consts.ErrWechatCode},
		{"missing identity", 200, `{}`, "", consts.ErrWechatUnavailable},
		{"invalid response", 200, `not-json`, "", consts.ErrWechatUnavailable},
		{"redirect", 302, ``, "", consts.ErrWechatUnavailable},
		{"platform failure", 500, ``, "", consts.ErrWechatUnavailable},
	}
	for _, scenario := range scenarios {
		t.Run(scenario.name, func(t *testing.T) {
			endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
				if request.URL.Query().Get("appid") != "wx0000000000000000" || request.URL.Query().Get("js_code") != "a-real-exchange-fixture" {
					t.Error("交换身份必须使用配置AppID及当前code")
				}
				if scenario.status == 302 {
					w.Header().Set("Location", "/must-not-follow")
				}
				w.WriteHeader(scenario.status)
				w.Write([]byte(scenario.body))
			}))
			defer endpoint.Close()
			auth := NewUserAuthService()
			auth.config.AppId, auth.config.AppSecret, auth.endpoint = "wx0000000000000000", "fixture-secret", endpoint.URL
			actual, err := auth.exchange(context.Background(), "a-real-exchange-fixture")
			if !errors.Is(err, scenario.want) || actual != scenario.expected {
				t.Fatal(actual, err)
			}
		})
	}
}

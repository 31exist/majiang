package service

import (
	"crypto/tls"
	"crypto/x509"
	"net/http"
	"os"
	"time"
)

// 微信开放接口代理使用平台挂载的CA，仅用于固定微信登录客户端。
func newWechatHTTPClient() *http.Client {
	var transport http.RoundTripper = http.DefaultTransport
	if base, ok := http.DefaultTransport.(*http.Transport); ok {
		cloned := base.Clone()
		if pem, err := os.ReadFile("/app/cert/certificate.crt"); err == nil {
			roots, err := x509.SystemCertPool()
			if err != nil || roots == nil {
				roots = x509.NewCertPool()
			}
			if roots.AppendCertsFromPEM(pem) {
				cloned.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
			}
		}
		transport = cloned
	}
	return &http.Client{Transport: transport, Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

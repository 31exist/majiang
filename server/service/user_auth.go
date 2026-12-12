package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/database/dao"
	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/ctx_param"
	mysqlDriver "github.com/go-sql-driver/mysql"
	jsoniter "github.com/json-iterator/go"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const sessionTtl = 7 * 24 * time.Hour

type UserAuthService struct {
	config   utils.AuthConfig
	client   *http.Client
	endpoint string
}

func NewUserAuthService() *UserAuthService {
	return &UserAuthService{config: utils.GetConfig().Auth, client: newWechatHTTPClient(), endpoint: "https://api.weixin.qq.com/sns/jscode2session"}
}

type WechatLoginReq struct{ Code string }

// CurrentIdentity只承载鉴权缓存所需身份与真实会话到期时间。
type CurrentIdentity struct {
	Uid      uint64
	ExpireAt time.Time
}
type WechatLoginResp struct {
	Token    string `json:"token"`
	ExpireAt string `json:"expire_at"`
	Uid      string `json:"uid"`
}

func (s *UserAuthService) WechatLogin(ctx context.Context, req WechatLoginReq) (WechatLoginResp, error) {
	openId, err := s.exchange(ctx, req.Code)
	if err != nil {
		return WechatLoginResp{}, err
	}
	random := make([]byte, 32)
	if _, err = rand.Read(random); err != nil {
		return WechatLoginResp{}, err
	}
	token := base64.RawURLEncoding.EncodeToString(random)
	expireAt := utils.BeijingNow().Add(sessionTtl)
	var account *model.User
	accountRace := false
	err = ctx_param.Transaction(ctx, func(txCtx context.Context) error {
		userDao := dao.NewUserDao()
		filter := map[string]any{"open_id": openId}
		var queryErr error
		account, queryErr = userDao.QueryOne(txCtx, filter)
		if queryErr != nil {
			return queryErr
		}
		if account == nil {
			account = &model.User{OpenId: openId, WinLoseHash: model.EmptyWinLossHash}
			if createErr := userDao.Create(txCtx, account); createErr != nil {
				var duplicate *mysqlDriver.MySQLError
				accountRace = errors.As(createErr, &duplicate) && duplicate.Number == 1062
				return createErr
			}
		}
		return createSession(txCtx, account.Id, token, expireAt)
	})
	// 首次并发登录争用身份唯一键时，原事务回滚后仅补建本次独立会话。
	if accountRace {
		err = ctx_param.Transaction(ctx, func(txCtx context.Context) error {
			var queryErr error
			filter := map[string]any{"open_id": openId}
			account, queryErr = dao.NewUserDao().QueryOne(txCtx, filter)
			if queryErr != nil {
				return queryErr
			}
			if account == nil {
				return consts.ErrUnauthorized
			}
			return createSession(txCtx, account.Id, token, expireAt)
		})
	}
	if err != nil {
		return WechatLoginResp{}, err
	}
	utils.CtxInfo(ctx, "微信登录成功", "uid", account.Id)
	return WechatLoginResp{Token: token, ExpireAt: expireAt.Format("2006-01-02T15:04:05.000Z07:00"), Uid: strconv.FormatUint(account.Id, 10)}, nil
}
func createSession(ctx context.Context, uid uint64, token string, expireAt time.Time) error {
	return dao.NewUserSessionDao().Create(ctx, &model.UserSession{Uid: uid, TokenHash: hashToken(token), ExpireAt: expireAt})
}
func GetCurrentIdentity(ctx context.Context, token string) (CurrentIdentity, error) {
	decoded, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(decoded) != 32 || len(token) != 43 || base64.RawURLEncoding.EncodeToString(decoded) != token {
		return CurrentIdentity{}, consts.ErrUnauthorized
	}
	session, err := dao.NewUserSessionDao().QueryOne(ctx, map[string]any{"token_hash": hashToken(token)})
	if err != nil {
		return CurrentIdentity{}, err
	}
	if session == nil || session.Uid == 0 || !session.ExpireAt.After(utils.BeijingNow()) {
		return CurrentIdentity{}, consts.ErrUnauthorized
	}
	filter := map[string]any{"id": session.Uid}
	account, err := dao.NewUserDao().QueryOne(ctx, filter)
	if err != nil {
		return CurrentIdentity{}, err
	}
	if account == nil {
		return CurrentIdentity{}, consts.ErrUnauthorized
	}
	return CurrentIdentity{Uid: account.Id, ExpireAt: session.ExpireAt}, nil
}
func (s *UserAuthService) exchange(ctx context.Context, code string) (string, error) {
	if code == "" || len(code) > 256 || strings.TrimSpace(code) != code {
		return "", consts.ErrWechatCode
	}
	if s.config.AppId == "" || s.config.AppSecret == "" {
		return "", consts.ErrWechatUnavailable
	}
	query := url.Values{"appid": {s.config.AppId}, "secret": {s.config.AppSecret}, "js_code": {code}, "grant_type": {"authorization_code"}}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.endpoint+"?"+query.Encode(), nil)
	if err != nil {
		return "", consts.ErrWechatUnavailable
	}
	response, err := s.client.Do(request)
	if err != nil {
		// URL含AppSecret与临时code，不打印URL或原始网络错误。
		cause := err
		var urlError *url.Error
		if errors.As(err, &urlError) {
			cause = urlError.Err
		}
		utils.CtxError(ctx, "微信登录交换失败", "stage", "network", "error_type", fmt.Sprintf("%T", cause))
		return "", consts.ErrWechatUnavailable
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		utils.CtxError(ctx, "微信登录交换失败", "stage", "http", "status", response.StatusCode)
		return "", consts.ErrWechatUnavailable
	}
	var body struct {
		OpenId  string `json:"openid"`
		ErrCode int    `json:"errcode"`
	}
	if err = jsoniter.NewDecoder(io.LimitReader(response.Body, 16384)).Decode(&body); err != nil {
		return "", consts.ErrWechatUnavailable
	}
	if body.ErrCode == 40029 || body.ErrCode == 40163 {
		return "", consts.ErrWechatCode
	}
	if body.ErrCode != 0 || body.OpenId == "" || len(body.OpenId) > 255 {
		return "", consts.ErrWechatUnavailable
	}
	return body.OpenId, nil
}
func hashToken(token string) string {
	hash := sha256.Sum256([]byte(token))
	return hex.EncodeToString(hash[:])
}

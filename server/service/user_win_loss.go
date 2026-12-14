package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/database/dao"
	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/ctx_param"
)

type UserWinLossService struct{}

type UserWinLossHash struct {
	WinLossHash string `json:"win_loss_hash"`
}

type UserWinLossItem struct {
	PlayDate string `json:"play_date"`
	Amount   int32  `json:"amount"`
}

type SaveUserWinLossReq struct {
	Uid      uint64
	PlayDate string
	Amount   int64
}

type SaveUserWinLossResp struct{}

type GetUserWinLossHashReq struct {
	Uid uint64
}

type GetUserWinLossHashResp struct {
	UserWinLossHash
}

type GetUserWinLossListReq struct {
	Uid       uint64
	StartDate *string
	EndDate   *string
}

type GetUserWinLossListResp struct {
	Items       []UserWinLossItem `json:"items"`
	WinLossHash *string           `json:"win_loss_hash,omitempty"`
}

func NewUserWinLossService() *UserWinLossService {
	return &UserWinLossService{}
}

func (s *UserWinLossService) SaveUserWinLoss(ctx context.Context, req SaveUserWinLossReq) (SaveUserWinLossResp, error) {
	day, err := parsePlayDate(req.PlayDate)
	if err != nil || req.PlayDate < consts.MinRecordDate || req.PlayDate > utils.BeijingNow().Format("2006-01-02") || req.Amount < -99999 || req.Amount > 99999 || req.Uid == 0 {
		return SaveUserWinLossResp{}, consts.ErrInvalidRecord
	}
	err = ctx_param.Transaction(ctx, func(txCtx context.Context) error {
		return s.writeUserWinLoss(txCtx, req, day)
	})
	if err != nil {
		return SaveUserWinLossResp{}, err
	}
	utils.CtxInfo(ctx, "账目保存成功", "play_date", req.PlayDate)
	return SaveUserWinLossResp{}, nil
}

// GetUserWinLossHash仅读取已保存的摘要，不查询明细或在读取时修库。
func (s *UserWinLossService) GetUserWinLossHash(ctx context.Context, req GetUserWinLossHashReq) (GetUserWinLossHashResp, error) {
	hash, err := readUserWinLossHash(ctx, req.Uid)
	if err != nil {
		return GetUserWinLossHashResp{}, err
	}
	return GetUserWinLossHashResp{UserWinLossHash: UserWinLossHash{WinLossHash: hash}}, nil
}

func (s *UserWinLossService) GetUserWinLossList(ctx context.Context, req GetUserWinLossListReq) (GetUserWinLossListResp, error) {
	if req.Uid == 0 || (req.StartDate == nil) != (req.EndDate == nil) {
		return GetUserWinLossListResp{}, consts.ErrInvalidRecord
	}
	if req.StartDate == nil {
		return s.getFullSnapshot(ctx, req.Uid)
	}
	if _, err := parsePlayDate(*req.StartDate); err != nil {
		return GetUserWinLossListResp{}, consts.ErrInvalidRecord
	}
	if _, err := parsePlayDate(*req.EndDate); err != nil || *req.StartDate < consts.MinRecordDate || *req.StartDate > *req.EndDate {
		return GetUserWinLossListResp{}, consts.ErrInvalidRecord
	}
	rows, err := dao.NewUserWinLossDao().QueryByDateRange(ctx, req.Uid, *req.StartDate, *req.EndDate)
	if err != nil {
		return GetUserWinLossListResp{}, err
	}
	return GetUserWinLossListResp{Items: userWinLossItems(rows)}, nil
}

func (s *UserWinLossService) writeUserWinLoss(ctx context.Context, req SaveUserWinLossReq, day time.Time) error {
	userDao := dao.NewUserDao()
	// 首个查询为锁定读，不创建旧一致性快照；同用户保存取得用户行锁后再写入。
	user, err := userDao.QueryOneForUpdate(ctx, req.Uid)
	if err != nil {
		return err
	}
	if user == nil {
		return consts.ErrUnauthorized
	}
	recordsDao := dao.NewUserWinLossDao()
	if err := recordsDao.UpsertByUidAndDate(ctx, dao.UpsertUserWinLossDto{Uid: req.Uid, PlayDate: day, Amount: int32(req.Amount)}); err != nil {
		return err
	}
	rows, err := recordsDao.QueryByUid(ctx, req.Uid)
	if err != nil {
		return err
	}
	_, err = userDao.UpdateById(ctx, req.Uid, map[string]any{"win_loss_hash": CalculateUserWinLossHash(rows)})
	return err
}

func (s *UserWinLossService) getFullSnapshot(ctx context.Context, uid uint64) (GetUserWinLossListResp, error) {
	snapshot, err := dao.NewUserWinLossSnapshotDao().QueryByUid(ctx, uid)
	if err != nil {
		return GetUserWinLossListResp{}, err
	}
	if snapshot == nil {
		return GetUserWinLossListResp{}, consts.ErrUnauthorized
	}
	if err := model.ValidateWinLossHash(snapshot.WinLossHash); err != nil {
		return GetUserWinLossListResp{}, consts.ErrInvalidSnapshot
	}
	return GetUserWinLossListResp{Items: userWinLossItems(snapshot.Records), WinLossHash: &snapshot.WinLossHash}, nil
}

func readUserWinLossHash(ctx context.Context, uid uint64) (string, error) {
	if uid == 0 {
		return "", consts.ErrUnauthorized
	}
	user, err := dao.NewUserDao().QueryOne(ctx, map[string]any{"id": uid})
	if err != nil {
		return "", err
	}
	if user == nil {
		return "", consts.ErrUnauthorized
	}
	if err := model.ValidateWinLossHash(user.WinLossHash); err != nil {
		return "", consts.ErrInvalidSnapshot
	}
	return user.WinLossHash, nil
}

func parsePlayDate(value string) (time.Time, error) {
	day, err := time.ParseInLocation("2006-01-02", value, utils.BeijingLocation())
	if err != nil || day.Year() < 1 || day.Format("2006-01-02") != value {
		return time.Time{}, consts.ErrInvalidRecord
	}
	return day, nil
}

func userWinLossItems(rows []model.UserWinLoss) []UserWinLossItem {
	items := make([]UserWinLossItem, 0, len(rows))
	for _, row := range rows {
		item := UserWinLossItem{
			PlayDate: row.PlayDate.Format("2006-01-02"),
			Amount:   row.Amount,
		}
		items = append(items, item)
	}
	return items
}

// CalculateUserWinLossHash与前端、导入工具共用规范：日期升序、日期|整数金额及换行。
// 包含零元行和更早历史，不包含ID和审计时间，不修改传入切片。
func CalculateUserWinLossHash(rows []model.UserWinLoss) string {
	ordered := slices.Clone(rows)
	slices.SortFunc(ordered, func(left, right model.UserWinLoss) int {
		return strings.Compare(left.PlayDate.Format("2006-01-02"), right.PlayDate.Format("2006-01-02"))
	})
	digest := sha256.New()
	for _, row := range ordered {
		fmt.Fprintf(digest, "%s|%d\n", row.PlayDate.Format("2006-01-02"), row.Amount)
	}
	return hex.EncodeToString(digest.Sum(nil))
}

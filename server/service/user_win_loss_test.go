package service

import (
	"context"
	"errors"
	"regexp"
	"testing"
	"time"

	"github.com/31exist/majiang/server/consts"
	"github.com/31exist/majiang/server/database/model"
	"github.com/31exist/majiang/server/utils"
	"github.com/31exist/majiang/server/utils/ctx_param"
	"github.com/DATA-DOG/go-sqlmock"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestCalculateUserWinLossHashCanonical(t *testing.T) {
	rows := []model.UserWinLoss{
		{Id: 10, Uid: 4, PlayDate: testDay(t, "2026-12-12"), Amount: 0},
		{Id: 12, Uid: 4, PlayDate: testDay(t, "2025-12-31"), Amount: -200},
		{Id: 11, Uid: 4, PlayDate: testDay(t, "2026-02-28"), Amount: 300},
	}
	const expected = "d4cb81c2783a223d4f1eabad36f301981ec9e5f523944445e98357cafeda4615"
	if got := CalculateUserWinLossHash(rows); got != expected {
		t.Fatal("摘要必须包含历史、零元和规范换行", got)
	}
	if rows[0].Amount != 0 || rows[1].Amount != -200 {
		t.Fatal("摘要计算不能重排调用方的切片")
	}
	rows[0].Id = 999
	rows[0].UpdateAt = time.Now()
	if CalculateUserWinLossHash(rows) != expected {
		t.Fatal("ID和审计时间不参与摘要")
	}
	if CalculateUserWinLossHash(nil) != model.EmptyWinLossHash || CalculateUserWinLossHash(rows[:1]) == model.EmptyWinLossHash {
		t.Fatal("实际零元记录不能当空账本")
	}
}

func TestSaveUserWinLossLocksUserAndWritesHashInTransaction(t *testing.T) {
	ctx, mock := userWinLossMock(t)
	mock.ExpectBegin()
	mock.ExpectQuery(regexp.QuoteMeta("SELECT * FROM `user` WHERE id = ? LIMIT ? FOR UPDATE")).WithArgs(uint64(7), 1).WillReturnRows(sqlmock.NewRows([]string{"id", "win_loss_hash"}).AddRow(7, "old-hash-recomputed"))
	day := testDay(t, "2026-01-01")
	mock.ExpectExec("INSERT INTO user_win_loss").WillReturnResult(sqlmock.NewResult(11, 1))
	rows := []model.UserWinLoss{{PlayDate: testDay(t, "2025-12-31"), Amount: -200}, {PlayDate: day, Amount: 0}}
	mock.ExpectQuery("SELECT .* FROM `user_win_loss`").WillReturnRows(sqlmock.NewRows([]string{"id", "uid", "play_date", "amount"}).AddRow(9, 7, rows[0].PlayDate, -200).AddRow(11, 7, day, 0))
	mock.ExpectExec(regexp.QuoteMeta("UPDATE `user` SET `win_loss_hash`=? WHERE id = ?")).WithArgs(CalculateUserWinLossHash(rows), uint64(7)).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()
	if _, err := NewUserWinLossService().SaveUserWinLoss(ctx, SaveUserWinLossReq{Uid: 7, PlayDate: "2026-01-01", Amount: 0}); err != nil {
		t.Fatal(err)
	}
}

func TestSaveUserWinLossFailureRollsBack(t *testing.T) {
	ctx, mock := userWinLossMock(t)
	mock.ExpectBegin()
	mock.ExpectQuery("SELECT .* FROM `user`.*FOR UPDATE").WillReturnRows(sqlmock.NewRows([]string{"id", "win_loss_hash"}).AddRow(7, model.EmptyWinLossHash))
	mock.ExpectExec("INSERT INTO user_win_loss").WillReturnError(errors.New("write failed"))
	mock.ExpectRollback()
	_, err := NewUserWinLossService().SaveUserWinLoss(ctx, SaveUserWinLossReq{Uid: 7, PlayDate: "2026-01-01", Amount: -200})
	if err == nil {
		t.Fatal("写入失败不能成功返回或提交摘要")
	}
}

func TestGetFullSnapshotUsesOneStatement(t *testing.T) {
	ctx, mock := userWinLossMock(t)
	day := testDay(t, "2026-01-01")
	historyDay := testDay(t, "2025-12-31")
	updatedAt := day.Add(123 * time.Millisecond)
	hash := CalculateUserWinLossHash([]model.UserWinLoss{{PlayDate: historyDay, Amount: -200}, {PlayDate: day, Amount: 0}})
	raw := hash
	rows := sqlmock.NewRows([]string{"win_loss_hash", "id", "play_date", "amount", "update_at"}).
		AddRow(raw, "18446744073709551614", historyDay, -200, updatedAt).
		AddRow(raw, "18446744073709551615", day, 0, updatedAt)
	mock.ExpectQuery(regexp.QuoteMeta(fullSnapshotQuery)).WithArgs(uint64(7)).WillReturnRows(rows)
	result, err := NewUserWinLossService().GetUserWinLossList(ctx, GetUserWinLossListReq{Uid: 7})
	if err != nil || result.WinLossHash == nil || len(result.Items) != 2 {
		t.Fatal("完整快照应只发一次查询并同时带回stat与真实记录", result, err)
	}
	if *result.WinLossHash != hash {
		t.Fatal("返回摘要必须等于用户表中已保存的值", result.WinLossHash)
	}
	if result.Items[0].PlayDate != "2025-12-31" || result.Items[0].Amount != -200 || result.Items[1].Amount != 0 {
		t.Fatal("完整快照必须保留大ID、更早历史、负数与实际0元记录", result.Items)
	}
}

func TestGetFullSnapshotDistinguishesEmptyLedgerAndMissingUser(t *testing.T) {
	for _, exists := range []bool{true, false} {
		name := "missing-user"
		if exists {
			name = "empty-ledger"
		}
		t.Run(name, func(t *testing.T) {
			ctx, mock := userWinLossMock(t)
			raw := model.EmptyWinLossHash
			rows := sqlmock.NewRows([]string{"win_loss_hash", "id", "play_date", "amount", "update_at"})
			if exists {
				rows.AddRow(raw, nil, nil, nil, nil)
			}
			mock.ExpectQuery(regexp.QuoteMeta(fullSnapshotQuery)).WithArgs(uint64(7)).WillReturnRows(rows)
			result, err := NewUserWinLossService().GetUserWinLossList(ctx, GetUserWinLossListReq{Uid: 7})
			if !exists {
				if !errors.Is(err, consts.ErrUnauthorized) {
					t.Fatal("不存在的用户不能伪装为空账本", err)
				}
				return
			}
			if err != nil || result.WinLossHash == nil || result.Items == nil || len(result.Items) != 0 {
				t.Fatal("空快照仍需非null items和对应的stat", result, err)
			}
		})
	}
}

func TestGetFullSnapshotReadFailureDoesNotReturnEmptySuccess(t *testing.T) {
	for _, name := range []string{"query-error", "row-error", "invalid-meta", "invalid-joined-record"} {
		t.Run(name, func(t *testing.T) {
			ctx, mock := userWinLossMock(t)
			expected := mock.ExpectQuery(regexp.QuoteMeta(fullSnapshotQuery)).WithArgs(uint64(7))
			if name == "query-error" {
				expected.WillReturnError(errors.New("query failed"))
			} else {
				raw := model.EmptyWinLossHash
				if name == "invalid-meta" {
					raw = "broken"
				}
				rows := sqlmock.NewRows([]string{"win_loss_hash", "id", "play_date", "amount", "update_at"})
				if name == "invalid-joined-record" {
					rows.AddRow(raw, 1, nil, 0, testDay(t, "2026-01-01"))
				} else {
					rows.AddRow(raw, nil, nil, nil, nil)
				}
				if name == "row-error" {
					rows.RowError(0, errors.New("stream interrupted"))
				}
				expected.WillReturnRows(rows)
			}
			result, err := NewUserWinLossService().GetUserWinLossList(ctx, GetUserWinLossListReq{Uid: 7})
			if err == nil || result.WinLossHash != nil {
				t.Fatal("读取或解析失败不能成功返回空账本", result, err)
			}
		})
	}
}

func TestGetRangeQueriesOnlyDailyRows(t *testing.T) {
	ctx, mock := userWinLossMock(t)
	start, end := "2026-01-01", "2099-01-01"
	mock.ExpectQuery(regexp.QuoteMeta("SELECT * FROM `user_win_loss` WHERE uid = ? AND play_date >= ? AND play_date <= ? ORDER BY play_date ASC")).WithArgs(uint64(7), start, end).WillReturnRows(sqlmock.NewRows([]string{"id", "uid", "play_date", "amount", "update_at"}).AddRow(1, 7, testDay(t, "2026-01-01"), 0, testDay(t, "2026-01-01")))
	result, err := NewUserWinLossService().GetUserWinLossList(ctx, GetUserWinLossListReq{Uid: 7, StartDate: &start, EndDate: &end})
	if err != nil || result.WinLossHash != nil || len(result.Items) != 1 || result.Items[0].Amount != 0 {
		t.Fatal("区间读取不能查元信息，未来范围仅返回实际行", result, err)
	}
}

func TestGetMetaDoesNotReadDetails(t *testing.T) {
	ctx, mock := userWinLossMock(t)
	raw := model.EmptyWinLossHash
	mock.ExpectQuery("SELECT .* FROM `user`").WithArgs(uint64(7), 1).WillReturnRows(sqlmock.NewRows([]string{"id", "win_loss_hash"}).AddRow(7, raw))
	result, err := NewUserWinLossService().GetUserWinLossHash(ctx, GetUserWinLossHashReq{Uid: 7})
	if err != nil || result.WinLossHash != model.EmptyWinLossHash {
		t.Fatal(result, err)
	}
}

func TestInvalidDateAndAmountNeverQueryDatabase(t *testing.T) {
	ctx, _ := userWinLossMock(t)
	for _, req := range []SaveUserWinLossReq{
		{Uid: 7, PlayDate: "2025-12-31", Amount: 1},
		{Uid: 7, PlayDate: "2026-02-29", Amount: 1},
		{Uid: 7, PlayDate: "2099-01-01", Amount: 1},
		{Uid: 7, PlayDate: "2026-01-01", Amount: -100000},
		{Uid: 7, PlayDate: "2026-01-01", Amount: 100000},
	} {
		if _, err := NewUserWinLossService().SaveUserWinLoss(ctx, req); !errors.Is(err, consts.ErrInvalidRecord) {
			t.Fatal("日期/金额越界必须在SQL前拒绝", req, err)
		}
	}
	empty, start, invalid := "", "2026-01-01", "2026-02-29"
	for _, req := range []GetUserWinLossListReq{
		{Uid: 7, StartDate: &start},
		{Uid: 7, StartDate: &empty, EndDate: &empty},
		{Uid: 7, StartDate: &start, EndDate: &invalid},
	} {
		if _, err := NewUserWinLossService().GetUserWinLossList(ctx, req); !errors.Is(err, consts.ErrInvalidRecord) {
			t.Fatal("显式空参数不能扩大为全量查询", req, err)
		}
	}
}

const fullSnapshotQuery = "SELECT u.win_loss_hash, r.id, r.play_date, r.amount, r.update_at " +
	"FROM `user` AS u LEFT JOIN user_win_loss AS r ON r.uid = u.id " +
	"WHERE u.id = ? ORDER BY r.play_date ASC"

func userWinLossMock(t *testing.T) (context.Context, sqlmock.Sqlmock) {
	t.Helper()
	pool, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	database, err := gorm.Open(mysql.New(mysql.Config{Conn: pool, SkipInitializeWithVersion: true}), &gorm.Config{DisableAutomaticPing: true, Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		pool.Close()
	})
	return ctx_param.WithDatabase(context.Background(), database), mock
}

func testDay(t *testing.T, value string) time.Time {
	t.Helper()
	date, err := time.ParseInLocation("2006-01-02", value, utils.BeijingLocation())
	if err != nil {
		t.Fatal(err)
	}
	return date
}

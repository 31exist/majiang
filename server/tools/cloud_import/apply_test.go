package main

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestImportTransactionWritesNewSchemaAndVerifiesBeforeCommit(t *testing.T) {
	database, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	source := cloudFixture(t)
	mock.ExpectBegin()
	for _, table := range []string{"user", "user_session", "user_win_loss"} {
		mock.ExpectQuery(regexp.QuoteMeta("SELECT COUNT(*) FROM `" + table + "`")).WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))
	}
	openid2Uid := map[string]int64{}
	for index, user := range source.Users {
		uid := int64(index + 1)
		openid2Uid[user.OpenId] = uid
		raw := user.WinLossHash
		mock.ExpectExec(regexp.QuoteMeta("INSERT INTO `user` (`open_id`,`win_loss_hash`,`create_at`,`update_at`) VALUES (?,?,?,?)")).WithArgs(user.OpenId, raw, "2025-01-01 08:00:00.123", "2025-01-01 08:00:00.456").WillReturnResult(sqlmock.NewResult(uid, 1))
	}
	for _, record := range source.Records {
		mock.ExpectExec(regexp.QuoteMeta("INSERT INTO `user_win_loss` (`uid`,`play_date`,`amount`,`create_at`,`update_at`) VALUES (?,?,?,?,?)")).WithArgs(openid2Uid[record.OpenId], record.PlayDate, record.Amount, "2025-01-01 08:00:00.123", "2025-01-01 08:00:00.456").WillReturnResult(sqlmock.NewResult(1, 1))
	}
	expectReadback(t, mock, source, openid2Uid)
	mock.ExpectCommit()
	tx, err := database.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := importTransaction(context.Background(), tx, source); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestImportTransactionRejectsNonemptyTargetBeforeWriting(t *testing.T) {
	database, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	mock.ExpectBegin()
	mock.ExpectQuery(regexp.QuoteMeta("SELECT COUNT(*) FROM `user`")).WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(1))
	mock.ExpectRollback()
	tx, _ := database.BeginTx(context.Background(), nil)
	if err := importTransaction(context.Background(), tx, cloudFixture(t)); err == nil || !strings.Contains(err.Error(), "不为空") {
		t.Fatal("非空目标禁止覆盖", err)
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestImportTransactionWriteFailureRollsBackWithoutSkipping(t *testing.T) {
	database, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	mock.ExpectBegin()
	for _, table := range []string{"user", "user_session", "user_win_loss"} {
		mock.ExpectQuery(regexp.QuoteMeta("SELECT COUNT(*) FROM `" + table + "`")).WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))
	}
	mock.ExpectExec("INSERT INTO `user`").WillReturnError(errors.New("fixture database failure"))
	mock.ExpectRollback()
	tx, _ := database.BeginTx(context.Background(), nil)
	if err := importTransaction(context.Background(), tx, cloudFixture(t)); err == nil || !strings.Contains(err.Error(), "事务回滚") {
		t.Fatal(err)
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestReadCommittedDatasetUsesIndependentTransaction(t *testing.T) {
	database, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	source := cloudFixture(t)
	mock.ExpectBegin()
	expectReadback(t, mock, source, map[string]int64{"Case_OpenId": 1, "Empty_OpenId": 2, "case_OpenId": 3})
	mock.ExpectCommit()
	actual, err := readCommittedDataset(context.Background(), database, expectedAppId)
	if err != nil {
		t.Fatal(err)
	}
	if err := CompareDatasets(source, actual); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestDatabaseExecutionConfirmationAndErrorsDoNotExposeDsn(t *testing.T) {
	for _, test := range []struct{ dsn, name string }{
		{"", "majiang_import_test"}, {"private-user:private-password@tcp(127.0.0.1:3306)/different", "majiang_import_test"},
		{"private-user:private-password@tcp(127.0.0.1:3306)/mysql", "mysql"},
		{"private-user:private-password@tcp(127.0.0.1:3306)/quelizhuo", "quelizhuo"},
		{"private-password-is-not-valid-dsn", "majiang_import_test"},
	} {
		err := validateDatabase(test.dsn, test.name)
		if err == nil || strings.Contains(err.Error(), "private-password") || strings.Contains(err.Error(), "private-user") {
			t.Fatal("确认失败且不输出凭据", err)
		}
	}
	if err := validateDatabase("private-user:private-password@tcp(127.0.0.1:3306)/majiang_import_test", "majiang_import_test"); err != nil {
		t.Fatal(err)
	}
	source := cloudFixture(t)
	source.Users[0].WinLossHash = emptyLedgerHash
	if err := ApplySource(context.Background(), source, "this-is-never-dialed", "majiang_import_test"); err == nil || !strings.Contains(err.Error(), "元数据") && !strings.Contains(err.Error(), "win_loss_hash") {
		t.Fatal("无效计划应在连接前拒绝", err)
	}
}

func expectReadback(t *testing.T, mock sqlmock.Sqlmock, source Dataset, openid2Uid map[string]int64) {
	t.Helper()
	users := sqlmock.NewRows([]string{"id", "open_id", "win_loss_hash", "create_at", "update_at"})
	for _, user := range source.Users {
		raw := user.WinLossHash
		users.AddRow(openid2Uid[user.OpenId], []byte(user.OpenId), raw, time.UnixMilli(user.CreateAt).In(beijing), time.UnixMilli(user.UpdateAt).In(beijing))
	}
	mock.ExpectQuery(regexp.QuoteMeta("SELECT id,open_id,win_loss_hash,create_at,update_at FROM `user` ORDER BY id")).WillReturnRows(users)
	records := sqlmock.NewRows([]string{"uid", "play_date", "amount", "create_at", "update_at"})
	for _, record := range source.Records {
		date, err := time.ParseInLocation("2006-01-02", record.PlayDate, beijing)
		if err != nil {
			t.Fatal(err)
		}
		records.AddRow(openid2Uid[record.OpenId], date, record.Amount, time.UnixMilli(record.CreateAt).In(beijing), time.UnixMilli(record.UpdateAt).In(beijing))
	}
	mock.ExpectQuery(regexp.QuoteMeta("SELECT uid,play_date,amount,create_at,update_at FROM `user_win_loss` ORDER BY uid,play_date")).WillReturnRows(records)
}

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	jsoniter "github.com/json-iterator/go"
)

func TestReadCloudPreservesSignedAmountsIdentityTimesAndHistory(t *testing.T) {
	data := cloudFixture(t)
	if len(data.Users) != 3 || len(data.Records) != 3 {
		t.Fatalf("数量不符: %+v", data)
	}
	users := map[string]ImportUser{}
	for _, user := range data.Users {
		users[user.OpenId] = user
	}
	if users["Case_OpenId"].WinLoseHash != "68e20c95708be86c7c255c23d23b4022c3a0fe714353166f8dabad9fd837cbb5" {
		t.Fatal("必须按完整历史计算摘要", users["Case_OpenId"])
	}
	if users["case_OpenId"].WinLoseHash != "403be5b3c2a20ab4b58d012092041bdda4c53322008d19e5aa90e5f12bddedf4" {
		t.Fatal("大小写身份或有效零元记录丢失")
	}
	if users["Empty_OpenId"].WinLoseHash != emptyLedgerHash {
		t.Fatal("空用户应保留")
	}
	if data.Records[0].PlayDate != "2024-02-29" || data.Records[0].Amount != 200 || data.Records[1].Amount != -90 || data.Records[2].Amount != 0 {
		t.Fatal("历史、正负金额或零值不符", data.Records)
	}
	if data.Records[0].CreateAt != 1735689600123 || data.Records[0].UpdateAt != 1735689600456 {
		t.Fatal("毫秒时间不得重写")
	}
	if err := validateDataset(data, fixtureNow()); err != nil {
		t.Fatal(err)
	}
	report, err := BuildReport(data)
	if err != nil {
		t.Fatal(err)
	}
	if report.RecordCount != 3 || report.TotalNet != 110 || report.TotalAmount != 290 || report.ZeroCount != 1 || report.WinCount != 1 || report.LossCount != 1 {
		t.Fatalf("汇总应按原整数金额计算: %+v", report.Totals)
	}
	if len(report.Years) != 3 || report.Years[0].Period != "2024" || report.Years[0].TotalNet != 200 || report.Years[2].TotalNet != -90 {
		t.Fatal("年度对账不符", report.Years)
	}
	raw, _ := jsoniter.Marshal(report)
	if strings.Contains(string(raw), "Case_OpenId") || strings.Contains(string(raw), "case_OpenId") {
		t.Fatal("普通报告不应出现真实OpenID")
	}
}

func TestReadCloudRejectsInvalidSourceWithoutSilentRepair(t *testing.T) {
	tests := []struct {
		name   string
		change func([]map[string]any, []map[string]any) ([]map[string]any, []map[string]any)
	}{
		{"重复用户", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { return append(u, u[0]), r }},
		{"重复日期", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { return u, append(r, r[0]) }},
		{"没有输赢", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { delete(r[0], "isWin"); return u, r }},
		{"数字输赢", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { r[0]["isWin"] = 1; return u, r }},
		{"负绝对金额", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { r[0]["amount"] = -1; return u, r }},
		{"金额小数", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { r[0]["amount"] = 1.5; return u, r }},
		{"金额超限", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { r[0]["amount"] = 100000; return u, r }},
		{"金额字符串", func(u, r []map[string]any) ([]map[string]any, []map[string]any) { r[0]["amount"] = "200"; return u, r }},
		{"日期无效", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			r[0]["date"] = "2025-02-29"
			return u, r
		}},
		{"未来日期", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			r[0]["date"] = "2026-12-13"
			return u, r
		}},
		{"身份空格", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			u[0]["_openid"] = "Case OpenId"
			return u, r
		}},
		{"时间缺失", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			delete(r[0], "updatedAt")
			return u, r
		}},
		{"时间为秒", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			r[0]["createdAt"] = 1735689600
			return u, r
		}},
		{"时间倒退", func(u, r []map[string]any) ([]map[string]any, []map[string]any) {
			r[0]["updatedAt"] = 1735689600122
			return u, r
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			users, records := cloudRows()
			users, records = test.change(users, records)
			req := writeCloud(t, users, records)
			req.AllowDerivedUsers = true
			if _, err := ReadCloud(req); err == nil {
				t.Fatal("异常源数据应拒绝，不得跳过、补零或覆盖")
			}
		})
	}
	req := writeCloud(t, []map[string]any{}, []map[string]any{})
	req.AppId = "wx0123456789abcdef"
	if _, err := ReadCloud(req); err == nil {
		t.Fatal("应拒绝不同AppID")
	}
}

func TestDerivedUsersNeedExplicitFlagAndReport(t *testing.T) {
	_, records := cloudRows()
	records = []map[string]any{records[0], records[1]}
	records[1]["createdAt"] = int64(1735689600001)
	records[1]["updatedAt"] = int64(1735689600999)
	req := writeCloud(t, []map[string]any{}, records)
	if _, err := ReadCloud(req); err == nil || !strings.Contains(err.Error(), "--allow-derived-users") {
		t.Fatal("缺失users默认必须拒绝", err)
	}
	req.AllowDerivedUsers = true
	data, err := ReadCloud(req)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Users) != 1 || !data.Users[0].Derived || data.Users[0].CreateAt != 1735689600001 || data.Users[0].UpdateAt != 1735689600999 {
		t.Fatal("推导必须明确标记并保留最早/最晚真实时间", data.Users)
	}
	report, _ := BuildReport(data)
	if report.DerivedUserCount != 1 || !report.Users[0].DerivedUser {
		t.Fatal("必须报告推导用户")
	}
}

func TestReadRowsArrayWrapperJsonlAndStrictErrors(t *testing.T) {
	tests := []struct {
		raw   string
		valid bool
		count int
	}{
		{`[]`, true, 0}, {`{"records":[]}`, true, 0}, {"{\"amount\":0}\n{\"amount\":1}\n", true, 2},
		{`[{"amount":0},{"amount":1}]`, true, 2},
		{`[{"amount":1,"amount":2}]`, false, 0}, {`{"records":[] ,"records":[]}`, false, 0},
		{`[] {}`, false, 0}, {`{"records":{}}`, false, 0}, {`[null]`, false, 0},
		{"{\"amount\":0}\n{\"amount\":", false, 0}, {`[{"amount":NaN}]`, false, 0}, {`[{"amount":0}`, false, 0},
	}
	for _, test := range tests {
		t.Run(test.raw, func(t *testing.T) {
			file := filepath.Join(t.TempDir(), "records.json")
			if err := os.WriteFile(file, []byte(test.raw), 0600); err != nil {
				t.Fatal(err)
			}
			rows, err := readRows(file, "records")
			if test.valid && (err != nil || len(rows) != test.count) {
				t.Fatalf("%v rows=%d", err, len(rows))
			}
			if !test.valid && err == nil {
				t.Fatal("损坏、重复或多余内容必须拒绝")
			}
		})
	}
}

func TestLedgerHashHasIndependentGoldenAndKeepsZeroRow(t *testing.T) {
	records := []ImportRecord{{PlayDate: "2026-10-23", Amount: -90}, {PlayDate: "2024-02-29", Amount: 200}}
	if got := ledgerHash(records); got != "68e20c95708be86c7c255c23d23b4022c3a0fe714353166f8dabad9fd837cbb5" {
		t.Fatal(got)
	}
	if ledgerHash(nil) != emptyLedgerHash {
		t.Fatal("空摘要不符")
	}
	if ledgerHash([]ImportRecord{{PlayDate: "2025-12-31", Amount: 0}}) != "403be5b3c2a20ab4b58d012092041bdda4c53322008d19e5aa90e5f12bddedf4" {
		t.Fatal("有效0行必须参与摘要")
	}
	if records[0].PlayDate != "2026-10-23" {
		t.Fatal("摘要不应重排调用方原切片")
	}
}

func TestDatasetHashIsStableAndDoesNotMutateCaller(t *testing.T) {
	source := cloudFixture(t)
	target := cloneDataset(t, source)
	target.Users[0], target.Users[2] = target.Users[2], target.Users[0]
	target.Records[0], target.Records[2] = target.Records[2], target.Records[0]
	before, _ := jsoniter.Marshal(target)
	if err := CompareDatasets(source, target); err != nil {
		t.Fatal("文件顺序与新库ID不影响逻辑相等", err)
	}
	after, _ := jsoniter.Marshal(target)
	if string(before) != string(after) {
		t.Fatal("计算摘要不应原地修改计划")
	}
	target.Records[0].UpdateAt++
	if err := CompareDatasets(source, target); err == nil {
		t.Fatal("必须发现单条毫秒变化")
	}
}

func TestHashIsScalarAndStrict(t *testing.T) {
	for _, raw := range []any{emptyLedgerHash, []byte(emptyLedgerHash)} {
		if h, e := decodeWinLoseHash(raw); e != nil || h != emptyLedgerHash {
			t.Fatal(h, e)
		}
	}
	for _, raw := range []any{nil, 1, "", "BAD", strings.Repeat("F", 64), map[string]any{"hash": emptyLedgerHash}} {
		if _, e := decodeWinLoseHash(raw); e == nil {
			t.Fatal("非标量摘要未拒绝", raw)
		}
	}
}

func TestMysqlTimestampPreservesBeijingAndMilliseconds(t *testing.T) {
	for _, raw := range []string{"2025-01-01 08:00:00.123", "2025-01-01T00:00:00.123Z", "2025-01-01T08:00:00.123+08:00"} {
		got, err := mysqlTimestamp(raw)
		if err != nil || got != 1735689600123 {
			t.Fatal(raw, got, err)
		}
	}
	if formatTimestamp(1735689600123) != "2025-01-01 08:00:00.123" {
		t.Fatal("不能以UTC裸字符串存入北京时间DATETIME")
	}
	for _, raw := range []any{"2025-01-01 08:00:00.123456", "2025-02-29 08:00:00.123", "9999-12-31T23:59:59.999Z", 1735689600123, nil} {
		if _, err := mysqlTimestamp(raw); err == nil {
			t.Fatal("不精确或无效时间必须拒绝", raw)
		}
	}
}

func TestRunIsOfflineByDefaultAndWritesPrivateOutputs(t *testing.T) {
	users, records := cloudRows()
	req := writeCloud(t, users, records)
	reportPath, planPath := filepath.Join(t.TempDir(), "report.json"), filepath.Join(t.TempDir(), "plan.json")
	args := []string{"--users", req.UsersPath, "--records", req.RecordsPath, "--report", reportPath, "--plan", planPath}
	if err := run(args); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{reportPath, planPath} {
		info, err := os.Stat(file)
		if err != nil || info.Mode().Perm() != 0600 {
			t.Fatal("输出必须私密", info, err)
		}
	}
	reportRaw, _ := os.ReadFile(reportPath)
	if strings.Contains(string(reportRaw), "Case_OpenId") {
		t.Fatal("报告泄露身份")
	}
	if err := run(args); err == nil {
		t.Fatal("已有计划/报告不允许覆盖")
	}
	if err := run([]string{"--users", req.UsersPath, "--records", req.RecordsPath, "--apply", "--expected-sha256", strings.Repeat("0", 64), "--confirm-database", "fake_import_test"}); err == nil || !strings.Contains(err.Error(), "--expected-sha256") {
		t.Fatal("SHA不匹配必须在连接数据库之前拒绝", err)
	}
}

func fixtureNow() time.Time { return time.Date(2026, 12, 12, 12, 0, 0, 0, beijing) }
func cloudRows() ([]map[string]any, []map[string]any) {
	users := []map[string]any{
		{"_openid": "Case_OpenId", "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
		{"_openid": "case_OpenId", "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
		{"_openid": "Empty_OpenId", "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
	}
	records := []map[string]any{
		{"_openid": "Case_OpenId", "date": "2024-02-29", "amount": 200, "isWin": true, "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
		{"_openid": "Case_OpenId", "date": "2026-10-23", "amount": 90, "isWin": false, "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
		{"_openid": "case_OpenId", "date": "2025-12-31", "amount": 0, "isWin": false, "createdAt": int64(1735689600123), "updatedAt": int64(1735689600456)},
	}
	return users, records
}
func writeCloud(t *testing.T, users, records []map[string]any) ReadCloudReq {
	t.Helper()
	dir := t.TempDir()
	userFile, recordFile := filepath.Join(dir, "users.json"), filepath.Join(dir, "records.json")
	for file, value := range map[string]any{userFile: users, recordFile: records} {
		raw, err := jsoniter.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	return ReadCloudReq{UsersPath: userFile, RecordsPath: recordFile, AppId: expectedAppId, Now: fixtureNow()}
}
func cloudFixture(t *testing.T) Dataset {
	t.Helper()
	users, records := cloudRows()
	data, err := ReadCloud(writeCloud(t, users, records))
	if err != nil {
		t.Fatal(err)
	}
	return data
}
func cloneDataset(t *testing.T, data Dataset) Dataset {
	t.Helper()
	raw, err := jsoniter.Marshal(data)
	if err != nil {
		t.Fatal(err)
	}
	var copy Dataset
	if err := jsoniter.Unmarshal(raw, &copy); err != nil {
		t.Fatal(err)
	}
	return copy
}

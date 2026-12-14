package main

import (
	"os"
	"path/filepath"
	"testing"

	jsoniter "github.com/json-iterator/go"
)

func TestMysqlExportVerifiesExactSignedHistoryAndMetadata(t *testing.T) {
	source := cloudFixture(t)
	target, err := ReadMysqlExport(writeMysqlExport(t, mysqlExportFixture()), fixtureNow())
	if err != nil {
		t.Fatal(err)
	}
	if err := CompareDatasets(source, target); err != nil {
		t.Fatal("目标自增ID不同不影响逐条逻辑对账", err)
	}
	if target.Users[2].OpenId != "case_OpenId" {
		t.Fatal("大整数和大小写身份不得损失")
	}
}

func TestMysqlExportRejectsCorruptionOrComparisonMismatch(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(map[string]any)
	}{
		{"金额符号", func(export map[string]any) { export["records"].([]map[string]any)[1]["amount"] = 90 }},
		{"丢失零元", func(export map[string]any) { export["records"] = export["records"].([]map[string]any)[:2] }},
		{"元数据摘要", func(export map[string]any) {
			export["users"].([]map[string]any)[0]["win_loss_hash"] = emptyLedgerHash
		}},
		{"元数据摘要", func(export map[string]any) {
			export["users"].([]map[string]any)[0]["win_loss_hash"] = emptyLedgerHash
		}},
		{"重复日期", func(export map[string]any) {
			records := export["records"].([]map[string]any)
			export["records"] = append(records, records[0])
		}},
		{"用户归属", func(export map[string]any) { export["records"].([]map[string]any)[0]["uid"] = "999" }},
		{"重复身份", func(export map[string]any) { export["users"].([]map[string]any)[1]["open_id"] = "Case_OpenId" }},
		{"时间偏移八小时", func(export map[string]any) {
			export["records"].([]map[string]any)[0]["update_at"] = "2025-01-01T08:00:00.456Z"
		}},
		{"毫秒变化", func(export map[string]any) {
			export["records"].([]map[string]any)[0]["update_at"] = "2025-01-01 08:00:00.457"
		}},
		{"缺失时间", func(export map[string]any) { delete(export["records"].([]map[string]any)[0], "create_at") }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			export := mysqlExportFixture()
			test.mutate(export)
			target, err := ReadMysqlExport(writeMysqlExport(t, export), fixtureNow())
			if err == nil {
				err = CompareDatasets(cloudFixture(t), target)
			}
			if err == nil {
				t.Fatal("必须发现目标与源的逐条差异")
			}
		})
	}
}

func TestMysqlExportRejectsObjectHash(t *testing.T) {
	export := mysqlExportFixture()
	export["users"].([]map[string]any)[0]["win_loss_hash"] = map[string]any{"hash": emptyLedgerHash}
	if _, err := ReadMysqlExport(writeMysqlExport(t, export), fixtureNow()); err == nil {
		t.Fatal("摘要不能是JSON对象")
	}
}

func mysqlExportFixture() map[string]any {
	return map[string]any{
		"users": []map[string]any{
			{"id": "9007199254740993", "open_id": "Case_OpenId", "win_loss_hash": "68e20c95708be86c7c255c23d23b4022c3a0fe714353166f8dabad9fd837cbb5", "create_at": "2025-01-01 08:00:00.123", "update_at": "2025-01-01 08:00:00.456"},
			{"id": "9007199254740994", "open_id": "case_OpenId", "win_loss_hash": "403be5b3c2a20ab4b58d012092041bdda4c53322008d19e5aa90e5f12bddedf4", "create_at": "2025-01-01T00:00:00.123Z", "update_at": "2025-01-01T08:00:00.456+08:00"},
			{"id": "9007199254740995", "open_id": "Empty_OpenId", "win_loss_hash": emptyLedgerHash, "create_at": "2025-01-01 08:00:00.123", "update_at": "2025-01-01 08:00:00.456"},
		},
		"records": []map[string]any{
			{"uid": "9007199254740993", "play_date": "2024-02-29", "amount": 200, "create_at": "2025-01-01 08:00:00.123", "update_at": "2025-01-01 08:00:00.456"},
			{"uid": "9007199254740993", "play_date": "2026-10-23", "amount": -90, "create_at": "2025-01-01 08:00:00.123", "update_at": "2025-01-01 08:00:00.456"},
			{"uid": "9007199254740994", "play_date": "2025-12-31", "amount": 0, "create_at": "2025-01-01 08:00:00.123", "update_at": "2025-01-01 08:00:00.456"},
		},
	}
}
func writeMysqlExport(t *testing.T, value map[string]any) string {
	t.Helper()
	raw, err := jsoniter.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "target.json")
	if err := os.WriteFile(file, raw, 0600); err != nil {
		t.Fatal(err)
	}
	return file
}

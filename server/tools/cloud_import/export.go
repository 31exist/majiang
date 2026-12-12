package main

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"
)

// ReadMysqlExport比较目标逻辑内容；DATE原样读取，DATETIME明确按北京时间解释。
func ReadMysqlExport(path string, now time.Time) (Dataset, error) {
	userRows, err := readRows(path, "users")
	if err != nil {
		return Dataset{}, err
	}
	recordRows, err := readRows(path, "records")
	if err != nil {
		return Dataset{}, err
	}
	data := Dataset{PlanVersion: planVersion, AppId: expectedAppId, Users: make([]ImportUser, 0), Records: make([]ImportRecord, 0)}
	uid2Openid := make(map[string]string)
	openidSet := make(map[string]bool)
	for index, row := range userRows {
		uid, err := readId(row, "id")
		if err != nil {
			return Dataset{}, fmt.Errorf("目标users第%d条: %w", index+1, err)
		}
		openid, err := readIdentity(row, "open_id")
		if err != nil {
			return Dataset{}, err
		}
		if uid2Openid[uid] != "" || openidSet[openid] {
			return Dataset{}, fmt.Errorf("目标users存在重复ID或重复微信身份")
		}
		hash, err := decodeWinLoseHash(row["win_lose_hash"])
		if err != nil {
			return Dataset{}, err
		}
		created, updated, err := mysqlTimes(row)
		if err != nil {
			return Dataset{}, err
		}
		uid2Openid[uid] = openid
		openidSet[openid] = true
		data.Users = append(data.Users, ImportUser{OpenId: openid, WinLoseHash: hash, CreateAt: created, UpdateAt: updated})
	}
	ownerDateSet := make(map[string]bool)
	for _, row := range recordRows {
		uid, err := readId(row, "uid")
		if err != nil || uid2Openid[uid] == "" {
			return Dataset{}, fmt.Errorf("目标user_win_loss存在无法关联用户的uid")
		}
		date, err := recordDate(row, "play_date", now)
		if err != nil {
			return Dataset{}, err
		}
		amount, err := number(row, "amount", -99999, 99999)
		if err != nil {
			return Dataset{}, err
		}
		created, updated, err := mysqlTimes(row)
		if err != nil {
			return Dataset{}, err
		}
		openid := uid2Openid[uid]
		key := openid + "\x00" + date
		if ownerDateSet[key] {
			return Dataset{}, fmt.Errorf("目标存在同用户同日重复账目")
		}
		ownerDateSet[key] = true
		data.Records = append(data.Records, ImportRecord{OpenId: openid, PlayDate: date, Amount: amount, CreateAt: created, UpdateAt: updated})
	}
	sortDataset(&data)
	if err := validateDataset(data, now); err != nil {
		return Dataset{}, err
	}
	return data, nil
}
func readId(row map[string]any, key string) (string, error) {
	var text string
	switch value := row[key].(type) {
	case string:
		text = value
	case json.Number:
		text = string(value)
	default:
		return "", fmt.Errorf("%s必须是十进制正整数ID", key)
	}
	n, err := strconv.ParseUint(text, 10, 64)
	if err != nil || n == 0 || strconv.FormatUint(n, 10) != text {
		return "", fmt.Errorf("%s必须是十进制正整数ID", key)
	}
	return text, nil
}
func mysqlTimes(row map[string]any) (int64, int64, error) {
	created, err := mysqlTimestamp(row["create_at"])
	if err != nil {
		return 0, 0, err
	}
	updated, err := mysqlTimestamp(row["update_at"])
	if err != nil {
		return 0, 0, err
	}
	if updated < created {
		return 0, 0, fmt.Errorf("目标update_at早于create_at")
	}
	return created, updated, nil
}
func mysqlTimestamp(raw any) (int64, error) {
	text, ok := raw.(string)
	if !ok {
		return 0, fmt.Errorf("目标DATETIME必须导出为日期时间字符串")
	}
	parsed, err := time.ParseInLocation("2006-01-02 15:04:05.999999999", text, beijing)
	if err != nil {
		parsed, err = time.Parse(time.RFC3339Nano, text)
	}
	if err != nil || parsed.Nanosecond()%1000000 != 0 || parsed.UnixMilli() < earliestTimestamp || parsed.UnixMilli() > latestTimestamp {
		return 0, fmt.Errorf("目标DATETIME不是可精确还原的北京时间毫秒或带时区RFC3339字符串")
	}
	return parsed.UnixMilli(), nil
}

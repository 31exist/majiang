package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"os"
	"regexp"
	"sort"
	"time"

	jsoniter "github.com/json-iterator/go"
)

const expectedAppId = "wxfe76876567e9fdc1"
const maxSafeInteger uint64 = 9007199254740991
const earliestTimestamp int64 = 946684800000
const latestTimestamp int64 = 253402271999999
const planVersion = 3
const emptyLedgerHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

var identityPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,255}$`)
var digestPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)
var beijing = time.FixedZone("Asia/Shanghai", 8*60*60)

type ImportUser struct {
	OpenId      string `json:"open_id"`
	WinLoseHash string `json:"win_lose_hash"`
	CreateAt    int64  `json:"create_at_ms"`
	UpdateAt    int64  `json:"update_at_ms"`
	Derived     bool   `json:"derived_user,omitempty"`
}
type ImportRecord struct {
	OpenId   string `json:"open_id"`
	PlayDate string `json:"play_date"`
	Amount   int64  `json:"amount"`
	CreateAt int64  `json:"create_at_ms"`
	UpdateAt int64  `json:"update_at_ms"`
}
type Dataset struct {
	PlanVersion int            `json:"plan_version"`
	AppId       string         `json:"app_id"`
	Users       []ImportUser   `json:"users"`
	Records     []ImportRecord `json:"records"`
}
type ReadCloudReq struct {
	RecordsPath       string
	UsersPath         string
	AppId             string
	Now               time.Time
	AllowDerivedUsers bool
}

// ReadCloud只读文件；缺失用户默认拒绝，显式授权后才从真实账目推导并报告。
func ReadCloud(req ReadCloudReq) (Dataset, error) {
	if req.AppId != expectedAppId {
		return Dataset{}, fmt.Errorf("AppID必须保持为原小程序%s，不能关联到另一个微信应用", expectedAppId)
	}
	userRows, err := readRows(req.UsersPath, "users")
	if err != nil {
		return Dataset{}, fmt.Errorf("users导出: %w", err)
	}
	recordRows, err := readRows(req.RecordsPath, "records")
	if err != nil {
		return Dataset{}, fmt.Errorf("records导出: %w", err)
	}
	data := Dataset{PlanVersion: planVersion, AppId: req.AppId, Users: make([]ImportUser, 0), Records: make([]ImportRecord, 0)}
	openid2User := make(map[string]ImportUser)
	for index, row := range userRows {
		user, err := readCloudUser(row)
		if err != nil {
			return Dataset{}, fmt.Errorf("users第%d条: %w", index+1, err)
		}
		if _, exists := openid2User[user.OpenId]; exists {
			return Dataset{}, fmt.Errorf("users第%d条存在重复微信身份", index+1)
		}
		openid2User[user.OpenId] = user
	}
	ownerDateSet := make(map[string]bool)
	openid2Records := make(map[string][]ImportRecord)
	for index, row := range recordRows {
		record, err := readCloudRecord(row, req.Now)
		if err != nil {
			return Dataset{}, fmt.Errorf("records第%d条: %w", index+1, err)
		}
		key := record.OpenId + "\x00" + record.PlayDate
		if ownerDateSet[key] {
			return Dataset{}, fmt.Errorf("records第%d条存在同用户同日重复账目", index+1)
		}
		ownerDateSet[key] = true
		data.Records = append(data.Records, record)
		openid2Records[record.OpenId] = append(openid2Records[record.OpenId], record)
		user, exists := openid2User[record.OpenId]
		if !exists {
			if !req.AllowDerivedUsers {
				return Dataset{}, fmt.Errorf("records第%d条没有对应users；须先核对导出完整性，确认旧版确无用户行后才显式使用--allow-derived-users", index+1)
			}
			user = ImportUser{OpenId: record.OpenId, CreateAt: record.CreateAt, UpdateAt: record.UpdateAt, Derived: true}
		} else if user.Derived {
			if record.CreateAt < user.CreateAt {
				user.CreateAt = record.CreateAt
			}
			if record.UpdateAt > user.UpdateAt {
				user.UpdateAt = record.UpdateAt
			}
		}
		openid2User[record.OpenId] = user
	}
	for _, user := range openid2User {
		records := openid2Records[user.OpenId]
		user.WinLoseHash = ledgerHash(records)
		data.Users = append(data.Users, user)
	}
	sortDataset(&data)
	return data, nil
}

func readCloudUser(row map[string]any) (ImportUser, error) {
	openid, err := readIdentity(row, "_openid")
	if err != nil {
		return ImportUser{}, err
	}
	created, updated, err := cloudTimes(row)
	if err != nil {
		return ImportUser{}, err
	}
	return ImportUser{OpenId: openid, CreateAt: created, UpdateAt: updated}, nil
}
func readCloudRecord(row map[string]any, now time.Time) (ImportRecord, error) {
	openid, err := readIdentity(row, "_openid")
	if err != nil {
		return ImportRecord{}, err
	}
	date, err := recordDate(row, "date", now)
	if err != nil {
		return ImportRecord{}, err
	}
	amount, err := number(row, "amount", 0, 99999)
	if err != nil {
		return ImportRecord{}, err
	}
	isWin, ok := row["isWin"].(bool)
	if !ok {
		return ImportRecord{}, fmt.Errorf("isWin必须是明确的布尔值，不能缺失或用0/1代替")
	}
	if !isWin {
		amount = -amount
	}
	created, updated, err := cloudTimes(row)
	if err != nil {
		return ImportRecord{}, err
	}
	return ImportRecord{OpenId: openid, PlayDate: date, Amount: amount, CreateAt: created, UpdateAt: updated}, nil
}

func ledgerHash(records []ImportRecord) string {
	ordered := append([]ImportRecord(nil), records...)
	sort.Slice(ordered, func(i, j int) bool { return ordered[i].PlayDate < ordered[j].PlayDate })
	digest := sha256.New()
	for _, row := range ordered {
		fmt.Fprintf(digest, "%s|%d\n", row.PlayDate, row.Amount)
	}
	return hex.EncodeToString(digest.Sum(nil))
}

// decodeWinLoseHash只接受持久化的64位小写摘要，不再读取旧版本或JSON元信息。
func decodeWinLoseHash(raw any) (string, error) {
	var hash string
	switch value := raw.(type) {
	case string:
		hash = value
	case []byte:
		hash = string(value)
	default:
		return "", fmt.Errorf("win_lose_hash必须为字符串")
	}
	if !digestPattern.MatchString(hash) {
		return "", fmt.Errorf("win_lose_hash须为64位小写SHA-256")
	}
	return hash, nil
}
func readRows(path, key string) ([]map[string]any, error) {
	content, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("无法读取导出文件")
	}
	decoder := json.NewDecoder(bytes.NewReader(content))
	decoder.UseNumber()
	first, err := decodeValue(decoder)
	if err != nil {
		return nil, fmt.Errorf("导出文件不是有效JSON或JSONL，或存在重复字段")
	}
	var values []any
	switch item := first.(type) {
	case []any:
		values = item
	case map[string]any:
		if wrapped, exists := item[key]; exists {
			var ok bool
			values, ok = wrapped.([]any)
			if !ok {
				return nil, fmt.Errorf("%s必须是数组", key)
			}
		} else {
			values = append(values, item)
			for {
				value, err := decodeValue(decoder)
				if err == io.EOF {
					break
				}
				if err != nil {
					return nil, fmt.Errorf("JSONL存在损坏、重复字段或截断的行")
				}
				values = append(values, value)
			}
			return objectRows(values)
		}
	default:
		return nil, fmt.Errorf("导出必须是JSON数组、集合包装对象或JSONL对象流")
	}
	if _, err := decodeValue(decoder); err != io.EOF {
		return nil, fmt.Errorf("数组或包装对象之后存在多余数据")
	}
	return objectRows(values)
}

// 使用标准库Token接口检测重复键；普通JSON编码仍使用工程统一jsoniter。
func decodeValue(decoder *json.Decoder) (any, error) {
	token, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	delimiter, container := token.(json.Delim)
	if !container {
		return token, nil
	}
	switch delimiter {
	case '{':
		object := make(map[string]any)
		for decoder.More() {
			keyToken, err := decoder.Token()
			if err != nil {
				return nil, incompleteJson(err)
			}
			key, ok := keyToken.(string)
			if !ok {
				return nil, fmt.Errorf("JSON键必须为字符串")
			}
			if _, exists := object[key]; exists {
				return nil, fmt.Errorf("JSON对象存在重复键")
			}
			value, err := decodeValue(decoder)
			if err != nil {
				return nil, incompleteJson(err)
			}
			object[key] = value
		}
		ending, err := decoder.Token()
		if err != nil || ending != json.Delim('}') {
			return nil, fmt.Errorf("JSON对象被截断")
		}
		return object, nil
	case '[':
		array := make([]any, 0)
		for decoder.More() {
			value, err := decodeValue(decoder)
			if err != nil {
				return nil, incompleteJson(err)
			}
			array = append(array, value)
		}
		ending, err := decoder.Token()
		if err != nil || ending != json.Delim(']') {
			return nil, fmt.Errorf("JSON数组被截断")
		}
		return array, nil
	default:
		return nil, fmt.Errorf("非预期JSON结束符")
	}
}

func incompleteJson(err error) error {
	if err == io.EOF {
		return io.ErrUnexpectedEOF
	}
	return err
}

func objectRows(values []any) ([]map[string]any, error) {
	rows := make([]map[string]any, 0, len(values))
	for index, value := range values {
		row, ok := value.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("第%d条不是JSON对象", index+1)
		}
		rows = append(rows, row)
	}
	return rows, nil
}
func readIdentity(row map[string]any, key string) (string, error) {
	value, ok := row[key].(string)
	if !ok || !identityPattern.MatchString(value) {
		return "", fmt.Errorf("%s必须是1～255位有效微信身份，不允许空格、控制符或非ASCII字符", key)
	}
	return value, nil
}
func number(row map[string]any, key string, minimum, maximum int64) (int64, error) {
	value, ok := row[key].(json.Number)
	if !ok {
		return 0, fmt.Errorf("%s必须是JSON数字", key)
	}
	parsed, valid := new(big.Rat).SetString(string(value))
	if !valid || !parsed.IsInt() || !parsed.Num().IsInt64() || parsed.Num().Int64() < minimum || parsed.Num().Int64() > maximum {
		return 0, fmt.Errorf("%s必须是%d～%d的整数", key, minimum, maximum)
	}
	return parsed.Num().Int64(), nil
}
func cloudTimes(row map[string]any) (int64, int64, error) {
	created, err := number(row, "createdAt", earliestTimestamp, latestTimestamp)
	if err != nil {
		return 0, 0, fmt.Errorf("createdAt须为2000年以后的Unix毫秒，不猜测秒或其他单位: %w", err)
	}
	updated, err := number(row, "updatedAt", earliestTimestamp, latestTimestamp)
	if err != nil {
		return 0, 0, fmt.Errorf("updatedAt须为2000年以后的Unix毫秒，不猜测秒或其他单位: %w", err)
	}
	if updated < created {
		return 0, 0, fmt.Errorf("updatedAt早于createdAt，需先核对源数据")
	}
	return created, updated, nil
}
func recordDate(row map[string]any, key string, now time.Time) (string, error) {
	text, ok := row[key].(string)
	if !ok || len(text) != 10 {
		return "", fmt.Errorf("%s须为YYYY-MM-DD", key)
	}
	date, err := time.Parse("2006-01-02", text)
	if err != nil || date.Year() < 1000 || date.Format("2006-01-02") != text || text > now.In(beijing).Format("2006-01-02") {
		return "", fmt.Errorf("%s须为有效且不晚于北京时间今天的日期，不自动剔除或改写异常记录", key)
	}
	return text, nil
}
func sortDataset(data *Dataset) {
	sort.Slice(data.Users, func(i, j int) bool { return data.Users[i].OpenId < data.Users[j].OpenId })
	sort.Slice(data.Records, func(i, j int) bool {
		if data.Records[i].OpenId == data.Records[j].OpenId {
			return data.Records[i].PlayDate < data.Records[j].PlayDate
		}
		return data.Records[i].OpenId < data.Records[j].OpenId
	})
}

// DatasetHash绑定全部身份、摘要、正负金额及毫秒时间，不绑定目标自增ID。
func DatasetHash(data Dataset) (string, error) {
	data.Users = append([]ImportUser{}, data.Users...)
	data.Records = append([]ImportRecord{}, data.Records...)
	for index := range data.Users {
		data.Users[index].Derived = false
	}
	sortDataset(&data)
	encoded, err := jsoniter.Marshal(data)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(encoded)
	return hex.EncodeToString(digest[:]), nil
}
func validateDataset(data Dataset, now time.Time) error {
	if data.PlanVersion != planVersion || data.AppId != expectedAppId {
		return fmt.Errorf("迁移计划版本或原小程序AppID不符")
	}
	openid2User := make(map[string]ImportUser)
	for _, user := range data.Users {
		if !identityPattern.MatchString(user.OpenId) || !digestPattern.MatchString(user.WinLoseHash) || !validTimestamps(user.CreateAt, user.UpdateAt) {
			return fmt.Errorf("迁移用户身份、摘要或时间无效")
		}
		if _, exists := openid2User[user.OpenId]; exists {
			return fmt.Errorf("迁移用户身份重复")
		}
		openid2User[user.OpenId] = user
	}
	openid2Records := make(map[string][]ImportRecord)
	ownerDateSet := make(map[string]bool)
	for _, row := range data.Records {
		key := row.OpenId + "\x00" + row.PlayDate
		if _, exists := openid2User[row.OpenId]; !exists || ownerDateSet[key] {
			return fmt.Errorf("迁移账目归属缺失或同用户同日重复")
		}
		if _, err := recordDate(map[string]any{"date": row.PlayDate}, "date", now); err != nil || row.Amount < -99999 || row.Amount > 99999 || !validTimestamps(row.CreateAt, row.UpdateAt) {
			return fmt.Errorf("迁移账目日期、金额或时间无效")
		}
		ownerDateSet[key] = true
		openid2Records[row.OpenId] = append(openid2Records[row.OpenId], row)
	}
	for _, user := range data.Users {
		records := openid2Records[user.OpenId]
		if user.WinLoseHash != ledgerHash(records) {
			return fmt.Errorf("迁移用户win_lose_hash与真实明细不一致")
		}
	}
	return nil
}
func validTimestamps(created, updated int64) bool {
	return created >= earliestTimestamp && updated >= created && updated <= latestTimestamp
}
func formatTimestamp(stamp int64) string {
	return time.UnixMilli(stamp).In(beijing).Format("2006-01-02 15:04:05.000")
}

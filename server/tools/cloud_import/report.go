package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"strconv"
)

type Totals struct {
	RecordCount int64 `json:"record_count"`
	WinCount    int64 `json:"win_count"`
	LossCount   int64 `json:"loss_count"`
	ZeroCount   int64 `json:"zero_count"`
	TotalNet    int64 `json:"total_net"`
	TotalAmount int64 `json:"total_absolute_amount"`
}
type PeriodTotals struct {
	Period string `json:"period"`
	Totals
}
type UserReport struct {
	OwnerHash   string `json:"owner_hash"`
	Hash        string `json:"win_loss_hash"`
	TotalCount  string `json:"total"`
	DerivedUser bool   `json:"derived_user"`
	Totals
	Months []PeriodTotals `json:"months"`
	Years  []PeriodTotals `json:"years"`
}
type Report struct {
	PlanVersion      int    `json:"plan_version"`
	AppId            string `json:"app_id"`
	UserCount        int    `json:"user_count"`
	DerivedUserCount int    `json:"derived_user_count"`
	Sha256           string `json:"canonical_sha256"`
	Totals
	Users  []UserReport   `json:"users"`
	Months []PeriodTotals `json:"months"`
	Years  []PeriodTotals `json:"years"`
}

// BuildReport只输出身份摘要；完整计划包含真实身份和账目，应私密保存。
func BuildReport(data Dataset) (Report, error) {
	digest, err := DatasetHash(data)
	if err != nil {
		return Report{}, err
	}
	result := Report{PlanVersion: data.PlanVersion, AppId: data.AppId, UserCount: len(data.Users), Sha256: digest, Users: make([]UserReport, 0)}
	openid2Records := make(map[string][]ImportRecord)
	for _, record := range data.Records {
		openid2Records[record.OpenId] = append(openid2Records[record.OpenId], record)
		result.Totals.add(record)
	}
	for _, user := range data.Users {
		digest := sha256.Sum256([]byte(data.AppId + "\x00" + user.OpenId))
		records := openid2Records[user.OpenId]
		item := UserReport{
			OwnerHash: hex.EncodeToString(digest[:]), Hash: user.WinLossHash,
			TotalCount: strconv.FormatUint(uint64(len(openid2Records[user.OpenId])), 10), DerivedUser: user.Derived,
			Months: periodTotals(records, 7), Years: periodTotals(records, 4),
		}
		for _, record := range records {
			item.Totals.add(record)
		}
		if user.Derived {
			result.DerivedUserCount++
		}
		result.Users = append(result.Users, item)
	}
	sort.Slice(result.Users, func(i, j int) bool { return result.Users[i].OwnerHash < result.Users[j].OwnerHash })
	result.Months = periodTotals(data.Records, 7)
	result.Years = periodTotals(data.Records, 4)
	return result, nil
}
func (totals *Totals) add(record ImportRecord) {
	totals.RecordCount++
	totals.TotalNet += record.Amount
	if record.Amount < 0 {
		totals.LossCount++
		totals.TotalAmount -= record.Amount
	} else if record.Amount > 0 {
		totals.WinCount++
		totals.TotalAmount += record.Amount
	} else {
		totals.ZeroCount++
	}
}
func periodTotals(records []ImportRecord, width int) []PeriodTotals {
	period2Totals := make(map[string]Totals)
	for _, record := range records {
		period := record.PlayDate[:width]
		totals := period2Totals[period]
		totals.add(record)
		period2Totals[period] = totals
	}
	keys := make([]string, 0, len(period2Totals))
	for key := range period2Totals {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	result := make([]PeriodTotals, 0, len(keys))
	for _, key := range keys {
		result = append(result, PeriodTotals{Period: key, Totals: period2Totals[key]})
	}
	return result
}
func CompareDatasets(source, target Dataset) error {
	oldHash, err := DatasetHash(source)
	if err != nil {
		return err
	}
	newHash, err := DatasetHash(target)
	if err != nil {
		return err
	}
	if oldHash != newHash {
		return fmt.Errorf("迁移对账不一致：源用户%d、账目%d，目标用户%d、账目%d；身份、摘要/条数、日期、正负金额或毫秒时间至少一项不同", len(source.Users), len(source.Records), len(target.Users), len(target.Records))
	}
	return nil
}

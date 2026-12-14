package model

import (
	"fmt"
	"time"
)

// EmptyWinLossHash是没有任何实际账目时的SHA-256摘要，零元行仍是实际账目。
const EmptyWinLossHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

type User struct {
	Id          uint64    `gorm:"primaryKey;autoIncrement"`                                                                   // 用户主键。
	OpenId      string    `gorm:"type:varbinary(255);not null"`                                                               // 微信OpenID，精确区分大小写。
	WinLossHash string    `gorm:"type:char(64);not null"`                                                                     // 完整账目的SHA-256摘要。
	CreateAt    time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 创建时间，由数据库维护。
	UpdateAt    time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 更新时间，由数据库维护。
}

func (User) TableName() string { return "user" }

func ValidateWinLossHash(value string) error {
	if len(value) != 64 {
		return fmt.Errorf("账目摘要无效")
	}
	for _, c := range value {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return fmt.Errorf("账目摘要无效")
		}
	}
	return nil
}

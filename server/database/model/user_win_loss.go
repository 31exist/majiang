package model

import "time"

type UserWinLoss struct {
	Id       uint64    `gorm:"primaryKey;autoIncrement"`                                                                   // 每日账目主键。
	Uid      uint64    `gorm:"not null"`                                                                                   // 所属用户，无数据库外键。
	PlayDate time.Time `gorm:"type:date;not null"`                                                                         // 北京时间记账日期。
	Amount   int32     `gorm:"type:int;not null"`                                                                          // 带正负号的整数元，零为平。
	CreateAt time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 创建时间，由数据库维护。
	UpdateAt time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 更新时间，由数据库维护。
}

func (UserWinLoss) TableName() string {
	return "user_win_loss"
}

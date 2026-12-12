package model

import "time"

type UserSession struct {
	Id        uint64    `gorm:"primaryKey;autoIncrement"`                                                                   // 会话主键。
	Uid       uint64    `gorm:"not null"`                                                                                   // 所属用户，无外键。
	TokenHash string    `gorm:"type:char(64);not null"`                                                                     // 随机凭证SHA256，不存明文。
	ExpireAt  time.Time `gorm:"type:datetime(3);not null"`                                                                  // 固定七天到期，不滑动延期。
	CreateAt  time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 创建时间，由数据库维护。
	UpdateAt  time.Time `gorm:"type:datetime(3);default:CURRENT_TIMESTAMP(3);autoCreateTime:false;autoUpdateTime:false;->"` // 更新时间，由数据库维护。
}

func (UserSession) TableName() string {
	return "user_session"
}

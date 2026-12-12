package utils

import (
	"time"
	_ "time/tzdata"
)

var beijingLocation = func() *time.Location {
	location, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		panic("北京时间时区不可用")
	}
	return location
}()

// 是数据库DATETIME的写入和解析时区，不依赖主机的本地时区。
func BeijingLocation() *time.Location {
	return beijingLocation
}

// 保留同一绝对时间，转换到北京时间并保留数据库支持的毫秒精度。
// 不能用于给历史DATETIME原值批量加八小时或重新解释旧快照。
func BeijingTime(value time.Time) time.Time {
	return value.In(beijingLocation).Truncate(time.Millisecond)
}

func BeijingNow() time.Time {
	return BeijingTime(time.Now())
}

// 将可空时间转为北京时间字符串，保留毫秒；nil仍返回nil。
func TimeToString(value *time.Time) *string {
	if value == nil {
		return nil
	}
	return new(value.In(beijingLocation).Format("2006-01-02 15:04:05.000"))
}

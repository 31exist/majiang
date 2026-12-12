// Package cache 提供进程内有界TTL缓存，业务不依赖具体缓存库。
package cache

import (
	"context"
	"time"

	"github.com/dgraph-io/ristretto/v2"

	"github.com/31exist/majiang/server/utils"
)

const maxEntries = 50000

var store *ristretto.Cache[string, any]

// InitCache 只在启动时调用；初始化失败由入口处理，不在这里重复记录日志。
func InitCache() error {
	if store != nil {
		return nil
	}
	config := &ristretto.Config[string, any]{
		NumCounters:        maxEntries * 10,
		MaxCost:            maxEntries,
		BufferItems:        64,
		IgnoreInternalCost: true,
	}
	cacheStore, err := ristretto.NewCache(config)
	if err != nil {
		return err
	}
	store = cacheStore
	return nil
}

// Get 返回已缓存且未过期的指定类型；零值与未命中通过bool区分。
func Get[T any](key string) (T, bool) {
	var zero T
	if store == nil {
		return zero, false
	}
	raw, found := store.Get(key)
	if !found {
		return zero, false
	}
	value, ok := raw.(T)
	if !ok {
		utils.CtxWarn(context.Background(), "缓存值类型不匹配")
		return zero, false
	}
	return value, true
}

// Set 尽力保存有限期的值；不接受永久缓存，也不把容量或准入拒绝作为业务错误。
// 返回前完成本次写入处理，后续读取可见已被准入的结果。
func Set(key string, value any, ttl time.Duration) {
	if store == nil || ttl <= 0 {
		return
	}
	if store.SetWithTTL(key, value, 1, ttl) {
		store.Wait()
	}
}

func Delete(key string) {
	if store == nil {
		return
	}
	store.Del(key)
	store.Wait()
}

// Close 仅用于进程退出或测试结束，调用前须等待业务读写完成。
func Close() {
	if store == nil {
		return
	}
	store.Close()
	store = nil
}

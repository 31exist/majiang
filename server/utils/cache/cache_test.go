package cache

import (
	"bytes"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func TestCacheValuesAndDelete(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	defer Close()
	Set("test:zero", 0, time.Minute)
	Set("test:false", false, time.Minute)
	if value, found := Get[int]("test:zero"); !found || value != 0 {
		t.Fatal("缓存的0不能当成未命中")
	}
	if value, found := Get[bool]("test:false"); !found || value {
		t.Fatal("缓存的false不能当成未命中")
	}
	if _, found := Get[int]("test:missing"); found {
		t.Fatal("不存在的key不能命中")
	}
	Delete("test:zero")
	if _, found := Get[int]("test:zero"); found {
		t.Fatal("删除返回后仍可读到旧值")
	}
	Set("test:zero", 7, time.Minute)
	if value, found := Get[int]("test:zero"); !found || value != 7 {
		t.Fatal("删除后重新写入的值不可见")
	}
}

func TestCacheTtlDoesNotSlideOnRead(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		if err := InitCache(); err != nil {
			t.Fatal(err)
		}
		defer Close()
		Set("test:ttl", "value", time.Minute)
		time.Sleep(40 * time.Second)
		if value, found := Get[string]("test:ttl"); !found || value != "value" {
			t.Fatal("TTL内应可读取")
		}
		time.Sleep(21 * time.Second)
		if _, found := Get[string]("test:ttl"); found {
			t.Fatal("读取不能自动延长TTL")
		}
	})
}

func TestCacheNonpositiveTtlIsSkipped(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	defer Close()
	Set("test:zero-ttl", 1, 0)
	Set("test:negative-ttl", 1, -time.Second)
	for _, key := range []string{"test:zero-ttl", "test:negative-ttl"} {
		if _, found := Get[int](key); found {
			t.Fatal("非正TTL不能意外产生永久缓存")
		}
	}
}

func TestCacheTypeMismatchLogIsSafe(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	defer Close()
	previousLogger := slog.Default()
	var logs bytes.Buffer
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	defer slog.SetDefault(previousLogger)
	key, value := "secret-session-key", "secret-cached-value"
	Set(key, value, time.Minute)
	if _, found := Get[int](key); found {
		t.Fatal("类型不匹配不能冒充命中")
	}
	if !strings.Contains(logs.String(), "缓存值类型不匹配") {
		t.Fatal("真实类型错误应记录安全日志")
	}
	if strings.Contains(logs.String(), key) || strings.Contains(logs.String(), value) {
		t.Fatal("日志不能泄漏key或缓存值")
	}
}

func TestCacheConcurrentReadWriteDelete(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	defer Close()
	var workers sync.WaitGroup
	for worker := range 32 {
		workers.Go(func() {
			key := fmt.Sprintf("test:worker:%d", worker)
			Set(key, worker, time.Minute)
			if value, found := Get[int](key); !found || value != worker {
				t.Error("并发写入后应可读取自己的值")
			}
			Delete(key)
			if _, found := Get[int](key); found {
				t.Error("并发删除后仍可读到旧值")
			}
		})
	}
	workers.Wait()
}

func TestCacheEntryLimit(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	defer Close()
	for index := range maxEntries + 32 {
		Set(fmt.Sprintf("test:limit:%d", index), index, time.Minute)
	}
	foundCount := 0
	for index := range maxEntries + 32 {
		if _, found := Get[int](fmt.Sprintf("test:limit:%d", index)); found {
			foundCount++
		}
	}
	if foundCount == 0 || foundCount > maxEntries {
		t.Fatalf("缓存实际条数不符合有界语义：%d", foundCount)
	}
}

func TestCacheInitAndCloseLifecycle(t *testing.T) {
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(Close)
	Set("test:lifecycle", true, time.Minute)
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	if value, found := Get[bool]("test:lifecycle"); !found || !value {
		t.Fatal("重复初始化不能清空或替换现有实例")
	}
	Close()
	Close()
	if _, found := Get[bool]("test:lifecycle"); found {
		t.Fatal("关闭后应未命中")
	}
	Set("test:lifecycle", true, time.Minute)
	Delete("test:lifecycle")
	if err := InitCache(); err != nil {
		t.Fatal(err)
	}
	if _, found := Get[bool]("test:lifecycle"); found {
		t.Fatal("新的启动实例不能保留上个生命周期的值")
	}
}

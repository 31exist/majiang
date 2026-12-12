package model

import (
	"strings"
	"testing"
)

func TestValidateWinLoseHash(t *testing.T) {
	for _, value := range []string{EmptyWinLossHash, strings.Repeat("f", 64)} {
		if err := ValidateWinLoseHash(value); err != nil {
			t.Fatal(err)
		}
	}
	for _, value := range []string{"", strings.Repeat("f", 63), strings.Repeat("f", 65), strings.Repeat("F", 64), strings.Repeat("g", 64), `{"hash":"` + EmptyWinLossHash + `"}`} {
		if ValidateWinLoseHash(value) == nil {
			t.Fatal("无效摘要未拒绝", value)
		}
	}
}

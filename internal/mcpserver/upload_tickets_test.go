package mcpserver

import (
	"testing"
	"time"
)

func TestUploadTicketExpiryAndLimits(t *testing.T) {
	var tickets uploadTickets
	now := time.Unix(1700000000, 0)
	grant := uploadGrant{tokenID: 1, expires: now.Add(5 * time.Minute)}
	var first string
	for i := range 16 {
		key, err := tickets.issue(grant, now)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			first = key
		}
	}
	if _, err := tickets.issue(grant, now); err == nil {
		t.Fatal("单令牌未使用票据超过限制仍能签发")
	}
	grant.tokenID = 2
	other, err := tickets.issue(grant, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := tickets.take(first, grant.expires); ok {
		t.Fatal("到期时仍能消费上传票据")
	}
	if got, ok := tickets.take(other, grant.expires.Add(-time.Second)); !ok || got.tokenID != 2 {
		t.Fatal("另一令牌的有效票据不可用")
	}
	now = grant.expires
	grant.tokenID = 1
	grant.expires = now.Add(5 * time.Minute)
	if _, err := tickets.issue(grant, now); err != nil {
		t.Fatalf("过期票据没有回收：%v", err)
	}
	if !tickets.start(1) || !tickets.start(1) || tickets.start(1) || !tickets.start(2) || !tickets.start(2) || tickets.start(3) {
		t.Fatal("并发上传未正确限制为每令牌 2 个、实例 4 个")
	}
	tickets.finish(1)
	if !tickets.start(3) {
		t.Fatal("上传完成后没有释放并发配额")
	}
}

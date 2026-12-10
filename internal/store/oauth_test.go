package store

import (
	"context"
	"database/sql"
	"testing"
	"time"
)

// TestOAuthRefreshKeepsTokenRowAndPruneDropsDeadGrants 覆盖 #42：
// 刷新原地续期同一令牌行（会话状态随之保留），定期清理只删除再也无法刷新的授权留下的记录。
func TestOAuthRefreshKeepsTokenRowAndPruneDropsDeadGrants(t *testing.T) {
	ctx := context.Background()
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })

	const resource = "http://localhost/mcp"
	const redirectURI = "http://localhost/callback"
	host, err := st.CreateHost(ctx, Host{Name: "web", Addr: "127.0.0.1", Port: 22, Username: "user", AuthType: "password"})
	if err != nil {
		t.Fatal(err)
	}
	client, err := st.CreateOAuthClient(ctx, OAuthClient{ClientID: "client", ClientName: "client", RedirectURIs: []string{redirectURI}})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().Unix()
	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := st.DB.QueryRowContext(ctx, query, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// 活跃授权：签发后刷新一次。
	if err = st.CreateOAuthAuthorizationCode(ctx, OAuthAuthorizationCode{
		CodeHash: "code", ClientID: client.ClientID, RedirectURI: redirectURI,
		Resource: resource, CodeChallenge: "challenge", Scope: "mcp",
		HostIDs: []int64{host.ID}, CreatedAt: now, ExpiresAt: now + 300,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = st.ExchangeOAuthAuthorizationCode(ctx, OAuthAuthorizationCodeExchange{
		CodeHash: "code", ClientID: client.ClientID, RedirectURI: redirectURI,
		Resource: resource, CodeChallenge: "challenge", GrantID: "live",
		AccessTokenName: "OAuth live", AccessTokenHash: "access-0", RefreshTokenHash: "refresh-0",
		Now: now, AccessExpiresAt: now + 3600, RefreshExpiresAt: now + 30*86400,
	}); err != nil {
		t.Fatal(err)
	}
	issued, _, err := st.FindTokenForResource(ctx, "access-0", resource)
	if err != nil {
		t.Fatal(err)
	}
	if err = st.SaveSession(ctx, Session{TokenID: issued.ID, HostID: host.ID, Label: "default", Cwd: "/srv/app", Env: map[string]string{}}); err != nil {
		t.Fatal(err)
	}
	if _, err = st.RotateOAuthRefreshToken(ctx, OAuthRefreshTokenRotation{
		TokenHash: "refresh-0", ClientID: client.ClientID, Resource: resource,
		AccessTokenHash: "access-1", RefreshTokenHash: "refresh-1",
		Now: now + 1, AccessExpiresAt: now + 3600, RefreshExpiresAt: now + 30*86400,
	}); err != nil {
		t.Fatal(err)
	}
	renewed, hosts, err := st.FindTokenForResource(ctx, "access-1", resource)
	if err != nil {
		t.Fatal(err)
	}
	if renewed.ID != issued.ID || renewed.Name != "OAuth live" || len(hosts) != 1 || hosts[0].ID != host.ID {
		t.Fatalf("刷新后令牌行未原地续期: issued=%#v renewed=%#v hosts=%#v", issued, renewed, hosts)
	}
	if _, _, err = st.FindTokenForResource(ctx, "access-0", resource); err == nil {
		t.Fatal("刷新后旧访问令牌仍有效")
	}
	if session, err := st.GetSession(ctx, renewed.ID, host.ID, "default"); err != nil || session.Cwd != "/srv/app" {
		t.Fatalf("刷新后会话状态丢失: %#v err=%v", session, err)
	}
	// 客户端闲置超过 1 小时：访问令牌已过期，但刷新令牌仍可用，授权必须保留。
	if _, err = st.DB.ExecContext(ctx, `UPDATE tokens SET expires_at=? WHERE id=?`, now-1, renewed.ID); err != nil {
		t.Fatal(err)
	}

	// 旧版本每次刷新留下的历史行：已过期，只被已使用的刷新令牌指向。
	legacy, err := st.CreateToken(ctx, TokenCreate{Name: "OAuth legacy", Hash: "legacy", HostIDs: []int64{host.ID}, Source: "oauth", ExpiresAt: now - 7200, Resource: resource, ClientID: client.ClientID})
	if err != nil {
		t.Fatal(err)
	}
	if err = st.SaveSession(ctx, Session{TokenID: legacy.ID, HostID: host.ID, Label: "default", Cwd: "/tmp", Env: map[string]string{}}); err != nil {
		t.Fatal(err)
	}
	if err = st.CreateOAuthRefreshToken(ctx, OAuthRefreshToken{
		TokenHash: "legacy-refresh", GrantID: "legacy", AccessTokenID: legacy.ID, ClientID: client.ClientID,
		Resource: resource, Scope: "mcp", HostIDs: []int64{host.ID}, ExpiresAt: now + 86400,
		UsedAt: sql.NullInt64{Int64: now - 3600, Valid: true},
	}); err != nil {
		t.Fatal(err)
	}
	// 已过期的刷新令牌与授权码。
	if err = st.CreateOAuthRefreshToken(ctx, OAuthRefreshToken{
		TokenHash: "expired-refresh", GrantID: "expired", AccessTokenID: legacy.ID, ClientID: client.ClientID,
		Resource: resource, Scope: "mcp", AllHosts: true, ExpiresAt: now - 1,
	}); err != nil {
		t.Fatal(err)
	}
	if err = st.CreateOAuthAuthorizationCode(ctx, OAuthAuthorizationCode{
		CodeHash: "expired-code", ClientID: client.ClientID, RedirectURI: redirectURI,
		Resource: resource, CodeChallenge: "challenge", Scope: "mcp", AllHosts: true,
		CreatedAt: now - 600, ExpiresAt: now - 300,
	}); err != nil {
		t.Fatal(err)
	}
	manual, err := st.CreateToken(ctx, TokenCreate{Name: "manual", Hash: "manual", AllHosts: true})
	if err != nil {
		t.Fatal(err)
	}

	if err = st.PruneExpiredOAuth(ctx, now); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		name  string
		query string
		args  []any
		want  int
	}{
		{"活跃授权的令牌行", `SELECT count(*) FROM tokens WHERE id=?`, []any{renewed.ID}, 1},
		{"活跃授权的主机授权", `SELECT count(*) FROM token_hosts WHERE token_id=?`, []any{renewed.ID}, 1},
		{"活跃授权的会话", `SELECT count(*) FROM sessions WHERE token_id=?`, []any{renewed.ID}, 1},
		{"手工令牌", `SELECT count(*) FROM tokens WHERE id=?`, []any{manual.ID}, 1},
		{"历史令牌行", `SELECT count(*) FROM tokens WHERE id=?`, []any{legacy.ID}, 0},
		{"历史主机授权", `SELECT count(*) FROM token_hosts WHERE token_id=?`, []any{legacy.ID}, 0},
		{"历史会话", `SELECT count(*) FROM sessions WHERE token_id=?`, []any{legacy.ID}, 0},
		{"未过期的已用刷新令牌（重放检测）", `SELECT count(*) FROM oauth_refresh_tokens WHERE token_hash IN ('refresh-0','legacy-refresh')`, nil, 2},
		{"可用刷新令牌", `SELECT count(*) FROM oauth_refresh_tokens WHERE token_hash='refresh-1'`, nil, 1},
		{"过期刷新令牌", `SELECT count(*) FROM oauth_refresh_tokens WHERE token_hash='expired-refresh'`, nil, 0},
		{"未过期的授权码墓碑", `SELECT count(*) FROM oauth_authorization_codes WHERE code_hash='code'`, nil, 1},
		{"过期授权码", `SELECT count(*) FROM oauth_authorization_codes WHERE code_hash='expired-code'`, nil, 0},
	} {
		if got := count(tc.query, tc.args...); got != tc.want {
			t.Errorf("%s: 剩余 %d 行，期望 %d", tc.name, got, tc.want)
		}
	}

	// 保留下来的授权仍能刷新，并继续续期同一行。
	if _, err = st.RotateOAuthRefreshToken(ctx, OAuthRefreshTokenRotation{
		TokenHash: "refresh-1", ClientID: client.ClientID, Resource: resource,
		AccessTokenHash: "access-2", RefreshTokenHash: "refresh-2",
		Now: now + 2, AccessExpiresAt: now + 3600, RefreshExpiresAt: now + 30*86400,
	}); err != nil {
		t.Fatalf("清理后活跃授权无法刷新: %v", err)
	}
	if again, _, err := st.FindTokenForResource(ctx, "access-2", resource); err != nil || again.ID != renewed.ID {
		t.Fatalf("清理后刷新未续期原令牌行: %#v err=%v", again, err)
	}
}

package store

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"onessh/internal/cmdpolicy"
)

type OAuthClient struct {
	ClientID     string
	ClientName   string
	ClientURI    string
	RedirectURIs []string
	CreatedAt    int64
}

type OAuthAuthorizationCode struct {
	CodeHash      string
	ClientID      string
	RedirectURI   string
	Resource      string
	CodeChallenge string
	Scope         string
	AllHosts      bool
	ManageHosts   bool
	DisabledTools []string
	CommandPolicy cmdpolicy.TokenPolicy
	HostIDs       []int64
	ExpiresAt     int64
	CreatedAt     int64
	UsedAt        sql.NullInt64
	GrantID       sql.NullString
}

type OAuthAuthorizationCodeExchange struct {
	CodeHash         string
	ClientID         string
	RedirectURI      string
	Resource         string
	CodeChallenge    string
	GrantID          string
	AccessTokenName  string
	AccessTokenHash  string
	RefreshTokenHash string
	Now              int64
	AccessExpiresAt  int64
	RefreshExpiresAt int64
}
type OAuthRefreshToken struct {
	TokenHash     string
	GrantID       string
	AccessTokenID int64
	ClientID      string
	Resource      string
	Scope         string
	AllHosts      bool
	ManageHosts   bool
	DisabledTools []string
	CommandPolicy cmdpolicy.TokenPolicy
	HostIDs       []int64
	ExpiresAt     int64
	CreatedAt     int64
	UsedAt        sql.NullInt64
	RevokedAt     sql.NullInt64
}

// OAuthRefreshTokenRotation 描述一次刷新令牌轮换。
// 轮换不新建访问令牌行：同一授权始终复用签发时那一行，只替换哈希与过期时间，
// 令牌 ID 因而在整个授权期内保持不变，按令牌归属的会话、后台任务与命令记录不会因刷新而失联。
type OAuthRefreshTokenRotation struct {
	TokenHash        string
	ClientID         string
	Resource         string
	AccessTokenHash  string
	RefreshTokenHash string
	Now              int64
	AccessExpiresAt  int64
	RefreshExpiresAt int64
}

var (
	ErrOAuthAuthorizationCodeReuse = errors.New("OAuth authorization code reuse detected")
	ErrOAuthRefreshReuse           = errors.New("OAuth refresh token reuse detected")
	ErrOAuthGrantRevoked           = errors.New("OAuth grant revoked")
)

func (s *Store) CreateOAuthClient(ctx context.Context, client OAuthClient) (OAuthClient, error) {
	rawRedirects, err := json.Marshal(client.RedirectURIs)
	if err != nil {
		return OAuthClient{}, err
	}
	if client.CreatedAt == 0 {
		client.CreatedAt = time.Now().Unix()
	}
	_, err = s.DB.ExecContext(ctx, `INSERT INTO oauth_clients(client_id,client_name,client_uri,redirect_uris_json,created_at) VALUES(?,?,?,?,?)`, client.ClientID, client.ClientName, nullableString(client.ClientURI), string(rawRedirects), client.CreatedAt)
	return client, err
}

func (s *Store) GetOAuthClient(ctx context.Context, clientID string) (OAuthClient, error) {
	var client OAuthClient
	var clientURI sql.NullString
	var rawRedirects string
	err := s.DB.QueryRowContext(ctx, `SELECT client_id,client_name,client_uri,redirect_uris_json,created_at FROM oauth_clients WHERE client_id=?`, clientID).Scan(&client.ClientID, &client.ClientName, &clientURI, &rawRedirects, &client.CreatedAt)
	if err != nil {
		return OAuthClient{}, err
	}
	client.ClientURI = clientURI.String
	if err = json.Unmarshal([]byte(rawRedirects), &client.RedirectURIs); err != nil {
		return OAuthClient{}, err
	}
	return client, nil
}

func (s *Store) CreateOAuthAuthorizationCode(ctx context.Context, code OAuthAuthorizationCode) error {
	rawHostIDs, err := json.Marshal(code.HostIDs)
	if err != nil {
		return err
	}
	disabledJSON, disabledTools, err := encodeDisabledTools(code.DisabledTools)
	if err != nil {
		return err
	}
	code.DisabledTools = disabledTools
	policyJSON, commandPolicy, err := cmdpolicy.EncodeTokenPolicy(code.CommandPolicy)
	if err != nil {
		return err
	}
	code.CommandPolicy = commandPolicy
	if code.CreatedAt == 0 {
		code.CreatedAt = time.Now().Unix()
	}
	_, err = s.DB.ExecContext(ctx, `INSERT INTO oauth_authorization_codes(code_hash,client_id,redirect_uri,resource,code_challenge,scope,all_hosts,manage_hosts,host_ids_json,disabled_tools_json,command_policy_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, code.CodeHash, code.ClientID, code.RedirectURI, code.Resource, code.CodeChallenge, code.Scope, boolInt(code.AllHosts), boolInt(code.ManageHosts), string(rawHostIDs), disabledJSON, policyJSON, code.ExpiresAt, code.CreatedAt)
	return err
}

func (s *Store) ExchangeOAuthAuthorizationCode(ctx context.Context, in OAuthAuthorizationCodeExchange) (OAuthAuthorizationCode, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	defer tx.Rollback()

	var code OAuthAuthorizationCode
	var allHosts, manageHosts int
	var rawHostIDs, disabledJSON, policyJSON string
	err = tx.QueryRowContext(ctx, `SELECT code_hash,client_id,redirect_uri,resource,code_challenge,scope,all_hosts,manage_hosts,host_ids_json,disabled_tools_json,command_policy_json,expires_at,created_at,used_at,grant_id FROM oauth_authorization_codes WHERE code_hash=?`, in.CodeHash).Scan(&code.CodeHash, &code.ClientID, &code.RedirectURI, &code.Resource, &code.CodeChallenge, &code.Scope, &allHosts, &manageHosts, &rawHostIDs, &disabledJSON, &policyJSON, &code.ExpiresAt, &code.CreatedAt, &code.UsedAt, &code.GrantID)
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	code.AllHosts = allHosts != 0
	code.ManageHosts = manageHosts != 0
	code.CommandPolicy = cmdpolicy.DecodeTokenPolicy(policyJSON)
	if err = json.Unmarshal([]byte(rawHostIDs), &code.HostIDs); err != nil {
		return OAuthAuthorizationCode{}, err
	}
	code.DisabledTools, err = decodeDisabledTools(disabledJSON)
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	valid := subtle.ConstantTimeCompare([]byte(code.CodeChallenge), []byte(in.CodeChallenge)) == 1 &&
		code.ClientID == in.ClientID &&
		code.RedirectURI == in.RedirectURI &&
		code.Resource == in.Resource &&
		code.ExpiresAt > in.Now
	if !valid {
		return OAuthAuthorizationCode{}, sql.ErrNoRows
	}
	if code.UsedAt.Valid {
		if !code.GrantID.Valid {
			return OAuthAuthorizationCode{}, errors.New("OAuth authorization code tombstone is missing its grant ID")
		}
		if err = revokeOAuthGrantTx(ctx, tx, code.GrantID.String, in.Now); err != nil {
			return OAuthAuthorizationCode{}, err
		}
		if err = tx.Commit(); err != nil {
			return OAuthAuthorizationCode{}, err
		}
		return OAuthAuthorizationCode{}, ErrOAuthAuthorizationCodeReuse
	}

	accessToken, err := createTokenTx(ctx, tx, TokenCreate{
		Name:          in.AccessTokenName,
		Hash:          in.AccessTokenHash,
		AllHosts:      code.AllHosts,
		ManageHosts:   code.ManageHosts,
		DisabledTools: code.DisabledTools,
		CommandPolicy: code.CommandPolicy,
		HostIDs:       code.HostIDs,
		Source:        "oauth",
		ExpiresAt:     in.AccessExpiresAt,
		Resource:      code.Resource,
		ClientID:      code.ClientID,
	}, in.Now)
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	if err = insertOAuthRefreshTokenTx(ctx, tx, OAuthRefreshToken{
		TokenHash:     in.RefreshTokenHash,
		GrantID:       in.GrantID,
		AccessTokenID: accessToken.ID,
		ClientID:      code.ClientID,
		Resource:      code.Resource,
		Scope:         code.Scope,
		AllHosts:      code.AllHosts,
		ManageHosts:   code.ManageHosts,
		DisabledTools: code.DisabledTools,
		CommandPolicy: code.CommandPolicy,
		HostIDs:       code.HostIDs,
		ExpiresAt:     in.RefreshExpiresAt,
		CreatedAt:     in.Now,
	}); err != nil {
		return OAuthAuthorizationCode{}, err
	}
	result, err := tx.ExecContext(ctx, `UPDATE oauth_authorization_codes SET used_at=?,grant_id=? WHERE code_hash=? AND used_at IS NULL`, in.Now, in.GrantID, in.CodeHash)
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	updated, err := result.RowsAffected()
	if err != nil {
		return OAuthAuthorizationCode{}, err
	}
	if updated != 1 {
		return OAuthAuthorizationCode{}, ErrOAuthAuthorizationCodeReuse
	}
	if err = tx.Commit(); err != nil {
		return OAuthAuthorizationCode{}, err
	}
	code.UsedAt = sql.NullInt64{Int64: in.Now, Valid: true}
	code.GrantID = sql.NullString{String: in.GrantID, Valid: true}
	return code, nil
}
func (s *Store) CreateOAuthRefreshToken(ctx context.Context, token OAuthRefreshToken) error {
	if token.GrantID == "" {
		return errors.New("OAuth grant ID 不能为空")
	}
	if token.CreatedAt == 0 {
		token.CreatedAt = time.Now().Unix()
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var revoked int
	if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM oauth_refresh_tokens WHERE grant_id=? AND revoked_at IS NOT NULL`, token.GrantID).Scan(&revoked); err != nil {
		return err
	}
	if revoked != 0 {
		return ErrOAuthGrantRevoked
	}
	if err = insertOAuthRefreshTokenTx(ctx, tx, token); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) RotateOAuthRefreshToken(ctx context.Context, in OAuthRefreshTokenRotation) (OAuthRefreshToken, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	defer tx.Rollback()

	var token OAuthRefreshToken
	var allHosts, manageHosts int
	var rawHostIDs, disabledJSON, policyJSON string
	err = tx.QueryRowContext(ctx, `SELECT token_hash,grant_id,access_token_id,client_id,resource,scope,all_hosts,manage_hosts,host_ids_json,disabled_tools_json,command_policy_json,expires_at,created_at,used_at,revoked_at FROM oauth_refresh_tokens WHERE token_hash=?`, in.TokenHash).Scan(&token.TokenHash, &token.GrantID, &token.AccessTokenID, &token.ClientID, &token.Resource, &token.Scope, &allHosts, &manageHosts, &rawHostIDs, &disabledJSON, &policyJSON, &token.ExpiresAt, &token.CreatedAt, &token.UsedAt, &token.RevokedAt)
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	token.AllHosts = allHosts != 0
	token.ManageHosts = manageHosts != 0
	token.CommandPolicy = cmdpolicy.DecodeTokenPolicy(policyJSON)
	if err = json.Unmarshal([]byte(rawHostIDs), &token.HostIDs); err != nil {
		return OAuthRefreshToken{}, err
	}
	token.DisabledTools, err = decodeDisabledTools(disabledJSON)
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	if token.ClientID != in.ClientID || token.Resource != in.Resource || token.ExpiresAt <= in.Now || token.RevokedAt.Valid {
		return OAuthRefreshToken{}, sql.ErrNoRows
	}
	if token.UsedAt.Valid {
		if err = revokeOAuthGrantTx(ctx, tx, token.GrantID, in.Now); err != nil {
			return OAuthRefreshToken{}, err
		}
		if err = tx.Commit(); err != nil {
			return OAuthRefreshToken{}, err
		}
		return OAuthRefreshToken{}, ErrOAuthRefreshReuse
	}
	result, err := tx.ExecContext(ctx, `UPDATE oauth_refresh_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL`, in.Now, in.TokenHash)
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	used, err := result.RowsAffected()
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	if used != 1 {
		return OAuthRefreshToken{}, ErrOAuthRefreshReuse
	}
	// 原地续期授权对应的访问令牌行：旧访问令牌随之失效，令牌 ID 不变。
	renewed, err := tx.ExecContext(ctx, `UPDATE tokens SET token_hash=?,expires_at=? WHERE id=? AND source='oauth'`, in.AccessTokenHash, in.AccessExpiresAt, token.AccessTokenID)
	if err != nil {
		return OAuthRefreshToken{}, err
	}
	if n, err := renewed.RowsAffected(); err != nil {
		return OAuthRefreshToken{}, err
	} else if n != 1 {
		// 访问令牌行已不存在，授权无法继续，要求客户端重新授权。
		return OAuthRefreshToken{}, sql.ErrNoRows
	}
	if err = insertOAuthRefreshTokenTx(ctx, tx, OAuthRefreshToken{
		TokenHash:     in.RefreshTokenHash,
		GrantID:       token.GrantID,
		AccessTokenID: token.AccessTokenID,
		ClientID:      token.ClientID,
		Resource:      token.Resource,
		Scope:         token.Scope,
		AllHosts:      token.AllHosts,
		ManageHosts:   token.ManageHosts,
		DisabledTools: token.DisabledTools,
		CommandPolicy: token.CommandPolicy,
		HostIDs:       token.HostIDs,
		ExpiresAt:     in.RefreshExpiresAt,
		CreatedAt:     in.Now,
	}); err != nil {
		return OAuthRefreshToken{}, err
	}
	if err = tx.Commit(); err != nil {
		return OAuthRefreshToken{}, err
	}
	token.UsedAt = sql.NullInt64{Int64: in.Now, Valid: true}
	return token, nil
}

// insertOAuthRefreshTokenTx 在事务内写入一条刷新令牌记录。
// 由授权码交换、刷新令牌轮换与直接创建三处共用，确保列顺序与序列化方式一致。
func insertOAuthRefreshTokenTx(ctx context.Context, tx *sql.Tx, token OAuthRefreshToken) error {
	rawHostIDs, err := json.Marshal(token.HostIDs)
	if err != nil {
		return err
	}
	disabledJSON, _, err := encodeDisabledTools(token.DisabledTools)
	if err != nil {
		return err
	}
	policyJSON, _, err := cmdpolicy.EncodeTokenPolicy(token.CommandPolicy)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO oauth_refresh_tokens(token_hash,grant_id,access_token_id,client_id,resource,scope,all_hosts,manage_hosts,host_ids_json,disabled_tools_json,command_policy_json,expires_at,created_at,used_at,revoked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, token.TokenHash, token.GrantID, token.AccessTokenID, token.ClientID, token.Resource, token.Scope, boolInt(token.AllHosts), boolInt(token.ManageHosts), string(rawHostIDs), disabledJSON, policyJSON, token.ExpiresAt, token.CreatedAt, nullInt(token.UsedAt), nullInt(token.RevokedAt))
	return err
}

func revokeOAuthGrantTx(ctx context.Context, tx *sql.Tx, grantID string, now int64) error {
	if _, err := tx.ExecContext(ctx, `UPDATE tokens SET expires_at=? WHERE id IN (SELECT access_token_id FROM oauth_refresh_tokens WHERE grant_id=?)`, now, grantID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `UPDATE oauth_refresh_tokens SET revoked_at=? WHERE grant_id=? AND revoked_at IS NULL`, now, grantID)
	return err
}

// PruneExpiredOAuth 删除已经失效的 OAuth 记录：
//   - 已过期、且没有任何可用刷新令牌指向的 OAuth 访问令牌行，连同其主机授权与会话状态；
//   - 已过期的刷新令牌与授权码。校验时它们先按过期判无效，不再承担重放检测，留着只会占空间。
//
// 访问令牌暂时过期但刷新令牌仍可用的授权会保留：客户端下次刷新时原地续期同一行。
func (s *Store) PruneExpiredOAuth(ctx context.Context, now int64) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// 非关联子查询：SQLite 每条语句只把可用授权的 access_token_id 物化一次，
	// 不会对每个过期令牌重扫一遍没有索引的刷新令牌历史。access_token_id 为 NOT NULL，NOT IN 没有 NULL 陷阱。
	const deadTokens = `SELECT id FROM tokens WHERE source='oauth' AND expires_at<=? AND id NOT IN (
		SELECT access_token_id FROM oauth_refresh_tokens
		WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at>?)`
	for _, query := range []string{
		`DELETE FROM token_hosts WHERE token_id IN (` + deadTokens + `)`,
		`DELETE FROM sessions WHERE token_id IN (` + deadTokens + `)`,
		`DELETE FROM tokens WHERE id IN (` + deadTokens + `)`,
	} {
		if _, err = tx.ExecContext(ctx, query, now, now); err != nil {
			return err
		}
	}
	for _, query := range []string{
		`DELETE FROM oauth_refresh_tokens WHERE expires_at<=?`,
		`DELETE FROM oauth_authorization_codes WHERE expires_at<=?`,
	} {
		if _, err = tx.ExecContext(ctx, query, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) ValidateHostIDs(ctx context.Context, hostIDs []int64) ([]int64, error) {
	seen := make(map[int64]struct{}, len(hostIDs))
	unique := make([]int64, 0, len(hostIDs))
	for _, hostID := range hostIDs {
		if hostID <= 0 {
			return nil, errors.New("主机 ID 无效")
		}
		if _, ok := seen[hostID]; ok {
			continue
		}
		var exists int
		if err := s.DB.QueryRowContext(ctx, `SELECT 1 FROM hosts WHERE id=?`, hostID).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil, errors.New("所选主机不存在")
			}
			return nil, err
		}
		seen[hostID] = struct{}{}
		unique = append(unique, hostID)
	}
	return unique, nil
}

func nullableString(value string) any {
	if value == "" {
		return nil
	}
	return value
}

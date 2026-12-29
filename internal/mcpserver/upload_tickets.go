package mcpserver

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"onessh/internal/files"
	"onessh/internal/store"
)

const uploadLimit int64 = 8 << 30

type uploadInput struct {
	Host   string `json:"host" jsonschema:"目标 SSH 主机名，取自 hosts_list"`
	Path   string `json:"path" jsonschema:"远程目标文件完整路径，支持 ~/ 和相对路径，父目录不存在时自动创建"`
	SHA256 string `json:"sha256,omitempty" jsonschema:"可选的本地文件 SHA-256（64 位十六进制），校验不符时不替换目标"`
}

type uploadTicket struct {
	URL       string `json:"upload_url"`
	Token     string `json:"upload_token"`
	ExpiresAt int64  `json:"expires_at"`
	MaxBytes  int64  `json:"max_bytes"`
}

// 票据只保留指向原授权的索引和目标快照，不持有 MCP 密钥、SSH 凭据或文件内容。
type uploadGrant struct {
	input     uploadInput
	tokenID   int64
	tokenName string
	resource  string
	host      uploadHost
	entry     string
	expires   time.Time
}

// 主机可能被原地编辑，也可能删除后复用名称和行号。
type uploadHost struct {
	id, created             int64
	addr, user, fingerprint string
	port                    int
}

func uploadIdentity(h store.Host) uploadHost {
	return uploadHost{h.ID, h.CreatedAt, h.Addr, h.Username, h.HostKeyFP.String, h.Port}
}

type uploadTickets struct {
	mu      sync.Mutex
	pending map[[sha256.Size]byte]uploadGrant
	active  map[int64]int
	running int
}

func (u *uploadTickets) issue(g uploadGrant, now time.Time) (string, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	count := 0
	for key, existing := range u.pending {
		if !now.Before(existing.expires) {
			delete(u.pending, key)
		} else if existing.tokenID == g.tokenID {
			count++
		}
	}
	if len(u.pending) >= 256 || count >= 16 {
		return "", errors.New("未使用的上传票据过多，请先完成上传或等待票据过期")
	}
	if u.pending == nil {
		u.pending = make(map[[sha256.Size]byte]uploadGrant)
	}
	secret := "osu_" + rand.Text()
	u.pending[sha256.Sum256([]byte(secret))] = g
	return secret, nil
}

// 先消费再读正文；即使失败也不能用同一票据重试。
func (u *uploadTickets) take(secret string, now time.Time) (uploadGrant, bool) {
	key := sha256.Sum256([]byte(secret))
	u.mu.Lock()
	defer u.mu.Unlock()
	g, ok := u.pending[key]
	delete(u.pending, key)
	return g, ok && now.Before(g.expires)
}

func (u *uploadTickets) start(id int64) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.running >= 4 || u.active[id] >= 2 {
		return false
	}
	if u.active == nil {
		u.active = make(map[int64]int)
	}
	u.active[id]++
	u.running++
	return true
}

func (u *uploadTickets) finish(id int64) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.running--
	u.active[id]--
	if u.active[id] == 0 {
		delete(u.active, id)
	}
}

func (s *Server) registerUpload() {
	tool := &mcp.Tool{
		Name: "file_upload", Title: "申请本地文件上传凭据",
		Description: "为本机到远端的单文件上传签发一次性凭据，不会自动读取本机文件。需能在本机执行 curl 或发 HTTP 请求。" +
			"5 分钟内向同源 upload_url 发 PUT，使用 Authorization: Bearer <upload_token> 和原始文件正文（含 Content-Length，最大 8 GiB），例如 curl -T 本地文件 -H 'Authorization: Bearer …' 上传地址。" +
			"PUT 成功返回 bytes 和 sha256，替换同名目录项（包括符号链接），失败需重新申请。远端主机间复制用 file_transfer。",
		Annotations: &mcp.ToolAnnotations{DestructiveHint: new(true), OpenWorldHint: new(true)},
	}
	// 签发结果含凭据，不分配卡片，也不向其他卡片开放回调。
	if s.apps.enabled {
		tool.Meta = mcp.Meta{"ui": map[string]any{"visibility": []string{"model"}}, appLegacyAccessibleKey: false}
	}
	register(s, tool, s.issueUpload)
}

func (s *Server) issueUpload(ctx context.Context, _ *mcp.CallToolRequest, in uploadInput) (*mcp.CallToolResult, uploadTicket, error) {
	var out uploadTicket
	host, err := AuthorizedHost(ctx, in.Host)
	if err != nil {
		return errorResult(err.Error()), out, nil
	}
	p, _ := FromContext(ctx)
	if p.Token.ID == 0 || p.resource == "" {
		return errorResult("上传需要通过 OneSSH 的 HTTP MCP 端点申请"), out, nil
	}
	if in.Path == "" || len(in.Path) > 4096 || strings.ContainsRune(in.Path, 0) {
		return errorResult("目标路径不能为空、含 NUL 或超过 4096 字节"), out, nil
	}
	if in.SHA256 != "" {
		if len(in.SHA256) != 2*sha256.Size {
			return errorResult("sha256 长度必须为 64 位"), out, nil
		}
		var sum [sha256.Size]byte
		if _, err := hex.Decode(sum[:], []byte(in.SHA256)); err != nil {
			return errorResult("sha256 必须为十六进制"), out, nil
		}
		in.SHA256 = strings.ToLower(in.SHA256)
	}
	client, err := s.Files.Clients.Get(ctx, in.Host)
	if err != nil {
		return errorResult(err.Error()), out, nil
	}
	target, reason := s.resolveWriteTarget(client, in.Path)
	if reason != "" {
		return policyDenied(ctx, "路径策略", reason), out, nil
	}
	if err := files.CheckUploadTarget(client, target.Entry); err != nil {
		return errorResult(err.Error()), out, nil
	}
	// 首次连接会固定指纹，取连接后的值用于后续两次复查。
	current, err := s.Store.GetHostByName(ctx, in.Host)
	if !host.HostKeyFP.Valid {
		host.HostKeyFP = current.HostKeyFP
	}
	if err != nil || current.ArchivedAt.Valid || uploadIdentity(host) != uploadIdentity(current) {
		return errorResult("主机已变更，请重新确认目标"), out, nil
	}
	now := time.Now()
	g := uploadGrant{input: in, tokenID: p.Token.ID, tokenName: p.Token.Name, resource: p.resource,
		host: uploadIdentity(current), entry: target.Entry, expires: now.Add(5 * time.Minute)}
	secret, err := s.uploads.issue(g, now)
	if err != nil {
		return errorResult(err.Error()), out, nil
	}
	return nil, uploadTicket{URL: p.resource + "/uploads", Token: secret, ExpiresAt: g.expires.Unix(), MaxBytes: uploadLimit}, nil
}

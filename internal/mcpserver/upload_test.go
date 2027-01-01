package mcpserver

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"onessh/internal/cmdpolicy"
	"onessh/internal/cryptox"
	"onessh/internal/files"
	"onessh/internal/pathpolicy"
	"onessh/internal/store"
)

const uploadMCPSecret = "secret-upload-test"

type uploadFixture struct {
	*policyHarness
	session         *mcp.ClientSession
	root            string
	hostID, tokenID int64
}

func newUploadFixture(t *testing.T) *uploadFixture {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("本地 SFTP 服务端在 Windows 上无法模拟 POSIX 路径和权限")
	}
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	policy, err := pathpolicy.Parse("deny", []string{root + "/private"})
	if err != nil {
		t.Fatal(err)
	}
	h := newPolicyHarness(t, Options{PathPolicy: policy})
	h.http.Client().Timeout = 10 * time.Second
	box, err := cryptox.New(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	password, err := box.Seal([]byte("pw"))
	if err != nil {
		t.Fatal(err)
	}
	host, err := h.st.CreateHost(t.Context(), store.Host{
		Name: "box", Addr: "127.0.0.1", Port: startSFTPServer(t, root), Username: "u", AuthType: "password", PasswordEnc: password,
	})
	if err != nil {
		t.Fatal(err)
	}
	token := h.createToken(t, "upload", uploadMCPSecret, cmdpolicy.TokenPolicy{})
	return &uploadFixture{h, h.connectBearer(t, t.Context(), uploadMCPSecret), root, host.ID, token.ID}
}

func (u *uploadFixture) issue(t *testing.T, path, digest string) string {
	t.Helper()
	args := map[string]any{"host": "box", "path": path}
	if digest != "" {
		args["sha256"] = digest
	}
	result, err := u.session.CallTool(t.Context(), &mcp.CallToolParams{Name: "file_upload", Arguments: args})
	if err != nil || result.IsError {
		t.Fatalf("签发上传票据失败: %v %s", err, toolText(result))
	}
	raw, err := json.Marshal(result.StructuredContent)
	if err != nil {
		t.Fatal(err)
	}
	var ticket struct {
		URL       string `json:"upload_url"`
		Token     string `json:"upload_token"`
		ExpiresAt int64  `json:"expires_at"`
		MaxBytes  int64  `json:"max_bytes"`
	}
	if err := json.Unmarshal(raw, &ticket); err != nil {
		t.Fatal(err)
	}
	if ticket.URL != "https://onessh.example/mcp/uploads" || ticket.Token == "" || ticket.ExpiresAt <= time.Now().Unix() || ticket.MaxBytes != 8<<30 {
		t.Fatal("上传地址、票据、有效期或大小上限不正确")
	}
	return ticket.Token
}

func (u *uploadFixture) send(t *testing.T, method, token string, data []byte, want int) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, u.http.URL+"/mcp/uploads", bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := u.http.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != want {
		t.Fatalf("%s 上传返回 %d，期望 %d", method, resp.StatusCode, want)
	}
	if want == http.StatusOK {
		var got files.WriteResult
		if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		if got.Bytes != int64(len(data)) || got.SHA256 != fmt.Sprintf("%x", sha256.Sum256(data)) {
			t.Fatalf("上传结果字节数或摘要不符: %+v", got)
		}
	}
}

func (u *uploadFixture) checkAudit(t *testing.T, ticket, putOutcome string) {
	t.Helper()
	rows, err := u.st.ListAudit(t.Context(), nil, nil, []string{"file_upload", "file_upload_put"}, nil, "", 0, 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[1].Tool != "file_upload" || rows[1].Outcome != store.AuditOutcomeOK || rows[0].Tool != "file_upload_put" || rows[0].Outcome != putOutcome {
		t.Fatalf("应有一条签发成功审计和一条上传 %s 审计，实际 %d 条，结果或工具不符", putOutcome, len(rows))
	}
	for _, row := range rows {
		if strings.Contains(row.ParamsJSON, ticket) || strings.Contains(row.ParamsJSON, uploadMCPSecret) {
			t.Fatalf("%s 的审计参数泄露凭据", row.Tool)
		}
	}
}

func TestFileUpload(t *testing.T) {
	for _, tc := range []struct {
		name string
		data []byte
	}{
		{"二进制覆盖", bytes.Repeat([]byte{0, 0xff, '\r', '\n', 0x80}, 1<<20)},
		{"空文件", nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u := newUploadFixture(t)
			path, digest := u.root+"/payload", ""
			if tc.data != nil {
				if err := os.WriteFile(path, []byte("old"), 0o600); err != nil {
					t.Fatal(err)
				}
				digest = fmt.Sprintf("%x", sha256.Sum256(tc.data))
			}
			ticket := u.issue(t, path, digest)
			u.send(t, "PUT", ticket, tc.data, 200)
			u.checkAudit(t, ticket, store.AuditOutcomeOK)
			u.send(t, "PUT", ticket, []byte("replay"), 401)
			if data, err := os.ReadFile(path); err != nil || !bytes.Equal(data, tc.data) {
				t.Fatalf("远端内容不符，实际 %d 字节: %v", len(data), err)
			}
			if tc.data != nil {
				if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
					t.Fatalf("覆盖后应保留 0600 权限: %v, %v", info, err)
				}
			}
		})
	}
}

func TestFileUploadRejectsInvalidRequests(t *testing.T) {
	u := newUploadFixture(t)
	if err := os.Mkdir(u.root+"/private", 0o700); err != nil {
		t.Fatal(err)
	}
	callTool(t, t.Context(), u.session, "file_upload", map[string]any{"host": "box", "path": u.root + "/private/file"})
	if n := countRows(t, u.policyHarness, `SELECT count(*) FROM audit WHERE tool='file_upload' AND outcome='denied'`); n != 1 {
		t.Fatalf("路径策略拒绝签发应有一条 denied 审计，实际 %d 条", n)
	}
	callTool(t, t.Context(), u.session, "file_upload", map[string]any{"host": "box", "path": u.root})
	callTool(t, t.Context(), u.session, "file_upload", map[string]any{"host": "box", "path": "file", "sha256": strings.Repeat("x", 64)})
	callTool(t, t.Context(), u.session, "file_upload", map[string]any{"host": "other", "path": "file"})
	path := u.root + "/file"
	u.send(t, "PUT", uploadMCPSecret, nil, 401)
	u.send(t, "POST", u.issue(t, path, ""), nil, 405)
	ticket := u.issue(t, path, "")
	if err := os.Mkdir(path, 0o700); err != nil {
		t.Fatal(err)
	}
	u.send(t, "PUT", ticket, []byte("new"), 409)
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		t.Fatalf("上传不应替换目录: %v, %v", info, err)
	}
}

func TestFileUploadPreservesOriginalOnFailure(t *testing.T) {
	u := newUploadFixture(t)
	path := u.root + "/file"
	if err := os.WriteFile(path, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	checkOriginal := func(t *testing.T) {
		t.Helper()
		if data, err := os.ReadFile(path); err != nil || string(data) != "old" {
			t.Fatalf("原文件被改写: %q, %v", data, err)
		}
		if entries, err := os.ReadDir(u.root); err != nil || len(entries) != 1 {
			t.Fatalf("临时文件残留: %v, %v", entries, err)
		}
	}
	u.send(t, "PUT", u.issue(t, path, strings.Repeat("0", 64)), []byte("bad"), 422)
	checkOriginal(t)

	// 直接发送 HTTP/1.1，避免客户端补上长度或在正文截断时先于服务端报错。
	for _, tc := range []struct {
		name, headers, body string
		want                int
	}{
		{"缺少长度", "Transfer-Encoding: chunked", "0\r\n\r\n", 411},
		{"超限", fmt.Sprintf("Content-Length: %d", int64(8<<30)+1), "", 413},
		{"截断与并发重放", "Content-Length: 4\r\nExpect: 100-continue", "bad", 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ticket := u.issue(t, path, "")
			conn, err := net.DialTCP("tcp", nil, u.http.Listener.Addr().(*net.TCPAddr))
			if err != nil {
				t.Fatal(err)
			}
			defer conn.Close()
			if err := conn.SetDeadline(time.Now().Add(10 * time.Second)); err != nil {
				t.Fatal(err)
			}
			if _, err := fmt.Fprintf(conn, "PUT /mcp/uploads HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer %s\r\n%s\r\n\r\n", ticket, tc.headers); err != nil {
				t.Fatal(err)
			}
			reader := bufio.NewReader(conn)
			readStatus := func(want int) {
				t.Helper()
				resp, err := http.ReadResponse(reader, nil)
				if err != nil {
					t.Fatal(err)
				}
				resp.Body.Close()
				if resp.StatusCode != want {
					t.Fatalf("PUT 返回 %d，期望 %d", resp.StatusCode, want)
				}
			}
			if strings.Contains(tc.headers, "Expect:") {
				// 首次 PUT 正在等正文时重放，不能等到上传完成才消耗票据。
				readStatus(100)
				u.send(t, "PUT", ticket, []byte("replay"), 401)
			}
			if _, err := conn.Write([]byte(tc.body)); err != nil {
				t.Fatal(err)
			}
			if err := conn.CloseWrite(); err != nil {
				t.Fatal(err)
			}
			readStatus(tc.want)
			checkOriginal(t)
		})
	}
}

func TestFileUploadRechecksAuthorization(t *testing.T) {
	for _, change := range []string{"撤销令牌", "令牌过期", "收窄主机授权", "禁用文件工具", "归档主机", "改动主机地址", "父目录链接转向受保护目录"} {
		t.Run(change, func(t *testing.T) {
			u := newUploadFixture(t)
			link := u.root + "/link"
			if err := os.Symlink(".", link); err != nil {
				t.Fatal(err)
			}
			ticket := u.issue(t, link+"/file", "")
			ctx := t.Context()
			var err error
			switch change {
			case "撤销令牌":
				err = u.st.DeleteToken(ctx, u.tokenID)
			case "令牌过期":
				_, err = u.st.DB.ExecContext(ctx, `UPDATE tokens SET expires_at=? WHERE id=?`, time.Now().Unix(), u.tokenID)
			case "改动主机地址":
				_, err = u.st.DB.ExecContext(ctx, `UPDATE hosts SET port=1 WHERE id=?`, u.hostID)
			case "收窄主机授权":
				_, err = u.st.UpdateToken(ctx, u.tokenID, store.TokenUpdate{Name: "upload"})
			case "禁用文件工具":
				_, err = u.st.UpdateToken(ctx, u.tokenID, store.TokenUpdate{Name: "upload", AllHosts: true, DisabledTools: []string{"files"}})
			case "归档主机":
				err = u.st.ArchiveHost(ctx, u.hostID, time.Now().Unix())
			case "父目录链接转向受保护目录":
				if err := os.Mkdir(u.root+"/private", 0o700); err != nil {
					t.Fatal(err)
				}
				if err := os.Remove(link); err != nil {
					t.Fatal(err)
				}
				err = os.Symlink("private", link)
			}
			if err != nil {
				t.Fatal(err)
			}
			u.send(t, "PUT", ticket, []byte("new"), 403)
			u.checkAudit(t, ticket, store.AuditOutcomeDenied)
			for _, path := range []string{u.root + "/file", link + "/file"} {
				if _, err := os.Stat(path); !os.IsNotExist(err) {
					t.Fatalf("被拒的 PUT 不应写入 %s: %v", path, err)
				}
			}
		})
	}
}

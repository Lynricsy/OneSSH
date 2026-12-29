package mcpserver

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"onessh/internal/store"
)

// 服务端已经接受票据并创建临时文件后，才允许正文的最后几个字节通过。
type uploadBarrier func() error

func (change uploadBarrier) Read([]byte) (int, error) {
	if err := change(); err != nil {
		return 0, err
	}
	return 0, io.EOF
}

func TestUploadRechecksBeforeCommit(t *testing.T) {
	for _, action := range []string{"撤销令牌", "改指受保护目录", "轮换 OAuth 密钥"} {
		t.Run(action, func(t *testing.T) {
			u := newUploadFixture(t)
			dir := u.root + "/live"
			if err := os.Mkdir(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			link := u.root + "/current"
			if err := os.Symlink(dir, link); err != nil {
				t.Fatal(err)
			}
			path := link + "/data"
			want := http.StatusForbidden
			if action == "轮换 OAuth 密钥" {
				if _, err := u.st.DB.ExecContext(t.Context(), `UPDATE tokens SET source='oauth',resource=?,expires_at=? WHERE id=?`, "https://onessh.example/mcp", time.Now().Add(time.Minute).Unix(), u.tokenID); err != nil {
					t.Fatal(err)
				}
				want = http.StatusOK
			}
			ticket := u.issue(t, path, "")
			barrier := uploadBarrier(func() error {
				switch action {
				case "撤销令牌":
					return u.st.DeleteToken(t.Context(), u.tokenID)
				case "改指受保护目录":
					if err := os.Remove(link); err != nil {
						return err
					}
					return os.Symlink(u.root+"/private", link)
				default:
					_, err := u.st.DB.ExecContext(t.Context(), `UPDATE tokens SET token_hash=?,expires_at=? WHERE id=?`, store.TokenHash("rotated"), time.Now().Add(time.Hour).Unix(), u.tokenID)
					return err
				}
			})
			body := io.MultiReader(strings.NewReader(strings.Repeat("x", 32768)), barrier, strings.NewReader("end"))
			req := httptest.NewRequestWithContext(t.Context(), http.MethodPut, "/mcp/uploads", body)
			req.ContentLength = 32771
			req.Header.Set("Authorization", "Bearer "+ticket)
			w := httptest.NewRecorder()
			u.http.Config.Handler.ServeHTTP(w, req)
			if w.Code != want {
				t.Fatalf("状态 %d，预期 %d：%s", w.Code, want, w.Body.String())
			}
			if want == http.StatusOK {
				if data, err := os.ReadFile(path); err != nil || len(data) != 32771 || string(data[32768:]) != "end" {
					t.Fatalf("轮换后文件未完整写入：%d 字节，%v", len(data), err)
				}
				return
			}
			if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
				t.Fatalf("拒绝后临时目录有残留：%v，%v", entries, err)
			}
			if _, err := os.Stat(path); !os.IsNotExist(err) {
				t.Fatalf("拒绝后目标仍被改写：%v", err)
			}
		})
	}
}

package mcpserver

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
	"onessh/internal/cmdpolicy"
	"onessh/internal/cryptox"
	"onessh/internal/pathpolicy"
	"onessh/internal/store"
	"onessh/internal/toolgroups"
)

// startSFTPServer 起一个只提供 sftp 子系统的进程内 SSH 服务，文件操作落在本机真实目录上，
// 符号链接因此是真的符号链接。协议路径直接映射到本机文件系统，只有本机是 POSIX 时才能模拟 POSIX 远端，
// 调用方需先在 Windows 上跳过。
func startSFTPServer(t *testing.T, workDir string) int {
	t.Helper()
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	config := &ssh.ServerConfig{PasswordCallback: func(_ ssh.ConnMetadata, pw []byte) (*ssh.Permissions, error) {
		if string(pw) != "pw" {
			return nil, errors.New("wrong password")
		}
		return nil, nil
	}}
	config.AddHostKey(signer)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			raw, err := listener.Accept()
			if err != nil {
				return
			}
			go serveSFTPConn(raw, config, workDir)
		}
	}()
	return listener.Addr().(*net.TCPAddr).Port
}

func serveSFTPConn(raw net.Conn, config *ssh.ServerConfig, workDir string) {
	defer raw.Close()
	conn, channels, requests, err := ssh.NewServerConn(raw, config)
	if err != nil {
		return
	}
	defer conn.Close()
	go ssh.DiscardRequests(requests)
	for newChannel := range channels {
		if newChannel.ChannelType() != "session" {
			_ = newChannel.Reject(ssh.UnknownChannelType, "only session")
			continue
		}
		channel, reqs, err := newChannel.Accept()
		if err != nil {
			continue
		}
		go func() {
			defer channel.Close()
			for req := range reqs {
				if req.Type != "subsystem" || len(req.Payload) < 4 || string(req.Payload[4:]) != "sftp" {
					_ = req.Reply(false, nil)
					continue
				}
				_ = req.Reply(true, nil)
				server, err := sftp.NewServer(channel, sftp.WithServerWorkingDirectory(workDir))
				if err != nil {
					return
				}
				_ = server.Serve()
				return
			}
		}()
	}
}

func TestPathPolicyDeniesProtectedWrites(t *testing.T) {
	// 规则与远端都是 POSIX 路径，Windows 上的临时目录既不是合法规则，也无法经本地 SFTP 服务端模拟远端。
	if runtime.GOOS == "windows" {
		t.Skip("本地 SFTP 服务端在 Windows 上按盘符路径解析，无法模拟 POSIX 远端")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"etc/ssh", "home/u", "tmp"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("../etc", filepath.Join(root, "tmp/x")); err != nil {
		t.Skipf("当前平台无法创建符号链接: %v", err)
	}
	// 父目录与末级都是链接：字面路径 tmp/x/ssh/authorized_keys2 与全量真实路径 tmp/decoy 都不在
	// etc/ssh 下，rename 替换的却是 etc/ssh/authorized_keys2 这个目录项。
	decoy := filepath.Join(root, "tmp/decoy")
	if err := os.WriteFile(decoy, []byte("decoy"), 0o644); err != nil {
		t.Fatal(err)
	}
	protectedLink := filepath.Join(root, "etc/ssh/authorized_keys2")
	if err := os.Symlink(decoy, protectedLink); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(root+"/home/u", filepath.Join(root, "tmp/hl")); err != nil {
		t.Fatal(err)
	}
	policy, err := pathpolicy.Parse("deny", []string{root + "/etc/ssh", "~/.ssh/authorized_keys"})
	if err != nil {
		t.Fatal(err)
	}
	h := newPolicyHarness(t, Options{PathPolicy: policy})
	box, err := cryptox.New(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	password, err := box.Seal([]byte("pw"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.st.CreateHost(ctx, store.Host{
		Name: "box", Addr: "127.0.0.1", Port: startSFTPServer(t, root+"/home/u"), Username: "u", AuthType: "password", PasswordEnc: password,
	}); err != nil {
		t.Fatal(err)
	}
	h.createToken(t, "path-policy", "secret-path-policy", cmdpolicy.TokenPolicy{})
	session := h.connectBearer(t, ctx, "secret-path-policy")

	cases := []struct {
		name string
		tool string
		args map[string]any
		want string
	}{
		{"字面命中", "file_write", map[string]any{"host": "box", "path": root + "/etc/ssh/sshd_config", "content": "x"}, "目标 " + root + "/etc/ssh/sshd_config"},
		{"符号链接绕过", "file_write", map[string]any{"host": "box", "path": root + "/tmp/x/ssh/sshd_config", "content": "x"}, "真实路径 " + root + "/etc/ssh/sshd_config"},
		{"~ 规则", "file_write", map[string]any{"host": "box", "path": "~/.ssh/authorized_keys", "content": "x"}, "~/.ssh/authorized_keys"},
		{"file_edit", "file_edit", map[string]any{"host": "box", "path": root + "/tmp/x/ssh/k", "edits": []map[string]string{{"old_text": "a", "new_text": "b"}}}, "真实路径"},
		{"file_transfer 目标", "file_transfer", map[string]any{"src_host": "box", "src_path": "/etc/hostname", "dst_host": "box", "dst_path": root + "/tmp/x/ssh/k"}, "真实路径"},
		{"file_upload 签发", "file_upload", map[string]any{"host": "box", "path": root + "/tmp/x/ssh/k"}, "真实路径"},
		{"父目录与末级都是链接", "file_write", map[string]any{"host": "box", "path": root + "/tmp/x/ssh/authorized_keys2", "content": "x"}, "实际改写的目录项 " + protectedLink},
		{"file_transfer 父目录与末级都是链接", "file_transfer", map[string]any{"src_host": "box", "src_path": decoy, "dst_host": "box", "dst_path": root + "/tmp/x/ssh/authorized_keys2"}, "实际改写的目录项 " + protectedLink},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			text := toolText(callTool(t, ctx, session, tc.tool, tc.args))
			if !strings.Contains(text, "网关路径策略拒绝了本次调用") || !strings.Contains(text, tc.want) {
				t.Fatalf("拒绝文案不符: %s", text)
			}
		})
	}
	if _, err := os.Stat(filepath.Join(root, "etc/ssh/sshd_config")); !os.IsNotExist(err) {
		t.Fatalf("被拒绝的写入不应落盘: %v", err)
	}
	if info, err := os.Lstat(protectedLink); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("受保护的目录项不应被 rename 替换: %v", err)
	}
	if data, _ := os.ReadFile(decoy); string(data) != "decoy" {
		t.Fatalf("链接目标不应被改写: %q", data)
	}
	if n := countRows(t, h, `SELECT count(*) FROM audit WHERE outcome=? AND deny_reason LIKE '路径策略%'`, store.AuditOutcomeDenied); n != len(cases) {
		t.Fatalf("路径策略拒绝应落成 %d 条 denied 审计，实际 %d", len(cases), n)
	}

	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "file_write", Arguments: map[string]any{"host": "box", "path": "notes/ok.txt", "content": "ok"}})
	if err != nil || result.IsError {
		t.Fatalf("未命中规则的写入应放行: %v %s", err, toolText(result))
	}
	if data, err := os.ReadFile(filepath.Join(root, "home/u/notes/ok.txt")); err != nil || string(data) != "ok" {
		t.Fatalf("放行的写入内容 = %q, %v", data, err)
	}

	// 经目录链接放行的写入落在校验过的真实目录项上，临时文件不残留在链接路径下。
	result, err = session.CallTool(ctx, &mcp.CallToolParams{Name: "file_write", Arguments: map[string]any{"host": "box", "path": root + "/tmp/hl/via-link.txt", "content": "via"}})
	if err != nil || result.IsError {
		t.Fatalf("经目录链接的写入应放行: %v %s", err, toolText(result))
	}
	if data, err := os.ReadFile(filepath.Join(root, "home/u/via-link.txt")); err != nil || string(data) != "via" {
		t.Fatalf("经目录链接的写入内容 = %q, %v", data, err)
	}
	if leftovers, _ := filepath.Glob(filepath.Join(root, "home/u/*.onessh-tmp-*")); len(leftovers) != 0 {
		t.Fatalf("临时文件残留: %q", leftovers)
	}

	// 末级是链接的已有文件：放行后原地改写链接目标，链接本身不被替换成普通文件。
	cfgLink := filepath.Join(root, "tmp/cfg-link")
	if err := os.Symlink(root+"/home/u/via-link.txt", cfgLink); err != nil {
		t.Fatal(err)
	}
	result, err = session.CallTool(ctx, &mcp.CallToolParams{Name: "file_write", Arguments: map[string]any{"host": "box", "path": cfgLink, "content": "edited"}})
	if err != nil || result.IsError {
		t.Fatalf("经末级链接的写入应放行: %v %s", err, toolText(result))
	}
	if info, err := os.Lstat(cfgLink); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("末级链接不应被替换: %v", err)
	}
	if data, err := os.ReadFile(filepath.Join(root, "home/u/via-link.txt")); err != nil || string(data) != "edited" {
		t.Fatalf("链接目标内容 = %q, %v", data, err)
	}
}

func TestPathPolicyInstructions(t *testing.T) {
	if text := serverInstructions(nil, false, true); !strings.Contains(text, "【路径策略】") {
		t.Fatalf("启用路径策略时应说明拒绝语义: %s", text)
	}
	if text := serverInstructions(nil, false, false); strings.Contains(text, "【路径策略】") {
		t.Fatal("默认 off 时不应出现路径策略段落")
	}
	if text := serverInstructions(toolgroups.Disabled{toolgroups.Files: true}, false, true); strings.Contains(text, "【路径策略】") {
		t.Fatal("files 组禁用时不应提到文件工具")
	}
}

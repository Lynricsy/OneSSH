package webapi

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/pkg/sftp"
)

// newLocalSFTP 用 pkg/sftp 自带服务端把本地目录暴露成一个 SFTP 远端（与 internal/files 的测试同款）。
// 协议路径直接映射到本机文件系统，只有本机是 POSIX 时才能模拟 POSIX 远端。
func newLocalSFTP(t *testing.T, workDir string) *sftp.Client {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("本地 SFTP 服务端在 Windows 上按盘符路径解析，无法模拟 POSIX 远端")
	}
	clientR, serverW := io.Pipe()
	serverR, clientW := io.Pipe()
	server, err := sftp.NewServer(struct {
		io.Reader
		io.WriteCloser
	}{serverR, serverW}, sftp.WithServerWorkingDirectory(workDir))
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = server.Serve() }()
	client, err := sftp.NewClientPipe(clientR, clientW)
	if err != nil {
		t.Fatal(err)
	}
	// 先关服务端：它关掉写端后客户端的读协程才能收到 EOF，反过来 client.Close 会一直等。
	t.Cleanup(func() {
		server.Close()
		client.Close()
	})
	return client
}

// 同主机把 /a/x/x 复制或移动到 /a（/a/x 已存在）时，目标 /a/x 包含源：选「覆盖」也绝不能删掉目标，
// 否则源会跟着一起被删。
func TestTransferTargetContainingSource(t *testing.T) {
	root := t.TempDir()
	a := filepath.Join(root, "a")
	src := filepath.Join(a, "x", "x")
	if err := os.MkdirAll(filepath.Dir(src), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(src, []byte("data"), 0o644); err != nil {
		t.Fatal(err)
	}
	c := newLocalSFTP(t, root)
	api := &API{}

	t.Run("复制另起副本名", func(t *testing.T) {
		job := &Transfer{TransferView: TransferView{Op: "copy", Conflict: "overwrite", Errors: []string{}}}
		name, target, ok := api.transferTarget(context.Background(), job, c, a, src, "x", true)
		if !ok || name == "x" || target == filepath.Join(a, "x") {
			t.Fatalf("name=%q target=%q ok=%v", name, target, ok)
		}
		if _, err := os.Stat(src); err != nil {
			t.Fatalf("源被删除：%v", err)
		}
	})

	t.Run("移动拒绝覆盖", func(t *testing.T) {
		job := &Transfer{TransferView: TransferView{Op: "move", Conflict: "overwrite", Errors: []string{}}}
		if _, _, ok := api.transferTarget(context.Background(), job, c, a, src, "x", true); ok {
			t.Fatal("目标包含源时移动不应继续")
		}
		if len(job.Errors) != 1 {
			t.Fatalf("errors=%v", job.Errors)
		}
		if _, err := os.Stat(src); err != nil {
			t.Fatalf("源被删除：%v", err)
		}
	})

	t.Run("原地移动跳过", func(t *testing.T) {
		job := &Transfer{TransferView: TransferView{Op: "move", Conflict: "overwrite", Errors: []string{}}}
		if _, _, ok := api.transferTarget(context.Background(), job, c, filepath.Dir(src), src, "x", true); ok || job.Skipped != 1 {
			t.Fatalf("ok=%v skipped=%d", ok, job.Skipped)
		}
	})
}

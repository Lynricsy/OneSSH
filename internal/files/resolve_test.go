package files

import (
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/pkg/sftp"
)

// newLocalSFTP 用 pkg/sftp 自带服务端把本地目录暴露成一个 SFTP 远端。
// 这个服务端的 REALPATH 只做字面 Clean，恰好用来证明解析不依赖 REALPATH。
// 它把协议路径直接映射到本机文件系统，只有本机是 POSIX 时才能模拟 OneSSH 的 POSIX 远端。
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

func TestResolveTargetFollowsSymlinks(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"etc/ssh", "home/u", "tmp"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	mustSymlink(t, "../etc", filepath.Join(root, "tmp/rel"))
	mustSymlink(t, filepath.Join(root, "etc/ssh"), filepath.Join(root, "tmp/abs"))
	mustSymlink(t, filepath.Join(root, "etc/ssh/sshd_config"), filepath.Join(root, "tmp/file"))
	mustSymlink(t, "chain2", filepath.Join(root, "tmp/chain1"))
	mustSymlink(t, "rel/ssh", filepath.Join(root, "tmp/chain2"))
	mustSymlink(t, "loop", filepath.Join(root, "tmp/loop"))
	mustSymlink(t, root+"/home/u", filepath.Join(root, "tmp/homelink"))
	mustSymlink(t, root+"/tmp/decoy", filepath.Join(root, "etc/ssh/authorized"))

	client := newLocalSFTP(t, root+"/home/u")
	// entry 为空表示与 real 相同：只有末级本身是符号链接时两者才分开。
	for _, tc := range []struct {
		name, in, path, real, entry string
	}{
		{"普通路径", root + "/home/u/app.conf", root + "/home/u/app.conf", root + "/home/u/app.conf", ""},
		{"相对目录链接", root + "/tmp/rel/ssh/sshd_config", root + "/tmp/rel/ssh/sshd_config", root + "/etc/ssh/sshd_config", ""},
		{"绝对目录链接", root + "/tmp/abs/x", root + "/tmp/abs/x", root + "/etc/ssh/x", ""},
		{"末级文件链接", root + "/tmp/file", root + "/tmp/file", root + "/etc/ssh/sshd_config", root + "/tmp/file"},
		// 父目录与末级都是链接：rename 替换的是 etc/ssh/authorized 这个目录项，
		// 字面路径与全量真实路径都不在 etc/ssh 下。
		{"父目录与末级都是链接", root + "/tmp/abs/authorized", root + "/tmp/abs/authorized", root + "/tmp/decoy", root + "/etc/ssh/authorized"},
		{"链式链接", root + "/tmp/chain1/k", root + "/tmp/chain1/k", root + "/etc/ssh/k", ""},
		// 字面 Clean 会把 rel/.. 消成 tmp，真实父目录却是 root：.. 必须按链接目标回退。
		{"链接后的 ..", root + "/tmp/rel/../etc/ssh/k", root + "/tmp/etc/ssh/k", root + "/etc/ssh/k", ""},
		{"绝对链接后的 ..", root + "/tmp/abs/../sudoers", root + "/tmp/sudoers", root + "/etc/sudoers", ""},
		// 不存在的目录会被 MkdirAll 建出来，之后的 .. 仍能退回已存在的链接。
		{"新建目录后经 .. 进入链接", root + "/tmp/new/../rel/ssh/k", root + "/tmp/rel/ssh/k", root + "/etc/ssh/k", ""},
		{"不存在的尾部", root + "/tmp/rel/new/a/b", root + "/tmp/rel/new/a/b", root + "/etc/new/a/b", ""},
		{"~ 展开", "~/.ssh/authorized_keys", root + "/home/u/.ssh/authorized_keys", root + "/home/u/.ssh/authorized_keys", ""},
		{"相对路径", "notes/x.txt", root + "/home/u/notes/x.txt", root + "/home/u/notes/x.txt", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ResolveTarget(client, tc.in, false)
			if err != nil {
				t.Fatal(err)
			}
			entry := tc.entry
			if entry == "" {
				entry = tc.real
			}
			if got.Path != tc.path || got.Real != tc.real || got.Entry != entry {
				t.Fatalf("ResolveTarget(%q) = {Path:%q Real:%q Entry:%q}，期望 {Path:%q Real:%q Entry:%q}", tc.in, got.Path, got.Real, got.Entry, tc.path, tc.real, entry)
			}
		})
	}

	t.Run("不以文件名结尾", func(t *testing.T) {
		for _, in := range []string{root + "/tmp/", root + "/tmp/abs/..", root + "/tmp/.", "/"} {
			if _, err := ResolveTarget(client, in, false); err == nil || !strings.Contains(err.Error(), "必须以文件名结尾") {
				t.Fatalf("ResolveTarget(%q) 应报错，实际 %v", in, err)
			}
		}
	})

	t.Run("链接环 fail-closed", func(t *testing.T) {
		_, err := ResolveTarget(client, root+"/tmp/loop/x", false)
		if err == nil || !strings.Contains(err.Error(), "符号链接超过") {
			t.Fatalf("链接环应报错，实际 %v", err)
		}
	})

	t.Run("登录目录的字面与真实形态", func(t *testing.T) {
		linked := newLocalSFTP(t, root+"/tmp/homelink")
		got, err := ResolveTarget(linked, "/x", true)
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Homes) != 2 || got.Homes[0] != root+"/tmp/homelink" || got.Homes[1] != root+"/home/u" {
			t.Fatalf("Homes = %q", got.Homes)
		}
	})
}

func mustSymlink(t *testing.T, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("当前平台无法创建符号链接: %v", err)
	}
}

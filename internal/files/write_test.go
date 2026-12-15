package files

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// 覆盖 issue #47：编辑已有文件不能换 inode，否则符号链接被替换成普通文件、挂载进容器的文件与宿主机脱节。
func TestWriteFileKeepsExistingFileIdentity(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("本地 SFTP 服务端在 Windows 上无法模拟 POSIX 远端的链接与 inode")
	}

	t.Run("经符号链接写入改的是链接目标，链接保持不变", func(t *testing.T) {
		dir := t.TempDir()
		real, link := filepath.Join(dir, "real.conf"), filepath.Join(dir, "link.conf")
		mustWrite(t, real, "original\n")
		if err := os.Symlink("real.conf", link); err != nil {
			t.Fatal(err)
		}
		if _, err := WriteFile(newLocalSFTP(t, dir), link, []byte("edited\n"), nil); err != nil {
			t.Fatal(err)
		}
		if info, err := os.Lstat(link); err != nil || info.Mode()&os.ModeSymlink == 0 {
			t.Fatalf("符号链接被替换: %v %v", info.Mode(), err)
		}
		assertContent(t, real, "edited\n")
		assertOnly(t, dir, "link.conf", "real.conf")
	})

	t.Run("inode 不变，硬链接与改短的内容都正确", func(t *testing.T) {
		dir := t.TempDir()
		f, hard := filepath.Join(dir, "app.yml"), filepath.Join(dir, "mounted.yml")
		mustWrite(t, f, "a much longer original content\n")
		if err := os.Link(f, hard); err != nil {
			t.Fatal(err)
		}
		before, err := os.Stat(f)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := WriteFile(newLocalSFTP(t, dir), f, []byte("short\n"), nil); err != nil {
			t.Fatal(err)
		}
		after, err := os.Stat(f)
		if err != nil {
			t.Fatal(err)
		}
		if !os.SameFile(before, after) {
			t.Fatal("写入后 inode 变了")
		}
		assertContent(t, f, "short\n")
		assertContent(t, hard, "short\n")
		assertOnly(t, dir, "app.yml", "mounted.yml")
	})

	t.Run("不指定权限时保留原权限，指定时改为该权限", func(t *testing.T) {
		dir := t.TempDir()
		f := filepath.Join(dir, "secret.env")
		mustWrite(t, f, "A=1\n")
		if err := os.Chmod(f, 0o600); err != nil {
			t.Fatal(err)
		}
		c := newLocalSFTP(t, dir)
		if _, err := WriteFile(c, f, []byte("A=2\n"), nil); err != nil {
			t.Fatal(err)
		}
		assertPerm(t, f, 0o600)
		perm := os.FileMode(0o640)
		if _, err := WriteFile(c, f, []byte("A=3\n"), &perm); err != nil {
			t.Fatal(err)
		}
		assertPerm(t, f, 0o640)
		assertContent(t, f, "A=3\n")
	})

	t.Run("新文件默认 0644 且不留临时文件", func(t *testing.T) {
		dir := t.TempDir()
		f := filepath.Join(dir, "new.txt")
		if _, err := WriteFile(newLocalSFTP(t, dir), f, []byte("hello"), nil); err != nil {
			t.Fatal(err)
		}
		assertContent(t, f, "hello")
		assertPerm(t, f, 0o644)
		assertOnly(t, dir, "new.txt")
	})

	t.Run("目录拒绝覆盖", func(t *testing.T) {
		dir := t.TempDir()
		if _, err := WriteFile(newLocalSFTP(t, dir), dir, []byte("x"), nil); err == nil {
			t.Fatal("期望拒绝把目录当文件覆盖")
		}
	})
}

func assertPerm(t *testing.T, p string, want os.FileMode) {
	t.Helper()
	info, err := os.Stat(p)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != want {
		t.Fatalf("%s 权限为 %04o，期望 %04o", p, got, want)
	}
}

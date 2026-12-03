package files

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/pkg/sftp"
)

// noOverwriteSFTP 模拟不支持覆盖式改名的服务端（SFTPv3 的 RENAME 语义、没有 posix-rename 扩展）：
// 目标已存在时 Rename 失败。failInstall 为真时，连「把临时文件改名到空出来的目标」这一步也失败。
type noOverwriteSFTP struct {
	*sftp.Client
	tmp         string
	failInstall bool
}

func (c *noOverwriteSFTP) PosixRename(string, string) error {
	return errors.New("posix-rename 不受支持")
}

func (c *noOverwriteSFTP) Rename(from, to string) error {
	if _, err := c.Lstat(to); err == nil {
		return errors.New("目标已存在")
	}
	if c.failInstall && from == c.tmp {
		return errors.New("模拟改名失败")
	}
	return c.Client.Rename(from, to)
}

func TestReplaceFileFallback(t *testing.T) {
	setup := func(t *testing.T, withOld bool) (dir, dst, tmp string) {
		dir = t.TempDir()
		dst, tmp = filepath.Join(dir, "f.txt"), filepath.Join(dir, ".f.txt.tmp")
		if withOld {
			mustWrite(t, dst, "old")
		}
		mustWrite(t, tmp, "new")
		return dir, dst, tmp
	}

	t.Run("回退替换成功且不留备份", func(t *testing.T) {
		dir, dst, tmp := setup(t, true)
		c := &noOverwriteSFTP{Client: newLocalSFTP(t, dir), tmp: tmp}
		fallback, err := ReplaceFile(c, tmp, dst)
		if err != nil || !fallback {
			t.Fatalf("fallback=%v err=%v", fallback, err)
		}
		assertContent(t, dst, "new")
		assertOnly(t, dir, "f.txt")
	})

	t.Run("替换失败时原文件原样保留", func(t *testing.T) {
		dir, dst, tmp := setup(t, true)
		c := &noOverwriteSFTP{Client: newLocalSFTP(t, dir), tmp: tmp, failInstall: true}
		if _, err := ReplaceFile(c, tmp, dst); err == nil {
			t.Fatal("期望返回错误")
		}
		assertContent(t, dst, "old")
		assertOnly(t, dir, "f.txt")
	})

	t.Run("目标不存在时直接改名", func(t *testing.T) {
		dir, dst, tmp := setup(t, false)
		c := &noOverwriteSFTP{Client: newLocalSFTP(t, dir), tmp: tmp}
		fallback, err := ReplaceFile(c, tmp, dst)
		if err != nil || fallback {
			t.Fatalf("fallback=%v err=%v", fallback, err)
		}
		assertContent(t, dst, "new")
		assertOnly(t, dir, "f.txt")
	})
}

func mustWrite(t *testing.T, p, s string) {
	t.Helper()
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

func assertContent(t *testing.T, p, want string) {
	t.Helper()
	got, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != want {
		t.Fatalf("%s 内容为 %q，期望 %q", p, got, want)
	}
}

// assertOnly 确认目录里只剩指定文件：临时文件与备份都不能残留。
func assertOnly(t *testing.T, dir string, names ...string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, e := range entries {
		got = append(got, e.Name())
	}
	if len(got) != len(names) {
		t.Fatalf("目录内容 %v，期望 %v", got, names)
	}
	for i := range names {
		if got[i] != names[i] {
			t.Fatalf("目录内容 %v，期望 %v", got, names)
		}
	}
}

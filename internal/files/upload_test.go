package files

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/iotest"
)

func TestUploadAbortsBeforeReplace(t *testing.T) {
	for _, tc := range []struct {
		name string
		src  io.Reader
		want error
	}{
		{"最后一批数据同时报错", iotest.DataErrReader(io.MultiReader(strings.NewReader("new"), iotest.ErrReader(io.ErrUnexpectedEOF))), io.ErrUnexpectedEOF},
		{"超过声明长度", strings.NewReader("new!"), ErrUploadSize},
		{"提交时取消", strings.NewReader("new"), context.Canceled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			dir := t.TempDir()
			c := newLocalSFTP(t, dir)
			target := filepath.Join(dir, "data")
			mustWrite(t, target, "old")
			_, err := Upload(ctx, c, target, tc.src, 3, "", func() error {
				cancel()
				return nil
			})
			if !errors.Is(err, tc.want) {
				t.Fatalf("Upload 错误为 %v，期望 %v", err, tc.want)
			}
			assertContent(t, target, "old")
			assertOnly(t, dir, "data")
		})
	}
}

func TestUploadChecksRemoteSize(t *testing.T) {
	dir := t.TempDir()
	c := newLocalSFTP(t, dir)
	target := filepath.Join(dir, "data")
	_, err := Upload(t.Context(), c, target, strings.NewReader("new"), 3, "", func() error {
		entries, err := os.ReadDir(dir)
		if err != nil || len(entries) != 1 {
			t.Fatalf("临时文件：%v，错误：%v", entries, err)
		}
		tmp := filepath.Join(dir, entries[0].Name())
		assertPerm(t, tmp, 0o600)
		return os.Truncate(tmp, 1)
	})
	if !errors.Is(err, ErrUploadSize) {
		t.Fatalf("远端文件被截短，Upload 错误为 %v，期望 %v", err, ErrUploadSize)
	}
	assertOnly(t, dir)
}

func TestUploadReplacesSymlink(t *testing.T) {
	dir := t.TempDir()
	c := newLocalSFTP(t, dir)
	real, link := filepath.Join(dir, "real"), filepath.Join(dir, "link")
	mustWrite(t, real, "old")
	mustSymlink(t, "real", link)
	if _, err := Upload(t.Context(), c, link, strings.NewReader("new"), 3, "", nil); err != nil {
		t.Fatal(err)
	}
	assertContent(t, real, "old")
	assertContent(t, link, "new")
	assertPerm(t, link, 0o644)
	assertOnly(t, dir, "link", "real")
}

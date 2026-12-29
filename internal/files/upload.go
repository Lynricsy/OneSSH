package files

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"

	"github.com/pkg/sftp"
)

var (
	// ErrUploadTarget 表示上传目标是目录或特殊文件。
	ErrUploadTarget = errors.New("上传目标不能是目录或特殊文件")
	// ErrUploadChecksum 表示上传内容与预期摘要不符。
	ErrUploadChecksum = errors.New("上传内容的 SHA-256 不匹配")
	// ErrUploadSize 表示收到或写入的字节数与声明长度不符。
	ErrUploadSize = errors.New("上传大小与声明长度不符")
)

// CheckUploadTarget 检查将被替换的目录项，不创建目录，也不跟随末级符号链接。
func CheckUploadTarget(c *sftp.Client, target string) error {
	_, err := uploadMode(c, target)
	return err
}

func uploadMode(c *sftp.Client, target string) (os.FileMode, error) {
	info, err := c.Lstat(target)
	switch {
	case errors.Is(err, os.ErrNotExist):
		return 0o644, nil
	case err != nil:
		return 0, err
	case info.Mode()&os.ModeSymlink != 0:
		return 0o644, nil
	case info.Mode().IsRegular():
		return info.Mode().Perm(), nil
	default:
		return 0, ErrUploadTarget
	}
}

// Upload 将 src 流式写入 target 同目录的临时文件，校验通过后才替换目标目录项。
// target 是 ResolveTarget 返回的 Entry。expectedSHA256 为空时只计算摘要；
// beforeCommit 可为 nil，否则在数据写完后再次确认授权，返回错误则取消替换。
func Upload(ctx context.Context, c *sftp.Client, target string, src io.Reader, size int64, expectedSHA256 string, beforeCommit func() error) (WriteResult, error) {
	if err := ctx.Err(); err != nil {
		return WriteResult{}, err
	}
	if size < 0 {
		return WriteResult{}, ErrUploadSize
	}
	if err := CheckUploadTarget(c, target); err != nil {
		return WriteResult{}, err
	}
	dir := path.Dir(target)
	if err := c.MkdirAll(dir); err != nil {
		return WriteResult{}, err
	}
	tmp := path.Join(dir, ".onessh-tmp-"+randomSuffix())
	f, err := c.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if err != nil {
		return WriteResult{}, err
	}
	defer func() {
		if f != nil {
			_ = f.Close()
		}
		if tmp != "" {
			_ = c.Remove(tmp)
		}
	}()
	if err := f.Chmod(0o600); err != nil {
		return WriteResult{}, err
	}
	out, err := streamUpload(ctx, f, src, size)
	if err != nil {
		return WriteResult{}, err
	}
	if expectedSHA256 != "" && out.SHA256 != expectedSHA256 {
		return WriteResult{}, ErrUploadChecksum
	}
	if beforeCommit != nil {
		if err := beforeCommit(); err != nil {
			return WriteResult{}, err
		}
		if err := ctx.Err(); err != nil {
			return WriteResult{}, err
		}
	}
	// 大文件上传期间目录项可能变化，提交时按当前目标的类型和权限处理。
	mode, err := uploadMode(c, target)
	if err != nil {
		return WriteResult{}, err
	}
	info, err := c.Lstat(tmp)
	if err != nil {
		return WriteResult{}, err
	}
	if !info.Mode().IsRegular() {
		return WriteResult{}, ErrUploadTarget
	}
	if info.Size() != size {
		return WriteResult{}, fmt.Errorf("%w：远端文件 %d 字节，声明 %d 字节", ErrUploadSize, info.Size(), size)
	}
	if mode != 0o600 {
		if err := f.Chmod(mode); err != nil {
			return WriteResult{}, err
		}
	}
	err = f.Close()
	f = nil
	if err != nil {
		return WriteResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return WriteResult{}, err
	}
	out.NonAtomic, err = ReplaceFile(c, tmp, target)
	tmp = "" // ReplaceFile 无论成败都已接管临时文件。
	if err != nil {
		return WriteResult{}, err
	}
	if out.NonAtomic {
		out.Warning = "目标服务器不支持覆盖 rename，已使用非原子回退"
	}
	return out, nil
}

func streamUpload(ctx context.Context, f *sftp.File, src io.Reader, size int64) (WriteResult, error) {
	h := sha256.New()
	r := &uploadReader{src: io.TeeReader(io.LimitReader(src, size+1), h), check: ctx.Err}
	// 让多个 SFTP 写请求在途，避免大文件每个分块都要等一次网络往返。
	n, err := f.ReadFromWithConcurrency(r, 0)
	if err != nil {
		return WriteResult{}, err
	}
	if r.err != nil && r.err != io.EOF {
		if n != size && errors.Is(r.err, io.ErrUnexpectedEOF) {
			return WriteResult{}, fmt.Errorf("%w：%w", ErrUploadSize, r.err)
		}
		return WriteResult{}, r.err
	}
	if n != size {
		return WriteResult{}, fmt.Errorf("%w：收到 %d 字节，声明 %d 字节", ErrUploadSize, n, size)
	}
	return WriteResult{Bytes: n, SHA256: hex.EncodeToString(h.Sum(nil))}, ctx.Err()
}

// pkg/sftp 按块 ReadFull，会忽略填满一块时附带的错误，也会把 ErrUnexpectedEOF
// 当作正常结束。单独记录源错误，不能仅凭返回的字节数判断上传成功。
type uploadReader struct {
	src   io.Reader
	check func() error
	err   error
}

func (r *uploadReader) Read(p []byte) (int, error) {
	if r.err != nil {
		return 0, r.err
	}
	if err := r.check(); err != nil {
		return 0, err
	}
	n, err := r.src.Read(p)
	r.err = err
	return n, err
}

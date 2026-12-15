package files

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/pkg/sftp"
	"github.com/pmezard/go-difflib/difflib"
	"onessh/internal/execx"
	"onessh/internal/sshpool"
)

const maxFile = 4 << 20

type Manager struct {
	Clients *ClientPool
	Pool    *sshpool.Pool
	Exec    *execx.Runner
}
type ReadResult struct {
	Content    string `json:"content"`
	SHA256     string `json:"sha256"`
	Bytes      int64  `json:"bytes"`
	TotalLines int    `json:"total_lines"`
}
type WriteResult struct {
	SHA256    string `json:"sha256"`
	Bytes     int64  `json:"bytes"`
	NonAtomic bool   `json:"non_atomic,omitempty"`
	Warning   string `json:"warning,omitempty"`
}
type Edit struct {
	OldText string `json:"old_text" jsonschema:"要被替换的原文，必须在文件中唯一匹配；建议带足上下文以保证唯一"`
	NewText string `json:"new_text" jsonschema:"替换后的新文本，空字符串表示删除这段内容"`
}
type EditResult struct {
	WriteResult
	Diff string `json:"diff"`
}
type Entry struct {
	Name          string `json:"name"`
	Size          int64  `json:"size"`
	Mode          string `json:"mode"`
	Mtime         int64  `json:"mtime"`
	Directory     bool   `json:"directory"`
	SymlinkTarget string `json:"symlink_target,omitempty"`
}
type TransferResult struct {
	Bytes             int64  `json:"bytes"`
	SourceSHA256      string `json:"source_sha256"`
	DestinationSHA256 string `json:"destination_sha256,omitempty"`
	Verified          bool   `json:"verified"`
	Warning           string `json:"warning,omitempty"`
}

func New(pool *sshpool.Pool, runner *execx.Runner) *Manager {
	return &Manager{Clients: NewClientPool(pool), Pool: pool, Exec: runner}
}
func (m *Manager) OpenRead(ctx context.Context, host, file string, max int64) (io.ReadCloser, int64, error) {
	c, err := m.Clients.Get(ctx, host)
	if err != nil {
		return nil, 0, err
	}
	file, err = resolvePath(c, file)
	if err != nil {
		return nil, 0, err
	}
	info, err := c.Stat(file)
	if err != nil {
		return nil, 0, err
	}
	if info.Size() > max {
		return nil, 0, fmt.Errorf("文件大小 %d 超过限制 %d", info.Size(), max)
	}
	f, err := c.Open(file)
	if err != nil {
		return nil, 0, err
	}
	return f, info.Size(), nil
}

func (m *Manager) RawRead(ctx context.Context, host, file string, max int64) ([]byte, error) {
	f, _, err := m.OpenRead(ctx, host, file, max)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(io.LimitReader(f, max+1))
}
func (m *Manager) Read(ctx context.Context, host, file string, offset, limit int) (ReadResult, error) {
	data, err := m.RawRead(ctx, host, file, maxFile)
	if err != nil {
		return ReadResult{}, err
	}
	sniff := data
	if len(sniff) > 8192 {
		sniff = sniff[:8192]
	}
	if bytes.IndexByte(sniff, 0) >= 0 {
		return ReadResult{}, fmt.Errorf("binary file；请使用 image_view 或 WebUI 下载")
	}
	sum := sha256.Sum256(data)
	lines := strings.Split(string(data), "\n")
	total := len(lines)
	if len(data) > 0 && data[len(data)-1] == '\n' {
		total--
		lines = lines[:len(lines)-1]
	}
	if offset <= 0 {
		offset = 1
	}
	if limit <= 0 || limit > 5000 {
		limit = 500
	}
	start := min(offset-1, len(lines))
	end := min(start+limit, len(lines))
	var b strings.Builder
	for i := start; i < end; i++ {
		fmt.Fprintf(&b, "%d:%s", i+1, lines[i])
		if i+1 < end {
			b.WriteByte('\n')
		}
	}
	return ReadResult{Content: b.String(), SHA256: hex.EncodeToString(sum[:]), Bytes: int64(len(data)), TotalLines: total}, nil
}
func randomSuffix() string { var b [6]byte; _, _ = rand.Read(b[:]); return hex.EncodeToString(b[:]) }

// Renamer 是 ReplaceFile 用到的最小 SFTP 操作集，*sftp.Client 满足它；测试里可以包一层模拟各种服务端。
type Renamer interface {
	PosixRename(oldname, newname string) error
	Rename(oldname, newname string) error
	Remove(path string) error
}

// ReplaceFile 用临时文件 tmp 替换 dst。优先 posix-rename 原子覆盖；目标不存在时普通 rename 即可。
// 服务端不支持覆盖式 rename 时，先把原文件改名为同目录备份，再把 tmp 改名过去：成功后删备份，
// 失败则把备份改回原名，原文件在任何一步失败后都可恢复。fallback 为 true 表示走了这条非原子回退。
// 无论成败 tmp 都不会残留（回滚也失败时原内容留在备份里，错误信息会给出备份路径）。
func ReplaceFile(c Renamer, tmp, dst string) (fallback bool, err error) {
	if c.PosixRename(tmp, dst) == nil {
		return false, nil
	}
	renameErr := c.Rename(tmp, dst)
	if renameErr == nil {
		return false, nil
	}
	bak := path.Join(path.Dir(dst), "."+path.Base(dst)+".onessh-bak-"+randomSuffix())
	if err := c.Rename(dst, bak); err != nil {
		// 原文件挪不开（多半不存在或没有权限），说明失败与覆盖无关，报告最初的错误
		_ = c.Remove(tmp)
		return false, renameErr
	}
	if err := c.Rename(tmp, dst); err != nil {
		_ = c.Remove(tmp)
		if rbErr := c.Rename(bak, dst); rbErr != nil {
			return true, fmt.Errorf("替换 %s 失败：%w；恢复原文件也失败（%v），原内容保留在 %s", dst, err, rbErr, bak)
		}
		return true, err
	}
	_ = c.Remove(bak)
	return true, nil
}

// WriteFile 把 data 写成远端文件 p 的完整内容。perm 为 nil 表示不指定权限：新建文件用 0644，已有文件保留原权限。
//
// p 已存在时原地覆盖：打开原文件写入新内容、再截掉多余的尾部，inode 不变，所以符号链接（写到链接目标）、
// 硬链接、属主属组、ACL 与容器的单文件 bind mount 都保持原样——换成新 inode 的 rename 会把链接替换成普通文件，
// 让挂载进容器的旧 inode 与宿主机上的新文件对不上。先写后截断，文件任何时刻都不会是空的；
// 代价是写到一半断开时会留下新旧混合的内容，与 vim、VS Code 等编辑器的原地保存相同，错误信息会说明这一点。
// 覆盖需要文件本身可写：只读文件会报权限错误，而不是像 rename 那样凭目录写权限悄悄换掉。
//
// p 不存在时先写同目录临时文件再 rename，读者不会看到写了一半的新文件；fallback 的含义同 ReplaceFile。
func WriteFile(c *sftp.Client, p string, data []byte, perm *os.FileMode) (fallback bool, err error) {
	info, err := c.Stat(p)
	switch {
	case errors.Is(err, os.ErrNotExist):
		return createFile(c, p, data, perm)
	case err != nil:
		return false, err
	case !info.Mode().IsRegular():
		return false, fmt.Errorf("%s 不是普通文件，拒绝覆盖", p)
	}
	f, err := c.OpenFile(p, os.O_WRONLY)
	if err != nil {
		return false, err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Truncate(int64(len(data)))
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return false, fmt.Errorf("原地写入 %s 失败，文件可能只写入了部分新内容：%w", p, err)
	}
	if perm != nil {
		return false, c.Chmod(p, *perm)
	}
	return false, nil
}

// createFile 新建 p：先写同目录临时文件并设好权限，再 rename 到位。
func createFile(c *sftp.Client, p string, data []byte, perm *os.FileMode) (bool, error) {
	mode := os.FileMode(0o644)
	if perm != nil {
		mode = *perm
	}
	tmp := p + ".onessh-tmp-" + randomSuffix()
	f, err := c.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return false, err
	}
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = c.Chmod(tmp, mode)
	}
	if err != nil {
		_ = c.Remove(tmp)
		return false, err
	}
	return ReplaceFile(c, tmp, p)
}

// Write 写入整个文件，语义见 WriteFile；父目录不存在时自动创建。
func (m *Manager) Write(ctx context.Context, host, file string, data []byte, perm *os.FileMode) (WriteResult, error) {
	c, err := m.Clients.Get(ctx, host)
	if err != nil {
		return WriteResult{}, err
	}
	file, err = resolvePath(c, file)
	if err != nil {
		return WriteResult{}, err
	}
	if err = c.MkdirAll(path.Dir(file)); err != nil {
		return WriteResult{}, err
	}
	nonAtomic, err := WriteFile(c, file, data, perm)
	if err != nil {
		return WriteResult{}, err
	}
	sum := sha256.Sum256(data)
	out := WriteResult{SHA256: hex.EncodeToString(sum[:]), Bytes: int64(len(data)), NonAtomic: nonAtomic}
	if nonAtomic {
		out.Warning = "目标服务器不支持覆盖 rename，已使用非原子回退"
	}
	return out, nil
}
func (m *Manager) Edit(ctx context.Context, host, file string, edits []Edit, expected string) (EditResult, error) {
	data, err := m.RawRead(ctx, host, file, maxFile)
	if err != nil {
		return EditResult{}, err
	}
	sum := sha256.Sum256(data)
	current := hex.EncodeToString(sum[:])
	if expected != "" && expected != current {
		return EditResult{}, fmt.Errorf("conflict: expected_sha256=%s actual_sha256=%s；请重读文件", expected, current)
	}
	updated := string(data)
	for i, e := range edits {
		count := strings.Count(updated, e.OldText)
		if count != 1 {
			return EditResult{}, fmt.Errorf("edit %d: old_text 必须唯一匹配，实际 %d 次", i+1, count)
		}
		updated = strings.Replace(updated, e.OldText, e.NewText, 1)
	}
	diff, _ := difflib.GetUnifiedDiffString(difflib.UnifiedDiff{A: difflib.SplitLines(string(data)), B: difflib.SplitLines(updated), FromFile: file, ToFile: file, Context: 3})
	wr, err := m.Write(ctx, host, file, []byte(updated), nil)
	if err != nil {
		return EditResult{}, err
	}
	return EditResult{WriteResult: wr, Diff: diff}, nil
}
func (m *Manager) List(ctx context.Context, host, dir string) ([]Entry, error) {
	c, err := m.Clients.Get(ctx, host)
	if err != nil {
		return nil, err
	}
	dir, err = resolvePath(c, dir)
	if err != nil {
		return nil, err
	}
	items, err := c.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	if len(items) > 500 {
		return nil, fmt.Errorf("目录超过 500 项，请缩小范围")
	}
	out := make([]Entry, 0, len(items))
	for _, info := range items {
		e := Entry{Name: info.Name(), Size: info.Size(), Mode: info.Mode().String(), Mtime: info.ModTime().Unix(), Directory: info.IsDir()}
		if info.Mode()&os.ModeSymlink != 0 {
			e.SymlinkTarget, _ = c.ReadLink(path.Join(dir, info.Name()))
		}
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Directory != out[j].Directory {
			return out[i].Directory
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}
func (m *Manager) Transfer(ctx context.Context, srcHost, srcPath, dstHost, dstPath string) (TransferResult, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	src, err := m.Clients.Get(ctx, srcHost)
	if err != nil {
		return TransferResult{}, err
	}
	dst, err := m.Clients.Get(ctx, dstHost)
	if err != nil {
		return TransferResult{}, err
	}
	srcPath, err = resolvePath(src, srcPath)
	if err != nil {
		return TransferResult{}, err
	}
	dstPath, err = resolvePath(dst, dstPath)
	if err != nil {
		return TransferResult{}, err
	}
	in, err := src.Open(srcPath)
	if err != nil {
		return TransferResult{}, err
	}
	defer in.Close()
	if err = dst.MkdirAll(path.Dir(dstPath)); err != nil {
		return TransferResult{}, err
	}
	tmp := dstPath + ".onessh-tmp-" + randomSuffix()
	out, err := dst.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return TransferResult{}, err
	}
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, hash), in)
	closeErr := out.Close()
	if err != nil || closeErr != nil {
		dst.Remove(tmp)
		if err != nil {
			return TransferResult{}, err
		}
		return TransferResult{}, closeErr
	}
	if _, err = ReplaceFile(dst, tmp, dstPath); err != nil {
		return TransferResult{}, err
	}
	sourceHash := hex.EncodeToString(hash.Sum(nil))
	result := TransferResult{Bytes: n, SourceSHA256: sourceHash}
	sshClient, err := m.Pool.Get(ctx, dstHost)
	if err == nil {
		res, e := m.Exec.Run(ctx, sshClient, `if command -v sha256sum >/dev/null 2>&1; then sha256sum -- `+execx.SHQ(dstPath)+` | cut -d' ' -f1; else exit 127; fi`, "~", nil, execx.Options{Timeout: 30 * time.Second, MaxLines: 2})
		if e == nil && res.ExitCode == 0 {
			result.DestinationSHA256 = strings.TrimSpace(res.Output)
			result.Verified = result.DestinationSHA256 == sourceHash
		} else {
			result.Warning = "目标缺少 sha256sum，已跳过落盘校验"
		}
	}
	return result, nil
}

var _ = sftp.ErrSSHFxEOF
var _ = strconv.IntSize

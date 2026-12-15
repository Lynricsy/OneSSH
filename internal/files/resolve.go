package files

import (
	"errors"
	"fmt"
	"os"
	"path"
	"strings"
	"sync"
)

// RemoteFS 是解析远端真实路径所需的最小 SFTP 能力；*sftp.Client 直接满足。
type RemoteFS interface {
	Getwd() (string, error)
	Lstat(string) (os.FileInfo, error)
	ReadLink(string) (string, error)
}

// Target 是写入目标在远端的几种形态，供路径策略判定。
type Target struct {
	// Path 是 ~ 与相对路径展开后按字面规范化的绝对路径。
	Path string
	// Entry 是 rename 落盘时实际替换的目录项：真实父目录 + 未解引用的末级名。
	// Transfer 以 rename 落盘，rename 跟随父目录中的符号链接、却不跟随末级链接，
	// 替换的正是这个目录项；它必须交给这类写入方作为唯一目标，见 mcpserver.writeTarget。
	Entry string
	// Real 是沿符号链接逐级解析后的真实路径，末级链接也解引用；不存在的尾部按字面拼接。
	// Write 原地覆盖已有文件、跟随末级链接，改写的正是它，见 WriteFile。
	Real string
	// Homes 是登录目录的字面与真实形态（去重），只在 withHome 时填充。
	Homes []string
}

const (
	maxLinkHops   = 40
	maxComponents = 256
)

// ResolveTarget 在远端解析写入目标的真实路径。
//
// 不用 SFTP 的 REALPATH：协议只说「规范化」，OpenSSH 会解析符号链接，而不少嵌入式
// 实现（包括 pkg/sftp 自带的服务端）只做字面 Clean，交给路径策略就成了一条按服务端
// 实现决定的绕过。这里只依赖所有实现都有的 LSTAT 与 READLINK 自己逐级解析。
func ResolveTarget(fs RemoteFS, file string, withHome bool) (Target, error) {
	var home string
	if withHome || !strings.HasPrefix(file, "/") {
		wd, err := fs.Getwd()
		if err != nil {
			return Target{}, fmt.Errorf("读取远端登录目录: %w", err)
		}
		home = wd
	}
	abs := file
	switch {
	case file == "~":
		abs = home
	case strings.HasPrefix(file, "~/"):
		abs = home + "/" + file[2:]
	case !strings.HasPrefix(file, "/"):
		abs = home + "/" + file
	}
	// 末级名必须是真实文件名：以 /、/. 或 /.. 结尾时 rename 的目标目录项无从确定。
	name := abs[strings.LastIndexByte(abs, '/')+1:]
	if name == "" || name == "." || name == ".." {
		return Target{}, fmt.Errorf("目标路径 %q 必须以文件名结尾", file)
	}
	parent, err := realPath(fs, abs[:len(abs)-len(name)])
	if err != nil {
		return Target{}, err
	}
	entry := path.Join(parent, name)
	// 父目录已是真实路径，这一轮只可能在末级遇到符号链接。
	real, err := realPath(fs, entry)
	if err != nil {
		return Target{}, err
	}
	t := Target{Path: path.Clean(abs), Entry: entry, Real: real}
	if withHome {
		realHome, err := realPath(fs, home)
		if err != nil {
			return Target{}, err
		}
		t.Homes = []string{path.Clean(home)}
		if realHome != t.Homes[0] {
			t.Homes = append(t.Homes, realHome)
		}
	}
	return t, nil
}

// realPath 逐级解析绝对路径 p 中的符号链接。
//
// 每一轮把第一个 ".." 之前的各级前缀并发 lstat（常见路径一个往返就能确认），
// 遇到符号链接就用链接目标替换前缀后重来；".." 只在其前缀已确认不含符号链接时
// 才按字面回退一级——`/tmp/link/..` 的真实父目录取决于 link 指向哪里。
// 某一级不存在时，它和其下各级都只能是写入时 MkdirAll 新建的普通目录，不会是符号链接；
// 但后面的 ".." 仍可能退回已存在的目录（`/tmp/new/../link/x`），所以照常按 ".." 回退后继续解析，
// 不能直接把剩余部分按字面拼接。
func realPath(fs RemoteFS, p string) (string, error) {
	hops := 0
	for {
		comps := splitComponents(p)
		if len(comps) > maxComponents {
			return "", fmt.Errorf("路径层级超过 %d", maxComponents)
		}
		k := len(comps)
		for i, c := range comps {
			if c == ".." {
				k = i
				break
			}
		}
		infos, errs := lstatPrefixes(fs, comps[:k])
		next := ""
		for i := range k {
			prefix := "/" + strings.Join(comps[:i+1], "/")
			if err := errs[i]; err != nil {
				if errors.Is(err, os.ErrNotExist) {
					break
				}
				return "", fmt.Errorf("lstat %s: %w", prefix, err)
			}
			if infos[i].Mode()&os.ModeSymlink == 0 {
				continue
			}
			hops++
			if hops > maxLinkHops {
				return "", fmt.Errorf("解析 %s 时符号链接超过 %d 层", p, maxLinkHops)
			}
			target, err := fs.ReadLink(prefix)
			if err != nil {
				return "", fmt.Errorf("readlink %s: %w", prefix, err)
			}
			if !strings.HasPrefix(target, "/") {
				target = "/" + strings.Join(comps[:i], "/") + "/" + target
			}
			next = target + "/" + strings.Join(comps[i+1:], "/")
			break
		}
		switch {
		case next != "":
			p = next
		case k == len(comps):
			return "/" + strings.Join(comps, "/"), nil
		default:
			p = "/" + strings.Join(comps[:max(k-1, 0)], "/") + "/" + strings.Join(comps[k+1:], "/")
		}
	}
}

// splitComponents 拆出路径分量，丢弃空分量与 "."，保留 ".." 交给 realPath 按真实结构处理。
func splitComponents(p string) []string {
	parts := strings.Split(p, "/")
	out := parts[:0]
	for _, part := range parts {
		if part != "" && part != "." {
			out = append(out, part)
		}
	}
	return out
}

func lstatPrefixes(fs RemoteFS, comps []string) ([]os.FileInfo, []error) {
	infos := make([]os.FileInfo, len(comps))
	errs := make([]error, len(comps))
	var wg sync.WaitGroup
	for i := range comps {
		wg.Go(func() {
			infos[i], errs[i] = fs.Lstat("/" + strings.Join(comps[:i+1], "/"))
		})
	}
	wg.Wait()
	return infos, errs
}

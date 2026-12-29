package mcpserver

import (
	"context"
	"fmt"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"onessh/internal/files"
)

// writeTarget 在文件写入类工具真正动远端之前判定目标路径，返回写入方必须使用的路径；
// 拒绝时返回非 nil 的工具结果。
//
// 策略关闭时原样返回 file，不取连接、不发任何 SFTP 请求，默认配置下的行为与引入策略之前完全一致。
// 启用后比对三种形态，任一命中即拒绝：
//   - 字面路径：规则按运维写下的路径直接命中；
//   - 真实路径（末级链接也解引用）：`ln -s /etc /tmp/x` 之后写 /tmp/x/sudoers；
//   - 实际改写的目录项（真实父目录 + 未解引用的末级名）：rename 不跟随末级链接，
//     父目录与末级都是链接时前两种都可能不命中，被替换的却是受保护目录项。
//
// 放行时返回刚校验过的形态，而不是交回字面路径让远端再解析一遍：inPlace 为 true（file_write / file_edit
// 原地覆盖已有文件，跟随末级链接）时返回真实路径，写入不再经过任何链接，判定后被改指向的链接改变不了落点；
// 否则（file_transfer 以 rename 落盘）返回目录项，MkdirAll、临时文件与 rename 都落在它上面。
// 三种形态无论哪种写法都全部比对。真实路径解析不出来时按拒绝处理（fail-closed），
// 连接本身失败则照常报连接错误——那不是策略结论。
func (s *Server) writeTarget(ctx context.Context, host, file string, inPlace bool) (string, *mcp.CallToolResult) {
	if !s.pathPolicy.Active() {
		return file, nil
	}
	client, err := s.Files.Clients.Get(ctx, host)
	if err != nil {
		return "", errorResult(err.Error())
	}
	target, reason := s.resolveWriteTarget(client, file)
	if reason != "" {
		return "", policyDenied(ctx, "路径策略", reason)
	}
	if inPlace {
		return target.Real, nil
	}
	return target.Entry, nil
}

// 上传跨越两次请求，即使策略关闭也要固定签发时实际替换的目录项。
func (s *Server) resolveWriteTarget(client files.RemoteFS, file string) (files.Target, string) {
	target, err := files.ResolveTarget(client, file, s.pathPolicy.NeedsHome())
	if err != nil {
		return files.Target{}, "无法确认目标在远端的真实路径（" + err.Error() + "），按拒绝处理"
	}
	rule, matched, denied := s.pathPolicy.Check([]string{target.Path, target.Real, target.Entry}, target.Homes)
	if !denied {
		return target, ""
	}
	reason := fmt.Sprintf("路径策略拒绝规则命中：%s（目标 %s", rule, target.Path)
	switch matched {
	case target.Path:
	case target.Real:
		reason += "，真实路径 " + matched
	default:
		reason += "，实际改写的目录项 " + matched
	}
	return files.Target{}, reason + "）"
}

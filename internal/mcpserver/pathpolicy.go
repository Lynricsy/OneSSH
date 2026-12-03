package mcpserver

import (
	"context"
	"fmt"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"onessh/internal/files"
)

// writeDenial 在文件写入类工具真正动远端之前判定目标路径，放行时返回 nil。
//
// 策略关闭时不取连接、不发任何 SFTP 请求，默认配置下的行为与引入策略之前完全一致。
// 启用后同时比对字面路径与远端逐级解析出的真实路径：只看字面，`ln -s /etc /tmp/x`
// 之后写 /tmp/x/sudoers 就能绕过。真实路径解析不出来时按拒绝处理（fail-closed），
// 连接本身失败则照常报连接错误——那不是策略结论。
func (s *Server) writeDenial(ctx context.Context, host, file string) *mcp.CallToolResult {
	if !s.pathPolicy.Active() {
		return nil
	}
	client, err := s.Files.Clients.Get(ctx, host)
	if err != nil {
		return errorResult(err.Error())
	}
	target, err := files.ResolveTarget(client, file, s.pathPolicy.NeedsHome())
	if err != nil {
		return policyDenied(ctx, "路径策略", "无法确认目标在远端的真实路径（"+err.Error()+"），按拒绝处理")
	}
	rule, matched, denied := s.pathPolicy.Check([]string{target.Path, target.Real}, target.Homes)
	if !denied {
		return nil
	}
	reason := fmt.Sprintf("路径策略拒绝规则命中：%s（目标 %s", rule, target.Path)
	if matched != target.Path {
		reason += "，真实路径 " + matched
	}
	return policyDenied(ctx, "路径策略", reason+"）")
}

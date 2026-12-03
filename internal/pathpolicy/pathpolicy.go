// Package pathpolicy 实现文件写入工具的路径拒绝策略。
//
// 它和命令策略一样是护栏，不是沙箱：判定发生在写入之前，判定与写入之间远端仍可能被
// 改动（TOCTOU），exec 也照样能写任何文件。它拦的是误操作和明文 prompt injection 里
// 直接点名的敏感路径；符号链接与 `..` 穿越由调用方先在远端逐级解析出真实路径再交给
// Check，见 files.ResolveTarget。
package pathpolicy

import (
	"fmt"
	"path"
	"strings"
)

// Mode 是策略档位。off 完全不检查，与未引入策略时的行为一致。
type Mode string

const (
	Off  Mode = "off"
	Deny Mode = "deny"
)

const (
	maxRules    = 100
	maxRuleSize = 512
)

// DefaultDeny 是 deny 档在未配置 ONESSH_PATH_DENY 时使用的内置规则：
// 每一条都是提权、持久化或劫持后续会话的常见落点。显式配置时整体替换这份列表，
// 方便确实要让 Agent 维护 systemd 单元等场景的运维按需删减。
var DefaultDeny = []string{
	"/etc/sudoers",
	"/etc/sudoers.d",
	"/etc/passwd",
	"/etc/shadow",
	"/etc/group",
	"/etc/gshadow",
	"/etc/pam.d",
	"/etc/ssh",
	"/etc/crontab",
	"/etc/cron.d",
	"/var/spool/cron",
	"/etc/systemd/system",
	"/etc/ld.so.preload",
	"/etc/environment",
	"/boot",
	"/root",
	"/proc",
	"/sys",
	"/dev",
	"~/.ssh/authorized_keys",
	"~/.ssh/authorized_keys2",
	"~/.pam_environment",
}

// Policy 是实例级路径策略。Deny 里的规则已规范化：绝对路径，或以 ~ 开头、
// 在判定时按目标主机登录目录展开的路径。
type Policy struct {
	Mode Mode
	Deny []string
}

// Active 判断策略是否启用。deny 档在 Parse 里已补上内置规则，规则为空只可能来自零值。
func (p Policy) Active() bool { return p.Mode == Deny && len(p.Deny) > 0 }

// NeedsHome 判断判定时是否需要目标主机的登录目录：只有 ~ 规则需要，
// 省掉一次 SFTP 往返。
func (p Policy) NeedsHome() bool {
	for _, rule := range p.Deny {
		if strings.HasPrefix(rule, "~") {
			return true
		}
	}
	return false
}

// Parse 校验并规范化策略。未知档位与非法规则直接报错：拼错的规则静默不生效，
// 等于把运维以为已经挡住的路径放出去。
func Parse(mode string, rules []string) (Policy, error) {
	var p Policy
	switch m := Mode(strings.ToLower(strings.TrimSpace(mode))); m {
	case "", Off:
		p.Mode = Off
	case Deny:
		p.Mode = Deny
	default:
		return Policy{}, fmt.Errorf("未知路径策略档位 %q；可选值：off、deny", mode)
	}
	if len(rules) > maxRules {
		return Policy{}, fmt.Errorf("路径规则最多 %d 条，实际 %d 条", maxRules, len(rules))
	}
	if p.Mode == Deny && len(rules) == 0 {
		rules = DefaultDeny
	}
	p.Deny = make([]string, 0, len(rules))
	for _, raw := range rules {
		rule, err := normalizeRule(raw)
		if err != nil {
			return Policy{}, err
		}
		p.Deny = append(p.Deny, rule)
	}
	return p, nil
}

func normalizeRule(raw string) (string, error) {
	rule := strings.TrimSpace(raw)
	switch {
	case len(rule) > maxRuleSize:
		return "", fmt.Errorf("路径规则超过 %d 字节: %.40q…", maxRuleSize, rule)
	case strings.IndexByte(rule, 0) >= 0:
		return "", fmt.Errorf("路径规则不能包含 NUL 字节: %q", rule)
	case rule == "~":
		return rule, nil
	case strings.HasPrefix(rule, "~/"):
		rest := path.Clean("/" + rule[2:])
		if rest == "/" {
			return "~", nil
		}
		return "~" + rest, nil
	case strings.HasPrefix(rule, "/"):
		return path.Clean(rule), nil
	default:
		return "", fmt.Errorf("路径规则必须是绝对路径或以 ~/ 开头: %q", rule)
	}
}

// Check 判定写入目标。paths 是目标的字面形态与真实形态，任一命中即拒绝；
// homes 是登录目录的字面与真实形态，用于展开 ~ 规则。返回命中的规则与对应路径。
//
// 匹配按路径分量：规则 /etc/ssh 命中 /etc/ssh 与 /etc/ssh/sshd_config，
// 不命中 /etc/sshd；末尾斜杠不影响语义。
func (p Policy) Check(paths, homes []string) (rule, matched string, denied bool) {
	if !p.Active() {
		return "", "", false
	}
	for _, r := range p.Deny {
		for _, prefix := range expand(r, homes) {
			for _, candidate := range paths {
				if within(candidate, prefix) {
					return r, candidate, true
				}
			}
		}
	}
	return "", "", false
}

func expand(rule string, homes []string) []string {
	if !strings.HasPrefix(rule, "~") {
		return []string{rule}
	}
	out := make([]string, 0, len(homes))
	for _, home := range homes {
		out = append(out, path.Join(home, rule[1:]))
	}
	return out
}

func within(candidate, prefix string) bool {
	if prefix == "/" {
		return strings.HasPrefix(candidate, "/")
	}
	return candidate == prefix || strings.HasPrefix(candidate, prefix+"/")
}

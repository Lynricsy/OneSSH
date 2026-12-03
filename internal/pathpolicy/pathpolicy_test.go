package pathpolicy

import (
	"slices"
	"strings"
	"testing"
)

func TestParse(t *testing.T) {
	t.Run("默认 off", func(t *testing.T) {
		p, err := Parse("", nil)
		if err != nil || p.Mode != Off || p.Active() {
			t.Fatalf("Parse(\"\") = %#v, %v", p, err)
		}
	})
	t.Run("deny 未配置规则时用内置列表", func(t *testing.T) {
		p, err := Parse("DENY", nil)
		if err != nil || !p.Active() || len(p.Deny) != len(DefaultDeny) {
			t.Fatalf("Parse(deny) = %#v, %v", p, err)
		}
	})
	t.Run("显式规则整体替换内置列表并规范化", func(t *testing.T) {
		p, err := Parse("deny", []string{"/etc/ssh/", "/srv//app/../data", "~/.ssh/", "~"})
		if err != nil {
			t.Fatal(err)
		}
		want := []string{"/etc/ssh", "/srv/data", "~/.ssh", "~"}
		if !slices.Equal(p.Deny, want) {
			t.Fatalf("Deny = %q，期望 %q", p.Deny, want)
		}
	})
	for _, tc := range []struct{ name, mode, rule, err string }{
		{"未知档位", "denny", "", "未知路径策略档位"},
		{"相对路径", "deny", "etc/ssh", "必须是绝对路径"},
		{"~user 写法", "deny", "~root/.ssh", "必须是绝对路径"},
		{"NUL", "deny", "/etc\x00", "NUL"},
		{"超长", "deny", "/" + strings.Repeat("a", maxRuleSize), "超过"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var rules []string
			if tc.rule != "" {
				rules = []string{tc.rule}
			}
			if _, err := Parse(tc.mode, rules); err == nil || !strings.Contains(err.Error(), tc.err) {
				t.Fatalf("错误 = %v，期望包含 %q", err, tc.err)
			}
		})
	}
}

func TestCheck(t *testing.T) {
	p, err := Parse("deny", []string{"/etc/ssh", "/etc/sudoers", "~/.ssh/authorized_keys"})
	if err != nil {
		t.Fatal(err)
	}
	homes := []string{"/home/u", "/data/home/u"}
	for _, tc := range []struct {
		name  string
		paths []string
		rule  string
	}{
		{"目录本身", []string{"/etc/ssh"}, "/etc/ssh"},
		{"目录之下", []string{"/etc/ssh/sshd_config.d/x.conf"}, "/etc/ssh"},
		{"同名前缀不是子路径", []string{"/etc/sshd", "/etc/sudoers.d/x"}, ""},
		{"文件规则", []string{"/etc/sudoers"}, "/etc/sudoers"},
		{"真实路径命中", []string{"/tmp/x/sudoers", "/etc/sudoers"}, "/etc/sudoers"},
		{"~ 按字面登录目录展开", []string{"/home/u/.ssh/authorized_keys"}, "~/.ssh/authorized_keys"},
		{"~ 按真实登录目录展开", []string{"/data/home/u/.ssh/authorized_keys"}, "~/.ssh/authorized_keys"},
		{"别人的家目录", []string{"/home/v/.ssh/authorized_keys"}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rule, _, denied := p.Check(tc.paths, homes)
			if denied != (tc.rule != "") || rule != tc.rule {
				t.Fatalf("Check(%q) = %q, %v；期望 %q", tc.paths, rule, denied, tc.rule)
			}
		})
	}

	root, err := Parse("deny", []string{"/"})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, denied := root.Check([]string{"/anything"}, nil); !denied {
		t.Fatal("规则 / 应拒绝全部绝对路径")
	}
	if _, _, denied := (Policy{Mode: Off, Deny: []string{"/etc"}}).Check([]string{"/etc/x"}, nil); denied {
		t.Fatal("off 档不应拒绝")
	}
}

package config

import (
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"onessh/internal/cmdpolicy"
	"onessh/internal/toolgroups"
)

func TestLoadMasterKeyFromFile(t *testing.T) {
	key := strings.Repeat("cd", 32)
	path := filepath.Join(t.TempDir(), "master.key")
	if err := os.WriteFile(path, []byte(key+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ONESSH_MASTER_KEY", "")
	t.Setenv("ONESSH_MASTER_KEY_FILE", path)
	t.Setenv("ONESSH_ADMIN_PASSWORD", "pw")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if got := hex.EncodeToString(cfg.MasterKey); got != key {
		t.Fatalf("主密钥 = %s，期望 %s", got, key)
	}
}

func TestLoadRejectsBothMasterKeySources(t *testing.T) {
	path := filepath.Join(t.TempDir(), "master.key")
	if err := os.WriteFile(path, []byte(strings.Repeat("cd", 32)), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("ab", 32))
	t.Setenv("ONESSH_MASTER_KEY_FILE", path)
	t.Setenv("ONESSH_ADMIN_PASSWORD", "pw")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "只能设置其一") {
		t.Fatalf("同时设置两种主密钥来源时应报错，实际 err = %v", err)
	}
}

func TestLoadMasterKeyFileMissing(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", "")
	t.Setenv("ONESSH_MASTER_KEY_FILE", filepath.Join(t.TempDir(), "missing.key"))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "pw")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "读取 ONESSH_MASTER_KEY_FILE") {
		t.Fatalf("缺少文件时应报错，实际 err = %v", err)
	}
}

func TestLoadMasterKeyFileInvalidContent(t *testing.T) {
	path := filepath.Join(t.TempDir(), "master.key")
	if err := os.WriteFile(path, []byte("not-a-hex-key\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ONESSH_MASTER_KEY", "")
	t.Setenv("ONESSH_MASTER_KEY_FILE", path)
	t.Setenv("ONESSH_ADMIN_PASSWORD", "pw")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "必须是 64 位十六进制字符串") {
		t.Fatalf("文件内容非法时应报错，实际 err = %v", err)
	}
}

func TestLoadReadsOptionalEmbeddingConfig(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")
	t.Setenv("ONESSH_EMBEDDING_API_URL", "https://embedding.example/v1///")
	t.Setenv("ONESSH_EMBEDDING_API_KEY", "secret")
	t.Setenv("ONESSH_EMBEDDING_MODEL", "text-embedding-test")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.EmbeddingAPIURL != "https://embedding.example/v1" || cfg.EmbeddingAPIKey != "secret" || cfg.EmbeddingModel != "text-embedding-test" || !cfg.EmbeddingFromEnv {
		t.Fatalf("embedding 配置异常: %#v", cfg)
	}
}

// 未设置的可运行时修改项不算环境变量锁定：控制台才能改它们。
func TestLoadRuntimeOverridableDefaults(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.GeoIP || cfg.GeoIPFromEnv || cfg.PollIntervalFromEnv || cfg.EmbeddingFromEnv || cfg.PollInterval != 60*time.Second {
		t.Fatalf("默认值异常: %#v", cfg)
	}
	t.Setenv("ONESSH_POLL_INTERVAL", "0")
	if cfg, err = Load(); err != nil || !cfg.PollIntervalFromEnv || cfg.PollInterval != 0 {
		t.Fatalf("ONESSH_POLL_INTERVAL=0 应锁定为关闭: %#v %v", cfg, err)
	}
}

func TestLoadGeoIP(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")
	for v, want := range map[string]bool{"off": false, "no": false, "on": true, " ON ": true, "1": true, "True": true} {
		t.Setenv("ONESSH_GEOIP", v)
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.GeoIP != want || !cfg.GeoIPFromEnv {
			t.Fatalf("ONESSH_GEOIP=%q 时 GeoIP = %v、锁定 = %v，期望 %v、true", v, cfg.GeoIP, cfg.GeoIPFromEnv, want)
		}
	}
}

func TestLoadSearchHelperMode(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")
	t.Run("auto", func(t *testing.T) {
		t.Setenv("ONESSH_SEARCH_HELPER", "auto")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if !cfg.SearchHelper {
			t.Fatal("auto 未启用搜索 helper")
		}
	})
	t.Run("off", func(t *testing.T) {
		t.Setenv("ONESSH_SEARCH_HELPER", "off")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.SearchHelper {
			t.Fatal("off 未禁用搜索 helper")
		}
	})
	t.Run("invalid", func(t *testing.T) {
		t.Setenv("ONESSH_SEARCH_HELPER", "on")
		_, err := Load()
		if err == nil || !strings.Contains(err.Error(), "只接受 auto 或 off") {
			t.Fatalf("非法值错误 = %v", err)
		}
	})
}

func TestLoadMCPAppsSwitch(t *testing.T) {
	base := map[string]string{
		"ONESSH_MASTER_KEY":     strings.Repeat("ab", 32),
		"ONESSH_ADMIN_PASSWORD": "pw",
	}
	cases := []struct {
		value   string
		want    bool
		wantErr bool
	}{
		{value: "", want: true},
		{value: "on", want: true},
		{value: "off", want: false},
		{value: "yes", wantErr: true},
	}
	for _, tc := range cases {
		for key, value := range base {
			t.Setenv(key, value)
		}
		t.Setenv("ONESSH_MCP_APPS", tc.value)
		cfg, err := Load()
		if tc.wantErr {
			if err == nil {
				t.Errorf("ONESSH_MCP_APPS=%q 应当报错", tc.value)
			}
			continue
		}
		if err != nil {
			t.Errorf("ONESSH_MCP_APPS=%q 出错: %v", tc.value, err)
			continue
		}
		if cfg.MCPApps != tc.want {
			t.Errorf("ONESSH_MCP_APPS=%q 得到 %v，期望 %v", tc.value, cfg.MCPApps, tc.want)
		}
	}
}

func TestLoadParsesDisabledToolGroups(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")
	t.Run("groups", func(t *testing.T) {
		t.Setenv("ONESSH_DISABLED_TOOLS", "memory, image")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.DisabledTools.Enabled(toolgroups.Memory) || cfg.DisabledTools.Enabled(toolgroups.Image) {
			t.Fatalf("工具组未禁用: %#v", cfg.DisabledTools)
		}
		if !cfg.DisabledTools.Enabled(toolgroups.Exec) {
			t.Fatal("未列出的工具组被误禁用")
		}
	})
	t.Run("invalid", func(t *testing.T) {
		t.Setenv("ONESSH_DISABLED_TOOLS", "memories")
		_, err := Load()
		if err == nil || !strings.Contains(err.Error(), "ONESSH_DISABLED_TOOLS 未知工具组") {
			t.Fatalf("非法值错误 = %v", err)
		}
	})
}

func TestLoadCommandPolicy(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")

	t.Run("默认 off", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_POLICY", "")
		t.Setenv("ONESSH_COMMAND_DENY", "")
		t.Setenv("ONESSH_COMMAND_ALLOW", "")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.CommandPolicy.Mode != cmdpolicy.Off || cfg.CommandPolicy.Active() {
			t.Fatalf("默认策略 = %#v", cfg.CommandPolicy)
		}
	})

	t.Run("deny 多行规则与注释", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_POLICY", "DENY")
		t.Setenv("ONESSH_COMMAND_DENY", "# 注释\nrm\\s+-rf\n\ndocker\\s+system\\s+prune")
		t.Setenv("ONESSH_COMMAND_ALLOW", "")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.CommandPolicy.Mode != cmdpolicy.Deny || len(cfg.CommandPolicy.Deny) != 2 {
			t.Fatalf("deny 策略 = %#v", cfg.CommandPolicy)
		}
		if !cfg.CommandPolicy.Active() {
			t.Fatal("deny 有规则时应启用")
		}
	})

	t.Run("allow 空白名单仍启用", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_POLICY", "allow")
		t.Setenv("ONESSH_COMMAND_DENY", "")
		t.Setenv("ONESSH_COMMAND_ALLOW", "")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if !cfg.CommandPolicy.Active() {
			t.Fatal("allow 空白名单必须按全拒处理，不能视为 off")
		}
	})

	t.Run("未知档位", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_POLICY", "denny")
		_, err := Load()
		if err == nil || !strings.Contains(err.Error(), "未知命令策略档位") {
			t.Fatalf("未知档位错误 = %v", err)
		}
	})

	t.Run("非法正则", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_POLICY", "deny")
		t.Setenv("ONESSH_COMMAND_DENY", "(")
		_, err := Load()
		if err == nil || !strings.Contains(err.Error(), "不是合法正则") {
			t.Fatalf("非法正则错误 = %v", err)
		}
	})

	t.Run("额外敏感环境变量", func(t *testing.T) {
		t.Setenv("ONESSH_COMMAND_ENV_KEYS", "HTTP_PROXY, CUSTOM_KEY,,")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if len(cfg.CommandEnvKeys) != 2 || cfg.CommandEnvKeys[0] != "HTTP_PROXY" || cfg.CommandEnvKeys[1] != "CUSTOM_KEY" {
			t.Fatalf("CommandEnvKeys = %#v", cfg.CommandEnvKeys)
		}
	})

	t.Run("非法环境变量键名", func(t *testing.T) {
		// 拼错的键永远匹配不到运行时的环境变量名，等于没配却看似生效，启动即报错。
		t.Setenv("ONESSH_COMMAND_ENV_KEYS", "HTTP_PROXY,HTTP-PROXY")
		_, err := Load()
		if err == nil || !strings.Contains(err.Error(), "非法环境变量名") {
			t.Fatalf("非法键名应报错: %v", err)
		}
	})
}

func TestLoadPathPolicy(t *testing.T) {
	t.Setenv("ONESSH_MASTER_KEY", strings.Repeat("01", 32))
	t.Setenv("ONESSH_ADMIN_PASSWORD", "test-password")

	t.Run("默认 off", func(t *testing.T) {
		t.Setenv("ONESSH_PATH_POLICY", "")
		t.Setenv("ONESSH_PATH_DENY", "")
		cfg, err := Load()
		if err != nil || cfg.PathPolicy.Active() {
			t.Fatalf("默认路径策略 = %#v, %v", cfg.PathPolicy, err)
		}
	})
	t.Run("deny 多行规则替换内置列表", func(t *testing.T) {
		t.Setenv("ONESSH_PATH_POLICY", "deny")
		t.Setenv("ONESSH_PATH_DENY", "# 注释\n/etc/ssh/\n\n~/.ssh/authorized_keys")
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if !cfg.PathPolicy.Active() || len(cfg.PathPolicy.Deny) != 2 || cfg.PathPolicy.Deny[0] != "/etc/ssh" {
			t.Fatalf("deny 路径策略 = %#v", cfg.PathPolicy)
		}
	})
	t.Run("相对路径规则启动报错", func(t *testing.T) {
		t.Setenv("ONESSH_PATH_POLICY", "deny")
		t.Setenv("ONESSH_PATH_DENY", "etc/ssh")
		if _, err := Load(); err == nil || !strings.Contains(err.Error(), "ONESSH_PATH_DENY") {
			t.Fatalf("相对路径规则应报错: %v", err)
		}
	})
}

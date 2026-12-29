package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"

	"onessh/internal/config"
	"onessh/internal/cryptox"
	"onessh/internal/events"
	"onessh/internal/hostmanager"
	"onessh/internal/mcpserver"
	"onessh/internal/memoryx"
	"onessh/internal/oauthserver"
	"onessh/internal/sshpool"
	"onessh/internal/store"
	"onessh/internal/webapi"
	"onessh/web"
)

var version = "dev"

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}
	st, err := store.Open(cfg.DataDir)
	if err != nil {
		log.Fatal(err)
	}
	defer st.Close()
	box, err := cryptox.New(cfg.MasterKey)
	if err != nil {
		log.Fatal(err)
	}
	// oauthService 先建：它会校验并规范化 ONESSH_PUBLIC_URL，MCP 的 serverInfo 图标直接复用该结果
	oauthService, err := oauthserver.New(st, cfg.PublicURL)
	if err != nil {
		log.Fatal(err)
	}
	// 运行配置合并环境变量与控制台保存的值，记忆引擎和监控轮询都以合并后的值启动
	runtimeSettings, err := webapi.LoadRuntimeSettings(st.DB, box, webapi.RuntimeEnv{
		GeoIP:               cfg.GeoIP,
		GeoIPFromEnv:        cfg.GeoIPFromEnv,
		PollInterval:        cfg.PollInterval,
		PollIntervalFromEnv: cfg.PollIntervalFromEnv,
		Embedding:           memoryx.EmbeddingConfig{APIURL: cfg.EmbeddingAPIURL, APIKey: cfg.EmbeddingAPIKey, Model: cfg.EmbeddingModel},
		EmbeddingFromEnv:    cfg.EmbeddingFromEnv,
		Instance: webapi.InstanceConfig{
			PublicURL:      oauthService.PublicURL,
			MCPApps:        cfg.MCPApps,
			SearchHelper:   cfg.SearchHelper,
			DisabledTools:  cfg.DisabledTools.Names(),
			CommandPolicy:  string(cfg.CommandPolicy.Mode),
			CommandDeny:    len(cfg.CommandPolicy.Deny),
			CommandAllow:   len(cfg.CommandPolicy.Allow),
			CommandEnvKeys: cfg.CommandEnvKeys,
			PathPolicy:     string(cfg.PathPolicy.Mode),
			PathDeny:       len(cfg.PathPolicy.Deny),
		},
	})
	if err != nil {
		log.Fatalf("加载运行配置失败: %v", err)
	}
	memEngine := memoryx.New(st, runtimeSettings.Embedding())
	pool := sshpool.New(st, box)
	defer pool.Close()
	hosts := hostmanager.New(st, box, pool)
	bus := events.New()
	mcpService := mcpserver.New(st, pool, bus, hosts, memEngine, mcpserver.Options{
		DataDir:        cfg.DataDir,
		PublicURL:      oauthService.PublicURL,
		PollInterval:   runtimeSettings.PollInterval(),
		SearchHelper:   cfg.SearchHelper,
		MCPApps:        cfg.MCPApps,
		DisabledTools:  cfg.DisabledTools,
		CommandPolicy:  cfg.CommandPolicy,
		CommandEnvKeys: cfg.CommandEnvKeys,
		PathPolicy:     cfg.PathPolicy,
	})
	defer mcpService.Close()
	adminAuth := webapi.NewAdminAuth(cfg.AdminPassword, cfg.MasterKey)
	if err := adminAuth.UseStore(st.DB); err != nil {
		log.Fatalf("初始化管理员账户存储失败: %v", err)
	}
	adminAPI := webapi.NewAPI(st, box, pool, hosts, mcpService.Exec, mcpService.Files, mcpService.Jobs, mcpService.Monitor, memEngine, bus)
	adminAPI.Auth = adminAuth
	adminAPI.Runtime = runtimeSettings
	keySource := "环境变量 ONESSH_MASTER_KEY"
	if os.Getenv("ONESSH_MASTER_KEY_FILE") != "" {
		keySource = "文件 " + os.Getenv("ONESSH_MASTER_KEY_FILE")
	}
	adminAPI.System = webapi.SystemInfo{Version: version, StartedAt: time.Now().Unix(), Listen: cfg.Listen, DataDir: cfg.DataDir, MasterKeySource: keySource, PublicURL: oauthService.PublicURL}

	mux := http.NewServeMux()
	mux.Handle("POST /api/v1/login", http.HandlerFunc(adminAuth.Login))
	mux.Handle("POST /api/v1/logout", http.HandlerFunc(adminAuth.Logout))
	mux.HandleFunc("GET /.well-known/oauth-protected-resource", oauthService.ProtectedResourceMetadata)
	mux.HandleFunc("GET /.well-known/oauth-protected-resource/mcp", oauthService.ProtectedResourceMetadata)
	mux.HandleFunc("GET /.well-known/oauth-authorization-server", oauthService.AuthorizationServerMetadata)
	mux.HandleFunc("POST /oauth/register", oauthService.RegisterClient)
	mux.HandleFunc("POST /oauth/token", oauthService.Token)
	mux.Handle("GET /api/v1/oauth/authorization", adminAuth.Require(http.HandlerFunc(oauthService.AuthorizationInfo)))
	mux.Handle("POST /api/v1/oauth/authorization", adminAuth.Require(http.HandlerFunc(oauthService.AuthorizationDecision)))
	mcpHTTP := mcpserver.Handler(st, mcpService, oauthService.ResourceURLs)
	mux.Handle("/mcp", mcpHTTP)
	mux.Handle("/mcp/uploads", mcpHTTP)
	mux.Handle("/api/v1/", http.StripPrefix("/api/v1", adminAuth.Require(adminAPI.Handler())))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := st.Health(r.Context()); err != nil {
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "version": version})
	})
	mux.Handle("/", web.Handler())
	server := &http.Server{Addr: cfg.Listen, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	log.Printf("OneSSH %s 监听 %s", version, cfg.Listen)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.New(os.Stderr, "", 0).Fatal(err)
	}
}

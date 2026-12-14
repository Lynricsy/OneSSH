package webapi

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"onessh/internal/cryptox"
	"onessh/internal/memoryx"
)

// 运行配置：自动定位、监控轮询间隔与 embedding 服务可以在控制台修改并立即生效，无需重启。
//
// 优先级：对应环境变量非空时以环境变量为准，控制台只读（compose 管理的部署行为不变）；
// 否则用控制台保存的值；都没有时用默认值。值存在按需建立的 runtime_settings 表里（不走迁移，
// 回退旧版本二进制时多出的表不影响任何东西），embedding 密钥经主密钥加密后保存。
//
// 命令策略、路径策略、禁用工具组等实例级护栏不在这里：它们是运维设定的上限，工具注册与服务器
// instructions 在启动时据此生成，只读展示在 Instance 里。

const (
	settingGeoIP          = "geoip"
	settingPollInterval   = "poll_interval"
	settingEmbeddingURL   = "embedding_api_url"
	settingEmbeddingModel = "embedding_model"
	settingEmbeddingKey   = "embedding_api_key"

	minPollSeconds = 10
	maxPollSeconds = 24 * 60 * 60
)

// RuntimeEnv 是启动时从环境变量得到的值与来源，由 main 根据 config 填写。
type RuntimeEnv struct {
	GeoIP               bool
	GeoIPFromEnv        bool
	PollInterval        time.Duration
	PollIntervalFromEnv bool
	Embedding           memoryx.EmbeddingConfig
	EmbeddingFromEnv    bool
	Instance            InstanceConfig
}

// InstanceConfig 是只能经环境变量修改、重启后生效的实例级配置，控制台只读展示。
type InstanceConfig struct {
	PublicURL      string   `json:"public_url"`
	MCPApps        bool     `json:"mcp_apps"`
	SearchHelper   bool     `json:"search_helper"`
	DisabledTools  []string `json:"disabled_tools"`
	CommandPolicy  string   `json:"command_policy"`
	CommandDeny    int      `json:"command_deny"`
	CommandAllow   int      `json:"command_allow"`
	CommandEnvKeys []string `json:"command_env_keys"`
	PathPolicy     string   `json:"path_policy"`
	PathDeny       int      `json:"path_deny"`
}

type RuntimeSettings struct {
	db  *sql.DB
	box *cryptox.Box
	env RuntimeEnv

	// update 串行化整次更新：读快照 → 事务落库 → 发布到内存 → 热应用到监控与记忆引擎。
	// 两次保存交错时，后者若基于前者提交前的快照回写全部字段，会把刚关闭的自动定位在内存里重新打开，
	// 而库里仍是关闭；热应用乱序也会让监控间隔与库里不一致。
	update sync.Mutex
	// mu 只保护读路径（每个 /geo 请求都要读）与发布这一步，不随事务持有。
	mu        sync.RWMutex
	geoIP     bool
	poll      time.Duration
	embedding memoryx.EmbeddingConfig
	// beforeCommit 是测试钩子：在读完快照、开事务之前调用，用来构造并发保存的交错。
	beforeCommit func()
}

// LoadRuntimeSettings 建表并合并环境变量与库里保存的值，得到启动时的生效配置。
func LoadRuntimeSettings(db *sql.DB, box *cryptox.Box, env RuntimeEnv) (*RuntimeSettings, error) {
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS runtime_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`); err != nil {
		return nil, err
	}
	saved := map[string]string{}
	rows, err := db.Query(`SELECT key, value FROM runtime_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		saved[k] = v
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	r := &RuntimeSettings{db: db, box: box, env: env, geoIP: env.GeoIP, poll: env.PollInterval, embedding: env.Embedding}
	if v, ok := saved[settingGeoIP]; ok && !env.GeoIPFromEnv {
		r.geoIP = v == "on"
	}
	if v, ok := saved[settingPollInterval]; ok && !env.PollIntervalFromEnv {
		if seconds, err := strconv.Atoi(v); err == nil && seconds >= 0 {
			r.poll = time.Duration(seconds) * time.Second
		}
	}
	if !env.EmbeddingFromEnv {
		r.embedding = memoryx.EmbeddingConfig{APIURL: saved[settingEmbeddingURL], Model: saved[settingEmbeddingModel]}
		if sealed := saved[settingEmbeddingKey]; sealed != "" {
			key, err := r.open(sealed)
			if err != nil {
				// 只可能是主密钥换过：此时已加密的主机凭据同样无法解密，这里不阻止启动，按未设置密钥处理
				log.Printf("embedding 密钥无法解密，已忽略（主密钥是否变更过？）: %v", err)
			} else {
				r.embedding.APIKey = key
			}
		}
	}
	return r, nil
}

func (r *RuntimeSettings) GeoIP() bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.geoIP
}

func (r *RuntimeSettings) PollInterval() time.Duration {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.poll
}

func (r *RuntimeSettings) Embedding() memoryx.EmbeddingConfig {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.embedding
}

func (r *RuntimeSettings) seal(plain string) (string, error) {
	blob, err := r.box.Seal([]byte(plain))
	return base64.StdEncoding.EncodeToString(blob), err
}

func (r *RuntimeSettings) open(sealed string) (string, error) {
	blob, err := base64.StdEncoding.DecodeString(sealed)
	if err != nil {
		return "", err
	}
	plain, err := r.box.Open(blob)
	return string(plain), err
}

type lockedValue[T any] struct {
	Value  T    `json:"value"`
	Locked bool `json:"locked"`
}

type runtimeView struct {
	GeoIP        lockedValue[bool]  `json:"geoip"`
	PollInterval lockedValue[int64] `json:"poll_interval"`
	Embedding    struct {
		APIURL    string `json:"api_url"`
		Model     string `json:"model"`
		APIKeySet bool   `json:"api_key_set"`
		Locked    bool   `json:"locked"`
	} `json:"embedding"`
	Instance InstanceConfig `json:"instance"`
}

// view 返回控制台展示用的快照；embedding 密钥只报告是否已设置，从不回传明文。
func (r *RuntimeSettings) view() runtimeView {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var v runtimeView
	v.GeoIP = lockedValue[bool]{r.geoIP, r.env.GeoIPFromEnv}
	v.PollInterval = lockedValue[int64]{int64(r.poll / time.Second), r.env.PollIntervalFromEnv}
	v.Embedding.APIURL, v.Embedding.Model = r.embedding.APIURL, r.embedding.Model
	v.Embedding.APIKeySet = r.embedding.APIKey != ""
	v.Embedding.Locked = r.env.EmbeddingFromEnv
	v.Instance = r.env.Instance
	return v
}

// runtimeUpdate 是一次部分更新：未出现的字段保持不变。embedding.api_key 为 null 时保留原密钥，
// 空串清除；api_url 与 model 同时为空表示停用 embedding（连同密钥一起清除）。
type runtimeUpdate struct {
	GeoIP        *bool  `json:"geoip"`
	PollInterval *int64 `json:"poll_interval"`
	Embedding    *struct {
		APIURL string  `json:"api_url"`
		Model  string  `json:"model"`
		APIKey *string `json:"api_key"`
	} `json:"embedding"`
}

// runtimeError 是可以原样回给控制台的错误：输入不合法（400）或该项由环境变量锁定（409）。
type runtimeError struct {
	status int
	msg    string
}

func (e *runtimeError) Error() string { return e.msg }

func invalid(msg string) error { return &runtimeError{http.StatusBadRequest, msg} }

func locked(what, env string) error {
	return &runtimeError{http.StatusConflict, what + "由环境变量 " + env + " 设置，请修改环境变量后重启"}
}

type runtimeChanges struct {
	poll      *time.Duration
	embedding *memoryx.EmbeddingConfig
}

// apply 校验并持久化一次更新，成功后替换内存里的值，并在同一把更新锁内调用 hotApply
// 把变化通知监控与记忆引擎，最后返回本次更新后的快照。
func (r *RuntimeSettings) apply(u runtimeUpdate, hotApply func(runtimeChanges)) (runtimeView, error) {
	r.update.Lock()
	defer r.update.Unlock()

	var changes runtimeChanges
	writes := map[string]*string{} // nil 表示删除
	set := func(k, v string) { writes[k] = &v }

	// 持有 update 时没有别的写者，这里读到的就是最新已发布的值
	r.mu.RLock()
	geoIP, poll, embedding := r.geoIP, r.poll, r.embedding
	r.mu.RUnlock()

	if u.GeoIP != nil {
		if r.env.GeoIPFromEnv {
			return runtimeView{}, locked("自动定位", "ONESSH_GEOIP")
		}
		geoIP = *u.GeoIP
		set(settingGeoIP, map[bool]string{true: "on", false: "off"}[geoIP])
	}
	if u.PollInterval != nil {
		if r.env.PollIntervalFromEnv {
			return runtimeView{}, locked("监控轮询间隔", "ONESSH_POLL_INTERVAL")
		}
		seconds := *u.PollInterval
		if seconds != 0 && (seconds < minPollSeconds || seconds > maxPollSeconds) {
			return runtimeView{}, invalid(fmt.Sprintf("轮询间隔须为 0（关闭）或 %d–%d 秒", minPollSeconds, maxPollSeconds))
		}
		poll = time.Duration(seconds) * time.Second
		changes.poll = &poll
		set(settingPollInterval, strconv.FormatInt(seconds, 10))
	}
	if e := u.Embedding; e != nil {
		if r.env.EmbeddingFromEnv {
			return runtimeView{}, locked("embedding 服务", "ONESSH_EMBEDDING_*")
		}
		apiURL, model := strings.TrimRight(strings.TrimSpace(e.APIURL), "/"), strings.TrimSpace(e.Model)
		switch {
		case apiURL == "" && model == "":
			embedding = memoryx.EmbeddingConfig{}
			for _, k := range []string{settingEmbeddingURL, settingEmbeddingModel, settingEmbeddingKey} {
				writes[k] = nil
			}
		case apiURL == "" || model == "":
			return runtimeView{}, invalid("embedding 的 API 地址与模型名需要同时填写；都留空表示停用")
		default:
			if parsed, err := url.Parse(apiURL); err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
				return runtimeView{}, invalid("embedding API 地址必须是 http(s):// 开头的完整地址，如 https://api.example.com/v1")
			}
			embedding.APIURL, embedding.Model = apiURL, model
			set(settingEmbeddingURL, apiURL)
			set(settingEmbeddingModel, model)
			if e.APIKey != nil {
				embedding.APIKey = strings.TrimSpace(*e.APIKey)
				if embedding.APIKey == "" {
					writes[settingEmbeddingKey] = nil
				} else {
					sealed, err := r.seal(embedding.APIKey)
					if err != nil {
						return runtimeView{}, err
					}
					set(settingEmbeddingKey, sealed)
				}
			}
		}
		changes.embedding = &embedding
	}

	if r.beforeCommit != nil {
		r.beforeCommit()
	}
	tx, err := r.db.Begin()
	if err != nil {
		return runtimeView{}, err
	}
	defer tx.Rollback()
	for k, v := range writes {
		if v == nil {
			_, err = tx.Exec(`DELETE FROM runtime_settings WHERE key=?`, k)
		} else {
			_, err = tx.Exec(`INSERT INTO runtime_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, k, *v)
		}
		if err != nil {
			return runtimeView{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return runtimeView{}, err
	}
	r.mu.Lock()
	r.geoIP, r.poll, r.embedding = geoIP, poll, embedding
	r.mu.Unlock()
	hotApply(changes)
	return r.view(), nil
}

// geoIP 判断是否开启自动定位；未接入运行配置时（如单元测试）按默认关闭处理，不发起任何对外查询。
func (a *API) geoIP() bool {
	return a.Runtime != nil && a.Runtime.GeoIP()
}

func (a *API) runtimeSettings(w http.ResponseWriter, r *http.Request) {
	if a.Runtime == nil {
		apiError(w, http.StatusNotFound, errors.New("运行配置未启用"))
		return
	}
	if r.Method == http.MethodGet {
		jsonOut(w, http.StatusOK, a.Runtime.view())
		return
	}
	var u runtimeUpdate
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&u); err != nil {
		apiError(w, http.StatusBadRequest, errors.New("请求体不是合法 JSON"))
		return
	}
	view, err := a.Runtime.apply(u, func(c runtimeChanges) {
		if c.poll != nil && a.Monitor != nil {
			a.Monitor.SetInterval(*c.poll)
		}
		if c.embedding != nil && a.Memory != nil {
			a.Memory.Reconfigure(*c.embedding)
		}
	})
	if err != nil {
		status := http.StatusInternalServerError
		if re := (*runtimeError)(nil); errors.As(err, &re) {
			status = re.status
		}
		apiError(w, status, err)
		return
	}
	jsonOut(w, http.StatusOK, view)
}

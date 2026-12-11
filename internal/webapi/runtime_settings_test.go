package webapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"onessh/internal/cryptox"
	"onessh/internal/memoryx"
	"onessh/internal/store"
)

type runtimeTestEnv struct {
	st   *store.Store
	box  *cryptox.Box
	api  *API
	call func(method, body string) *httptest.ResponseRecorder
}

func newRuntimeTestAPI(t *testing.T, env RuntimeEnv) runtimeTestEnv {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	box, err := cryptox.New(bytes.Repeat([]byte{7}, 32))
	if err != nil {
		t.Fatal(err)
	}
	rt, err := LoadRuntimeSettings(st.DB, box, env)
	if err != nil {
		t.Fatal(err)
	}
	api := NewAPI(st, box, nil, nil, nil, nil, nil, nil, memoryx.New(st, rt.Embedding()), nil)
	api.Runtime = rt
	handler := api.Handler()
	return runtimeTestEnv{st: st, box: box, api: api, call: func(method, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(method, "/settings/runtime", strings.NewReader(body)))
		return w
	}}
}

func decodeRuntime(t *testing.T, w *httptest.ResponseRecorder) runtimeView {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("状态码 %d: %s", w.Code, w.Body.String())
	}
	var v runtimeView
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v
}

// 控制台保存的值重启后仍生效，embedding 密钥加密落库、接口只报告是否已设置。
func TestRuntimeSettingsPersistAcrossRestart(t *testing.T) {
	env := RuntimeEnv{PollInterval: 60 * time.Second}
	e := newRuntimeTestAPI(t, env)
	v := decodeRuntime(t, e.call(http.MethodPut, `{"geoip":true,"poll_interval":300,"embedding":{"api_url":"https://emb.example/v1/","model":"m1","api_key":"sk-secret"}}`))
	if !v.GeoIP.Value || v.PollInterval.Value != 300 || v.Embedding.APIURL != "https://emb.example/v1" || v.Embedding.Model != "m1" || !v.Embedding.APIKeySet {
		t.Fatalf("保存后的配置 = %+v", v)
	}
	if w := e.call(http.MethodGet, ""); strings.Contains(w.Body.String(), "sk-secret") {
		t.Fatalf("接口回传了密钥明文: %s", w.Body.String())
	}
	var stored string
	if err := e.st.DB.QueryRow(`SELECT value FROM runtime_settings WHERE key=?`, settingEmbeddingKey).Scan(&stored); err != nil || strings.Contains(stored, "sk-secret") {
		t.Fatalf("密钥未加密保存: %q %v", stored, err)
	}

	rt, err := LoadRuntimeSettings(e.st.DB, e.box, env)
	if err != nil {
		t.Fatal(err)
	}
	if !rt.GeoIP() || rt.PollInterval() != 300*time.Second || rt.Embedding() != (memoryx.EmbeddingConfig{APIURL: "https://emb.example/v1", APIKey: "sk-secret", Model: "m1"}) {
		t.Fatalf("重启后的配置 = %v %v %+v", rt.GeoIP(), rt.PollInterval(), rt.Embedding())
	}
}

// api_key 省略时保留原密钥、空串时清除；地址与模型都留空表示停用并清掉密钥。
func TestRuntimeSettingsEmbeddingKeySemantics(t *testing.T) {
	e := newRuntimeTestAPI(t, RuntimeEnv{})
	decodeRuntime(t, e.call(http.MethodPut, `{"embedding":{"api_url":"https://emb.example/v1","model":"m1","api_key":"k"}}`))
	if v := decodeRuntime(t, e.call(http.MethodPut, `{"embedding":{"api_url":"https://emb.example/v1","model":"m2"}}`)); !v.Embedding.APIKeySet || v.Embedding.Model != "m2" {
		t.Fatalf("省略 api_key 应保留原密钥: %+v", v.Embedding)
	}
	if v := decodeRuntime(t, e.call(http.MethodPut, `{"embedding":{"api_url":"https://emb.example/v1","model":"m2","api_key":""}}`)); v.Embedding.APIKeySet {
		t.Fatalf("空串 api_key 应清除密钥: %+v", v.Embedding)
	}
	decodeRuntime(t, e.call(http.MethodPut, `{"embedding":{"api_url":"https://emb.example/v1","model":"m2","api_key":"k2"}}`))
	if v := decodeRuntime(t, e.call(http.MethodPut, `{"embedding":{"api_url":"","model":""}}`)); v.Embedding != (runtimeView{}).Embedding {
		t.Fatalf("停用后应清空全部 embedding 配置: %+v", v.Embedding)
	}
	var n int
	_ = e.st.DB.QueryRow(`SELECT count(*) FROM runtime_settings WHERE key LIKE 'embedding%'`).Scan(&n)
	if n != 0 {
		t.Fatalf("停用后库里仍有 %d 条 embedding 设置", n)
	}
}

func TestRuntimeSettingsRejectsInvalidInput(t *testing.T) {
	e := newRuntimeTestAPI(t, RuntimeEnv{PollInterval: time.Minute})
	for _, body := range []string{
		`{"poll_interval":5}`,
		`{"poll_interval":-1}`,
		`{"poll_interval":86401}`,
		`{"embedding":{"api_url":"https://emb.example/v1","model":""}}`,
		`{"embedding":{"api_url":"ftp://emb.example","model":"m"}}`,
		`{"embedding":{"api_url":"emb.example/v1","model":"m"}}`,
		`not json`,
	} {
		if w := e.call(http.MethodPut, body); w.Code != http.StatusBadRequest {
			t.Fatalf("%s 应返回 400，实际 %d %s", body, w.Code, w.Body.String())
		}
	}
	if v := decodeRuntime(t, e.call(http.MethodGet, "")); v.PollInterval.Value != 60 || v.Embedding.APIURL != "" {
		t.Fatalf("非法输入不应改动配置: %+v", v)
	}
	if v := decodeRuntime(t, e.call(http.MethodPut, `{"poll_interval":0}`)); v.PollInterval.Value != 0 {
		t.Fatalf("0 表示关闭轮询，应允许: %+v", v)
	}
}

// 环境变量设置过的项由环境变量锁定：控制台改它返回 409，且同一请求里的其他字段也不落库。
func TestRuntimeSettingsEnvLocked(t *testing.T) {
	e := newRuntimeTestAPI(t, RuntimeEnv{
		GeoIP: true, GeoIPFromEnv: true,
		PollInterval: 30 * time.Second, PollIntervalFromEnv: true,
		Embedding: memoryx.EmbeddingConfig{APIURL: "https://env.example/v1", Model: "env"}, EmbeddingFromEnv: true,
	})
	for _, body := range []string{`{"geoip":false}`, `{"poll_interval":120}`, `{"embedding":{"api_url":"","model":""}}`, `{"geoip":false,"poll_interval":120}`} {
		if w := e.call(http.MethodPut, body); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "环境变量") {
			t.Fatalf("%s 应返回 409，实际 %d %s", body, w.Code, w.Body.String())
		}
	}
	v := decodeRuntime(t, e.call(http.MethodGet, ""))
	if !v.GeoIP.Value || !v.GeoIP.Locked || v.PollInterval.Value != 30 || !v.PollInterval.Locked || v.Embedding.Model != "env" || !v.Embedding.Locked {
		t.Fatalf("锁定项被改动: %+v", v)
	}
}

// 控制台开关自动定位在同一进程内立即生效（/geo 每次请求读取 a.geoIP()），无需重启。
func TestRuntimeGeoIPToggleAppliesImmediately(t *testing.T) {
	e := newRuntimeTestAPI(t, RuntimeEnv{})
	if e.api.geoIP() {
		t.Fatal("默认应关闭自动定位")
	}
	decodeRuntime(t, e.call(http.MethodPut, `{"geoip":true}`))
	if !e.api.geoIP() {
		t.Fatal("开启后应立即生效")
	}
	decodeRuntime(t, e.call(http.MethodPut, `{"geoip":false}`))
	if e.api.geoIP() {
		t.Fatal("关闭后应立即生效")
	}
}

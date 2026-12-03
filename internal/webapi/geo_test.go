package webapi

import (
	"bytes"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"onessh/internal/cryptox"
	"onessh/internal/hostmanager"
	"onessh/internal/memoryx"
	"onessh/internal/sshpool"
	"onessh/internal/store"
)

func TestIsPrivateIP(t *testing.T) {
	for addr, want := range map[string]bool{
		"10.0.0.1": true, "192.168.1.2": true, "127.0.0.1": true, "100.64.3.4": true, "198.18.0.9": true,
		"203.0.113.7": false, "198.51.100.20": false, "8.8.8.8": false,
	} {
		if got := isPrivateIP(net.ParseIP(addr)); got != want {
			t.Fatalf("isPrivateIP(%s) = %v，期望 %v", addr, got, want)
		}
	}
}

func TestGeoIPEnabled(t *testing.T) {
	for v, want := range map[string]bool{"": false, "off": false, "no": false, "on": true, " ON ": true, "1": true, "True": true} {
		t.Setenv("ONESSH_GEOIP", v)
		if got := geoIPEnabled(); got != want {
			t.Fatalf("ONESSH_GEOIP=%q 时 geoIPEnabled() = %v，期望 %v", v, got, want)
		}
	}
}

// newGeoTestAPI 建一个独立数据库的 API，并把定位服务换成本地桩：handler 为 nil 时桩只计数并返回 500。
// 返回的计数器记录桩收到的请求数，用来断言没有发出任何定位请求。
func newGeoTestAPI(t *testing.T, handler http.HandlerFunc) (*store.Store, func(method, path, body string) *httptest.ResponseRecorder, *atomic.Int64) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	box, err := cryptox.New(bytes.Repeat([]byte{9}, 32))
	if err != nil {
		t.Fatal(err)
	}
	pool := sshpool.New(st, box)
	t.Cleanup(func() { pool.Close() })
	api := NewAPI(st, box, pool, hostmanager.New(st, box, pool), nil, nil, nil, nil, memoryx.New(st, memoryx.EmbeddingConfig{}), nil).Handler()

	hits := &atomic.Int64{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if handler == nil {
			http.Error(w, "unexpected", 500)
			return
		}
		handler(w, r)
	}))
	t.Cleanup(srv.Close)
	prevURL := geoLookupURL
	geoLookupURL = srv.URL + "/"
	t.Cleanup(func() { geoLookupURL = prevURL })

	call := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		api.ServeHTTP(w, r)
		return w
	}
	return st, call, hits
}

func decodeGeo(t *testing.T, w *httptest.ResponseRecorder) (geoResponse, map[string]GeoInfo) {
	t.Helper()
	var out geoResponse
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("解析 /geo: %v %s", err, w.Body.String())
	}
	m := map[string]GeoInfo{}
	for _, h := range out.Hosts {
		m[h.Host] = h
	}
	return out, m
}

// 默认关闭自动定位，全程不访问外网：内网地址直接标为 private，公网地址只能手动标注；
// 定位桩收到任何请求都算失败，延迟探测只连本机监听的端口。
func TestGeoListManualAndLatency(t *testing.T) {
	t.Setenv("ONESSH_GEOIP", "")
	st, call, hits := newGeoTestAPI(t, nil)

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	port := listener.Addr().(*net.TCPAddr).Port

	for _, body := range []string{
		`{"name":"lan","addr":"127.0.0.1","port":` + strconv.Itoa(port) + `,"username":"u","auth_type":"password","password":"p"}`,
		// 203.0.113.0/24 是文档保留网段：按公网地址处理，但不会真的去连
		`{"name":"wan","addr":"203.0.113.7","port":22,"username":"u","auth_type":"password","password":"p"}`,
	} {
		if w := call(http.MethodPost, "/hosts", body); w.Code != http.StatusCreated {
			t.Fatalf("创建主机 %d %s", w.Code, w.Body.String())
		}
	}

	resp, got := decodeGeo(t, call(http.MethodGet, "/geo", ""))
	if resp.AutoLookup {
		t.Fatal("未设置 ONESSH_GEOIP 时 auto_lookup 应为 false")
	}
	if got["lan"].Source != "private" || got["wan"].Source != "unresolved" || got["wan"].IP != "203.0.113.7" || got["wan"].Error != geoDisabledHint {
		t.Fatalf("初始定位 = %+v", got)
	}
	if !strings.Contains(call(http.MethodGet, "/geo", "").Body.String(), `"auto_lookup":false`) {
		t.Fatal("响应顶层应包含 auto_lookup 字段")
	}

	// 库里残留的历史自动结果（例如之前开启过定位）在关闭时不应返回
	wanID := got["wan"].HostID
	if _, err := st.DB.Exec(`INSERT INTO host_geo(host_id,ip,country_code,country,city,lat,lon,source,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		wanID, "203.0.113.7", "US", "美国", "旧金山", 37.77, -122.42, "auto", time.Now().Unix()); err != nil {
		t.Fatal(err)
	}
	if _, got = decodeGeo(t, call(http.MethodGet, "/geo", "")); got["wan"].Source != "unresolved" || got["wan"].City != "" {
		t.Fatalf("关闭自动定位时不应返回缓存的自动结果: %+v", got["wan"])
	}

	if w := call(http.MethodPut, "/geo/"+strconv.FormatInt(wanID, 10), `{"country_code":"sg","city":"新加坡","lat":1.35,"lon":103.82}`); w.Code != 200 {
		t.Fatalf("手动标注 %d %s", w.Code, w.Body.String())
	}
	if w := call(http.MethodPut, "/geo/"+strconv.FormatInt(wanID, 10), `{"lat":120,"lon":0}`); w.Code != 400 {
		t.Fatalf("越界纬度应 400，得到 %d", w.Code)
	}
	_, got = decodeGeo(t, call(http.MethodGet, "/geo", ""))
	if w := got["wan"]; w.Source != "manual" || w.CountryCode != "SG" || w.City != "新加坡" {
		t.Fatalf("手动标注后 = %+v", w)
	}
	if w := call(http.MethodDelete, "/geo/"+strconv.FormatInt(wanID, 10), ""); w.Code != 204 {
		t.Fatalf("恢复自动 %d", w.Code)
	}
	if _, got = decodeGeo(t, call(http.MethodGet, "/geo", "")); got["wan"].Source != "unresolved" {
		t.Fatalf("恢复自动后 = %+v", got["wan"])
	}

	if w := call(http.MethodPut, "/geo/origin", `{"country_code":"CN","city":"上海","lat":31.23,"lon":121.47}`); w.Code != 200 {
		t.Fatalf("设置网关位置 %d %s", w.Code, w.Body.String())
	}
	withOrigin, _ := decodeGeo(t, call(http.MethodGet, "/geo", ""))
	if withOrigin.Origin == nil || withOrigin.Origin.City != "上海" || withOrigin.Origin.Source != "manual" || len(withOrigin.Hosts) != 2 {
		t.Fatalf("手动网关位置 = %+v", withOrigin.Origin)
	}
	if n := hits.Load(); n != 0 {
		t.Fatalf("自动定位关闭时不应发出定位请求，桩收到 %d 次", n)
	}

	// 延迟探测会真实拨号：先归档公网主机，只剩本机监听的端口
	if w := call(http.MethodPost, "/hosts/"+strconv.FormatInt(wanID, 10)+"/archive", ""); w.Code != 200 {
		t.Fatalf("归档公网主机 %d %s", w.Code, w.Body.String())
	}
	w := call(http.MethodGet, "/geo/latency", "")
	var latency []geoLatency
	if err := json.Unmarshal(w.Body.Bytes(), &latency); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, item := range latency {
		switch item.HostID {
		case got["lan"].HostID:
			found = true
			if item.LatencyMS == nil || item.Error != "" {
				t.Fatalf("本机监听端口应可测出延迟: %+v", item)
			}
		case wanID:
			t.Fatalf("已归档的公网主机不应参与延迟探测: %+v", item)
		}
	}
	if !found {
		t.Fatalf("延迟结果缺少本机主机 %d: %s", got["lan"].HostID, w.Body.String())
	}
}

// ONESSH_GEOIP=on 时经定位服务查询公网地址与网关出口，结果按 ipwho.is 的字段映射。
func TestGeoListAutoLookup(t *testing.T) {
	if !strings.HasPrefix(geoLookupURL, "https://") {
		t.Fatalf("定位服务必须走 HTTPS: %s", geoLookupURL)
	}
	t.Setenv("ONESSH_GEOIP", "on")
	_, call, hits := newGeoTestAPI(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("lang") != "zh-CN" {
			http.Error(w, "lang", 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/":
			_, _ = w.Write([]byte(`{"success":true,"ip":"198.51.100.1","country":"中国","country_code":"CN","region":"上海","city":"上海",
				"latitude":31.23,"longitude":121.47,"timezone":{"id":"Asia/Shanghai"},"connection":{"asn":4134,"org":"Chinanet","isp":"China Telecom"}}`))
		case "/203.0.113.7":
			_, _ = w.Write([]byte(`{"success":true,"ip":"203.0.113.7","country":"美国","country_code":"us","region":"加利福尼亚州","city":"圣何塞",
				"latitude":37.34,"longitude":-121.89,"timezone":{"id":"America/Los_Angeles"},"connection":{"asn":15169,"org":"Google LLC","isp":"Google LLC"}}`))
		case "/203.0.113.8":
			_, _ = w.Write([]byte(`{"success":false,"ip":"203.0.113.8","message":"Reserved range"}`))
		default:
			http.NotFound(w, r)
		}
	})
	for _, body := range []string{
		`{"name":"wan","addr":"203.0.113.7","port":22,"username":"u","auth_type":"password","password":"p"}`,
		`{"name":"bad","addr":"203.0.113.8","port":22,"username":"u","auth_type":"password","password":"p"}`,
	} {
		if w := call(http.MethodPost, "/hosts", body); w.Code != http.StatusCreated {
			t.Fatalf("创建主机 %d %s", w.Code, w.Body.String())
		}
	}

	resp, got := decodeGeo(t, call(http.MethodGet, "/geo", ""))
	if !resp.AutoLookup {
		t.Fatal("ONESSH_GEOIP=on 时 auto_lookup 应为 true")
	}
	if w := got["wan"]; w.Source != "auto" || w.CountryCode != "US" || w.City != "圣何塞" || w.ASN != "AS15169 Google LLC" || w.Timezone != "America/Los_Angeles" || w.Lat != 37.34 {
		t.Fatalf("自动定位结果 = %+v", w)
	}
	if b := got["bad"]; b.Source != "unresolved" || !strings.Contains(b.Error, "Reserved range") {
		t.Fatalf("定位失败的主机 = %+v", b)
	}
	if resp.Origin == nil || resp.Origin.IP != "198.51.100.1" || resp.Origin.Source != "origin" || resp.Origin.City != "上海" {
		t.Fatalf("网关出口定位 = %+v", resp.Origin)
	}

	// 缓存未过期时再次打开地图不再查询
	before := hits.Load()
	if _, got = decodeGeo(t, call(http.MethodGet, "/geo", "")); got["wan"].Source != "auto" {
		t.Fatalf("缓存结果 = %+v", got["wan"])
	}
	if n := hits.Load(); n != before {
		t.Fatalf("缓存未过期时不应重复查询：%d -> %d", before, n)
	}
}

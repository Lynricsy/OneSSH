package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"onessh/internal/files"
	"onessh/internal/store"
)

// 按不可复用的令牌 ID 复查权限，不保存原始 Bearer。OAuth 刷新只轮换密钥，
// 撤销则删除令牌或提前 expires_at，二者都必须在替换目标之前生效。
func (s *Server) uploadAllowed(ctx context.Context, g uploadGrant) bool {
	token, err := s.Store.GetToken(ctx, g.tokenID)
	if err != nil || (token.ExpiresAt.Valid && token.ExpiresAt.Int64 <= time.Now().Unix()) ||
		(token.Source != "manual" && token.Resource.String != g.resource) {
		return false
	}
	if s.effectiveDisabled(context.WithValue(ctx, principalKey{}, Principal{Token: token})).HidesTool("file_upload") {
		return false
	}
	if !token.AllHosts {
		ok, err := s.Store.TokenHasHost(ctx, token.ID, g.host.id)
		if err != nil || !ok {
			return false
		}
	}
	host, err := s.Store.GetHostByName(ctx, g.input.Host)
	return err == nil && !host.ArchivedAt.Valid && uploadIdentity(host) == g.host
}

func (s *Server) serveUpload(w http.ResponseWriter, r *http.Request, resource string) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != http.MethodPut {
		w.Header().Set("Allow", http.MethodPut)
		uploadError(w, http.StatusMethodNotAllowed, "上传仅支持 PUT")
		return
	}
	auth := strings.Fields(r.Header.Get("Authorization"))
	var g uploadGrant
	var ok bool
	if len(auth) == 2 && strings.EqualFold(auth[0], "Bearer") {
		g, ok = s.uploads.take(auth[1], time.Now())
	}
	if !ok {
		w.Header().Set("WWW-Authenticate", `Bearer realm="upload"`)
		uploadError(w, http.StatusUnauthorized, "上传票据无效、已使用或已过期，请重新调用 file_upload")
		return
	}

	started := time.Now()
	out, status, message := s.putUpload(w, r, g, resource)
	a := store.Audit{
		Ts: store.NowAudit(), Tool: "file_upload_put", DurationMS: time.Since(started).Milliseconds(),
		TokenID: sql.NullInt64{Int64: g.tokenID, Valid: true}, TokenName: sql.NullString{String: g.tokenName, Valid: true},
		Host: sql.NullString{String: g.input.Host, Valid: true}, OK: status == http.StatusOK,
		ParamsJSON: redactedJSON(map[string]any{"path": g.input.Path, "bytes": out.Bytes, "sha256": out.SHA256}),
	}
	switch status {
	case http.StatusOK:
		a.Outcome = store.AuditOutcomeOK
	case http.StatusForbidden:
		a.Outcome, a.DenyReason = store.AuditOutcomeDenied, message
	default:
		a.Outcome = store.AuditOutcomeFailed
	}
	s.recordCall(a, truncateSummary(g.input.Path))
	if !a.OK {
		uploadError(w, status, message)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(out)
}

func uploadError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"status": status, "title": http.StatusText(status), "detail": message})
}

func (s *Server) putUpload(w http.ResponseWriter, r *http.Request, g uploadGrant, resource string) (files.WriteResult, int, string) {
	var empty files.WriteResult
	if resource != g.resource {
		return empty, http.StatusForbidden, "上传地址与签发地址不符"
	}
	if r.ContentLength < 0 || (r.ContentLength == 0 && r.Header.Get("Content-Length") == "") {
		return empty, http.StatusLengthRequired, "请提供 Content-Length，例如用 curl -T 上传本地文件"
	}
	if r.ContentLength > uploadLimit {
		return empty, http.StatusRequestEntityTooLarge, "上传文件超过 8 GiB"
	}
	if !s.uploads.start(g.tokenID) {
		return empty, http.StatusTooManyRequests, "并发上传过多，请稍后重新申请票据"
	}
	defer s.uploads.finish(g.tokenID)
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Hour)
	defer cancel()
	const unauthorized = "原令牌、主机授权或主机配置已变更，无法继续上传"
	if !s.uploadAllowed(ctx, g) {
		return empty, http.StatusForbidden, unauthorized
	}
	client, err := s.Files.Clients.Get(ctx, g.input.Host)
	if err != nil {
		return empty, http.StatusBadGateway, "无法建立 SFTP 连接"
	}
	checkPath := func() string {
		target, reason := s.resolveWriteTarget(client, g.input.Path)
		if reason != "" {
			return reason
		}
		if target.Entry != g.entry {
			return "上传目标目录项已变更，请重新确认路径"
		}
		return ""
	}
	if reason := checkPath(); reason != "" {
		return empty, http.StatusForbidden, reason
	}
	var denied string
	beforeCommit := func() error {
		if !s.uploadAllowed(ctx, g) {
			denied = unauthorized
		} else {
			denied = checkPath()
		}
		if denied != "" {
			return errors.New(denied)
		}
		return nil
	}
	controller := http.NewResponseController(w)
	defer controller.SetReadDeadline(time.Time{})
	deadline, _ := ctx.Deadline()
	body := uploadBody{src: r.Body, controller: controller, deadline: deadline}
	out, err := files.Upload(ctx, client, g.entry, &body, r.ContentLength, g.input.SHA256, beforeCommit)
	switch {
	case err == nil:
		return out, http.StatusOK, ""
	case denied != "":
		return empty, http.StatusForbidden, denied
	case errors.Is(err, files.ErrUploadTarget):
		return empty, http.StatusConflict, err.Error()
	case errors.Is(err, files.ErrUploadChecksum):
		return empty, http.StatusUnprocessableEntity, err.Error()
	case errors.Is(err, files.ErrUploadSize), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, context.Canceled):
		return empty, http.StatusBadRequest, "上传中断或长度与声明不符"
	case errors.Is(err, context.DeadlineExceeded):
		return empty, http.StatusRequestTimeout, "上传超时"
	default:
		if e, ok := errors.AsType[net.Error](err); ok && e.Timeout() {
			return empty, http.StatusRequestTimeout, "上传超时"
		}
		return empty, http.StatusBadGateway, "远端文件写入失败，请检查路径、权限和可用空间"
	}
}

// 只给本次 PUT 设置滚动读取期限，不改变终端等长连接的超时设置。
type uploadBody struct {
	src        io.Reader
	controller *http.ResponseController
	deadline   time.Time
	refresh    time.Time
}

func (b *uploadBody) Read(p []byte) (int, error) {
	if now := time.Now(); !now.Before(b.refresh) {
		until := now.Add(time.Minute)
		if until.After(b.deadline) {
			until = b.deadline
		}
		_ = b.controller.SetReadDeadline(until)
		b.refresh = now.Add(10 * time.Second)
	}
	return b.src.Read(p)
}

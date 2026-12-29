package mcpserver

import (
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"onessh/internal/store"
)

func Handler(st *store.Store, s *Server, resolve ResourceResolver) http.Handler {
	protocol := Bearer(st, resolve, mcp.NewStreamableHTTPHandler(
		func(*http.Request) *mcp.Server { return s.MCP },
		&mcp.StreamableHTTPOptions{
			Stateless:                    true,
			PropagateRequestCancellation: true,
		},
	))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/mcp/uploads" {
			resource, _ := resolve(r)
			s.serveUpload(w, r, resource)
			return
		}
		protocol.ServeHTTP(w, r)
	})
}

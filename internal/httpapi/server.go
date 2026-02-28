package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"

	"github.com/anthias/prfolders/internal/grouping"
)

const maxGroupRequestBodyBytes int64 = 2 << 20 // 2 MiB

// Server wraps handlers and in-memory default rules.
type Server struct {
	rules []grouping.Rule
}

func NewServer(rules []grouping.Rule) *Server {
	rulesCopy := append([]grouping.Rule(nil), rules...)
	return &Server{rules: rulesCopy}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", s.health)
	mux.HandleFunc("/v1/rules", s.getRules)
	mux.HandleFunc("/v1/group", s.group)
	return withCORS(mux)
}

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	// Allow liveness checks from simple curl/browser hits.
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) getRules(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rules": s.rules})
}

func (s *Server) group(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	defer r.Body.Close()

	var req grouping.GroupRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxGroupRequestBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json: " + err.Error()})
		return
	}
	// Reject multiple JSON objects in a single request body.
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json: trailing content"})
		return
	}

	var resp grouping.GroupResponse
	if req.Auto {
		resp = autoGroupPRs(req.PRs, req.DefaultGroup, req.AutoGroupBy, req.AutoMinSize, req.AutoMaxGroups)
	} else {
		rules := req.Rules
		if len(rules) == 0 {
			rules = s.rules
		}
		resp = grouping.GroupPRs(req.PRs, rules, req.DefaultGroup, req.AllowMultiple)
	}
	writeJSON(w, http.StatusOK, resp)
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		w.Header().Add("Vary", "Origin")
		w.Header().Add("Vary", "Access-Control-Request-Method")
		w.Header().Add("Vary", "Access-Control-Request-Headers")
		if origin != "" {
			if isAllowedOrigin(origin) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			} else {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			}
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Max-Age", "600")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isAllowedOrigin(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}

	switch u.Scheme {
	case "chrome-extension", "moz-extension":
		return u.Host != ""
	case "http", "https":
		host := strings.ToLower(u.Hostname())
		switch host {
		case "localhost", "127.0.0.1", "::1", "github.com":
			return true
		default:
			return false
		}
	default:
		return false
	}
}

func writeJSON(w http.ResponseWriter, code int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("write response: %v", err)
	}
}

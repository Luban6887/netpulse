package main

import (
	"encoding/json"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/shirou/gopsutil/v3/process"
)

type client struct {
	conn *websocket.Conn
	send chan []byte
}

// Hub fans telemetry frames out to connected WebSocket viewers.
type Hub struct {
	mu           sync.Mutex
	clients      map[*client]struct{}
	last         []byte
	footer       string
	footerPath   string
	settings     Settings
	settingsPath string
	OnConnect    func()
	OnChange     func()
	OnSettings   func(Settings) // lets the tray reflect changes made from the browser page
	OnAutostart  func(bool)
	OnClearGeo   func()
}

func (h *Hub) SetFooter(s string) {
	h.mu.Lock()
	h.footer = s
	h.mu.Unlock()
	if h.footerPath != "" {
		_ = os.WriteFile(h.footerPath, []byte(s), 0o600)
	}
	if h.OnChange != nil {
		h.OnChange()
	}
}

func (h *Hub) Footer() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.footer
}

// KnownApps returns app names seen in the most recent telemetry frame so the
// settings page can offer a real list for category rules.
func (h *Hub) KnownApps() []string {
	h.mu.Lock()
	b := append([]byte(nil), h.last...)
	h.mu.Unlock()
	if len(b) == 0 {
		return []string{}
	}
	var f Frame
	if json.Unmarshal(b, &f) != nil {
		return []string{}
	}
	seen := make(map[string]struct{})
	add := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" {
			return
		}
		if _, ok := seen[name]; !ok {
			seen[name] = struct{}{}
		}
	}
	for _, a := range f.Apps {
		add(a.Name)
	}
	for _, a := range f.Arcs {
		add(a.App)
	}
	out := make([]string, 0, len(seen))
	for name := range seen {
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}

// RunningApps lists executable names currently running on this PC. It is only
// called when the settings page asks for it, so it costs nothing at idle.
func RunningApps() []string {
	procs, err := process.Processes()
	if err != nil {
		return []string{}
	}
	seen := make(map[string]struct{})
	out := make([]string, 0, len(procs))
	for _, p := range procs {
		name, err := p.Name()
		if err != nil {
			continue
		}
		name = strings.TrimSpace(name)
		base := strings.TrimSuffix(strings.ToLower(name), ".exe")
		if name == "" || strings.HasPrefix(base, "pid ") {
			continue
		}
		if _, err := strconv.Atoi(base); err == nil {
			continue // skip unnamed/pseudo entries such as "1316"
		}
		key := strings.ToLower(name)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, name)
		if len(out) >= 300 {
			break
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return strings.ToLower(out[i]) < strings.ToLower(out[j])
	})
	return out
}

func (h *Hub) Settings() Settings {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.settings
}

// SetSettings sanitizes, persists and pushes the new display options.
func (h *Hub) SetSettings(s Settings) Settings {
	s = sanitizeSettings(s)
	h.mu.Lock()
	h.settings = s
	path := h.settingsPath
	last := append([]byte(nil), h.last...)
	h.mu.Unlock()
	saveSettings(path, s)

	// Publish the change on the next frame immediately instead of making the
	// viewer wait for the next 2 s telemetry tick. This is what makes a mode
	// pick feel instant in Lively and in the browser preview.
	if len(last) > 0 {
		var f Frame
		if json.Unmarshal(last, &f) == nil {
			f.Settings = s
			if b, err := json.Marshal(f); err == nil {
				h.Broadcast(b)
			}
		}
	}
	if h.OnChange != nil {
		h.OnChange()
	}
	if h.OnSettings != nil {
		h.OnSettings(s)
	}
	return s
}

func NewHub() *Hub {
	return &Hub{clients: make(map[*client]struct{}), settings: defaultSettings()}
}

func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients)
}

func (h *Hub) Broadcast(msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.last = msg
	for c := range h.clients {
		select {
		case c.send <- msg:
		default: // viewer can't keep up: drop it, the page reconnects
			delete(h.clients, c)
			close(c.send)
		}
	}
}

func (h *Hub) add(c *client) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	if h.last != nil {
		c.send <- h.last // buffered and empty, never blocks
	}
	h.mu.Unlock()
	if h.OnConnect != nil {
		h.OnConnect()
	}
}

func (h *Hub) remove(c *client) {
	h.mu.Lock()
	if _, ok := h.clients[c]; ok {
		delete(h.clients, c)
		close(c.send)
	}
	h.mu.Unlock()
}

func isLoopbackHost(hostport string) bool {
	h := hostport
	if hh, _, err := net.SplitHostPort(hostport); err == nil {
		h = hh
	}
	h = strings.Trim(h, "[]")
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

// normalizeOpenURL accepts only web links. Bare domains become https, while
// local addresses become http so the launcher never opens a non-web scheme.
func normalizeOpenURL(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" || len(s) > 2048 {
		return "", false
	}
	if !strings.Contains(s, "://") {
		host := s
		if i := strings.IndexAny(s, "/?#' "); i >= 0 {
			host = s[:i]
		}
		lower := strings.ToLower(host)
		scheme := "https://"
		if strings.HasPrefix(lower, "localhost") ||
			strings.HasPrefix(lower, "127.0.0.1") ||
			strings.HasPrefix(lower, "[::1]") {
			scheme = "http://"
		}
		s = scheme + s
	}
	u, err := url.Parse(s)
	if err != nil {
		return "", false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	if u.Host == "" || u.User != nil {
		return "", false
	}
	return u.String(), true
}

// checkOrigin blocks other websites from reading the stream (cross-site WebSocket hijacking).
func checkOrigin(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" {
		return true
	}
	u, err := url.Parse(o)
	return err == nil && isLoopbackHost(u.Host)
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 4096,
	CheckOrigin:     checkOrigin,
}

func (h *Hub) serveWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(1024)
	c := &client{conn: conn, send: make(chan []byte, 4)}
	h.add(c)

	go func() { // writer
		defer conn.Close()
		for msg := range c.send {
			_ = conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
			if err := conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		}
	}()

	defer func() {
		h.remove(c)
		conn.Close()
	}()
	for { // reader: only here to notice the viewer going away
		if _, _, err := conn.ReadMessage(); err != nil {
			return
		}
	}
}

// guard rejects requests whose Host isn't loopback (DNS-rebinding protection).
func guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isLoopbackHost(r.Host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func listen(port int) (net.Listener, error) {
	for p := port; p < port+11; p++ {
		if ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(p))); err == nil {
			return ln, nil
		}
	}
	return net.Listen("tcp", "127.0.0.1:0")
}

// startServer serves the embedded UI and /ws on 127.0.0.1, falling back to the next free port.
func startServer(h *Hub, assets fs.FS, port int) (*http.Server, string, error) {
	ln, err := listen(port)
	if err != nil {
		return nil, "", err
	}
	baseURL := "http://127.0.0.1:" + strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	exeDir := "."
	if exe, err := os.Executable(); err == nil {
		exeDir = filepath.Dir(exe)
	}
	wallpaperPath := filepath.Join(projectDir(exeDir), "wallpaper", "index.html")

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", h.serveWS)
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*") // lets wallpaper wrappers find the port
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(`{"app":"netpulse"}`))
	})
	mux.HandleFunc("/api/footer", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodGet {
			_ = json.NewEncoder(w).Encode(map[string]string{"text": h.Footer()})
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Text string `json:"text"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		s := strings.TrimSpace(req.Text)
		if rr := []rune(s); len(rr) > 120 {
			s = string(rr[:120])
		}
		h.SetFooter(s)
		_ = json.NewEncoder(w).Encode(map[string]string{"text": s})
	})
	mux.HandleFunc("/api/settings", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodGet {
			_ = json.NewEncoder(w).Encode(h.Settings())
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		s := h.Settings() // partial updates keep the other fields
		body, err := io.ReadAll(io.LimitReader(r.Body, 4096))
		if err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		var raw map[string]json.RawMessage
		if err := json.Unmarshal(body, &raw); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		// json.Unmarshal reuses an existing map, so {} would otherwise keep
		// the old rules instead of clearing them.
		if _, ok := raw["app_categories"]; ok {
			s.AppCategory = map[string]string{}
		}
		if err := json.Unmarshal(body, &s); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(h.SetSettings(s))
	})
	mux.HandleFunc("/api/open-url", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			URL string `json:"url"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		target, ok := normalizeOpenURL(req.URL)
		if !ok {
			http.Error(w, "only http and https links are allowed", http.StatusBadRequest)
			return
		}
		openBrowser(target)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"ok": true, "url": target})
	})
	mux.HandleFunc("/api/options", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string][]string{
			"modes":  modeNames,
			"themes": themeNames,
			"traces": traceNames,
		})
	})
	mux.HandleFunc("/api/app-filter", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodGet {
			s := h.Settings()
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"categories":         categoryNames,
				"enabled_categories": s.EnabledCategories,
				"app_categories":     s.AppCategory,
				"hidden_apps":        s.HiddenApps,
				"apps":               h.KnownApps(),
			})
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			EnabledCategories *[]string          `json:"enabled_categories"`
			AppCategory       *map[string]string `json:"app_categories"`
			HiddenApps        *[]string          `json:"hidden_apps"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16384)).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		s := h.Settings()
		if req.EnabledCategories != nil {
			s.EnabledCategories = *req.EnabledCategories
		}
		if req.AppCategory != nil {
			s.AppCategory = *req.AppCategory
		}
		if req.HiddenApps != nil {
			s.HiddenApps = *req.HiddenApps
		}
		s = h.SetSettings(s)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"categories":         categoryNames,
			"enabled_categories": s.EnabledCategories,
			"app_categories":     s.AppCategory,
			"hidden_apps":        s.HiddenApps,
			"apps":               h.KnownApps(),
		})
	})
	mux.HandleFunc("/api/running-apps", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string][]string{"apps": RunningApps()})
	})
	mux.HandleFunc("/api/status", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"app":       "netpulse",
			"version":   version,
			"url":       baseURL,
			"wallpaper": wallpaperPath,
		})
	})
	mux.HandleFunc("/api/settings/reset", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(h.SetSettings(defaultSettings()))
	})
	mux.HandleFunc("/api/autostart", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodGet {
			_ = json.NewEncoder(w).Encode(map[string]bool{"enabled": autostartEnabled()})
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Enabled bool `json:"enabled"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if err := setAutostart(req.Enabled); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if h.OnAutostart != nil {
			h.OnAutostart(req.Enabled)
		}
		_ = json.NewEncoder(w).Encode(map[string]bool{"enabled": req.Enabled})
	})
	mux.HandleFunc("/api/geo-cache", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if h.OnClearGeo != nil {
			h.OnClearGeo()
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]bool{"ok": true})
	})
	files := http.FileServer(http.FS(assets))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		// Lively and other web wallpaper hosts cache aggressively. Never let a
		// stale app.js hide a new mode after an update.
		w.Header().Set("Cache-Control", "no-store")
		files.ServeHTTP(w, r)
	})
	srv := &http.Server{
		Handler:           guard(mux),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() { _ = srv.Serve(ln) }()
	return srv, baseURL, nil
}

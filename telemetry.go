package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/netip"
	"sort"
	"strings"
	"sync"
	"time"

	gnet "github.com/shirou/gopsutil/v3/net"
	"github.com/shirou/gopsutil/v3/process"
)

const (
	sampleInterval = 2 * time.Second
	idleScanEvery  = 5  // with no viewers, only scan sockets every 5th tick (10 s)
	maxApps        = 10 // enough for a full circle of app nodes in Apps mode
	maxArcs        = 40

	// Reverse DNS is only done while a viewer is connected. Results are cached
	// for a long time and misses for a short time, so a wallpaper that runs all
	// day does not keep querying the network.
	hostWorkers        = 2
	hostLookupsPerScan = 6
	hostLookupTimeout  = 800 * time.Millisecond
	hostHitTTL         = 30 * time.Minute
	hostMissTTL        = 5 * time.Minute
	hostPendingExpiry  = 3 * time.Second
)

// Frame is the telemetry message broadcast over /ws every 2 seconds.
type Frame struct {
	T         int64     `json:"t"`
	RX        float64   `json:"rx"` // bytes/sec
	TX        float64   `json:"tx"` // bytes/sec
	Origin    *Origin   `json:"origin"`
	Apps      []AppStat `json:"apps"`
	Arcs      []Arc     `json:"arcs"`
	Countries int       `json:"countries"`
	Sockets   int       `json:"sockets"`
	Footer    string    `json:"footer"`
	Settings  Settings  `json:"settings"`
}

type AppStat struct {
	Name    string  `json:"name"`
	Host    string  `json:"host,omitempty"` // reverse-DNS label, when available
	Sockets int     `json:"sockets"`
	CC      string  `json:"cc"`
	Share   float64 `json:"share"` // % of all external sockets
	In      int     `json:"in"`    // sockets owned by a local listener (incoming)
	Out     int     `json:"out"`   // sockets opened towards a remote service
	RX      float64 `json:"rx"`    // estimated download bytes/sec
	TX      float64 `json:"tx"`    // estimated upload bytes/sec
	Dir     string  `json:"dir"`   // "in", "out", "both" or "idle"
}

type Arc struct {
	CC   string  `json:"cc"`
	City string  `json:"city,omitempty"`
	App  string  `json:"app,omitempty"`
	Host string  `json:"host,omitempty"` // reverse-DNS label of the busiest IP
	Ping int     `json:"ping"`           // round-trip ms, 0 when unknown
	IP   string  `json:"-"`              // kept internally for latency probes only
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
	N    int     `json:"n"`
}

type scanResult struct {
	apps    []AppStat
	arcs    []Arc
	sockets int
}

type appAgg struct {
	sockets int
	in, out int
	byCC    map[string]int
	hosts   map[string]int // PTR labels seen for this app's remote IPs
}

type hostHit struct {
	name      string
	expires   time.Time
	pendingAt time.Time
}

type ccAgg struct {
	n, bestN int
	lat, lon float64
	city, ip string
	apps     map[string]int // process name -> sockets to this country
}

func topApp(m map[string]int) string {
	best, name := 0, ""
	for k, v := range m {
		if v > best || (v == best && k < name) {
			best, name = v, k
		}
	}
	return name
}

type geoHit struct {
	r  GeoResult
	ok bool
}

// Sampler turns raw counters and sockets into frames.
type Sampler struct {
	geo  *Geo
	hub  *Hub
	ping *Pinger
	poke chan struct{}

	mu      sync.Mutex
	onFrame func(Frame)

	// state below is only touched from the Run goroutine
	names          map[int32]string // PID -> executable name cache
	prevRX, prevTX uint64
	prevT          time.Time
	havePrev       bool
	rxRate, txRate float64
	lastScan       scanResult

	// Reverse DNS results are written by a small worker pool, so they need
	// their own lock. The request channel is never closed; ctx stops workers.
	hostMu  sync.Mutex
	hosts   map[string]hostHit
	hostReq chan string
}

func NewSampler(g *Geo, h *Hub) *Sampler {
	return &Sampler{
		geo:     g,
		hub:     h,
		ping:    NewPinger(),
		poke:    make(chan struct{}, 1),
		names:   make(map[int32]string),
		hosts:   make(map[string]hostHit),
		hostReq: make(chan string, 64),
	}
}

func (s *Sampler) SetOnFrame(fn func(Frame)) {
	s.mu.Lock()
	s.onFrame = fn
	s.mu.Unlock()
}

// Poke asks for an immediate full scan (called when a viewer connects).
func (s *Sampler) Poke() {
	select {
	case s.poke <- struct{}{}:
	default:
	}
}

// cleanPTR turns a PTR record into a short, readable service label. CDN hosts
// often belong to the site you are visiting, so map the common ones explicitly
// before falling back to the registrable domain.
func cleanPTR(raw string) string {
	h := strings.TrimSuffix(strings.TrimSpace(raw), ".")
	if h == "" {
		return ""
	}
	l := strings.ToLower(h)
	switch {
	case strings.Contains(l, "youtube"), strings.Contains(l, "googlevideo"):
		return "youtube.com"
	case strings.Contains(l, "fbcdn"), strings.Contains(l, "facebook"):
		return "facebook.com"
	case strings.Contains(l, "instagram"):
		return "instagram.com"
	case strings.Contains(l, "whatsapp"):
		return "whatsapp.com"
	case strings.Contains(l, "discord"):
		return "discord.com"
	case strings.Contains(l, "spotify"):
		return "spotify.com"
	case strings.Contains(l, "netflix"):
		return "netflix.com"
	case strings.Contains(l, "microsoft"):
		return "microsoft.com"
	case strings.Contains(l, "apple"):
		return "apple.com"
	case strings.Contains(l, "google"):
		return "google.com"
	case strings.Contains(l, "cloudflare"):
		return "cloudflare.net"
	}
	parts := strings.Split(h, ".")
	if len(parts) >= 2 {
		return strings.Join(parts[len(parts)-2:], ".")
	}
	return h
}

func (s *Sampler) hostLabel(ip string) string {
	s.hostMu.Lock()
	defer s.hostMu.Unlock()
	return s.hosts[ip].name
}

func (s *Sampler) queueHosts(ips map[string]struct{}) {
	if s.hub.Count() == 0 { // no viewer: skip all DNS work while idle
		return
	}
	now := time.Now()
	queued := 0
	s.hostMu.Lock()
	for ip := range ips {
		if ip == "" || !isPublicIP(ip) {
			continue
		}
		h := s.hosts[ip]
		if !h.expires.IsZero() && now.Before(h.expires) {
			continue
		}
		if !h.pendingAt.IsZero() && now.Sub(h.pendingAt) < hostPendingExpiry {
			continue
		}
		if queued >= hostLookupsPerScan {
			break
		}
		h.pendingAt = now
		s.hosts[ip] = h
		select {
		case s.hostReq <- ip:
			queued++
		default:
		}
	}
	s.hostMu.Unlock()
}

func (s *Sampler) hostWorker(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case ip := <-s.hostReq:
			lookupCtx, cancel := context.WithTimeout(ctx, hostLookupTimeout)
			names, err := net.DefaultResolver.LookupAddr(lookupCtx, ip)
			cancel()
			name := ""
			if err == nil {
				for _, raw := range names {
					if label := cleanPTR(raw); label != "" && (name == "" || len(label) < len(name)) {
						name = label
					}
				}
			}
			ttl := hostMissTTL
			s.hostMu.Lock()
			h := s.hosts[ip]
			if name == "" {
				name = h.name // keep a stale label rather than flashing "brave.exe"
			} else {
				ttl = hostHitTTL
			}
			s.hosts[ip] = hostHit{name: name, expires: time.Now().Add(ttl)}
			s.hostMu.Unlock()
		}
	}
}

func (s *Sampler) Run(ctx context.Context) {
	for i := 0; i < hostWorkers; i++ {
		go s.hostWorker(ctx)
	}
	t := time.NewTicker(sampleInterval)
	defer t.Stop()
	tick := 0
	s.step(true)
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			tick++
			if tick%150 == 0 { // every 5 minutes: forget countries no app uses anymore
				s.geo.Prune(15 * time.Minute)
			}
			s.step(s.hub.Count() > 0 || tick%idleScanEvery == 0)
		case <-s.poke:
			s.step(true)
		}
	}
}

func isLoopbackName(n string) bool {
	l := strings.ToLower(n)
	return l == "lo" || l == "lo0" || strings.Contains(l, "loopback")
}

func (s *Sampler) sampleSpeed(now time.Time) {
	// Per-NIC counters with loopback excluded: the aggregate from IOCounters(false)
	// includes "lo" on Linux, which would inflate the numbers with local traffic.
	stats, err := gnet.IOCounters(true)
	if err != nil || len(stats) == 0 {
		return
	}
	var rx, tx uint64
	for _, st := range stats {
		if isLoopbackName(st.Name) {
			continue
		}
		rx += st.BytesRecv
		tx += st.BytesSent
	}
	if s.havePrev {
		dt := now.Sub(s.prevT).Seconds()
		if dt < 1 { // e.g. a poke right after a tick; keep the previous rate
			return
		}
		s.rxRate, s.txRate = 0, 0
		if rx >= s.prevRX {
			s.rxRate = float64(rx-s.prevRX) / dt
		}
		if tx >= s.prevTX {
			s.txRate = float64(tx-s.prevTX) / dt
		}
	}
	s.prevRX, s.prevTX, s.prevT, s.havePrev = rx, tx, now, true
}

// flowDir labels an app by the direction its estimated traffic is moving.
func flowDir(rx, tx float64) string {
	const quiet = 512 // ignore sub-4kbit/s noise
	if rx < quiet && tx < quiet {
		return "idle"
	}
	if rx > tx*1.6 {
		return "in"
	}
	if tx > rx*1.6 {
		return "out"
	}
	return "both"
}

// attributeRates splits the NIC-wide rates over the apps that own external
// sockets. Per-process byte counters are not available without admin rights or
// a packet capture driver, so this is an estimate: a client socket is assumed
// to be mostly download (replies), a local listener mostly upload (responses).
// The machine's real NIC rates scale every app, so heavy uploads still show up.
func (s *Sampler) attributeRates() {
	apps := s.lastScan.apps
	if len(apps) == 0 {
		return
	}
	rxW := make([]float64, len(apps))
	txW := make([]float64, len(apps))
	var totalRX, totalTX float64
	for i, a := range apps {
		in, out := float64(a.In), float64(a.Out)
		rxW[i] = in*0.25 + out*0.75
		txW[i] = in*0.75 + out*0.25
		totalRX += rxW[i]
		totalTX += txW[i]
	}
	if totalRX <= 0 {
		totalRX = 1
	}
	if totalTX <= 0 {
		totalTX = 1
	}
	for i := range apps {
		apps[i].RX = s.rxRate * rxW[i] / totalRX
		apps[i].TX = s.txRate * txW[i] / totalTX
		apps[i].Dir = flowDir(apps[i].RX, apps[i].TX)
	}
}

func (s *Sampler) step(scan bool) {
	now := time.Now()
	s.sampleSpeed(now)
	if scan {
		s.lastScan = s.scan()
		s.ping.Refresh(s.lastScan.arcs) // one echo per tick, round-robin
	}
	s.attributeRates()
	apps := s.lastScan.apps
	if len(apps) > maxApps {
		apps = apps[:maxApps]
	}
	arcs := append([]Arc(nil), s.lastScan.arcs...)
	for i := range arcs {
		arcs[i].Ping = s.ping.Get(arcs[i].CC)
	}
	f := Frame{
		T:         now.Unix(),
		RX:        s.rxRate,
		TX:        s.txRate,
		Origin:    s.geo.Origin(),
		Apps:      apps,
		Arcs:      arcs,
		Countries: len(s.lastScan.arcs),
		Sockets:   s.lastScan.sockets,
		Footer:    s.hub.Footer(),
		Settings:  s.hub.Settings(),
	}
	if f.Apps == nil {
		f.Apps = []AppStat{}
	}
	if f.Arcs == nil {
		f.Arcs = []Arc{}
	}
	if b, err := json.Marshal(f); err == nil {
		s.hub.Broadcast(b)
	}
	s.mu.Lock()
	cb := s.onFrame
	s.mu.Unlock()
	if cb != nil {
		cb(f)
	}
}

// isPublicIP rejects loopback, private LAN (10/8, 172.16/12, 192.168/16, fc00::/7),
// link-local, multicast, unspecified and CGNAT (100.64/10) addresses.
var cgnat = netip.MustParsePrefix("100.64.0.0/10")

func isPublicIP(s string) bool {
	a, err := netip.ParseAddr(s)
	if err != nil {
		return false
	}
	a = a.Unmap().WithZone("")
	switch {
	case !a.IsValid(), a.IsLoopback(), a.IsPrivate(), a.IsLinkLocalUnicast(),
		a.IsLinkLocalMulticast(), a.IsMulticast(), a.IsUnspecified():
		return false
	}
	return !cgnat.Contains(a)
}

func (s *Sampler) procName(pid int32) string {
	if n, ok := s.names[pid]; ok {
		return n
	}
	n := ""
	if pid > 0 {
		if p, err := process.NewProcess(pid); err == nil {
			n, _ = p.Name()
		}
	}
	if n == "" {
		if pid > 0 {
			n = fmt.Sprintf("pid %d", pid)
		} else {
			n = "system"
		}
	}
	s.names[pid] = n
	return n
}

func (s *Sampler) scan() scanResult {
	conns, err := gnet.Connections("inet")
	if err != nil {
		log.Printf("scan: %v", err)
		return s.lastScan
	}
	apps := make(map[string]*appAgg)
	ccs := make(map[string]*ccAgg)
	ipCount := make(map[string]int)
	ipGeo := make(map[string]geoHit)
	lookupIPs := make(map[string]struct{})
	seen := make(map[int32]struct{})
	active := make(map[string]struct{})
	// A local listening port identifies sockets other machines opened towards
	// us. Everything else is a client socket we opened ourselves.
	listeners := make(map[int32]map[uint32]bool)
	for i := range conns {
		c := &conns[i]
		if c.Status != "LISTEN" && !(c.Raddr.IP == "" && c.Raddr.Port == 0) {
			continue
		}
		if listeners[c.Pid] == nil {
			listeners[c.Pid] = make(map[uint32]bool)
		}
		listeners[c.Pid][c.Laddr.Port] = true
	}
	total := 0

	for i := range conns {
		c := &conns[i]
		if c.Raddr.IP == "" || c.Raddr.Port == 0 {
			continue
		}
		if c.Type == 1 && c.Status != "ESTABLISHED" { // 1 = SOCK_STREAM (TCP); UDP has no state
			continue
		}
		if !isPublicIP(c.Raddr.IP) {
			continue
		}
		ip := c.Raddr.IP
		lookupIPs[ip] = struct{}{}
		hit, cached := ipGeo[ip]
		if !cached {
			r, ok := s.geo.Lookup(ip)
			hit = geoHit{r: r, ok: ok}
			ipGeo[ip] = hit
		}
		seen[c.Pid] = struct{}{}
		name := s.procName(c.Pid)
		ag := apps[name]
		if ag == nil {
			ag = &appAgg{byCC: make(map[string]int)}
			apps[name] = ag
		}
		if label := s.hostLabel(ip); label != "" {
			if ag.hosts == nil {
				ag.hosts = make(map[string]int)
			}
			ag.hosts[label]++
		}
		ag.sockets++
		if listeners[c.Pid][c.Laddr.Port] {
			ag.in++
		} else {
			ag.out++
		}
		total++
		if hit.ok {
			active[ip] = struct{}{}
			ag.byCC[hit.r.CC]++
			ca := ccs[hit.r.CC]
			if ca == nil {
				ca = &ccAgg{}
				ccs[hit.r.CC] = ca
			}
			ca.n++
			ipCount[ip]++
			if ipCount[ip] > ca.bestN { // pin the indicator to the busiest IP of that country
				ca.bestN = ipCount[ip]
				ca.lat, ca.lon, ca.city, ca.ip = hit.r.Lat, hit.r.Lon, hit.r.City, ip
			}
			if ca.apps == nil {
				ca.apps = make(map[string]int)
			}
			ca.apps[name]++
		}
	}

	for pid := range s.names { // drop PIDs that are gone (also guards against PID reuse)
		if _, ok := seen[pid]; !ok {
			delete(s.names, pid)
		}
	}
	for ip := range active { // keep only locations still used by a live socket
		s.geo.Touch(ip)
	}
	s.queueHosts(lookupIPs)

	res := scanResult{sockets: total}
	for name, ag := range apps {
		cc, best := "--", 0
		for k, v := range ag.byCC {
			if v > best || (v == best && k < cc) {
				cc, best = k, v
			}
		}
		share := 0.0
		if total > 0 {
			share = float64(ag.sockets*1000/total) / 10
		}
		res.apps = append(res.apps, AppStat{
			Name: name, Host: topApp(ag.hosts), Sockets: ag.sockets,
			CC: cc, Share: share, In: ag.in, Out: ag.out,
		})
	}
	sort.Slice(res.apps, func(i, j int) bool {
		if res.apps[i].Sockets != res.apps[j].Sockets {
			return res.apps[i].Sockets > res.apps[j].Sockets
		}
		return res.apps[i].Name < res.apps[j].Name
	})
	// Rate attribution runs over every app; step() trims the list for the UI.
	for cc, ca := range ccs {
		res.arcs = append(res.arcs, Arc{
			CC: cc, City: ca.city, App: topApp(ca.apps), Host: s.hostLabel(ca.ip), IP: ca.ip,
			Lat: ca.lat, Lon: ca.lon, N: ca.n,
		})
	}
	sort.Slice(res.arcs, func(i, j int) bool {
		if res.arcs[i].N != res.arcs[j].N {
			return res.arcs[i].N > res.arcs[j].N
		}
		return res.arcs[i].CC < res.arcs[j].CC
	})
	if len(res.arcs) > maxArcs {
		res.arcs = res.arcs[:maxArcs]
	}
	return res
}

// formatRate renders bytes/sec as KB/s or MB/s (GB/s for very fast links).
func formatRate(bps float64) string {
	switch {
	case bps >= 1<<30:
		return fmt.Sprintf("%.2f GB/s", bps/(1<<30))
	case bps >= 1<<20:
		return fmt.Sprintf("%.1f MB/s", bps/(1<<20))
	default:
		return fmt.Sprintf("%.0f KB/s", bps/1024)
	}
}

package main

import (
	"bytes"
	"container/list"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/oschwald/geoip2-golang"
)

const (
	maxCacheEntries = 10000
	batchSize       = 100                     // ip-api.com /batch limit
	batchInterval   = 4500 * time.Millisecond // free tier: 15 batch requests / minute
	failTTL         = 10 * time.Minute
	mmdbName        = "GeoLite2-City.mmdb"
)

// GeoResult is a resolved IP location.
type GeoResult struct {
	CC   string  `json:"cc"`
	City string  `json:"city,omitempty"`
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
}

// Origin is the host machine's own public location.
type Origin struct {
	CC   string  `json:"cc"`
	City string  `json:"city,omitempty"`
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
}

type lruEntry struct {
	ip string
	GeoResult
}

type diskEntry struct {
	IP   string  `json:"ip"`
	CC   string  `json:"cc"`
	City string  `json:"city,omitempty"`
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
}

type diskCache struct {
	V       int         `json:"v"`
	Origin  *Origin     `json:"origin,omitempty"`
	Entries []diskEntry `json:"entries"` // oldest -> newest
}

// Geo resolves IPs offline-first (optional MaxMind mmdb) with an ip-api.com
// batch fallback, backed by an LRU cache persisted atomically to disk.
type Geo struct {
	mu        sync.Mutex
	ll        *list.List // front = most recently used
	items     map[string]*list.Element
	failed    map[string]time.Time // negative cache: ip -> retry-after
	cityRetry map[string]time.Time // old cache entries without a city, refreshed lazily
	pending   map[string]struct{}
	lastSeen  map[string]time.Time // ip -> last time a live socket used it
	dirty     bool
	origin    *Origin
	mmdb      *geoip2.Reader
	cachePath string
	client    *http.Client
	wake      chan struct{}
	nextBatch time.Time
}

func NewGeo(cfgDir, exeDir string) *Geo {
	_ = os.MkdirAll(cfgDir, 0o755)
	g := &Geo{
		ll:        list.New(),
		items:     make(map[string]*list.Element),
		failed:    make(map[string]time.Time),
		cityRetry: make(map[string]time.Time),
		pending:   make(map[string]struct{}),
		lastSeen:  make(map[string]time.Time),
		cachePath: filepath.Join(cfgDir, "geo_cache.json"),
		client:    &http.Client{Timeout: 8 * time.Second},
		wake:      make(chan struct{}, 1),
	}
	for _, dir := range []string{exeDir, "."} {
		p := filepath.Join(dir, mmdbName)
		if _, err := os.Stat(p); err != nil {
			continue
		}
		if r, err := geoip2.Open(p); err == nil {
			g.mmdb = r
			log.Printf("geo: using local database %s", p)
			break
		} else {
			log.Printf("geo: cannot open %s: %v", p, err)
		}
	}
	g.load()
	return g
}

func (g *Geo) load() {
	data, err := os.ReadFile(g.cachePath)
	if err != nil {
		return
	}
	var dc diskCache
	if err := json.Unmarshal(data, &dc); err != nil || dc.V != 1 {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	for _, e := range dc.Entries { // oldest first so the newest ends up at the front
		if len(e.CC) != 2 || e.IP == "" {
			continue
		}
		g.addLocked(e.IP, GeoResult{CC: e.CC, City: e.City, Lat: e.Lat, Lon: e.Lon})
	}
	if dc.Origin != nil && len(dc.Origin.CC) == 2 {
		o := *dc.Origin
		g.origin = &o // last known origin, refreshed once online
	}
	g.dirty = false
}

// Start launches the background workers.
func (g *Geo) Start(ctx context.Context) {
	go g.worker(ctx)
	go g.originLoop(ctx)
	go g.flushLoop(ctx)
}

func (g *Geo) Close() {
	if g.mmdb != nil {
		_ = g.mmdb.Close()
	}
	if err := g.Save(); err != nil {
		log.Printf("geo: save failed: %v", err)
	}
}

func (g *Geo) mmdbLookup(ip string) (GeoResult, bool) {
	if g.mmdb == nil {
		return GeoResult{}, false
	}
	p := net.ParseIP(ip)
	if p == nil {
		return GeoResult{}, false
	}
	rec, err := g.mmdb.City(p)
	if err != nil || rec == nil {
		return GeoResult{}, false
	}
	lat, lon := rec.Location.Latitude, rec.Location.Longitude
	cc := rec.Country.IsoCode
	if cc == "" || (lat == 0 && lon == 0) {
		return GeoResult{}, false
	}
	return GeoResult{CC: cc, City: rec.City.Names["en"], Lat: lat, Lon: lon}, true
}

// Lookup never blocks on the network: a miss queues the IP for the batch worker.
func (g *Geo) Lookup(ip string) (GeoResult, bool) {
	g.mu.Lock()
	if el, ok := g.items[ip]; ok {
		g.ll.MoveToFront(el)
		r := el.Value.(*lruEntry).GeoResult
		// old cache entries have no city: refresh them once through the existing batch
		if r.City == "" && time.Now().After(g.cityRetry[ip]) {
			g.cityRetry[ip] = time.Now().Add(6 * time.Hour)
			if len(g.pending) < 1000 {
				g.pending[ip] = struct{}{}
				select {
				case g.wake <- struct{}{}:
				default:
				}
			}
		}
		g.mu.Unlock()
		return r, true
	}
	g.mu.Unlock()

	if r, ok := g.mmdbLookup(ip); ok { // microseconds; deliberately not cached
		return r, true
	}

	g.mu.Lock()
	defer g.mu.Unlock()
	if until, bad := g.failed[ip]; bad && time.Now().Before(until) {
		return GeoResult{}, false
	}
	if len(g.pending) < 1000 {
		g.pending[ip] = struct{}{}
		select {
		case g.wake <- struct{}{}:
		default:
		}
	}
	return GeoResult{}, false
}

func (g *Geo) addLocked(ip string, r GeoResult) {
	g.lastSeen[ip] = time.Now()
	if el, ok := g.items[ip]; ok {
		el.Value.(*lruEntry).GeoResult = r
		g.ll.MoveToFront(el)
	} else {
		g.items[ip] = g.ll.PushFront(&lruEntry{ip: ip, GeoResult: r})
		for g.ll.Len() > maxCacheEntries {
			back := g.ll.Back()
			delete(g.items, back.Value.(*lruEntry).ip)
			g.ll.Remove(back)
		}
	}
	g.dirty = true
}

// Touch marks an IP as still in use by a live connection.
func (g *Geo) Touch(ip string) {
	g.mu.Lock()
	g.lastSeen[ip] = time.Now()
	g.mu.Unlock()
}

// Prune drops cached locations for IPs no app has talked to for maxAge.
func (g *Geo) Prune(maxAge time.Duration) {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := time.Now()
	removed := 0
	for ip, seen := range g.lastSeen {
		if now.Sub(seen) < maxAge {
			continue
		}
		delete(g.lastSeen, ip)
		if el, ok := g.items[ip]; ok {
			g.ll.Remove(el)
			delete(g.items, ip)
			g.dirty = true
			removed++
		}
		delete(g.failed, ip)
		delete(g.cityRetry, ip)
		delete(g.pending, ip)
	}
	if removed > 0 {
		log.Printf("geo: pruned %d unused locations", removed)
	}
}

type batchReq struct {
	Query string `json:"query"`
}

type apiResp struct {
	Status string  `json:"status"`
	Query  string  `json:"query"`
	CC     string  `json:"countryCode"`
	City   string  `json:"city"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
}

func (g *Geo) worker(ctx context.Context) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-g.wake:
		case <-t.C:
		}
		g.flushBatch(ctx)
	}
}

func (g *Geo) flushBatch(ctx context.Context) {
	g.mu.Lock()
	if len(g.pending) == 0 || time.Now().Before(g.nextBatch) {
		g.mu.Unlock()
		return
	}
	ips := make([]string, 0, batchSize)
	for ip := range g.pending {
		ips = append(ips, ip)
		delete(g.pending, ip)
		if len(ips) >= batchSize {
			break
		}
	}
	g.nextBatch = time.Now().Add(batchInterval)
	g.mu.Unlock()

	out, wait, err := g.queryBatch(ctx, ips)

	g.mu.Lock()
	defer g.mu.Unlock()
	now := time.Now()
	if wait > 0 {
		g.nextBatch = now.Add(wait)
	}
	if err != nil {
		log.Printf("geo: batch lookup failed: %v", err)
		for _, ip := range ips {
			g.failed[ip] = now.Add(time.Minute)
		}
		if wait == 0 {
			g.nextBatch = now.Add(15 * time.Second)
		}
		return
	}
	got := make(map[string]bool, len(ips))
	for i, r := range out {
		ip := r.Query
		if len(out) == len(ips) {
			ip = ips[i] // ip-api answers in request order; avoids IPv6 spelling mismatches
		}
		if r.Status == "success" && len(r.CC) == 2 {
			g.addLocked(ip, GeoResult{CC: r.CC, City: r.City, Lat: r.Lat, Lon: r.Lon})
			got[ip] = true
		}
	}
	for _, ip := range ips {
		if !got[ip] {
			g.failed[ip] = now.Add(failTTL)
		}
	}
	if len(g.failed) > 5000 {
		g.failed = make(map[string]time.Time)
	}
}

func rateWait(h http.Header) time.Duration {
	if h.Get("X-Rl") == "0" {
		ttl := 60
		fmt.Sscanf(h.Get("X-Ttl"), "%d", &ttl)
		return time.Duration(ttl+1) * time.Second
	}
	return 0
}

func (g *Geo) queryBatch(ctx context.Context, ips []string) ([]apiResp, time.Duration, error) {
	reqs := make([]batchReq, len(ips))
	for i, ip := range ips {
		reqs[i] = batchReq{Query: ip}
	}
	body, err := json.Marshal(reqs)
	if err != nil {
		return nil, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"http://ip-api.com/batch?fields=status,query,countryCode,city,lat,lon", bytes.NewReader(body))
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := g.client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	wait := rateWait(resp.Header)
	if resp.StatusCode == http.StatusTooManyRequests {
		if wait == 0 {
			wait = 61 * time.Second
		}
		return nil, wait, fmt.Errorf("rate limited")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, wait, fmt.Errorf("ip-api status %d", resp.StatusCode)
	}
	var out []apiResp
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&out); err != nil {
		return nil, wait, err
	}
	return out, wait, nil
}

// ---- origin (host machine's own public location) ----

func (g *Geo) Origin() *Origin {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.origin == nil {
		return nil
	}
	o := *g.origin
	return &o
}

func (g *Geo) detectOrigin(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		"http://ip-api.com/json/?fields=status,query,countryCode,city,lat,lon", nil)
	if err != nil {
		return err
	}
	resp, err := g.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("ip-api status %d", resp.StatusCode)
	}
	var r apiResp
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&r); err != nil {
		return err
	}
	if r.Status != "success" || len(r.CC) != 2 {
		return fmt.Errorf("origin lookup returned %q", r.Status)
	}
	res := GeoResult{CC: r.CC, City: r.City, Lat: r.Lat, Lon: r.Lon}
	if m, ok := g.mmdbLookup(r.Query); ok {
		res = m
	}
	g.mu.Lock()
	g.origin = &Origin{CC: res.CC, City: res.City, Lat: res.Lat, Lon: res.Lon}
	g.dirty = true
	g.mu.Unlock()
	return nil
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// netFingerprint changes when interfaces/addresses change (VPN on/off, Wi-Fi switch...).
func netFingerprint() string {
	ifs, err := net.Interfaces()
	if err != nil {
		return ""
	}
	var parts []string
	for _, ifc := range ifs {
		if ifc.Flags&net.FlagUp == 0 || ifc.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := ifc.Addrs()
		as := make([]string, 0, len(addrs))
		for _, a := range addrs {
			as = append(as, a.String())
		}
		sort.Strings(as)
		parts = append(parts, ifc.Name+"="+strings.Join(as, ","))
	}
	sort.Strings(parts)
	return strings.Join(parts, ";")
}

func (g *Geo) originLoop(ctx context.Context) {
	var fp string
	var lastOK time.Time
	backoff := 5 * time.Second
	need := true
	check := time.NewTicker(10 * time.Second)
	defer check.Stop()
	for {
		if need {
			if err := g.detectOrigin(ctx); err != nil {
				log.Printf("geo: origin detection failed: %v", err)
				if !sleepCtx(ctx, backoff) {
					return
				}
				if backoff < time.Minute {
					backoff *= 2
				}
				continue
			}
			backoff = 5 * time.Second
			fp = netFingerprint()
			lastOK = time.Now()
			need = false
		}
		select {
		case <-ctx.Done():
			return
		case <-check.C:
			if netFingerprint() != fp {
				if !sleepCtx(ctx, 3*time.Second) { // let the new route settle
					return
				}
				need = true
			} else if time.Since(lastOK) > 30*time.Minute {
				need = true
			}
		}
	}
}

// ---- persistence ----

func (g *Geo) flushLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if err := g.Save(); err != nil {
				log.Printf("geo: save failed: %v", err)
			}
		}
	}
}

// Save writes the cache atomically (temp file + rename).
func (g *Geo) Save() error {
	g.mu.Lock()
	if !g.dirty {
		g.mu.Unlock()
		return nil
	}
	dc := diskCache{V: 1, Entries: make([]diskEntry, 0, g.ll.Len())}
	if g.origin != nil {
		o := *g.origin
		dc.Origin = &o
	}
	for el := g.ll.Back(); el != nil; el = el.Prev() {
		e := el.Value.(*lruEntry)
		dc.Entries = append(dc.Entries, diskEntry{IP: e.ip, CC: e.CC, City: e.City, Lat: e.Lat, Lon: e.Lon})
	}
	g.dirty = false
	g.mu.Unlock()

	data, err := json.Marshal(dc)
	if err == nil {
		tmp := g.cachePath + ".tmp"
		if err = os.WriteFile(tmp, data, 0o600); err == nil {
			err = os.Rename(tmp, g.cachePath)
		}
	}
	if err != nil {
		g.mu.Lock()
		g.dirty = true
		g.mu.Unlock()
	}
	return err
}

// Clear drops every cached IP (the origin is kept) and rewrites the cache file.
func (g *Geo) Clear() {
	g.mu.Lock()
	g.ll.Init()
	g.items = make(map[string]*list.Element)
	g.failed = make(map[string]time.Time)
	g.cityRetry = make(map[string]time.Time)
	g.pending = make(map[string]struct{})
	g.lastSeen = make(map[string]time.Time)
	g.dirty = true
	g.mu.Unlock()
	if err := g.Save(); err != nil {
		log.Printf("geo: save failed: %v", err)
	}
}

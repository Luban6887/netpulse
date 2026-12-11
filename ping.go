package main

import (
	"sync"
	"time"
)

// Pinger keeps a small, slowly-refreshed latency cache. At most one ICMP echo
// is sent per sampler tick, so a full 10-country sweep takes ~20 seconds.
type Pinger struct {
	mu     sync.Mutex
	cache  map[string]pingCache
	cursor int
}

type pingCache struct {
	ms int
	at time.Time
}

func NewPinger() *Pinger {
	return &Pinger{cache: make(map[string]pingCache)}
}

func (p *Pinger) Get(cc string) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	e, ok := p.cache[cc]
	if !ok || time.Since(e.at) > 30*time.Second {
		return 0
	}
	return e.ms
}

// Refresh measures one stale destination per call, rotating through the list.
func (p *Pinger) Refresh(arcs []Arc) {
	if len(arcs) == 0 {
		return
	}
	p.mu.Lock()
	var target *Arc
	for i := 0; i < len(arcs); i++ {
		idx := (p.cursor + i) % len(arcs)
		a := &arcs[idx]
		if a.IP == "" {
			continue
		}
		if e, ok := p.cache[a.CC]; ok && time.Since(e.at) < 20*time.Second {
			continue
		}
		target = a
		p.cursor = (idx + 1) % len(arcs)
		break
	}
	p.mu.Unlock()
	if target == nil {
		return
	}
	ms := measurePing(target.IP) // may block up to 800 ms; never called on the UI thread
	p.mu.Lock()
	p.cache[target.CC] = pingCache{ms: ms, at: time.Now()}
	p.mu.Unlock()
}

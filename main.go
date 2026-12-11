// NetPulse Map - live network connections on a dark-green world map. Serves
// the UI locally to any browser or external wallpaper engine (Lively, etc.).
package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed web
var webFS embed.FS

var version = "dev"

type App struct {
	ctx     context.Context
	cancel  context.CancelFunc
	geo     *Geo
	hub     *Hub
	sampler *Sampler
	srv     *http.Server
	url     string
	once    sync.Once
}

func (a *App) shutdown() {
	a.once.Do(func() {
		a.cancel()
		sc, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = a.srv.Shutdown(sc)
		a.geo.Close()
	})
}

// projectDir finds the source/install root when the executable lives in bin\.
func projectDir(exeDir string) string {
	if exeDir == "" {
		return "."
	}
	for _, dir := range []string{exeDir, filepath.Dir(exeDir)} {
		if _, err := os.Stat(filepath.Join(dir, "run-netpulse.ps1")); err == nil {
			return dir
		}
	}
	return exeDir
}

func configDir() string {
	if runtime.GOOS == "windows" {
		if ad := os.Getenv("APPDATA"); ad != "" {
			return filepath.Join(ad, "NetPulseMap")
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(os.TempDir(), "netpulse")
	}
	return filepath.Join(home, ".config", "netpulse")
}

func main() {
	port := flag.Int("port", 8765, "preferred port on 127.0.0.1 (next free port is used if busy)")
	headless := flag.Bool("headless", false, "no tray icon; run until Ctrl+C")
	debugLog := flag.Bool("debug", false, "log to stderr")
	showVersion := flag.Bool("version", false, "print version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println("netpulse", version)
		return
	}
	if !acquireSingleInstance() {
		fmt.Fprintln(os.Stderr, "NetPulse Map is already running in this session")
		return
	}
	defer releaseSingleInstance()
	if !*debugLog {
		log.SetOutput(io.Discard)
	}
	debug.SetGCPercent(40) // keep the heap small; the live set is only a few MB

	exeDir := "."
	if exe, err := os.Executable(); err == nil {
		exeDir = filepath.Dir(exe)
	}

	cfgDir := configDir()
	ctx, cancel := context.WithCancel(context.Background())
	geo := NewGeo(cfgDir, exeDir)
	hub := NewHub()
	hub.settingsPath = filepath.Join(cfgDir, "settings.json")
	hub.SetSettings(loadSettings(hub.settingsPath))
	hub.footerPath = filepath.Join(cfgDir, "footer.txt")
	if b, err := os.ReadFile(hub.footerPath); err == nil {
		hub.SetFooter(strings.TrimSpace(string(b)))
	} else {
		hub.SetFooter("LUBAN MAHFUZ")
	}
	sampler := NewSampler(geo, hub)
	hub.OnConnect = sampler.Poke
	hub.OnChange = sampler.Poke
	hub.OnClearGeo = geo.Clear

	assets, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}
	srv, url, err := startServer(hub, assets, *port)
	if err != nil {
		log.Fatal(err)
	}
	app := &App{ctx: ctx, cancel: cancel, geo: geo, hub: hub, sampler: sampler, srv: srv, url: url}

	// Publish the current URL so Lively/Wallpaper Engine wrappers (and the
	// user) can find the server even if 8765 was busy and it picked another port.
	if err := os.MkdirAll(cfgDir, 0o700); err == nil {
		_ = os.WriteFile(filepath.Join(cfgDir, "url.txt"), []byte(url), 0o600)
	}
	log.Printf("NetPulse Map serving at %s", url)

	geo.Start(ctx)
	if *headless {
		go sampler.Run(ctx)
		fmt.Println("NetPulse Map running at", url)
		sig := make(chan os.Signal, 1)
		signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
		<-sig
		app.shutdown()
		return
	}
	trayStart(app) // registers the tray status hook, then starts the sampler
	runTray(app)
	app.shutdown()
}

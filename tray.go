package main

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"unicode"

	"fyne.io/systray"
)

// trayStart starts the sampler; the tray menu hooks into it via SetOnFrame once it is ready.
func trayStart(a *App) {
	go a.sampler.Run(a.ctx)
}

func statusLine(f Frame) string {
	word, n := "Countries", f.Countries
	if f.Settings.Mode == "apps" {
		word, n = "Apps", len(f.Apps)
		if n == 1 {
			word = "App"
		}
	} else if n == 1 {
		word = "Country"
	}
	return fmt.Sprintf("↓ %s ↑ %s | %d %s", formatRate(f.RX), formatRate(f.TX), n, word)
}

var traceLabels = map[string]string{
	"packets":       "Packets",
	"highlight":     "Highlight Only",
	"bubbles":       "Bubbles",
	"nodes":         "Nodes (Graph)",
	"beams":         "Beams",
	"ripples":       "Ripples",
	"comets":        "Comets",
	"radar":         "Radar",
	"constellation": "Constellation",
	"off":           "Off",
}

var modeLabels = map[string]string{
	"map":     "World Map",
	"nodes":   "Connection Node",
	"apps":    "Apps (Internet)",
	"traffic": "Traffic Graph",
}

func titleName(s string) string {
	if s == "" {
		return s
	}
	r := []rune(s)
	r[0] = unicode.ToUpper(r[0])
	return string(r)
}

type choiceItem struct {
	item  *systray.MenuItem
	value string
}

type choiceClick struct {
	kind  string // "mode", "theme" or "trace"
	value string
}

func runTray(a *App) {
	systray.Run(func() { trayReady(a) }, func() {})
}

func trayReady(a *App) {
	systray.SetIcon(trayIcon())
	systray.SetTitle("NetPulse Map")
	systray.SetTooltip("NetPulse Map")

	status := systray.AddMenuItem("↓ 0 KB/s ↑ 0 KB/s | 0 Countries", "Live network status")
	status.Disable()
	systray.AddSeparator()
	mSettings := systray.AddMenuItem("Full Feature Settings...", "Open the complete settings page in your browser")
	mOpen := systray.AddMenuItem("Open Preview in Browser", "Open the map in your browser")
	mText := systray.AddMenuItem("Set Bottom Text...", "Change or clear the text at the bottom center")
	systray.AddSeparator()

	// --- Overlay submenu
	mOverlay := systray.AddMenuItem("Overlay", "Show or hide the wallpaper overlays")
	mShowSpeed := mOverlay.AddSubMenuItemCheckbox("Show Speed Meter", "Show download/upload speeds", true)
	mShowList := mOverlay.AddSubMenuItemCheckbox("Show Country List", "Show the live country list", true)
	mShowGrid := mOverlay.AddSubMenuItemCheckbox("Show Map Grid", "Show the latitude/longitude grid in Map mode", true)
	mShowBookmarks := mOverlay.AddSubMenuItemCheckbox("Show Bookmarks", "Show the bottom-center bookmark shortcuts", true)
	mShowGraph := mOverlay.AddSubMenuItemCheckbox("Show Speed Graph", "Show the rolling download/upload graph at bottom-left", true)

	// --- Mode submenu (exclusive selection) — the scene itself
	mMode := systray.AddMenuItem("Mode", "Choose the visualisation scene")
	modeItems := make([]choiceItem, 0, len(modeNames))
	for _, name := range modeNames {
		label := modeLabels[name]
		modeItems = append(modeItems, choiceItem{
			item:  mMode.AddSubMenuItemCheckbox(label, "Use the "+label+" mode", false),
			value: name,
		})
	}

	// --- Theme submenu (exclusive selection)
	mTheme := systray.AddMenuItem("Theme", "Colour theme of the map and overlays")
	themeItems := make([]choiceItem, 0, len(themeNames))
	for _, name := range themeNames {
		label := titleName(name)
		themeItems = append(themeItems, choiceItem{
			item:  mTheme.AddSubMenuItemCheckbox(label, "Use the "+label+" theme", false),
			value: name,
		})
	}

	// --- Trace Mode submenu (exclusive selection)
	mTrace := systray.AddMenuItem("Trace Mode", "How connections are drawn on the map")
	traceItems := make([]choiceItem, 0, len(traceNames))
	for _, name := range traceNames {
		label := traceLabels[name]
		traceItems = append(traceItems, choiceItem{
			item:  mTrace.AddSubMenuItemCheckbox(label, "Trace mode: "+label, false),
			value: name,
		})
	}

	systray.AddSeparator()
	mAuto := systray.AddMenuItemCheckbox("Toggle Auto-Start on Boot", "Start NetPulse Map at login", autostartEnabled())
	mClear := systray.AddMenuItem("Clear IP Geo-Cache", "Forget all cached IP locations")
	mReset := systray.AddMenuItem("Reset Display Settings", "Restore default overlay, theme and trace settings")
	systray.AddSeparator()
	mQuit := systray.AddMenuItem("Exit", "Quit NetPulse Map")

	// Reflect Hub settings back into every checkbox.
	refresh := func(s Settings) {
		if s.ShowSpeed {
			mShowSpeed.Check()
		} else {
			mShowSpeed.Uncheck()
		}
		if s.ShowList {
			mShowList.Check()
		} else {
			mShowList.Uncheck()
		}
		if s.ShowGrid {
			mShowGrid.Check()
		} else {
			mShowGrid.Uncheck()
		}
		if s.ShowBookmarks {
			mShowBookmarks.Check()
		} else {
			mShowBookmarks.Uncheck()
		}
		if s.ShowGraph {
			mShowGraph.Check()
		} else {
			mShowGraph.Uncheck()
		}
		for _, it := range modeItems {
			if it.value == s.Mode {
				it.item.Check()
			} else {
				it.item.Uncheck()
			}
		}
		for _, it := range themeItems {
			if it.value == s.Theme {
				it.item.Check()
			} else {
				it.item.Uncheck()
			}
		}
		for _, it := range traceItems {
			if it.value == s.Trace {
				it.item.Check()
			} else {
				it.item.Uncheck()
			}
		}
	}
	refresh(a.hub.Settings())

	// Changes made from the browser settings page are queued back to this
	// goroutine so the tray checkboxes always match what is saved.
	settingsCh := make(chan Settings, 4)
	autoCh := make(chan bool, 4)
	a.hub.OnSettings = func(s Settings) {
		select {
		case settingsCh <- s:
		default:
		}
	}
	a.hub.OnAutostart = func(on bool) {
		select {
		case autoCh <- on:
		default:
		}
	}

	last := ""
	a.sampler.SetOnFrame(func(f Frame) {
		line := statusLine(f)
		if line == last {
			return
		}
		last = line
		status.SetTitle(line)
		systray.SetTooltip(line)
	})

	// One parked reader per radio item keeps click handling simple and uses no CPU.
	choiceCh := make(chan choiceClick, 4)
	watch := func(items []choiceItem, kind string) {
		for _, it := range items {
			it := it
			go func() {
				for {
					select {
					case <-it.item.ClickedCh:
						choiceCh <- choiceClick{kind: kind, value: it.value}
					case <-a.ctx.Done():
						return
					}
				}
			}()
		}
	}
	watch(modeItems, "mode")
	watch(themeItems, "theme")
	watch(traceItems, "trace")

	go func() {
		for {
			select {
			case <-mSettings.ClickedCh:
				openBrowser(a.url + "/settings.html")
			case s := <-settingsCh:
				refresh(s)
			case on := <-autoCh:
				if on {
					mAuto.Check()
				} else {
					mAuto.Uncheck()
				}
			case <-mOpen.ClickedCh:
				openBrowser(a.url + "/")
			case <-mText.ClickedCh:
				openBrowser(a.url + "/footer.html")
			case <-mShowSpeed.ClickedCh:
				s := a.hub.Settings()
				s.ShowSpeed = !s.ShowSpeed
				refresh(a.hub.SetSettings(s))
			case <-mShowList.ClickedCh:
				s := a.hub.Settings()
				s.ShowList = !s.ShowList
				refresh(a.hub.SetSettings(s))
			case <-mShowGrid.ClickedCh:
				s := a.hub.Settings()
				s.ShowGrid = !s.ShowGrid
				refresh(a.hub.SetSettings(s))
			case <-mShowBookmarks.ClickedCh:
				s := a.hub.Settings()
				s.ShowBookmarks = !s.ShowBookmarks
				refresh(a.hub.SetSettings(s))
			case <-mShowGraph.ClickedCh:
				s := a.hub.Settings()
				s.ShowGraph = !s.ShowGraph
				refresh(a.hub.SetSettings(s))
			case c := <-choiceCh:
				s := a.hub.Settings()
				switch c.kind {
				case "mode":
					s.Mode = c.value
				case "theme":
					s.Theme = c.value
				default:
					s.Trace = c.value
				}
				refresh(a.hub.SetSettings(s))
			case <-mAuto.ClickedCh:
				want := !mAuto.Checked()
				if err := setAutostart(want); err != nil {
					log.Printf("autostart: %v", err)
					continue
				}
				if want {
					mAuto.Check()
				} else {
					mAuto.Uncheck()
				}
			case <-mClear.ClickedCh:
				a.geo.Clear()
			case <-mReset.ClickedCh:
				refresh(a.hub.SetSettings(defaultSettings()))
			case <-mQuit.ClickedCh:
				// Tell the login watchdog to stop too; otherwise it relaunches us
				// a few seconds after Exit.
				_ = os.WriteFile(filepath.Join(configDir(), "watchdog.stop"), []byte("1"), 0o600)
				systray.Quit()
				return
			case <-a.ctx.Done():
				return
			}
		}
	}()
}

func openBrowser(u string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	case "darwin":
		cmd = exec.Command("open", u)
	default:
		cmd = exec.Command("xdg-open", u)
	}
	if err := cmd.Start(); err != nil {
		log.Printf("open browser: %v", err)
		return
	}
	go func() { _ = cmd.Wait() }()
}

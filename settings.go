package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// Bookmark is a wallpaper shortcut launched through the local server.
type Bookmark struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

// Settings are the display options editable from the tray menu. They are
// broadcast inside every telemetry frame, so the UI needs no extra polling.
type Settings struct {
	ShowSpeed     bool       `json:"show_speed"`
	ShowList      bool       `json:"show_list"`
	ShowGrid      bool       `json:"show_grid"`
	ShowBookmarks bool       `json:"show_bookmarks"`
	ShowGraph     bool       `json:"show_graph"`
	Theme         string     `json:"theme"`
	Trace         string     `json:"trace"`
	Mode          string     `json:"mode"`
	Bookmarks     []Bookmark `json:"bookmarks"`

	// App filter: categories shown in app-based views, per-app overrides,
	// and apps hidden completely. Empty override value means "auto".
	EnabledCategories []string          `json:"enabled_categories"`
	AppCategory       map[string]string `json:"app_categories"`
	HiddenApps        []string          `json:"hidden_apps"`
}

// Keep these in sync with THEMES and TRACE_MODES in web/app.js.
var themeNames = []string{
	"emerald", "midnight", "obsidian", "crimson", "amber",
	"violet", "cyber", "ocean", "forest", "solarized",
}
var traceNames = []string{
	"packets", "highlight", "bubbles", "nodes", "beams",
	"ripples", "comets", "radar", "constellation", "off",
}
var modeNames = []string{
	"map", "nodes", "apps", "traffic",
}

var categoryNames = []string{
	"browser", "communication", "download", "media", "work", "system", "other",
}

func defaultSettings() Settings {
	return Settings{
		ShowSpeed: true, ShowList: true, ShowGrid: true,
		ShowBookmarks: true, ShowGraph: true,
		Theme: "emerald", Trace: "packets", Mode: "map",
		Bookmarks:         []Bookmark{},
		EnabledCategories: append([]string{}, categoryNames...),
		AppCategory:       map[string]string{},
		HiddenApps:        []string{},
	}
}

func inList(v string, list []string) bool {
	for _, x := range list {
		if v == x {
			return true
		}
	}
	return false
}

// sanitize keeps hand-edited or older settings files from breaking the UI.
func sanitizeSettings(s Settings) Settings {
	d := defaultSettings()
	if !inList(s.Theme, themeNames) {
		s.Theme = d.Theme
	}
	if !inList(s.Trace, traceNames) {
		s.Trace = d.Trace
	}
	if !inList(s.Mode, modeNames) {
		s.Mode = d.Mode
	}
	if s.EnabledCategories == nil {
		s.EnabledCategories = d.EnabledCategories
	} else {
		keep := make([]string, 0, len(s.EnabledCategories))
		for _, c := range s.EnabledCategories {
			if inList(c, categoryNames) && !inList(c, keep) {
				keep = append(keep, c)
			}
		}
		s.EnabledCategories = keep
	}
	if s.AppCategory == nil {
		s.AppCategory = d.AppCategory
	} else {
		clean := make(map[string]string, len(s.AppCategory))
		for app, c := range s.AppCategory {
			app = strings.TrimSpace(app)
			if app == "" || !inList(c, categoryNames) {
				continue
			}
			clean[app] = c
		}
		s.AppCategory = clean
	}
	if s.HiddenApps == nil {
		s.HiddenApps = d.HiddenApps
	} else {
		keep := make([]string, 0, len(s.HiddenApps))
		for _, app := range s.HiddenApps {
			app = strings.TrimSpace(app)
			if app != "" && !inList(app, keep) {
				keep = append(keep, app)
			}
			if len(keep) >= 100 {
				break
			}
		}
		s.HiddenApps = keep
	}
	if s.Bookmarks == nil {
		s.Bookmarks = d.Bookmarks
	} else {
		keep := make([]Bookmark, 0, len(s.Bookmarks))
		for _, b := range s.Bookmarks {
			label := strings.TrimSpace(b.Label)
			if label == "" {
				label = "LINK"
			}
			if r := []rune(label); len(r) > 24 {
				label = string(r[:24])
			}
			target, ok := normalizeOpenURL(b.URL)
			if !ok {
				continue
			}
			keep = append(keep, Bookmark{Label: label, URL: target})
			if len(keep) >= 12 {
				break
			}
		}
		s.Bookmarks = keep
	}
	return s
}

func loadSettings(path string) Settings {
	s := defaultSettings()
	b, err := os.ReadFile(path)
	if err != nil {
		return s
	}
	if err := json.Unmarshal(b, &s); err != nil {
		return defaultSettings()
	}
	return sanitizeSettings(s)
}

func saveSettings(path string, s Settings) {
	if path == "" {
		return
	}
	b, err := json.Marshal(s)
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	_ = os.WriteFile(path, b, 0o600)
}

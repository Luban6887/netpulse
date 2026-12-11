//go:build windows

package main

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"
)

const (
	runKeyPath      = `Software\Microsoft\Windows\CurrentVersion\Run`
	runValue        = "NetPulseMap"
	startupLauncher = "NetPulse Map.vbs"
	startupShortcut = "NetPulse Map.lnk"
)

func wscriptPath() string {
	root := os.Getenv("WINDIR")
	if root == "" {
		root = os.Getenv("SystemRoot")
	}
	if root == "" {
		root = `C:\Windows`
	}
	return filepath.Join(root, "System32", "wscript.exe")
}

func autostartPaths() []string {
	appdata := os.Getenv("APPDATA")
	if appdata == "" {
		return nil
	}
	dir := filepath.Join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", "Startup")
	return []string{filepath.Join(dir, startupLauncher), filepath.Join(dir, startupShortcut)}
}

func autostartEnabled() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKeyPath, registry.QUERY_VALUE)
	if err == nil {
		defer k.Close()
		if _, _, err := k.GetStringValue(runValue); err == nil {
			return true
		}
	}
	for _, p := range autostartPaths() {
		if _, err := os.Stat(p); err == nil {
			return true
		}
	}
	return false
}

// setAutostart writes the same hidden watchdog launcher used by
// install-autostart.ps1, plus a tiny Startup-folder copy as a second trigger.
func setAutostart(on bool) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	root := projectDir(filepath.Dir(exe))
	wscript := wscriptPath()
	hidden := filepath.Join(root, "start-hidden.vbs")

	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKeyPath, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()

	if !on {
		if err := k.DeleteValue(runValue); err != nil && err != registry.ErrNotExist {
			return err
		}
		for _, p := range autostartPaths() {
			if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
		return nil
	}

	launch := `"` + exe + `"`
	if _, err := os.Stat(hidden); err == nil {
		launch = `"` + wscript + `" "` + hidden + `"`
	}
	if err := k.SetStringValue(runValue, launch); err != nil {
		return err
	}

	paths := autostartPaths()
	if len(paths) == 0 {
		return nil
	}
	dir := filepath.Dir(paths[0])
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}

	// Replace the older shortcut with one tiny hidden launcher. Both use the
	// same watchdog mutex, so duplicate login triggers cannot start two apps.
	_ = os.Remove(paths[1])
	content := "Set s = CreateObject(\"WScript.Shell\")\n" +
		"s.Run \"\"\"" + wscript + "\"\" \"\"\"" + hidden + "\"\"\", 0, False\n"
	return os.WriteFile(paths[0], []byte(content), 0o600)
}

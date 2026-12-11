//go:build windows

package main

import (
	"golang.org/x/sys/windows"
)

const singleInstanceName = `Local\NetPulseMap-SingleInstance`

var singleInstanceHandle windows.Handle

// acquireSingleInstance keeps only one NetPulse Map process alive per user
// session. The watchdog can safely launch again while a previous instance is
// still shutting down: the extra process simply exits without touching the
// port, settings, or server state.
func acquireSingleInstance() bool {
	name, err := windows.UTF16PtrFromString(singleInstanceName)
	if err != nil {
		return true // never block startup on a name conversion failure
	}
	h, err := windows.CreateMutex(nil, false, name)
	if h == 0 {
		return true
	}
	if err == windows.ERROR_ALREADY_EXISTS {
		_ = windows.CloseHandle(h)
		return false
	}
	if err != nil {
		return true
	}
	singleInstanceHandle = h
	return true
}

func releaseSingleInstance() {
	if singleInstanceHandle != 0 {
		_ = windows.CloseHandle(singleInstanceHandle)
		singleInstanceHandle = 0
	}
}

APP     := netpulse
VERSION ?= 1.0.0
LDFLAGS := -s -w -X main.version=$(VERSION)
GOFLAGS := -trimpath

.PHONY: all tidy build windows linux darwin run package clean

all: build

tidy:
	go mod tidy

# Native build for the machine you are on.
build: tidy
	CGO_ENABLED=0 go build $(GOFLAGS) -ldflags "$(LDFLAGS)" -o bin/$(APP) .

# Windows: -H windowsgui => no console window ever opens.
windows: tidy
	GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build $(GOFLAGS) -ldflags "$(LDFLAGS) -H windowsgui" -o bin/$(APP).exe .

linux: tidy
	GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build $(GOFLAGS) -ldflags "$(LDFLAGS)" -o bin/$(APP)-linux-amd64 .

# macOS needs cgo (Cocoa tray): build this target on a Mac.
darwin: tidy
	GOOS=darwin go build $(GOFLAGS) -ldflags "$(LDFLAGS)" -o bin/$(APP)-darwin .

# Run without a tray icon, logging to stderr.
run:
	go run . -headless -debug

# Wallpaper package: exe + Lively / Wallpaper Engine files in dist/NetPulseMap
package: windows
	rm -rf dist/NetPulseMap && mkdir -p dist/NetPulseMap
	cp bin/$(APP).exe dist/NetPulseMap/
	cp wallpaper/* dist/NetPulseMap/
	cp README.md dist/NetPulseMap/

clean:
	rm -rf bin dist

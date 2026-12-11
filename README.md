# NetPulse Map — Live Network Wallpaper & Monitor

[![GitHub Release](https://img.shields.io/github/v/release/Luban6887/netpulse?color=22C55E&logo=github)](https://github.com/Luban6887/netpulse/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue)](https://github.com/Luban6887/netpulse)
[![Go Version](https://img.shields.io/badge/Go-1.26%2B-00ADD8?logo=go)](https://go.dev/)
[![Lively Wallpaper](https://img.shields.io/badge/Lively%20Wallpaper-Compatible-8B5CF6)](https://rocksdanister.github.io/lively/)

A lightweight system tray application and interactive live desktop wallpaper for **Lively Wallpaper** (and any modern web browser). **NetPulse Map** tracks real-time socket connections on your computer, resolves their geographic endpoints, and animates active data traffic on a cyber-aesthetic dark world map.

---

## 📸 Screenshots

### 1. Live World Map & Traffic HUD
Real-time download/upload speed counters, active remote endpoints, and geodesic packet stream animations.
![World Map Live View](docs/screenshots/01-world-map.png)

---

### 2. 10 Built-in Color Themes
Switch between **Emerald**, **Midnight**, **Obsidian**, **Crimson**, **Amber**, **Violet**, **Cyber**, **Ocean**, **Forest**, and **Solarized** right from the tray menu.
![Theme Selector](docs/screenshots/02-theme-selector.png)

---

### 3. Apps Network Topology (Internet Node Graph)
Visual node graph displaying exactly which applications (e.g. Brave, OneDrive, GitHub CLI, OpenCode) are sending and receiving traffic to the internet.
![Apps Internet Graph](docs/screenshots/03-apps-network-graph.png)

---

### 4. 10 Trace & Animation Modes
Select your preferred visual style: **Packets**, **Highlight Only**, **Bubbles**, **Nodes (Graph)**, **Beams**, **Ripples**, **Comets**, **Radar**, **Constellation**, or **Off**.
![Trace Modes](docs/screenshots/04-trace-mode-selector.png)

---

## ✨ Features

- **Real-Time Network Telemetry**: Measures per-socket RX/TX rates, remote IP addresses, process names, and latency every 2 seconds.
- **Lively Wallpaper Integration**: Designed to run effortlessly as a live desktop background in Lively Wallpaper with zero lag.
- **Multiple Visualization Modes**:
  - 🗺️ **World Map**: Geodesic arcs connecting your location to global server destinations.
  - 🌐 **Apps (Internet)**: Radial force graph showing processes communicating with external hosts.
  - 📊 **Traffic Graph**: Rolling bandwidth history chart.
  - 🛰️ **Connection Node**: Focused server-to-server connection links.
- **Custom Bottom Branding**: Display your name or handle in the lower center (configurable via tray or `footer.txt`).
- **Comprehensive Tray Menu**:
  - Live status tooltip with active country and process counts.
  - Overlay toggles: speed meter, country list, map grid, speed graph, bookmarks.
  - Theme, scene mode, and trace mode selection.
  - Windows auto-start toggle.
  - One-click geo-cache clearing.
- **Ultra-Low Resource Usage**: Native compiled Go binary, throttled canvas render loop, and optimized GC keeping memory under 15 MB.
- **Privacy First**: Fully local service listening strictly on loopback (`127.0.0.1`), DNS-rebinding protection, and origin verification.

---

## 🚀 Quick Start

### Option 1: Pre-Built Binary (Recommended for Windows)

1. Download **`netpulse-win64.exe`** from the [Latest Release](https://github.com/Luban6887/netpulse/releases/latest).
2. Run `netpulse-win64.exe`.
3. The NetPulse icon will appear in your system tray, and the local server will start on `http://127.0.0.1:8765/` (fallback to next free port if busy).
4. The active URL is automatically saved to `%APPDATA%\NetPulseMap\url.txt`.

### Option 2: Setup with Lively Wallpaper

1. Open **Lively Wallpaper** and click **Add Wallpaper** (+).
2. **Choose either method**:
   - **Web URL**: Enter `http://127.0.0.1:8765/` (or copy the URL from `%APPDATA%\NetPulseMap\url.txt`).
   - **Wallpaper folder** (requires `netpulse.exe` running, see `wallpaper/project.json`): Select the `wallpaper/` folder from this repository.
3. Click **OK** / **Apply**. NetPulse now runs as your animated live desktop background!

> **Tip:** Enable **"Toggle Auto-Start on Boot"** from the system tray menu so NetPulse starts automatically when you log into Windows.

---

## 🛠️ Building From Source

### Prerequisites
- [Go 1.26+](https://go.dev/dl/) (see `go.mod`)
- Windows (for native tray & registry auto-start) or Linux/macOS

### Build Commands

```powershell
# Clone the repository
git clone https://github.com/Luban6887/netpulse.git
cd netpulse

# Download dependencies
go mod tidy

# Build GUI binary (stripped, no console window) — same flags as build.ps1
go build -trimpath -ldflags "-s -w -X main.version=1.0.0 -H windowsgui" -o bin/netpulse.exe .

# Or run in developer / debug mode in console
go run . -headless -debug
```

Or run the automated build script:
```powershell
.\build.ps1
```

---

## ⚙️ Configuration & Endpoints

Settings are stored in `%APPDATA%\NetPulseMap\` (or `~/.config/netpulse/` on Unix):

| File | Description |
|---|---|
| `settings.json` | Active theme, mode, trace style, and overlay visibility |
| `url.txt` | Current active web server URL (read by Lively scripts) |
| `footer.txt` | Text shown at bottom center (default: `LUBAN MAHFUZ`) |
| `GeoLite2-City.mmdb` | Optional offline MaxMind database for local IP resolution |

### Built-in Web API
- `GET /` — Live wallpaper canvas preview
- `GET /settings.html` — Full browser settings & app categorization rules
- `GET /footer.html` — Change bottom text banner
- `WS /ws` — WebSocket real-time telemetry broadcast
- `GET /api/status` — Application version and server info
- `POST /api/settings` — Update display configuration

---

## 📄 License

Distributed under the [MIT License](LICENSE).  
Created by **Luban Mahfuz**.

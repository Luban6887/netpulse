module netpulse

go 1.26.0

// Dependencies are added by `go mod tidy` (see README):
//   fyne.io/systray                     tray icon + menu
//   github.com/shirou/gopsutil/v3       net counters, sockets, process names
//   github.com/oschwald/geoip2-golang   optional local GeoLite2-City.mmdb
//   github.com/gorilla/websocket        /ws telemetry stream
//   golang.org/x/sys                    Windows registry (auto-start)

require (
	fyne.io/systray v1.12.2
	github.com/gorilla/websocket v1.5.3
	github.com/oschwald/geoip2-golang v1.13.0
	github.com/shirou/gopsutil/v3 v3.24.5
	golang.org/x/sys v0.50.0
)

require (
	github.com/go-ole/go-ole v1.2.6 // indirect
	github.com/godbus/dbus/v5 v5.1.0 // indirect
	github.com/lufia/plan9stats v0.0.0-20211012122336-39d0f177ccd0 // indirect
	github.com/oschwald/maxminddb-golang v1.13.0 // indirect
	github.com/power-devops/perfstat v0.0.0-20210106213030-5aafc221ea8c // indirect
	github.com/shoenig/go-m1cpu v0.1.6 // indirect
	github.com/tklauser/go-sysconf v0.3.12 // indirect
	github.com/tklauser/numcpus v0.6.1 // indirect
	github.com/yusufpapurcu/wmi v1.2.4 // indirect
)

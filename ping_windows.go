//go:build windows

package main

import (
	"encoding/binary"
	"net"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	iphlpapi   = windows.NewLazySystemDLL("iphlpapi.dll")
	icmpCreate = iphlpapi.NewProc("IcmpCreateFile")
	icmpSend   = iphlpapi.NewProc("IcmpSendEcho")
	icmpClose  = iphlpapi.NewProc("IcmpCloseHandle")
)

// measurePing uses IcmpSendEcho, which (unlike raw sockets) needs no elevation.
// Only the first 12 bytes of ICMP_ECHO_REPLY are read: Address, Status, RTT.
func measurePing(host string) int {
	ip := net.ParseIP(host)
	if ip == nil {
		return 0
	}
	v4 := ip.To4()
	if v4 == nil {
		return 0 // IPv6 echo would need Icmp6SendEcho; skip it
	}
	addr := binary.LittleEndian.Uint32(v4)

	h, _, _ := icmpCreate.Call()
	if h == 0 || h == ^uintptr(0) {
		return 0
	}
	defer icmpClose.Call(h)

	payload := []byte("netpulse")
	reply := make([]byte, 48)
	r, _, _ := icmpSend.Call(h, uintptr(addr),
		uintptr(unsafe.Pointer(&payload[0])), uintptr(len(payload)), 0,
		uintptr(unsafe.Pointer(&reply[0])), uintptr(len(reply)), 800)
	if r == 0 || binary.LittleEndian.Uint32(reply[4:8]) != 0 {
		return 0 // no reply or non-success status
	}
	ms := int(binary.LittleEndian.Uint32(reply[8:12]))
	if ms <= 0 || ms > 60000 {
		return 0
	}
	return ms
}

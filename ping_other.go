//go:build !windows

package main

// ICMP echo without elevation is not portable; the UI simply omits the latency.
func measurePing(string) int { return 0 }

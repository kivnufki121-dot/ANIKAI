//go:build windows

package main

import (
	"fmt"
	"syscall"
)

// An exclusive OS handle is released on process termination, even after a crash.
func acquireInstallLock(p string) (func(), error) {
	name, e := syscall.UTF16PtrFromString(p)
	if e != nil {
		return nil, e
	}
	h, e := syscall.CreateFile(name, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if e != nil {
		return nil, fmt.Errorf("installer already running or lock inaccessible: %w", e)
	}
	return func() { syscall.CloseHandle(h) }, nil
}

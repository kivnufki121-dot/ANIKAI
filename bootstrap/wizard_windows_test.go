package main

import (
	"testing"
	"unsafe"
)

func TestNativeWin32StructSizes(t *testing.T) {
	if unsafe.Sizeof(uintptr(0)) != 8 {
		t.Skip("x64 only")
	}
	if unsafe.Sizeof(winClass{}) != 80 || unsafe.Sizeof(winMsg{}) != 48 || unsafe.Sizeof(browseInfo{}) != 64 || unsafe.Sizeof(guid{}) != 16 {
		t.Fatal("unexpected Win32 ABI", unsafe.Sizeof(winClass{}), unsafe.Sizeof(winMsg{}), unsafe.Sizeof(browseInfo{}), unsafe.Sizeof(guid{}))
	}
}

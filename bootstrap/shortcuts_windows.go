package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

func comMethod(obj uintptr, index int, args ...any) uintptr {
	vt := *(*uintptr)(unsafe.Pointer(obj))
	fn := *(*uintptr)(unsafe.Pointer(vt + uintptr(index)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{obj}, nativeArgs(args)...)...)
	runtime.KeepAlive(args)
	return r
}
func checkHR(r uintptr) error {
	if int32(r) < 0 {
		return fmt.Errorf("COM error 0x%08x", uint32(r))
	}
	return nil
}

var clsLink = guid{0x00021401, 0, 0, [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
var iidLink = guid{0x000214f9, 0, 0, [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
var iidFile = guid{0x0000010b, 0, 0, [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}

func makeShortcuts(dir, previous string) error {
	for _, csidl := range []uintptr{0x10, 0x02} {
		var folder [260]uint16
		if e := checkHR(call(sh32, "SHGetFolderPathW", 0, csidl, 0, 0, unsafe.Pointer(&folder[0]))); e != nil {
			return e
		}
		base := syscall.UTF16ToString(folder[:])
		if base == "" {
			return fmt.Errorf("shortcut folder unavailable")
		}
		if e := makeLink(filepath.Join(base, "ANIKAI 7.0 Beta 7.lnk"), dir, previous); e != nil {
			return e
		}
	}
	return nil
}
func makeLink(file, dir, previous string) error {
	var link, persist uintptr
	if e := checkHR(call(ole32, "CoCreateInstance", unsafe.Pointer(&clsLink), 0, 1, unsafe.Pointer(&iidLink), unsafe.Pointer(&link))); e != nil {
		return e
	}
	defer comMethod(link, 2)
	if e := checkHR(comMethod(link, 0, unsafe.Pointer(&iidFile), unsafe.Pointer(&persist))); e != nil {
		return e
	}
	defer comMethod(persist, 2)
	target := filepath.Join(dir, "runtime", "electron.exe")
	args := `"` + filepath.Join(dir, "app") + `"`
	if _, e := os.Lstat(file); e == nil {
		if e := checkHR(comMethod(persist, 5, wide(file), 0)); e != nil {
			return e
		}
		var buf [32768]uint16
		if e := checkHR(comMethod(link, 3, unsafe.Pointer(&buf[0]), uintptr(len(buf)), 0, 4)); e != nil {
			return e
		}
		old := syscall.UTF16ToString(buf[:])
		var oldArgs [32768]uint16
		if e := checkHR(comMethod(link, 10, unsafe.Pointer(&oldArgs[0]), uintptr(len(oldArgs)))); e != nil {
			return e
		}
		expectedOld := filepath.Join(previous, version, "runtime", "electron.exe")
		oldApp := `"` + filepath.Join(previous, version, "app") + `"`
		if !(strings.EqualFold(old, target) && strings.EqualFold(syscall.UTF16ToString(oldArgs[:]), args)) && !(strings.EqualFold(old, expectedOld) && strings.EqualFold(syscall.UTF16ToString(oldArgs[:]), oldApp)) {
			return fmt.Errorf("ярлык уже существует: %s", file)
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	for _, item := range []struct {
		i int
		s string
	}{{20, target}, {11, args}, {9, filepath.Dir(target)}, {7, "ANIKAI Desktop"}} {
		if e := checkHR(comMethod(link, item.i, wide(item.s))); e != nil {
			return e
		}
	}
	if e := checkHR(comMethod(link, 17, wide(filepath.Join(dir, "app", "assets", "icon.ico")), 0)); e != nil {
		return e
	}
	return checkHR(comMethod(persist, 6, wide(file), 1))
}

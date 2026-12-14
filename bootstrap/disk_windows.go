package main

import (
	"fmt"
	"syscall"
	"unsafe"
)

func checkSpace(parent string) error {
	p, err := syscall.UTF16PtrFromString(parent)
	if err != nil {
		return err
	}
	var free uint64
	if call(k32, "GetDiskFreeSpaceExW", p, unsafe.Pointer(&free), 0, 0) == 0 {
		return fmt.Errorf("не удалось определить свободное место")
	}
	if free < 650*1024*1024 {
		return fmt.Errorf("освободите не менее 650 МБ на диске установки")
	}
	return nil
}

//go:build !windows

package main

import "os"

func acquireInstallLock(p string) (func(), error) {
	f, e := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return nil, e
	}
	return func() { f.Close(); os.Remove(p) }, nil
}

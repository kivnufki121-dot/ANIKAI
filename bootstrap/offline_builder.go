package main

import (
	"crypto/sha256"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

var builderTemplate []byte

func downloadBuildFile(dir string, c struct {
	name, url string
	limit     int64
}) error {
	p := filepath.Join(dir, c.name)
	var last error
	for attempt := 1; attempt <= 3; attempt++ {
		fmt.Printf("Downloading %s (%d/3) ...\n", c.name, attempt)
		f, e := os.CreateTemp(dir, ".download-*")
		if e != nil {
			return e
		}
		e = get(c.url, f, c.limit)
		ce := f.Close()
		if e == nil {
			e = ce
		}
		if e == nil {
			e = os.Rename(f.Name(), p)
		}
		if e == nil {
			return nil
		}
		last = e
		os.Remove(f.Name())
		fmt.Println("Download failed:", e)
		if attempt < 3 {
			time.Sleep(2 * time.Second)
		}
	}
	return last
}

// Verify each pair with the same checksum and extraction logic as Setup.
func verifyBuildGroup(dir string, group int) error {
	scratch, e := os.MkdirTemp("", "anikai-component-check-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(scratch)
	old, had := os.LookupEnv("ANIKAI_COMPONENTS_DIR")
	if e = os.Setenv("ANIKAI_COMPONENTS_DIR", dir); e != nil {
		return e
	}
	defer func() {
		if had {
			os.Setenv("ANIKAI_COMPONENTS_DIR", old)
		} else {
			os.Unsetenv("ANIKAI_COMPONENTS_DIR")
		}
	}()
	switch group {
	case 0:
		if e = fetchElectron(scratch); e != nil {
			return fmt.Errorf("Electron verification: %w", e)
		}
		st, e := os.Stat(filepath.Join(scratch, "runtime", "electron.exe"))
		if e != nil || !st.Mode().IsRegular() || st.Size() == 0 {
			return errors.New("Electron executable missing")
		}
	case 1:
		if e = fetchHLS(scratch); e != nil {
			return fmt.Errorf("HLS verification: %w", e)
		}
	case 2:
		if e = fetchDASH(scratch); e != nil {
			return fmt.Errorf("DASH verification: %w", e)
		}
	default:
		return errors.New("unknown component group")
	}
	return nil
}
func verifyBuildComponents(dir string) error {
	for i := 0; i < 3; i++ {
		if e := verifyBuildGroup(dir, i); e != nil {
			return e
		}
	}
	return nil
}

// Preserve verified pairs across failed builds. Retry only the failing pair.
func ensureBuildComponents(dir string, download func(string, struct {
	name, url string
	limit     int64
}) error) error {
	for i := 0; i < 3; i++ {
		if e := verifyBuildGroup(dir, i); e == nil {
			fmt.Println("Using verified cached:", bundleFiles[i*2+1].name)
			continue
		}
		var last error
		for attempt := 0; attempt < 2; attempt++ {
			last = nil
			for _, c := range bundleFiles[i*2 : i*2+2] {
				if e := download(dir, c); e != nil {
					last = e
					break
				}
			}
			if last == nil {
				last = verifyBuildGroup(dir, i)
			}
			if last == nil {
				break
			}
			fmt.Println("Component check failed:", last)
		}
		if last != nil {
			return last
		}
	}
	return nil
}

// A prior setup is treated as data only, never executed. The ordinary component
// verification below still checks every upstream hash and archive member.
func extractBuildComponents(setup, dir string) error {
	b, e := openBundle(setup)
	if e != nil {
		return e
	}
	defer b.Close()
	for _, c := range bundleFiles {
		f, e := os.OpenFile(filepath.Join(dir, c.name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		e = b.copy(c.name, f, c.limit)
		ce := f.Close()
		if e != nil {
			return e
		}
		if ce != nil {
			return ce
		}
	}
	return nil
}

// Prefer adjacent prior offline installers when there is no existing component cache.
// A prior EXE is read as a bundle, not executed. Invalid bundles fail closed.
func adjacentSetup(dir string) string {
	for _, name := range []string{"ANIKAI-8.0.0-Offline-Setup-x64.exe", "ANIKAI-7.0.0-Offline-Setup-x64.exe", "ANIKAI-7.0-Beta1-Offline-Setup-x64.exe", "ANIKAI-6.0-RC3-Offline-Setup-x64.exe", "ANIKAI-6.0-RC2-Offline-Setup-x64.exe"} {
		candidate := filepath.Join(dir, name)
		if st, err := os.Lstat(candidate); err == nil && st.Mode().IsRegular() {
			return candidate
		}
	}
	return ""
}
func emptyComponentCache(dir string) bool {
	for _, c := range bundleFiles {
		if _, e := os.Lstat(filepath.Join(dir, c.name)); !os.IsNotExist(e) {
			return false
		}
	}
	return true
}
func buildOffline(args []string) error {
	if len(builderTemplate) == 0 {
		return errors.New("installer template missing")
	}
	fs := flag.NewFlagSet("offline-builder", flag.ContinueOnError)
	from := fs.String("from-components", "", "directory of official component archives and metadata")
	fromSetup := fs.String("from-setup", "", "reuse verified components from a previous offline Setup.exe")
	out := fs.String("output", "", "output setup.exe path")
	if e := fs.Parse(args); e != nil {
		return e
	}
	if fs.NArg() != 0 || (*from != "" && *fromSetup != "") {
		return errors.New("unexpected arguments")
	}
	if *out == "" {
		exe, e := os.Executable()
		if e != nil {
			return e
		}
		*out = filepath.Join(filepath.Dir(exe), "ANIKAI-8.2.0-Offline-Setup-x64.exe")
	}
	target, e := filepath.Abs(*out)
	if e != nil {
		return e
	}
	if _, e = os.Lstat(target); !os.IsNotExist(e) {
		return errors.New("output already exists; choose a different name")
	}
	// Double-click workflow: reuse previous offline setup if the cache is absent.
	if *fromSetup == "" && *from == "" {
		if cache, err := os.UserCacheDir(); err == nil && emptyComponentCache(filepath.Join(cache, "ANIKAI-Offline-Builder", "6.0.0-rc.2")) {
			if exe, err := os.Executable(); err == nil {
				*fromSetup = adjacentSetup(filepath.Dir(exe))
			}
		}
	}
	var dir string
	if *fromSetup != "" {
		dir, e = os.MkdirTemp("", "anikai-reuse-components-")
		if e != nil {
			return e
		}
		defer os.RemoveAll(dir)
		if e = extractBuildComponents(*fromSetup, dir); e != nil {
			return e
		}
		fmt.Println("Reusing components from:", *fromSetup)
	} else if *from != "" {
		dir, e = filepath.Abs(*from)
		if e != nil {
			return e
		}
	} else {
		cache, e := os.UserCacheDir()
		if e != nil {
			return e
		}
		dir = filepath.Join(cache, "ANIKAI-Offline-Builder", "6.0.0-rc.2")
		if e = os.MkdirAll(dir, 0700); e != nil {
			return e
		}
		unlock, e := acquireInstallLock(filepath.Join(dir, "builder.lock"))
		if e != nil {
			return e
		}
		defer unlock()
		fmt.Println("Component cache:", dir)
		if e = ensureBuildComponents(dir, downloadBuildFile); e != nil {
			return e
		}
	}
	fmt.Println("Verifying Electron SHA-256 and HLS/DASH SHA-512; extracting test copies...")
	if e = verifyBuildComponents(dir); e != nil {
		return e
	}
	fmt.Println("Embedding all six verified component files into the single Setup.exe...")
	f, e := os.CreateTemp(filepath.Dir(target), ".anikai-offline-build-*.exe")
	if e != nil {
		return e
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	e = packBundle(f, builderTemplate, dir)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e == nil {
		e = ce
	}
	if e != nil {
		return e
	}
	b, e := openBundle(tmp)
	if e != nil {
		return e
	}
	for _, c := range bundleFiles {
		if e = b.copy(c.name, io.Discard, c.limit); e != nil {
			b.Close()
			return e
		}
	}
	b.Close()
	r, e := os.Open(tmp)
	if e != nil {
		return e
	}
	h := sha256.New()
	n, e := io.Copy(h, r)
	r.Close()
	if e != nil {
		return e
	}
	// Do not overwrite another output file if one appeared during the build.
	if _, e = os.Lstat(target); !os.IsNotExist(e) {
		return errors.New("output already exists")
	}
	if e = os.Rename(tmp, target); e != nil {
		return e
	}
	fmt.Printf("SUCCESS: %s\nSize: %d bytes\nSHA-256: %x\nThe new Setup.exe installs without downloading components.\n", target, n, h.Sum(nil))
	return nil
}

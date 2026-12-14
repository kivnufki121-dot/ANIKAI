package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

var defaultMode = "console"
var fixFiles = []string{"electron/main.cjs", "electron/smoke.cjs"}

// Only the two startup diagnostics files are replaced; the installed runtime, HLS,
// personal data, and optional DASH library remain untouched.
func patchStartupFiles(dir string, payload []byte) (string, error) {
	if e := validateInstallTarget(dir); e != nil {
		return "", e
	}
	if !ready(dir) {
		return "", errors.New("7.0 Beta 5 files incomplete; use full installer Repair")
	}
	z, e := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if e != nil {
		return "", e
	}
	files := map[string][]byte{}
	for _, f := range z.File {
		for _, name := range fixFiles {
			if f.Name != name {
				continue
			}
			if _, ok := files[name]; ok || f.UncompressedSize64 > 1<<20 || !f.Mode().IsRegular() {
				return "", errors.New("invalid startup patch")
			}
			r, e := f.Open()
			if e != nil {
				return "", e
			}
			b, e := io.ReadAll(io.LimitReader(r, 1<<20))
			r.Close()
			if e != nil || len(b) == 0 || uint64(len(b)) != f.UncompressedSize64 {
				return "", errors.New("invalid startup patch contents")
			}
			files[name] = b
		}
	}
	if len(files) != len(fixFiles) {
		return "", errors.New("incomplete startup patch")
	}
	backup, e := os.MkdirTemp(dir, "startup-before-fix-")
	if e != nil {
		return "", e
	}
	for _, name := range fixFiles {
		target := filepath.Join(dir, "app", filepath.FromSlash(name))
		st, e := os.Lstat(target)
		if e != nil || !st.Mode().IsRegular() {
			return backup, errors.New("invalid installed startup file")
		}
		old, e := os.ReadFile(target)
		if e != nil {
			return backup, e
		}
		if e = os.WriteFile(filepath.Join(backup, filepath.Base(name)), old, 0600); e != nil {
			return backup, e
		}
	}
	for i, name := range fixFiles {
		target := filepath.Join(dir, "app", filepath.FromSlash(name))
		if e = replaceStartupFile(target, files[name]); e != nil {
			for _, prior := range fixFiles[:i] {
				b, re := os.ReadFile(filepath.Join(backup, filepath.Base(prior)))
				if re == nil {
					re = replaceStartupFile(filepath.Join(dir, "app", filepath.FromSlash(prior)), b)
				}
				if re != nil {
					return backup, fmt.Errorf("patch failed: %v; rollback failed: %v", e, re)
				}
			}
			return backup, e
		}
	}
	return backup, nil
}
func replaceStartupFile(target string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(target), "startup-fix-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(b)
	if ce := f.Close(); e == nil {
		e = ce
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), target)
}
func fixStartup(dir string, out io.Writer) error {
	backup, e := patchStartupFiles(dir, project)
	if backup != "" {
		fmt.Fprintln(out, "Original startup files saved: "+backup)
	}
	if e != nil {
		return e
	}
	marker := filepath.Join(dir, "smoke-failed.txt")
	if e = os.WriteFile(marker, []byte("Startup fix: verification pending"), 0600); e != nil {
		return e
	}
	fmt.Fprintln(out, "Testing installed 7.0 Beta 5 without downloading components...")
	if e = smoke(dir, out); e != nil {
		_ = os.WriteFile(marker, []byte(e.Error()), 0600)
		return e
	}
	if e = os.Remove(marker); e != nil {
		return e
	}
	fmt.Fprintln(out, "Required UI and SQLite checks passed. See smoke.json for media results.")
	return nil
}

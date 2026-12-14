package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var guiBuild = "no"

// Windows may briefly retain handles to the verified runtime after exit.
func renameStage(stage, dir string) error {
	var err error
	for n := 0; n < 12; n++ {
		if _, e := os.Lstat(dir); !os.IsNotExist(e) {
			return errors.New("installation target already exists")
		}
		err = os.Rename(stage, dir)
		if !os.IsPermission(err) {
			return err
		}
		time.Sleep(250 * time.Millisecond)
	}
	return err
}

// Stage first; leave the old copy intact if replacement fails.
func commitInstallation(stage, dir string, repair bool) (string, error) {
	backup := ""
	if _, e := os.Lstat(dir); e == nil {
		if !repair {
			return "", errors.New("installation exists")
		}
		backup = dir + "-before-repair-" + time.Now().Format("20060102-150405.000000000")
		if _, e = os.Lstat(backup); !os.IsNotExist(e) {
			return "", errors.New("repair backup already exists")
		}
		if e = os.Rename(dir, backup); e != nil {
			return "", e
		}
	} else if !os.IsNotExist(e) {
		return "", e
	}
	if e := renameStage(stage, dir); e != nil {
		if backup != "" {
			if re := os.Rename(backup, dir); re != nil {
				return backup, fmt.Errorf("replacement failed: %v; rollback failed: %v; backup: %s", e, re, backup)
			}
		}
		return "", e
	}
	return backup, nil
}
func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(p string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		rel, e := filepath.Rel(src, p)
		if e != nil {
			return e
		}
		target := filepath.Join(dst, rel)
		if d.Type()&os.ModeSymlink != 0 {
			return errors.New("symlink not allowed")
		}
		if d.IsDir() {
			return os.MkdirAll(target, 0755)
		}
		info, e := d.Info()
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() {
			return errors.New("non-regular file")
		}
		r, e := os.Open(p)
		if e != nil {
			return e
		}
		defer r.Close()
		w, e := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if e != nil {
			return e
		}
		_, e = io.Copy(w, r)
		ce := w.Close()
		if e != nil {
			return e
		}
		return ce
	})
}
func exportPortable(dir, parent string) error {
	if !ready(dir) {
		return errors.New("install ANIKAI first")
	}
	if _, e := os.Stat(filepath.Join(dir, "smoke-failed.txt")); !os.IsNotExist(e) {
		return errors.New("startup check not confirmed; repair first")
	}
	var pkg struct{ Version string }
	b, e := os.ReadFile(filepath.Join(dir, "app", "package.json"))
	if e != nil || json.Unmarshal(b, &pkg) != nil || pkg.Version != version {
		return errors.New("installed app version mismatch")
	}
	if !filepath.IsAbs(parent) {
		return errors.New("choose an absolute folder")
	}
	parent, e = filepath.EvalSymlinks(parent)
	if e != nil {
		return e
	}
	dir, e = filepath.EvalSymlinks(dir)
	if e != nil {
		return e
	}
	if strings.EqualFold(filepath.VolumeName(dir), filepath.VolumeName(parent)) {
		rel, e := filepath.Rel(dir, parent)
		if e != nil {
			return e
		}
		if rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))) {
			return errors.New("choose a folder outside the installation")
		}
	}
	target := filepath.Join(parent, "ANIKAI-Portable-7.0-Beta6")
	if _, e = os.Lstat(target); !os.IsNotExist(e) {
		return errors.New("portable destination already exists")
	}
	stage, e := os.MkdirTemp(parent, "anikai-portable-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(stage)
	for _, name := range []string{"app", "runtime"} {
		if e = copyTree(filepath.Join(dir, name), filepath.Join(stage, name)); e != nil {
			return e
		}
	}
	if e = os.WriteFile(filepath.Join(stage, ".anikai-portable"), []byte(version), 0600); e != nil {
		return e
	}
	if e = os.WriteFile(filepath.Join(stage, "START-ANIKAI.cmd"), []byte("@echo off\r\nstart \"\" \"%~dp0runtime\\electron.exe\" \"%~dp0app\" --anikai-portable\r\n"), 0644); e != nil {
		return e
	}
	return os.Rename(stage, target)
}

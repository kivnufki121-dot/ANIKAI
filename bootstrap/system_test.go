package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixtureFile(t *testing.T, root, name, text string) {
	t.Helper()
	p := filepath.Join(root, filepath.FromSlash(name))
	if e := os.MkdirAll(filepath.Dir(p), 0755); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(p, []byte(text), 0600); e != nil {
		t.Fatal(e)
	}
}
func TestRepairKeepsPrevious(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "installed")
	stage := filepath.Join(root, "stage")
	fixtureFile(t, dir, "old.txt", "original")
	fixtureFile(t, stage, "new.txt", "new")
	if _, e := commitInstallation(stage, dir, false); e == nil {
		t.Fatal("overwrote installation")
	}
	backup, e := commitInstallation(stage, dir, true)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(backup, "old.txt")); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(dir, "new.txt")); e != nil {
		t.Fatal(e)
	}
}
func TestRepairRollback(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "installed")
	fixtureFile(t, dir, "old.txt", "original")
	if _, e := commitInstallation(filepath.Join(root, "nonexistent"), dir, true); e == nil {
		t.Fatal("expected failure")
	}
	if _, e := os.Stat(filepath.Join(dir, "old.txt")); e != nil {
		t.Fatal("lost original", e)
	}
}
func TestPortableExport(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "installed")
	for _, name := range requiredFiles {
		fixtureFile(t, dir, name, "fixture")
	}
	fixtureFile(t, dir, "app/package.json", `{"version":"`+version+`","main":"electron/main.cjs"}`)
	fixtureFile(t, dir, ".ready", version)
	fixtureFile(t, dir, "data/anikai.sqlite", "private")
	if e := exportPortable(dir, dir); e == nil {
		t.Fatal("recursive export")
	}
	if e := exportPortable(dir, root); e != nil {
		t.Fatal(e)
	}
	dest := filepath.Join(root, "ANIKAI-Portable-7.0-Beta6")
	for _, f := range []string{".anikai-portable", "runtime/electron.exe", "app/dist/hls.min.js"} {
		if _, e := os.Stat(filepath.Join(dest, f)); e != nil {
			t.Fatal(e)
		}
	}
	if _, e := os.Stat(filepath.Join(dest, "data", "anikai.sqlite")); !os.IsNotExist(e) {
		t.Fatal("copied private data")
	}
	b, e := os.ReadFile(filepath.Join(dest, "START-ANIKAI.cmd"))
	if e != nil || !strings.Contains(string(b), "--anikai-portable") {
		t.Fatal("bad start script")
	}
	if e := exportPortable(dir, root); e == nil {
		t.Fatal("overwrote portable")
	}
	fixtureFile(t, dir, "smoke-failed.txt", "failure")
	if e := exportPortable(dir, t.TempDir()); e == nil {
		t.Fatal("exported unconfirmed installation")
	}
}

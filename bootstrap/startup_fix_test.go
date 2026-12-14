package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStartupPatchPreservesRuntimeAndData(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Новая папка (2)", version)
	for _, name := range requiredFiles {
		fixtureFile(t, dir, name, "fixture")
	}
	fixtureFile(t, dir, "app/package.json", `{"name":"anikai-desktop","version":"`+version+`","main":"electron/main.cjs"}`)
	fixtureFile(t, dir, ".ready", version)
	fixtureFile(t, dir, "app/electron/smoke.cjs", "old smoke")
	fixtureFile(t, dir, "data/anikai.sqlite", "private")
	backup, e := patchStartupFiles(dir, project)
	if e != nil {
		t.Fatal(e)
	}
	for name, want := range map[string]string{"runtime/electron.exe": "fixture", "app/dist/hls.min.js": "fixture", "data/anikai.sqlite": "private"} {
		b, e := os.ReadFile(filepath.Join(dir, filepath.FromSlash(name)))
		if e != nil || string(b) != want {
			t.Fatal(name, e)
		}
	}
	b, e := os.ReadFile(filepath.Join(backup, "smoke.cjs"))
	if e != nil || string(b) != "old smoke" {
		t.Fatal("backup missing", e)
	}
	b, e = os.ReadFile(filepath.Join(dir, "app", "electron", "smoke.cjs"))
	if e != nil || !strings.Contains(string(b), "main-process deadline") {
		t.Fatal("patch missing", e)
	}
	if _, e = patchStartupFiles(dir, []byte("broken")); e == nil {
		t.Fatal("accepted broken archive")
	}
}
func TestStartupPatchRejectsForeignFolder(t *testing.T) {
	dir := t.TempDir()
	fixtureFile(t, dir, "private.txt", "untouched")
	if _, e := patchStartupFiles(dir, project); e == nil {
		t.Fatal("foreign folder accepted")
	}
}
func TestIncompleteSmokeReportRejected(t *testing.T) {
	var log bytes.Buffer
	if e := assessSmoke([]byte(`{"ok":true,"ui":true,"storage":true,"complete":false}`), nil, &log); e == nil {
		t.Fatal("incomplete report accepted")
	}
}

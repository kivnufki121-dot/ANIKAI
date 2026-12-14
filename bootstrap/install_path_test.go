package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInstallParentDefaultAndOverride(t *testing.T) {
	root := t.TempDir()
	custom := filepath.Join(t.TempDir(), "Аниме Games", "ANIKAI")
	if p, e := selectedParent(root, ""); e != nil || p != root {
		t.Fatal(p, e)
	}
	if p, e := selectedParent(root, custom); e != nil || p != custom {
		t.Fatal(p, e)
	}
	if _, e := os.Stat(filepath.Join(root, parentFile)); !os.IsNotExist(e) {
		t.Fatal("premature preference write")
	}
	if e := rememberParent(root, custom); e != nil {
		t.Fatal(e)
	}
	if p, e := selectedParent(root, ""); e != nil || p != custom {
		t.Fatal(p, e)
	}
	if e := rememberParent(root, root); e != nil {
		t.Fatal(e)
	}
	if p, e := selectedParent(root, ""); e != nil || p != root {
		t.Fatal(p, e)
	}
}
func TestInstallParentInvalid(t *testing.T) {
	for _, s := range []string{"", "relative/path", "a\x00b", t.TempDir() + "\npath", t.TempDir() + "\""} {
		if _, e := validateParent(s); e == nil {
			t.Fatalf("accepted %q", s)
		}
	}
	root := t.TempDir()
	fixtureFile(t, root, parentFile, "relative")
	if _, e := selectedParent(root, ""); e == nil {
		t.Fatal("invalid saved path accepted")
	}
	if _, e := selectedParent(root, root); e != nil {
		t.Fatal("explicit path should override invalid preference", e)
	}
}
func TestInstallTargetProtectsUnrelatedFiles(t *testing.T) {
	dir := filepath.Join(t.TempDir(), version)
	if e := validateInstallTarget(dir); e != nil {
		t.Fatal(e)
	}
	fixtureFile(t, dir, "important.txt", "keep me")
	if e := validateInstallTarget(dir); e == nil {
		t.Fatal("accepted foreign folder")
	}
	fixtureFile(t, dir, ".ready", version)
	if e := validateInstallTarget(dir); e == nil {
		t.Fatal("accepted marker only")
	}
	fixtureFile(t, dir, "app/package.json", `{"name":"other","version":"`+version+`","main":"electron/main.cjs"}`)
	if e := validateInstallTarget(dir); e == nil {
		t.Fatal("accepted other application")
	}
	fixtureFile(t, dir, "app/package.json", `{"name":"anikai-desktop","version":"`+version+`","main":"electron/main.cjs"}`)
	if e := validateInstallTarget(dir); e != nil {
		t.Fatal(e)
	}
	if b, e := os.ReadFile(filepath.Join(dir, "important.txt")); e != nil || string(b) != "keep me" {
		t.Fatal("changed files", e)
	}
}
func TestInstallTargetRejectsSymlink(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, version)
	if e := os.Symlink(t.TempDir(), target); e != nil {
		t.Skip(e)
	}
	if e := validateInstallTarget(target); e == nil {
		t.Fatal("accepted link")
	}
}
func TestChosenParentStageAndCommit(t *testing.T) {
	parent := filepath.Join(t.TempDir(), "Диск с пробелами", "ANIKAI")
	if e := os.MkdirAll(parent, 0755); e != nil {
		t.Fatal(e)
	}
	stage, e := os.MkdirTemp(parent, "anikai-stage-")
	if e != nil {
		t.Fatal(e)
	}
	fixtureFile(t, stage, "app/package.json", `{"name":"anikai-desktop","version":"`+version+`","main":"electron/main.cjs"}`)
	fixtureFile(t, stage, ".ready", version)
	fixtureFile(t, parent, "keep.txt", "unrelated")
	dir := filepath.Join(parent, version)
	if _, e := commitInstallation(stage, dir, false); e != nil {
		t.Fatal(e)
	}
	if e := validateInstallTarget(dir); e != nil {
		t.Fatal(e)
	}
	if b, e := os.ReadFile(filepath.Join(parent, "keep.txt")); e != nil || string(b) != "unrelated" {
		t.Fatal("parent changed", e)
	}
}
func TestGUIUsesSelectedFolder(t *testing.T) {
	b, e := os.ReadFile("setup-gui.ps1")
	if e != nil {
		t.Fatal(e)
	}
	s := string(b)
	for _, part := range []string{"FolderBrowserDialog", "$folder.Text=$picker.SelectedPath", "$env:ANIKAI_INSTALL_PARENT=$chosen", "$folder.Enabled=$false", "$browse.Enabled=$false", "$previousTarget=", "Join-Path $root 'runtime\\electron.exe'"} {
		if !strings.Contains(s, part) {
			t.Fatal("missing GUI wiring: ", part)
		}
	}
}

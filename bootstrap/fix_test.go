package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"unicode/utf16"
)

func TestPowerShellEncoding(t *testing.T) {
	s := "Привет 🎬\n$x='quoted'; \"double\""
	b, e := base64.StdEncoding.DecodeString(encodePS(s))
	if e != nil {
		t.Fatal(e)
	}
	r := make([]uint16, len(b)/2)
	for i := range r {
		r[i] = binary.LittleEndian.Uint16(b[i*2:])
	}
	if string(utf16.Decode(r)) != s {
		t.Fatal("wrong encoding")
	}
	script, e := os.ReadFile("setup-gui.ps1")
	if e != nil {
		t.Fatal(e)
	}
	if len(encodePS(string(script))) > 28000 {
		t.Fatal("Windows command line too long")
	}
}
func TestOfflineComponents(t *testing.T) {
	d := t.TempDir()
	t.Setenv("ANIKAI_COMPONENTS_DIR", d)
	fixtureFile(t, d, "example.tgz", "abc")
	var b bytes.Buffer
	if e := getComponent("https://invalid.invalid", "example.tgz", &b, 3); e != nil || b.String() != "abc" {
		t.Fatal(e, b.String())
	}
	if e := getComponent("https://invalid.invalid", "example.tgz", &b, 2); e == nil {
		t.Fatal("oversize accepted")
	}
	if e := getComponent("https://invalid.invalid", "missing.tgz", &b, 100); e == nil {
		t.Fatal("missing file accepted")
	}
	if e := getComponent("https://invalid.invalid", "../example.tgz", &b, 100); e == nil {
		t.Fatal("path accepted")
	}
}
func TestOfflineElectronIntegrity(t *testing.T) {
	d := t.TempDir()
	stage := t.TempDir()
	t.Setenv("ANIKAI_COMPONENTS_DIR", d)
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	f, e := z.Create("electron.exe")
	if e != nil {
		t.Fatal(e)
	}
	f.Write([]byte("fixture"))
	z.Close()
	fixtureFile(t, d, electronFile, b.String())
	fixtureFile(t, d, "SHASUMS256.txt", fmt.Sprintf("%x  %s\n", sha256.Sum256(b.Bytes()), electronFile))
	if e := fetchElectron(stage); e != nil {
		t.Fatal(e)
	}
	if v, e := os.ReadFile(filepath.Join(stage, "runtime", "electron.exe")); e != nil || string(v) != "fixture" {
		t.Fatal(e)
	}
	fixtureFile(t, d, electronFile, "tampered")
	if e := fetchElectron(t.TempDir()); e == nil {
		t.Fatal("tampering accepted")
	}
}
func TestReportFailedStartup(t *testing.T) {
	d := t.TempDir()
	var b bytes.Buffer
	if e := reportExisting(d, &b); e != nil {
		t.Fatal(e)
	}
	fixtureFile(t, d, "smoke-failed.txt", "failure")
	if e := reportExisting(d, &b); e == nil {
		t.Fatal("false success")
	}
}

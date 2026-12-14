package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPaths(t *testing.T) {
	root := t.TempDir()
	for _, s := range []string{"../evil", "/evil", "C:/evil", "a\\..\\evil", "NUL.txt", "foo/../x", "a. "} {
		if _, e := safePath(root, s); e == nil {
			t.Fatalf("accepted %s", s)
		}
	}
	if _, e := safePath(root, "src/main.tsx"); e != nil {
		t.Fatal(e)
	}
}
func TestHash(t *testing.T) {
	h := strings.Repeat("a", 64)
	if got, e := expectedHash([]byte(h+"  "+electronFile+"\n"), electronFile); e != nil || got != h {
		t.Fatal(got, e)
	}
	if _, e := expectedHash([]byte("bad  "+electronFile), electronFile); e == nil {
		t.Fatal("accepted bad hash")
	}
}
func TestEmbeddedProject(t *testing.T) {
	z, e := zip.NewReader(bytes.NewReader(project), int64(len(project)))
	if e != nil {
		t.Fatal(e)
	}
	d := t.TempDir()
	if e = unpack(z, d); e != nil {
		t.Fatal(e)
	}
	for _, p := range []string{"package.json", "dist/index.html", "electron/main.cjs", "dist/test-video.webm", "dist/boot.mjs", "dist/hls-test/master.m3u8", "dist/hls-test/low/seg00.ts", "dist/hls-test/high/seg00.ts"} {
		if _, e = os.Stat(filepath.Join(d, p)); e != nil {
			t.Fatal(e)
		}
	}
}

func TestHLSIntegrity(t *testing.T) {
	b := []byte("sample")
	h := sha512.Sum512(b)
	v := "sha512-" + base64.StdEncoding.EncodeToString(h[:])
	if e := verifyHLS(b, v); e != nil {
		t.Fatal(e)
	}
	if e := verifyHLS([]byte("tampered"), v); e == nil {
		t.Fatal("accepted tampering")
	}
}
func TestHLSExtraction(t *testing.T) {
	var b bytes.Buffer
	g := gzip.NewWriter(&b)
	w := tar.NewWriter(g)
	for _, name := range []string{"package/dist/hls.min.js", "package/LICENSE", "../../evil"} {
		v := []byte("fixture")
		if e := w.WriteHeader(&tar.Header{Name: name, Mode: 0644, Size: int64(len(v))}); e != nil {
			t.Fatal(e)
		}
		w.Write(v)
	}
	w.Close()
	g.Close()
	d := t.TempDir()
	if e := unpackHLS(b.Bytes(), d); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(d, "hls.min.js")); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(d, "HLS-LICENSE.txt")); e != nil {
		t.Fatal(e)
	}
}
func TestRedirectHosts(t *testing.T) {
	if permitted("evil.example", "github.com") || permitted("github.com", "registry.npmjs.org") || !permitted("release-assets.githubusercontent.com", "github.com") {
		t.Fatal("bad redirect policy")
	}
}

func TestReadyNeedsAllFiles(t *testing.T) {
	d := t.TempDir()
	os.WriteFile(filepath.Join(d, ".ready"), []byte(version), 0600)
	if ready(d) {
		t.Fatal("accepted missing installation")
	}
	for _, name := range requiredFiles {
		p := filepath.Join(d, filepath.FromSlash(name))
		os.MkdirAll(filepath.Dir(p), 0755)
		os.WriteFile(p, []byte("fixture"), 0600)
	}
	fixtureFile(t, d, "app/package.json", `{"version":"`+version+`","main":"electron/main.cjs"}`)
	if !ready(d) {
		t.Fatal("complete fixture not recognized")
	}
}

func TestSmokeOptionalMedia(t *testing.T) {
	var log bytes.Buffer
	if e := assessSmoke([]byte(`{"ok":true,"ui":true,"storage":true,"decoded":false,"errors":{"webm":"media error"}}`), nil, &log); e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(log.String(), "media error") || !strings.Contains(log.String(), "WARNING") {
		t.Fatal(log.String())
	}
}
func TestSmokeEssentialFailure(t *testing.T) {
	var log bytes.Buffer
	if e := assessSmoke([]byte(`{"ok":false,"ui":true,"storage":false}`), nil, &log); e == nil {
		t.Fatal("accepted storage failure")
	}
}
func TestSmokeExitReport(t *testing.T) {
	var log bytes.Buffer
	if e := assessSmoke([]byte(`{"error":"preload failed"}`), os.ErrInvalid, &log); e == nil || !strings.Contains(log.String(), "preload failed") {
		t.Fatal(e, log.String())
	}
}

func TestUnpackDASHLibrary(t *testing.T) {
	var b bytes.Buffer
	g := gzip.NewWriter(&b)
	w := tar.NewWriter(g)
	for _, name := range []string{"package/dist/modern/umd/dash.all.min.js", "package/LICENSE.md", "../../evil"} {
		v := []byte("fixture")
		if e := w.WriteHeader(&tar.Header{Name: name, Mode: 0644, Size: int64(len(v))}); e != nil {
			t.Fatal(e)
		}
		w.Write(v)
	}
	w.Close()
	g.Close()
	d := t.TempDir()
	if e := unpackLibrary(b.Bytes(), d, map[string]string{"package/dist/modern/umd/dash.all.min.js": "dash.all.min.js", "package/LICENSE.md": "DASH-LICENSE.txt"}); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(d, "dash.all.min.js")); e != nil {
		t.Fatal(e)
	}
}

func TestReadyRejectsWrongVersionAndMissingController(t *testing.T) {
	d := t.TempDir()
	for _, name := range requiredFiles {
		fixtureFile(t, d, name, "fixture")
	}
	fixtureFile(t, d, ".ready", version)
	fixtureFile(t, d, "app/package.json", `{"version":"5.9.0-beta.1","main":"electron/main.cjs"}`)
	if ready(d) {
		t.Fatal("wrong version accepted")
	}
	fixtureFile(t, d, "app/package.json", `{"version":"`+version+`","main":"electron/main.cjs"}`)
	if !ready(d) {
		t.Fatal("correct installation rejected")
	}
	if e := os.Remove(filepath.Join(d, "app/dist/controller.js")); e != nil {
		t.Fatal(e)
	}
	if ready(d) {
		t.Fatal("missing controller accepted")
	}
}

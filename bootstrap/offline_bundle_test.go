package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func writeFixture(t *testing.T, dir, name string, b []byte) {
	t.Helper()
	if e := os.WriteFile(filepath.Join(dir, name), b, 0600); e != nil {
		t.Fatal(e)
	}
}

// These synthetic components test the packer only. They are never published as a runtime.
func syntheticComponents(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	w, e := z.Create("electron.exe")
	if e != nil {
		t.Fatal(e)
	}
	w.Write([]byte("MZ test fixture"))
	if e = z.Close(); e != nil {
		t.Fatal(e)
	}
	b := buf.Bytes()
	writeFixture(t, dir, electronFile, b)
	writeFixture(t, dir, "SHASUMS256.txt", []byte(fmt.Sprintf("%x  %s\n", sha256.Sum256(b), electronFile)))
	for _, pkg := range []struct{ name, version, url, member string }{{"hls.js", hlsVersion, hlsTar, "package/dist/hls.min.js"}, {"dashjs", "5.2.1", bundleFiles[5].url, "package/dist/modern/umd/dash.all.min.js"}} {
		var bb bytes.Buffer
		gz := gzip.NewWriter(&bb)
		tw := tar.NewWriter(gz)
		license := "package/LICENSE"
		if pkg.name == "dashjs" {
			license = "package/LICENSE.md"
		}
		for _, path := range []string{pkg.member, license} {
			body := []byte("test fixture")
			if e = tw.WriteHeader(&tar.Header{Name: path, Mode: 0644, Size: int64(len(body))}); e != nil {
				t.Fatal(e)
			}
			tw.Write(body)
		}
		tw.Close()
		gz.Close()
		sum := sha512.Sum512(bb.Bytes())
		meta, _ := json.Marshal(map[string]any{"name": pkg.name, "version": pkg.version, "dist": map[string]string{"tarball": pkg.url, "integrity": "sha512-" + base64.StdEncoding.EncodeToString(sum[:])}})
		writeFixture(t, dir, pkg.name+"-"+pkg.version+".tgz", bb.Bytes())
		writeFixture(t, dir, pkg.name+"-"+pkg.version+".json", meta)
	}
	return dir
}
func TestOfflinePackRoundTrip(t *testing.T) {
	dir := syntheticComponents(t)
	if e := verifyBuildComponents(dir); e != nil {
		t.Fatal(e)
	}
	f, e := os.CreateTemp(t.TempDir(), "bundle")
	if e != nil {
		t.Fatal(e)
	}
	if e = packBundle(f, []byte("MZ template"), dir); e != nil {
		t.Fatal(e)
	}
	f.Close()
	b, e := openBundle(f.Name())
	if e != nil {
		t.Fatal(e)
	}
	defer b.Close()
	for _, c := range bundleFiles {
		var got bytes.Buffer
		if e = b.copy(c.name, &got, c.limit); e != nil {
			t.Fatal(e)
		}
		want, _ := os.ReadFile(filepath.Join(dir, c.name))
		if !bytes.Equal(got.Bytes(), want) {
			t.Fatal(c.name)
		}
	}
	if e = b.copy("missing", io.Discard, 100); e == nil {
		t.Fatal("accepted missing file")
	}
	if e = b.copy(electronFile, io.Discard, 1); e == nil {
		t.Fatal("ignored size bound")
	}
}
func TestOfflineRejectTruncatedFooter(t *testing.T) {
	dir := syntheticComponents(t)
	f, _ := os.CreateTemp(t.TempDir(), "bundle")
	if e := packBundle(f, []byte("MZ test"), dir); e != nil {
		t.Fatal(e)
	}
	st, _ := f.Stat()
	f.Truncate(st.Size() - 1)
	f.Close()
	if b, e := openBundle(f.Name()); e == nil {
		b.Close()
		t.Fatal("accepted truncated bundle")
	}
}
func TestOfflineRejectMissingDASH(t *testing.T) {
	dir := syntheticComponents(t)
	os.Remove(filepath.Join(dir, "dashjs-5.2.1.tgz"))
	if e := verifyBuildComponents(dir); e == nil {
		t.Fatal("accepted missing DASH")
	}
}
func TestOfflineRejectCorruptElectron(t *testing.T) {
	dir := syntheticComponents(t)
	writeFixture(t, dir, electronFile, []byte("corrupt"))
	if e := verifyBuildComponents(dir); e == nil {
		t.Fatal("accepted corrupt Electron")
	}
}
func TestOfflineRejectCorruptHLS(t *testing.T) {
	dir := syntheticComponents(t)
	writeFixture(t, dir, "hls.js-"+hlsVersion+".tgz", []byte("corrupt"))
	if e := verifyBuildComponents(dir); e == nil {
		t.Fatal("accepted corrupt HLS")
	}
}
func TestOfflineNoNetworkFallback(t *testing.T) {
	old := offlineOnly
	offlineOnly = "yes"
	defer func() { offlineOnly = old }()
	t.Setenv("ANIKAI_COMPONENTS_DIR", syntheticComponents(t))
	if e := getComponent("not a url", electronFile, io.Discard, 350<<20); e == nil {
		t.Fatal("test executable has no bundle: must fail without using env or network")
	}
}
func TestOfflineBuilderEndToEndFixture(t *testing.T) {
	dir := syntheticComponents(t)
	old := builderTemplate
	builderTemplate = []byte("MZ template fixture")
	defer func() { builderTemplate = old }()
	target := filepath.Join(t.TempDir(), "Offline Setup.exe")
	if e := buildOffline([]string{"--from-components", dir, "--output", target}); e != nil {
		t.Fatal(e)
	}
	b, e := openBundle(target)
	if e != nil {
		t.Fatal(e)
	}
	b.Close()
	if e = buildOffline([]string{"--from-components", dir, "--output", target}); e == nil {
		t.Fatal("overwrote output")
	}
}

func TestReuseExistingOfflineSetup(t *testing.T) {
	dir := syntheticComponents(t)
	f, e := os.CreateTemp(t.TempDir(), "setup-*.exe")
	if e != nil {
		t.Fatal(e)
	}
	if e = packBundle(f, []byte("MZ old template"), dir); e != nil {
		t.Fatal(e)
	}
	f.Close()
	out := t.TempDir()
	if e = extractBuildComponents(f.Name(), out); e != nil {
		t.Fatal(e)
	}
	if e = verifyBuildComponents(out); e != nil {
		t.Fatal(e)
	}
	for _, c := range bundleFiles {
		a, _ := os.ReadFile(filepath.Join(dir, c.name))
		b, _ := os.ReadFile(filepath.Join(out, c.name))
		if !bytes.Equal(a, b) {
			t.Fatal(c.name)
		}
	}
	if e = extractBuildComponents(f.Name(), out); e == nil {
		t.Fatal("overwrote existing files")
	}
	if e = extractBuildComponents(filepath.Join(out, "missing.exe"), t.TempDir()); e == nil {
		t.Fatal("accepted missing setup")
	}
}

func TestAdjacentOfflineSetupSelection(t *testing.T) {
	dir := t.TempDir()
	if adjacentSetup(dir) != "" || !emptyComponentCache(dir) {
		t.Fatal("unexpected files")
	}
	rc2 := filepath.Join(dir, "ANIKAI-6.0-RC2-Offline-Setup-x64.exe")
	rc3 := filepath.Join(dir, "ANIKAI-6.0-RC3-Offline-Setup-x64.exe")
	if e := os.WriteFile(rc2, []byte("fixture"), 0600); e != nil {
		t.Fatal(e)
	}
	if adjacentSetup(dir) != rc2 {
		t.Fatal("RC2 not selected")
	}
	if e := os.WriteFile(rc3, []byte("fixture"), 0600); e != nil {
		t.Fatal(e)
	}
	if adjacentSetup(dir) != rc3 {
		t.Fatal("RC3 not preferred")
	}
	if e := os.WriteFile(filepath.Join(dir, bundleFiles[0].name), []byte("fixture"), 0600); e != nil {
		t.Fatal(e)
	}
	if emptyComponentCache(dir) {
		t.Fatal("existing cache not detected")
	}
}

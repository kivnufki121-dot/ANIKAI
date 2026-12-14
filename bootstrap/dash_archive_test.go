package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"io"
	"os"
	"path/filepath"
	"testing"
)

type zeroStream struct{}

func (zeroStream) Read(p []byte) (int, error) { clear(p); return len(p), nil }
func largeDashFixture(t *testing.T, size int64) []byte {
	t.Helper()
	var b bytes.Buffer
	g, _ := gzip.NewWriterLevel(&b, gzip.BestSpeed)
	w := tar.NewWriter(g)
	if e := w.WriteHeader(&tar.Header{Name: "package/dist/large.map", Size: size, Mode: 0644}); e != nil {
		t.Fatal(e)
	}
	if _, e := io.CopyN(w, zeroStream{}, size); e != nil {
		t.Fatal(e)
	}
	for _, name := range []string{"package/dist/modern/umd/dash.all.min.js", "package/LICENSE.md"} {
		v := []byte("fixture")
		if e := w.WriteHeader(&tar.Header{Name: name, Size: int64(len(v)), Mode: 0644}); e != nil {
			t.Fatal(e)
		}
		if _, e := w.Write(v); e != nil {
			t.Fatal(e)
		}
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	if e := g.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}

var dashMembers = map[string]string{"package/dist/modern/umd/dash.all.min.js": "dash.all.min.js", "package/LICENSE.md": "DASH-LICENSE.txt"}

func TestDashArchiveAboveOldLimit(t *testing.T) {
	d := t.TempDir()
	if e := unpackLibrary(largeDashFixture(t, 132<<20), d, dashMembers); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(d, "DASH-LICENSE.txt")); e != nil {
		t.Fatal(e)
	}
}
func TestDashArchiveRejectsOversize(t *testing.T) {
	if e := unpackLibrary(largeDashFixture(t, 257<<20), t.TempDir(), dashMembers); e == nil {
		t.Fatal("accepted oversized archive")
	}
}
func TestDashArchiveRejectsBrokenGzip(t *testing.T) {
	b := largeDashFixture(t, 1024)
	if e := unpackLibrary(b[:len(b)-5], t.TempDir(), dashMembers); e == nil {
		t.Fatal("accepted truncated gzip")
	}
}
func TestBuildCacheRedownloadsOnlyBadPair(t *testing.T) {
	dir := syntheticComponents(t)
	good := syntheticComponents(t)
	writeFixture(t, dir, bundleFiles[5].name, []byte("broken"))
	var calls []string
	if e := ensureBuildComponents(dir, func(d string, c struct {
		name, url string
		limit     int64
	}) error {
		calls = append(calls, c.name)
		b, e := os.ReadFile(filepath.Join(good, c.name))
		if e != nil {
			return e
		}
		return os.WriteFile(filepath.Join(d, c.name), b, 0600)
	}); e != nil {
		t.Fatal(e)
	}
	if len(calls) != 2 || calls[0] != bundleFiles[4].name || calls[1] != bundleFiles[5].name {
		t.Fatal(calls)
	}
}

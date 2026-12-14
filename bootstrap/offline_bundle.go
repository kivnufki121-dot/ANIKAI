package main

import (
	"archive/zip"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// Offline-only build refuses to download anything even if its payload is missing.
var offlineOnly = "no"

const bundleMagic = "ANIKAI-OFFLINE01" // exactly 16 bytes
const bundleFooterSize = 24
const bundleMaxSize int64 = 512 << 20

var bundleFiles = []struct {
	name, url string
	limit     int64
}{
	{"SHASUMS256.txt", electronBase + "SHASUMS256.txt", 1 << 20},
	{electronFile, electronBase + electronFile, 350 << 20},
	{"hls.js-" + hlsVersion + ".json", hlsMetadata, 2 << 20},
	{"hls.js-" + hlsVersion + ".tgz", hlsTar, 64 << 20},
	{"dashjs-5.2.1.json", "https://registry.npmjs.org/dashjs/5.2.1", 2 << 20},
	{"dashjs-5.2.1.tgz", "https://registry.npmjs.org/dashjs/-/dashjs-5.2.1.tgz", 64 << 20},
}

type embeddedBundle struct {
	f     *os.File
	files map[string]*zip.File
}

func (b *embeddedBundle) Close() error { return b.f.Close() }
func openBundle(exe string) (_ *embeddedBundle, retErr error) {
	f, e := os.Open(exe)
	if e != nil {
		return nil, e
	}
	defer func() {
		if retErr != nil {
			f.Close()
		}
	}()
	st, e := f.Stat()
	if e != nil {
		return nil, e
	}
	if st.Size() < bundleFooterSize {
		return nil, errors.New("offline package is missing")
	}
	footer := make([]byte, bundleFooterSize)
	if _, e = f.ReadAt(footer, st.Size()-bundleFooterSize); e != nil {
		return nil, e
	}
	if string(footer[:16]) != bundleMagic {
		return nil, errors.New("offline package is missing: do not use the unassembled template")
	}
	n := int64(binary.LittleEndian.Uint64(footer[16:]))
	if n <= 0 || n > bundleMaxSize || n > st.Size()-bundleFooterSize-2 {
		return nil, errors.New("invalid offline bundle size")
	}
	z, e := zip.NewReader(io.NewSectionReader(f, st.Size()-bundleFooterSize-n, n), n)
	if e != nil {
		return nil, e
	}
	if len(z.File) != len(bundleFiles) {
		return nil, errors.New("incorrect offline component count")
	}
	b := &embeddedBundle{f: f, files: map[string]*zip.File{}}
	for _, x := range z.File {
		var limit int64
		for _, want := range bundleFiles {
			if x.Name == want.name {
				limit = want.limit
				break
			}
		}
		if limit == 0 || x.Method != zip.Store || x.UncompressedSize64 == 0 || x.UncompressedSize64 > uint64(limit) || !x.Mode().IsRegular() || b.files[x.Name] != nil {
			return nil, fmt.Errorf("invalid offline component: %s", x.Name)
		}
		b.files[x.Name] = x
	}
	return b, nil
}
func (b *embeddedBundle) copy(name string, w io.Writer, max int64) error {
	f := b.files[name]
	if f == nil || f.UncompressedSize64 > uint64(max) || max <= 0 {
		return fmt.Errorf("missing or oversized embedded component: %s", name)
	}
	r, e := f.Open()
	if e != nil {
		return e
	}
	defer r.Close()
	n, e := io.Copy(w, io.LimitReader(r, max+1))
	if e != nil {
		return e
	}
	if n != int64(f.UncompressedSize64) || n > max {
		return errors.New("embedded component size mismatch")
	}
	return nil
}
func copySelfComponent(name string, w io.Writer, max int64) error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	b, e := openBundle(exe)
	if e != nil {
		return e
	}
	defer b.Close()
	return b.copy(name, w, max)
}

// ZIP members are already compressed upstream. Store them without recompression.
func packBundle(out *os.File, template []byte, dir string) error {
	if len(template) < 2 || string(template[:2]) != "MZ" {
		return errors.New("invalid Windows installer template")
	}
	if _, e := out.Write(template); e != nil {
		return e
	}
	start, e := out.Seek(0, io.SeekCurrent)
	if e != nil {
		return e
	}
	z := zip.NewWriter(out)
	for _, c := range bundleFiles {
		p := filepath.Join(dir, c.name)
		f, e := os.Open(p)
		if e != nil {
			return e
		}
		st, e := f.Stat()
		if e != nil || !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > c.limit {
			f.Close()
			return fmt.Errorf("invalid build input: %s", c.name)
		}
		w, e := z.CreateHeader(&zip.FileHeader{Name: c.name, Method: zip.Store})
		if e != nil {
			f.Close()
			return e
		}
		n, e := io.Copy(w, io.LimitReader(f, c.limit+1))
		f.Close()
		if e != nil {
			return e
		}
		if n != st.Size() || n > c.limit {
			return errors.New("component changed during packaging")
		}
	}
	if e := z.Close(); e != nil {
		return e
	}
	end, e := out.Seek(0, io.SeekCurrent)
	if e != nil {
		return e
	}
	n := end - start
	if n <= 0 || n > bundleMaxSize {
		return errors.New("offline bundle exceeds size limit")
	}
	footer := make([]byte, bundleFooterSize)
	copy(footer, bundleMagic)
	binary.LittleEndian.PutUint64(footer[16:], uint64(n))
	_, e = out.Write(footer)
	return e
}

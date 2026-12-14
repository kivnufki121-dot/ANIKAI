package main

import (
	"archive/zip"
	"bytes"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestBundledApplicationMatchesDirectBuild(t *testing.T) {
	z, err := zip.NewReader(bytes.NewReader(project), int64(len(project)))
	if err != nil {
		t.Fatal(err)
	}
	files := make(map[string]*zip.File)
	for _, f := range z.File {
		files[f.Name] = f
	}
	root := "../direct-app"
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		key := filepath.ToSlash(rel)
		f := files[key]
		if f == nil {
			t.Fatalf("missing %s; run go generate", key)
		}
		r, err := f.Open()
		if err != nil {
			return err
		}
		defer r.Close()
		inZip, err := io.ReadAll(r)
		if err != nil {
			return err
		}
		disk, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if !bytes.Equal(inZip, disk) {
			t.Fatalf("outdated %s; run go generate", key)
		}
		delete(files, key)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 0 {
		t.Fatal("obsolete files in installer payload")
	}
}

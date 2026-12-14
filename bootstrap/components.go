package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// Offline mode is explicit; the user must obtain official packages and matching checksum metadata independently.
// Never fall back to the network in offline mode.
func getComponent(url, name string, w io.Writer, max int64) error {
	if offlineOnly == "yes" {
		return copySelfComponent(name, w, max)
	}
	dir := os.Getenv("ANIKAI_COMPONENTS_DIR")
	if dir == "" {
		return get(url, w, max)
	}
	if !filepath.IsAbs(dir) {
		return fmt.Errorf("ANIKAI_COMPONENTS_DIR must be absolute")
	}
	if filepath.Base(name) != name {
		return fmt.Errorf("invalid component name")
	}
	p := filepath.Join(dir, name)
	f, e := os.Open(p)
	if e != nil {
		return fmt.Errorf("offline component %s: %w", name, e)
	}
	defer f.Close()
	st, e := f.Stat()
	if e != nil {
		return e
	}
	if !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > max {
		return fmt.Errorf("invalid offline component size: %s", name)
	}
	n, e := io.Copy(w, io.LimitReader(f, max+1))
	if e != nil {
		return e
	}
	if n != st.Size() || n > max {
		return fmt.Errorf("offline component changed or too large: %s", name)
	}
	return nil
}

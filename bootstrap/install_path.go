package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

const parentFile = "install-parent.txt"

// The chosen parent contains a dedicated version folder; never replace the parent itself.
func validateParent(raw string) (string, error) {
	if raw == "" || strings.ContainsAny(raw, "\x00\r\n\t\"") || !filepath.IsAbs(raw) {
		return "", errors.New("choose an absolute local installation folder")
	}
	if runtime.GOOS == "windows" {
		volume := filepath.VolumeName(raw)
		if len(volume) != 2 || volume[1] != ':' || !((volume[0] >= 'A' && volume[0] <= 'Z') || (volume[0] >= 'a' && volume[0] <= 'z')) {
			return "", errors.New("choose a local drive (for example D:\\Games\\ANIKAI)")
		}
		for _, part := range strings.FieldsFunc(raw[2:], func(r rune) bool { return r == '\\' || r == '/' }) {
			if strings.ContainsAny(part, `<>:|?*`) {
				return "", errors.New("invalid folder name")
			}
			if _, err := safePath("unused", part); err != nil {
				return "", err
			}
		}
	}
	return filepath.Clean(raw), nil
}

func selectedParent(root, explicit string) (string, error) {
	if explicit != "" {
		return validateParent(explicit)
	}
	b, err := os.ReadFile(filepath.Join(root, parentFile))
	if os.IsNotExist(err) {
		return validateParent(root)
	}
	if err != nil {
		return "", err
	}
	return validateParent(string(b))
}

func rememberParent(root, parent string) error {
	parent, err := validateParent(parent)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(root, "install-parent-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(parent)
	if ce := f.Close(); err == nil {
		err = ce
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(root, parentFile))
}

// Existing targets must be recognized as this application's version, even in Repair.
// This prevents renaming arbitrary folders when the user selects a different disk.
func validateInstallTarget(dir string) error {
	st, err := os.Lstat(dir)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return errors.New("installation target is not a regular directory")
	}
	b, err := os.ReadFile(filepath.Join(dir, ".ready"))
	if err != nil || string(b) != version {
		return fmt.Errorf("destination exists but is not a recognized ANIKAI installation: %s; choose another folder", dir)
	}
	var pkg struct{ Name, Version, Main string }
	b, err = os.ReadFile(filepath.Join(dir, "app", "package.json"))
	if err != nil || json.Unmarshal(b, &pkg) != nil || pkg.Name != "anikai-desktop" || pkg.Version != version || pkg.Main != "electron/main.cjs" {
		return errors.New("destination is not a recognized ANIKAI application; choose another folder")
	}
	return nil
}

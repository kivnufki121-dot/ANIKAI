package main

import (
	"os"
	"strings"
	"testing"
)

func TestWizardProgressStages(t *testing.T) {
	cases := []struct {
		log string
		n   int
	}{{"", 0}, {"[1/4] Extracting", 10}, {"[1/4] Extracting\n[2/4] Downloading", 25}, {"[3/4] Downloading", 55}, {"[4/4] Testing", 80}, {"[4/4] Testing\nVerified components saved to D:\\ANIKAI", 95}, {"[4/4] Testing\nERROR: failed", 80}}
	for _, c := range cases {
		n, label := wizardProgress(c.log)
		if n != c.n || label == "" || n >= 100 {
			t.Fatal(c, n, label)
		}
	}
}
func TestNativeWizardWiring(t *testing.T) {
	b, e := os.ReadFile("gui_windows.go")
	if e != nil {
		t.Fatal(e)
	}
	s := string(b)
	for _, x := range []string{`"SHBrowseForFolderW"`, `"EDIT", parent, idPath`, `"ANIKAI_INSTALL_PARENT="+p`, `w.chosen = p`, `w.updatePath()`, `"--"+mode+"-worker"`, `w.busy(true)`, `w.busy(false)`, `makeShortcuts(dir, w.previous)`, `w.start("launch", "")`} {
		if !strings.Contains(s, x) {
			t.Fatal("missing native wiring", x)
		}
	}
	if strings.Contains(strings.ToLower(s), "powershell") {
		t.Fatal("native window depends on PowerShell")
	}
}

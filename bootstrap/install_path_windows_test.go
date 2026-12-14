package main

import "testing"

func TestWindowsCustomDrivePaths(t *testing.T) {
	for _, s := range []string{`D:\Games\ANIKAI`, `E:\Аниме и сериалы\ANIKAI`, `D:\`} {
		if _, e := validateParent(s); e != nil {
			t.Fatal(s, e)
		}
	}
	for _, s := range []string{`D:relative`, `\\host\share`, `D:\folder.`, `D:\NUL`, `D:\a:stream`, `D:\..\Windows`} {
		if _, e := validateParent(s); e == nil {
			t.Fatal("accepted", s)
		}
	}
}

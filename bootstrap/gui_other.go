//go:build !windows

package main

import "errors"

func startGUI() error     { return errors.New("Windows only") }
func showGUIError(string) {}

//go:build offlinebuilder

package main

import _ "embed"

//go:embed offline-template.exe
var offlineTemplate []byte

func init() { builderTemplate = offlineTemplate }

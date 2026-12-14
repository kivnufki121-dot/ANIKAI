package main

import (
	"encoding/base64"
	"encoding/binary"
	"unicode/utf16"
)

// Windows PowerShell -EncodedCommand consumes UTF-16LE, not shell-escaped text.
func encodePS(s string) string {
	u := utf16.Encode([]rune(s))
	b := make([]byte, len(u)*2)
	for i, v := range u {
		binary.LittleEndian.PutUint16(b[i*2:], v)
	}
	return base64.StdEncoding.EncodeToString(b)
}

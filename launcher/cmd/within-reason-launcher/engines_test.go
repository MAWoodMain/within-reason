package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestDesktopEngines(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	for _, v := range []string{"2026.01", "2026.09"} {
		bin := filepath.Join(data, "engine", "recoil_"+v, "spring")
		if runtime.GOOS == "windows" {
			bin += ".exe"
		}
		if err := os.MkdirAll(filepath.Dir(bin), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(bin, []byte("placeholder"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	got := desktopEngines([]string{filepath.Join(root, "missing"), root, data, filepath.Join(data, "engine")})
	if len(got) != 2 || got[0].Version != "2026.09" || got[0].Data != data {
		t.Fatal(got)
	}
	got = desktopEngines([]string{filepath.Join(data, "engine", "recoil_2026.01")})
	if len(got) != 1 || got[0].Version != "2026.01" {
		t.Fatal(got)
	}
}

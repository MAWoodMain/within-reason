package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"within-reason/launcher/internal/uri"
)

func TestCleanupPreservesUnrelatedFiles(t *testing.T) {
	home := t.TempDir()
	for _, key := range []string{"HOME", "XDG_DATA_HOME", "LOCALAPPDATA", "USERPROFILE"} {
		t.Setenv(key, home)
	}
	target, err := defaultSelfInstallPath(runtime.GOOS)
	if err != nil {
		t.Fatal(err)
	}
	write := func(file, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(target, "unrelated")
	entry, err := uri.LinuxDesktopEntryPath()
	if err != nil {
		t.Fatal(err)
	}
	write(entry, "custom")
	if err := removeStandalone(); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(target); string(data) != "unrelated" {
		t.Fatal("unexpected executable modified")
	}
	if data, _ := os.ReadFile(entry); string(data) != "custom" {
		t.Fatal("custom entry modified")
	}
	if runtime.GOOS == "linux" {
		content, err := uri.RenderLinuxDesktopEntry(target)
		if err != nil {
			t.Fatal(err)
		}
		write(entry, content)
		if err := removeStandalone(); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(entry); !os.IsNotExist(err) {
			t.Fatal("standard entry left behind")
		}
	}
}

func TestCleanupRecognizesStrippedLauncher(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "within-reason-launcher")
	if runtime.GOOS == "windows" {
		target += ".exe"
	}
	cmd := exec.Command("go", "build", "-buildvcs=false", "-trimpath", "-ldflags=-s -w", "-o", target, ".")
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("build launcher: %v: %s", err, output)
	}
	if runtime.GOOS == "linux" {
		link := filepath.Join(dir, "link")
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
		if err := removeLauncherBinary(link); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(link); err != nil {
			t.Fatal("launcher symlink should be preserved")
		}
	}
	if err := removeLauncherBinary(target); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("standard launcher left behind")
	}
}

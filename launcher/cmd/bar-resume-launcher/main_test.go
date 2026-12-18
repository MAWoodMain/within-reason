package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"bar-resume/launcher/internal/launch"
)

func createFakeBarInstall(t *testing.T, engineVersion string) string {
	t.Helper()
	root := t.TempDir()
	engineDir := filepath.Join(root, "engine", "recoil_"+engineVersion)
	if err := os.MkdirAll(engineDir, 0o755); err != nil {
		t.Fatalf("mkdir engineDir: %v", err)
	}
	springName := "spring"
	prName := "pr-downloader"
	if runtime.GOOS == "windows" {
		springName = "spring.exe"
		prName = "pr-downloader.exe"
	}
	if err := os.WriteFile(filepath.Join(engineDir, springName), []byte("stub"), 0o755); err != nil {
		t.Fatalf("write spring stub: %v", err)
	}
	if err := os.WriteFile(filepath.Join(engineDir, prName), []byte("stub"), 0o755); err != nil {
		t.Fatalf("write pr-downloader stub: %v", err)
	}
	return root
}

func TestSetBarDirAndCheck(t *testing.T) {
	barDir := createFakeBarInstall(t, "2026.09.03")
	cfgPath := filepath.Join(t.TempDir(), "config.json")

	var stdout, stderr bytes.Buffer
	code := run([]string{"set-bar-dir", barDir, "--config", cfgPath}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("set-bar-dir failed (code=%d): stderr=%s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), barDir) {
		t.Errorf("set-bar-dir stdout missing barDir: %s", stdout.String())
	}

	stdout.Reset()
	stderr.Reset()
	code = run([]string{"check", "2026.09.03", "--config", cfgPath}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("check failed (code=%d): stderr=%s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), barDir) || !strings.Contains(stdout.String(), "recoil_2026.09.03") {
		t.Errorf("check stdout unexpected:\n%s", stdout.String())
	}

	// Missing engine version must fail non-zero with clear message + installed list
	stdout.Reset()
	stderr.Reset()
	code = run([]string{"check", "2025.01.01", "--config", cfgPath}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("expected non-zero exit for missing engine version")
	}
	if !strings.Contains(stderr.String(), "2025.01.01") || !strings.Contains(stderr.String(), "2026.09.03") {
		t.Errorf("expected clear missing engine message, got:\n%s", stderr.String())
	}
}

func TestJoin_SubcommandAndDirectURI_WithTrailingFlags(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell stub test is Unix-specific")
	}

	barDir := createFakeBarInstall(t, "2026.09.03")
	tmp := t.TempDir()
	captureFile := filepath.Join(tmp, "captured.txt")
	fakeEngine := filepath.Join(tmp, "fake-spring.sh")
	engineScript := "#!/bin/sh\n{\n  echo \"DATADIR=$SPRING_DATADIR\"\n  echo \"ARGS=$*\"\n  cat \"$5\"\n} > \"" + captureFile + "\"\n"
	if err := os.WriteFile(fakeEngine, []byte(engineScript), 0o755); err != nil {
		t.Fatalf("write fake engine: %v", err)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/rooms/room42/launch" || r.URL.Query().Get("token") != "tok99" {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(launch.LaunchPayload{
			EngineVersion: "2026.09.03",
			GameType:      "Beyond All Reason test-1",
			MapName:       "Kings Assault v1.3",
			HostIP:        "127.0.0.1",
			HostPort:      8452,
			MyPlayerName:  "Alice",
			MyPasswd:      "pw123",
		})
	}))
	defer srv.Close()

	joinURI, err := launch.BuildJoinURI(srv.URL, "room42", "tok99")
	if err != nil {
		t.Fatalf("BuildJoinURI: %v", err)
	}

	// 1. Explicit `join <uri> <flags...>` (flags AFTER positional URI)
	isolated1 := filepath.Join(tmp, "iso1")
	var stdout, stderr bytes.Buffer
	code := run([]string{
		"join", joinURI,
		"--bar-dir", barDir,
		"--isolated-dir", isolated1,
		"--engine-bin", fakeEngine,
		"--skip-download",
		"--wait",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("join failed (code=%d): stderr=%s", code, stderr.String())
	}

	captured, err := os.ReadFile(captureFile)
	if err != nil {
		t.Fatalf("read captured engine invocation: %v", err)
	}
	text := string(captured)
	if !strings.Contains(text, "DATADIR="+isolated1+":"+barDir) {
		t.Errorf("unexpected SPRING_DATADIR:\n%s", text)
	}
	if !strings.Contains(text, "MyPlayerName=Alice;") || !strings.Contains(text, "MyPasswd=pw123;") {
		t.Errorf("missing script.txt fields:\n%s", text)
	}

	// 2. Direct URI invocation `bar-resume-launcher <uri> <flags...>`
	isolated2 := filepath.Join(tmp, "iso2")
	stdout.Reset()
	stderr.Reset()
	code = run([]string{
		joinURI,
		"--bar-dir", barDir,
		"--isolated-dir", isolated2,
		"--engine-bin", fakeEngine,
		"--skip-download",
		"--wait",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("direct URI join failed (code=%d): stderr=%s", code, stderr.String())
	}
	if _, err := os.Stat(filepath.Join(isolated2, "script.txt")); err != nil {
		t.Fatalf("expected script.txt in %s: %v", isolated2, err)
	}
}

func TestInstallURI_LinuxIsolated(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux-only test")
	}

	tmp := t.TempDir()
	xdgDir := filepath.Join(tmp, "xdg")
	binDir := filepath.Join(tmp, "bin")
	if err := os.MkdirAll(binDir, 0o755); err != nil {
		t.Fatalf("mkdir binDir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(binDir, "xdg-mime"), []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatalf("write fake xdg-mime: %v", err)
	}

	t.Setenv("XDG_DATA_HOME", xdgDir)
	t.Setenv("HOME", filepath.Join(tmp, "home"))
	t.Setenv("PATH", binDir)

	var stdout, stderr bytes.Buffer
	code := run([]string{"install-uri", "--exe", "/tmp/my-launcher"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("install-uri failed (code=%d): stderr=%s", code, stderr.String())
	}

	desktopFile := filepath.Join(xdgDir, "applications", "bar-resume-launcher.desktop")
	if _, err := os.Stat(desktopFile); err != nil {
		t.Fatalf("expected desktop entry at %s: %v", desktopFile, err)
	}
}

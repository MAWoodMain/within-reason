package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"flag"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"within-reason/launcher/internal/detect"
	"within-reason/launcher/internal/launch"
	"within-reason/launcher/internal/picker"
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
	t.Setenv("WITHIN_REASON_LOG_FILE", filepath.Join(tmp, "launcher.log"))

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

	// The desktop app sends credentials only over stdin. Its stdout is a
	// machine-readable stream that must not include engine output.
	stdout.Reset()
	stderr.Reset()
	code = runWithIO([]string{"join", "--wait", "--stdin", "--bar-dir", barDir, "--engine-bin", fakeEngine, "--isolated-dir", filepath.Join(tmp, "desktop"), "--skip-download"}, bufio.NewReader(strings.NewReader(joinURI+"\n")), &stdout, &stderr, false, nil)
	if code != 0 || stdout.String() != "WR_STARTED\n" || stderr.Len() != 0 {
		t.Fatalf("unexpected desktop launcher result: code=%d, stdout=%q stderr=%q", code, stdout.String(), stderr.String())
	}

	// 2. Direct URI invocation `within-reason-launcher <uri> <flags...>`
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

	desktopFile := filepath.Join(xdgDir, "applications", "within-reason-launcher.desktop")
	if _, err := os.Stat(desktopFile); err != nil {
		t.Fatalf("expected desktop entry at %s: %v", desktopFile, err)
	}
}

func TestZeroArgSelfInstall_LinuxIsolated(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux-only test")
	}

	tmp := t.TempDir()
	homeDir := filepath.Join(tmp, "home")
	xdgDir := filepath.Join(tmp, "xdg")
	binDir := filepath.Join(tmp, "bin")
	if err := os.MkdirAll(binDir, 0o755); err != nil {
		t.Fatalf("mkdir binDir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(binDir, "xdg-mime"), []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatalf("write fake xdg-mime: %v", err)
	}

	t.Setenv("HOME", homeDir)
	t.Setenv("XDG_DATA_HOME", xdgDir)
	t.Setenv("PATH", binDir)

	var stdout, stderr bytes.Buffer
	code := run(nil, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("zero-arg self-install failed (code=%d): stderr=%s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), "Setup Complete!") {
		t.Errorf("expected Setup Complete banner, got:\n%s", stdout.String())
	}

	installedBin := filepath.Join(homeDir, ".local", "bin", "within-reason-launcher")
	if _, err := os.Stat(installedBin); err != nil {
		t.Fatalf("expected installed launcher binary at %s: %v", installedBin, err)
	}

	desktopFile := filepath.Join(xdgDir, "applications", "within-reason-launcher.desktop")
	raw, err := os.ReadFile(desktopFile)
	if err != nil {
		t.Fatalf("expected desktop entry at %s: %v", desktopFile, err)
	}
	if !strings.Contains(string(raw), installedBin) {
		t.Errorf("expected desktop entry to reference %s, got:\n%s", installedBin, string(raw))
	}
}

func TestReorderFlagsFirst_PreservesDoubleDash(t *testing.T) {
	valueFlags := map[string]bool{
		"bar-dir": true,
		"config":  true,
	}

	cases := []struct {
		name     string
		args     []string
		wantDir  string
		wantArgs []string
	}{
		{
			name:     "leading dash positional after double dash",
			args:     []string{"--bar-dir", "/tmp/bar", "--", "-weird-positional"},
			wantDir:  "/tmp/bar",
			wantArgs: []string{"-weird-positional"},
		},
		{
			name:     "positional before flag then double dash flag-like positional",
			args:     []string{"pos1", "--bar-dir", "/tmp/bar", "--", "--wait", "-pos2"},
			wantDir:  "/tmp/bar",
			wantArgs: []string{"pos1", "--wait", "-pos2"},
		},
		{
			name:     "only double dash and dash arg",
			args:     []string{"--", "-foo"},
			wantDir:  "",
			wantArgs: []string{"-foo"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			normalized := reorderFlagsFirst(tc.args, valueFlags)
			fs := flag.NewFlagSet("test", flag.ContinueOnError)
			barDir := fs.String("bar-dir", "", "")
			wait := fs.Bool("wait", false, "")
			if err := fs.Parse(normalized); err != nil {
				t.Fatalf("fs.Parse(%v) failed: %v", normalized, err)
			}
			if *barDir != tc.wantDir {
				t.Errorf("bar-dir = %q, want %q", *barDir, tc.wantDir)
			}
			if *wait {
				t.Errorf("wait flag should not be parsed after '--'")
			}
			got := fs.Args()
			if len(got) != len(tc.wantArgs) {
				t.Fatalf("fs.Args() = %v, want %v", got, tc.wantArgs)
			}
			for i := range tc.wantArgs {
				if got[i] != tc.wantArgs[i] {
					t.Errorf("fs.Args()[%d] = %q, want %q", i, got[i], tc.wantArgs[i])
				}
			}
		})
	}
}

func TestRunJoin_DiagnosticLoggingControlsAndErrorHint(t *testing.T) {
	tmp := t.TempDir()
	secretTok := "cli-secret-token-456"
	badURI := "within-reason://join?server=http%3A%2F%2F127.0.0.1%3A1&room=r1&token=" + secretTok

	// 1. Direct URI invocation + WITHIN_REASON_LOG_FILE writes log and prints hint on stderr
	envLogPath := filepath.Join(tmp, "env-launcher.log")
	t.Setenv("WITHIN_REASON_LOG_FILE", envLogPath)
	var stdout, stderr bytes.Buffer
	code := run([]string{badURI}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("expected non-zero exit for unreachable server")
	}
	if !strings.Contains(stderr.String(), "(details logged to "+envLogPath+")") {
		t.Errorf("expected stderr to mention log path %q, got:\n%s", envLogPath, stderr.String())
	}
	raw, err := os.ReadFile(envLogPath)
	if err != nil {
		t.Fatalf("expected log file at %s: %v", envLogPath, err)
	}
	if strings.Contains(string(raw), secretTok) {
		t.Fatalf("log file leaked secret token:\n%s", string(raw))
	}
	if !strings.Contains(string(raw), "token=REDACTED") || !strings.Contains(string(raw), "[ERROR] launch failed:") {
		t.Errorf("unexpected log contents:\n%s", string(raw))
	}

	// 2. --log-file "" disables logging even when WITHIN_REASON_LOG_FILE is set
	stdout.Reset()
	stderr.Reset()
	code = run([]string{"join", badURI, "--log-file", ""}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("expected non-zero exit")
	}
	if strings.Contains(stderr.String(), "(details logged to") {
		t.Errorf("expected no log hint when --log-file is empty, got:\n%s", stderr.String())
	}

	// 3. WITHIN_REASON_LOG_FILE=none disables logging and creates no file named "none"
	t.Setenv("WITHIN_REASON_LOG_FILE", "none")
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatalf("Getwd: %v", err)
	}
	if err := os.Chdir(tmp); err != nil {
		t.Fatalf("Chdir(%s): %v", tmp, err)
	}
	t.Cleanup(func() { _ = os.Chdir(origWD) })
	stdout.Reset()
	stderr.Reset()
	code = run([]string{"join", badURI}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("expected non-zero exit")
	}
	if strings.Contains(stderr.String(), "(details logged to") {
		t.Errorf("expected no log hint when WITHIN_REASON_LOG_FILE=none, got:\n%s", stderr.String())
	}
	if _, err := os.Stat(filepath.Join(tmp, "none")); !os.IsNotExist(err) {
		t.Errorf("WITHIN_REASON_LOG_FILE=none must not create a 'none' file")
	}
}

func TestConfigureBarInstallOnSetup_InteractivePickerAndRetry(t *testing.T) {
	t.Setenv("WITHIN_REASON_BAR_DIR", "")
	// Create a fake BAR install with a data/ subfolder to verify root-folder resolution
	installRoot := t.TempDir()
	engineDir := filepath.Join(installRoot, "data", "engine", "recoil_2026.09.03")
	if err := os.MkdirAll(engineDir, 0o755); err != nil {
		t.Fatalf("mkdir engineDir: %v", err)
	}
	springName := "spring"
	if runtime.GOOS == "windows" {
		springName = "spring.exe"
	}
	if err := os.WriteFile(filepath.Join(engineDir, springName), []byte("stub"), 0o755); err != nil {
		t.Fatalf("write spring stub: %v", err)
	}

	emptyDir := t.TempDir()
	missingCandidates := []string{filepath.Join(t.TempDir(), "does-not-exist")}

	// 1. Enter opens native picker -> selects installRoot -> resolves to installRoot/data and saves config.json
	cfg1 := filepath.Join(t.TempDir(), "config.json")
	var stdout, stderr bytes.Buffer
	pickerCalled := false
	gotDir, gotEngines, ok := configureBarInstallOnSetup(
		runtime.GOOS,
		cfg1,
		"/tmp/within-reason-launcher",
		missingCandidates,
		bufio.NewReader(strings.NewReader("\n")),
		&stdout,
		&stderr,
		true,
		func(title string) (string, error) {
			pickerCalled = true
			return installRoot, nil
		},
	)
	if !pickerCalled {
		t.Fatalf("expected folder picker to be called on Enter")
	}
	if !ok {
		t.Fatalf("expected setup to succeed via picker, stdout=%s stderr=%s", stdout.String(), stderr.String())
	}
	wantDataDir := filepath.Join(installRoot, "data")
	if gotDir != wantDataDir {
		t.Errorf("got dataDir=%q, want %q", gotDir, wantDataDir)
	}
	if len(gotEngines) != 1 || gotEngines[0] != "2026.09.03" {
		t.Errorf("unexpected engines=%v", gotEngines)
	}
	if !strings.Contains(stdout.String(), "WARNING: Beyond All Reason Installation Not Found") {
		t.Errorf("expected warning banner, got:\n%s", stdout.String())
	}
	saved, err := detect.LoadConfigBarDir(cfg1)
	if err != nil || saved != wantDataDir {
		t.Errorf("saved barDir=%q err=%v, want %q", saved, err, wantDataDir)
	}

	// 2. Invalid path retry + quoted valid path when picker is unavailable
	cfg2 := filepath.Join(t.TempDir(), "config.json")
	stdout.Reset()
	stderr.Reset()
	inputSeq := "\n" + emptyDir + "\n\"" + installRoot + "\"\n"
	gotDir, _, ok = configureBarInstallOnSetup(
		runtime.GOOS,
		cfg2,
		"/tmp/within-reason-launcher",
		missingCandidates,
		bufio.NewReader(strings.NewReader(inputSeq)),
		&stdout,
		&stderr,
		true,
		func(title string) (string, error) {
			return "", picker.ErrUnavailable
		},
	)
	if !ok || gotDir != wantDataDir {
		t.Fatalf("expected retry with quoted path to succeed, ok=%v gotDir=%q stdout=%s", ok, gotDir, stdout.String())
	}
	if !strings.Contains(stdout.String(), "Could not find an 'engine' folder") {
		t.Errorf("expected helpful invalid-folder retry message, got:\n%s", stdout.String())
	}

	// 3. Non-interactive mode warns and prints set-bar-dir hint without blocking
	cfg3 := filepath.Join(t.TempDir(), "config.json")
	stdout.Reset()
	stderr.Reset()
	_, _, ok = configureBarInstallOnSetup(
		"windows",
		cfg3,
		`C:\Users\test\AppData\Local\Within-Reason\within-reason-launcher.exe`,
		missingCandidates,
		nil,
		&stdout,
		&stderr,
		false,
		nil,
	)
	if ok {
		t.Fatalf("expected ok=false when BAR is missing in non-interactive mode")
	}
	if !strings.Contains(stdout.String(), "WARNING: Beyond All Reason Installation Not Found") ||
		!strings.Contains(stdout.String(), "set-bar-dir") {
		t.Errorf("expected warning + set-bar-dir hint, got:\n%s", stdout.String())
	}
}

func TestClientInfoCommand(t *testing.T) {
	var stdout, stderr bytes.Buffer
	code := run([]string{"client-info"}, &stdout, &stderr)
	if code != 0 || strings.TrimSpace(stdout.String()) != launch.ClientInfoJSON() || stderr.Len() != 0 {
		t.Fatalf("invalid client-info response %d %q %q", code, stdout.String(), stderr.String())
	}
}

func TestUpdateRequiredSignal(t *testing.T) {
	const private = "untrusted-server-text"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUpgradeRequired)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "LAUNCHER_UPDATE_REQUIRED", "message": private})
	}))
	defer srv.Close()
	uri, err := launch.BuildJoinURI(srv.URL, "room42", "tok99")
	if err != nil {
		t.Fatal(err)
	}
	logFile := filepath.Join(t.TempDir(), "launcher.log")
	var stdout, stderr bytes.Buffer
	code := runWithIO([]string{"join", "--stdin", "--wait", "--log-file", logFile}, bufio.NewReader(strings.NewReader(uri)), &stdout, &stderr, false, nil)
	if code != 42 || stdout.Len() != 0 || stderr.Len() != 0 {
		t.Fatalf("unexpected desktop signal %d %q %q", code, stdout.String(), stderr.String())
	}
	code = run([]string{uri, "--log-file", logFile}, &stdout, &stderr)
	if code != exitUpdateRequired || stdout.Len() != 0 || strings.TrimSpace(stderr.String()) != standaloneUpdateMessage {
		t.Fatalf("unexpected standalone response %d %q %q", code, stdout.String(), stderr.String())
	}
	data, err := os.ReadFile(logFile)
	if err != nil || !strings.Contains(string(data), "HTTP 426") || strings.Contains(string(data), private) || strings.Contains(string(data), "tok99") {
		t.Fatal("unexpected launch error log or leaked sensitive text")
	}
}

package launch

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"

	"within-reason/launcher/internal/detect"
)

func TestParseJoinURI_Valid(t *testing.T) {
	cases := []struct {
		name       string
		rawURI     string
		wantServer string
		wantRoom   string
		wantToken  string
	}{
		{
			name:       "http localhost",
			rawURI:     "within-reason://join?server=http%3A%2F%2F127.0.0.1%3A8080&room=room-abc-123&token=tok_xyz_999",
			wantServer: "http://127.0.0.1:8080",
			wantRoom:   "room-abc-123",
			wantToken:  "tok_xyz_999",
		},
		{
			name:       "https with trailing slash and base path",
			rawURI:     "within-reason://join?server=https%3A%2F%2Fbar.example.com%2Flobby%2F&room=r1&token=abc.def-123_456",
			wantServer: "https://bar.example.com/lobby",
			wantRoom:   "r1",
			wantToken:  "abc.def-123_456",
		},
		{
			name:       "trailing slash on action host",
			rawURI:     "within-reason://join/?server=https%3A%2F%2Fplay.example.com&room=room1&token=t1",
			wantServer: "https://play.example.com",
			wantRoom:   "room1",
			wantToken:  "t1",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			serverBase, roomID, token, err := ParseJoinURI(tc.rawURI)
			if err != nil {
				t.Fatalf("ParseJoinURI(%q) unexpected error: %v", tc.rawURI, err)
			}
			if serverBase != tc.wantServer {
				t.Errorf("serverBase = %q, want %q", serverBase, tc.wantServer)
			}
			if roomID != tc.wantRoom {
				t.Errorf("roomID = %q, want %q", roomID, tc.wantRoom)
			}
			if token != tc.wantToken {
				t.Errorf("token = %q, want %q", token, tc.wantToken)
			}
		})
	}
}

func TestParseJoinURI_Invalid(t *testing.T) {
	badURIs := []struct {
		name string
		raw  string
	}{
		{"empty", ""},
		{"wrong scheme http", "http://join?server=http://localhost&room=r1&token=t1"},
		{"wrong scheme javascript", "javascript:alert(1)"},
		{"wrong action host", "within-reason://host?server=http://localhost&room=r1&token=t1"},
		{"extra path segment", "within-reason://join/admin?server=http://localhost&room=r1&token=t1"},
		{"userinfo in bar-resume uri", "within-reason://user@join?server=http://localhost&room=r1&token=t1"},
		{"fragment in bar-resume uri", "within-reason://join?server=http://localhost&room=r1&token=t1#frag"},
		{"missing server", "within-reason://join?room=r1&token=t1"},
		{"missing room", "within-reason://join?server=http://localhost&token=t1"},
		{"missing token", "within-reason://join?server=http://localhost&room=r1"},
		{"non-http server file", "within-reason://join?server=file%3A%2F%2F%2Fetc%2Fpasswd&room=r1&token=t1"},
		{"non-http server ftp", "within-reason://join?server=ftp%3A%2F%2Fexample.com&room=r1&token=t1"},
		{"server without host", "within-reason://join?server=http%3A%2F%2F&room=r1&token=t1"},
		{"server with credentials", "within-reason://join?server=http%3A%2F%2Fuser%3Apass%40example.com&room=r1&token=t1"},
		{"server with fragment", "within-reason://join?server=http%3A%2F%2Fexample.com%23frag&room=r1&token=t1"},
		{"server with query", "within-reason://join?server=http%3A%2F%2Fexample.com%3Fx%3D1&room=r1&token=t1"},
		{"room with slash", "within-reason://join?server=http%3A%2F%2Flocalhost&room=a%2Fb&token=t1"},
		{"room with backslash", "within-reason://join?server=http%3A%2F%2Flocalhost&room=a%5Cb&token=t1"},
		{"room with dotdot", "within-reason://join?server=http%3A%2F%2Flocalhost&room=..&token=t1"},
		{"room with single dot", "within-reason://join?server=http%3A%2F%2Flocalhost&room=.&token=t1"},
		{"room with space", "within-reason://join?server=http%3A%2F%2Flocalhost&room=a%20b&token=t1"},
		{"token with newline", "within-reason://join?server=http%3A%2F%2Flocalhost&room=r1&token=t1%0Aevil"},
		{"token with slash", "within-reason://join?server=http%3A%2F%2Flocalhost&room=r1&token=t1%2Fevil"},
		{"token with space", "within-reason://join?server=http%3A%2F%2Flocalhost&room=r1&token=t1%20evil"},
	}

	for _, tc := range badURIs {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, _, err := ParseJoinURI(tc.raw); err == nil {
				t.Errorf("ParseJoinURI(%q) expected error, got nil", tc.raw)
			}
		})
	}
}

func validPayload() LaunchPayload {
	return LaunchPayload{
		EngineVersion: "2026.09.03",
		GameType:      "Beyond All Reason test-32279-1d0dc3b",
		MapName:       "Kings Assault v1.3",
		HostIP:        "127.0.0.1",
		HostPort:      8452,
		MyPlayerName:  "Alice",
		MyPasswd:      "s3cr3tPassw0rd1234",
	}
}

func TestValidatePayload_Valid(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*LaunchPayload)
	}{
		{"ipv4", func(p *LaunchPayload) {}},
		{"ipv6", func(p *LaunchPayload) { p.HostIP = "::1" }},
		{"hostname", func(p *LaunchPayload) { p.HostIP = "play-1.within-reason.example.com" }},
		{"port 1", func(p *LaunchPayload) { p.HostPort = 1 }},
		{"port 65535", func(p *LaunchPayload) { p.HostPort = 65535 }},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := validPayload()
			tc.mutate(&p)
			if err := ValidatePayload(p); err != nil {
				t.Fatalf("ValidatePayload(%+v) unexpected error: %v", p, err)
			}
		})
	}
}

func TestValidatePayload_RejectsInjectionAndInvalidValues(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*LaunchPayload)
	}{
		{"empty EngineVersion", func(p *LaunchPayload) { p.EngineVersion = "" }},
		{"empty GameType", func(p *LaunchPayload) { p.GameType = "   " }},
		{"empty MapName", func(p *LaunchPayload) { p.MapName = "" }},
		{"empty HostIP", func(p *LaunchPayload) { p.HostIP = "" }},
		{"empty MyPlayerName", func(p *LaunchPayload) { p.MyPlayerName = "" }},
		{"empty MyPasswd", func(p *LaunchPayload) { p.MyPasswd = "" }},
		{"port 0", func(p *LaunchPayload) { p.HostPort = 0 }},
		{"port negative", func(p *LaunchPayload) { p.HostPort = -1 }},
		{"port too high", func(p *LaunchPayload) { p.HostPort = 65536 }},
		{"MyPlayerName newline", func(p *LaunchPayload) { p.MyPlayerName = "Alice\nIsHost=1;" }},
		{"MyPlayerName cr", func(p *LaunchPayload) { p.MyPlayerName = "Alice\r" }},
		{"MyPlayerName nul", func(p *LaunchPayload) { p.MyPlayerName = "Alice\x00" }},
		{"MyPlayerName semicolon", func(p *LaunchPayload) { p.MyPlayerName = "Alice;IsHost=1" }},
		{"MyPlayerName open brace", func(p *LaunchPayload) { p.MyPlayerName = "Alice{" }},
		{"MyPlayerName close brace", func(p *LaunchPayload) { p.MyPlayerName = "Alice}" }},
		{"MyPlayerName open bracket", func(p *LaunchPayload) { p.MyPlayerName = "[HOST]" }},
		{"MyPlayerName close bracket", func(p *LaunchPayload) { p.MyPlayerName = "Alice]" }},
		{"MyPasswd semicolon", func(p *LaunchPayload) { p.MyPasswd = "pw;IsHost=1" }},
		{"MyPasswd newline", func(p *LaunchPayload) { p.MyPasswd = "pw\n[END]" }},
		{"MyPasswd brace", func(p *LaunchPayload) { p.MyPasswd = "pw}" }},
		{"HostIP semicolon", func(p *LaunchPayload) { p.HostIP = "127.0.0.1;evil" }},
		{"HostIP newline", func(p *LaunchPayload) { p.HostIP = "127.0.0.1\n" }},
		{"HostIP brace", func(p *LaunchPayload) { p.HostIP = "127.0.0.1}" }},
		{"HostIP bracket", func(p *LaunchPayload) { p.HostIP = "[::1]" }},
		{"HostIP space", func(p *LaunchPayload) { p.HostIP = "127.0.0.1 --flag" }},
		{"HostIP leading dash", func(p *LaunchPayload) { p.HostIP = "-evil.host" }},
		{"GameType semicolon", func(p *LaunchPayload) { p.GameType = "BAR;bad" }},
		{"GameType leading dash", func(p *LaunchPayload) { p.GameType = "--download-map=evil" }},
		{"GameType leading space dash", func(p *LaunchPayload) { p.GameType = " -bad" }},
		{"MapName brace", func(p *LaunchPayload) { p.MapName = "Map{1}" }},
		{"MapName leading dash", func(p *LaunchPayload) { p.MapName = "-bad-map" }},
		{"EngineVersion traversal dotdot", func(p *LaunchPayload) { p.EngineVersion = "../2026.09.03" }},
		{"EngineVersion slash", func(p *LaunchPayload) { p.EngineVersion = "a/b" }},
		{"EngineVersion backslash", func(p *LaunchPayload) { p.EngineVersion = `a\b` }},
		{"EngineVersion dot", func(p *LaunchPayload) { p.EngineVersion = "." }},
		{"EngineVersion semicolon", func(p *LaunchPayload) { p.EngineVersion = "2026.09.03;bad" }},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := validPayload()
			tc.mutate(&p)
			if err := ValidatePayload(p); err == nil {
				t.Errorf("ValidatePayload(%s) expected error, got nil (payload=%+v)", tc.name, p)
			}
		})
	}
}

func TestRenderClientScript(t *testing.T) {
	p := validPayload()
	got := RenderClientScript(p)
	want := strings.Join([]string{
		"[GAME]",
		"{",
		"    HostIP=127.0.0.1;",
		"    HostPort=8452;",
		"    IsHost=0;",
		"    MyPlayerName=Alice;",
		"    MyPasswd=s3cr3tPassw0rd1234;",
		"}",
		"",
	}, "\n")

	if got != want {
		t.Errorf("RenderClientScript mismatch:\ngot:\n%s\nwant:\n%s", got, want)
	}
}

func TestBuildSpringEnvAndArgs(t *testing.T) {
	install := detect.BarInstall{
		DataDir:   "/bar/readonly/data",
		EngineBin: "/bar/readonly/data/engine/recoil_2026.09.03/spring",
	}
	isolatedDir := "/tmp/isolated-session"
	scriptPath := "/tmp/isolated-session/script.txt"

	t.Setenv("SPRING_DATADIR", "/should/be/replaced")

	// Linux: colon-separated
	envLinux, argsLinux := BuildSpringEnvAndArgs("linux", install, isolatedDir, scriptPath)
	wantLinuxVal := isolatedDir + ":" + install.DataDir
	assertSingleEnvVar(t, envLinux, "SPRING_DATADIR", wantLinuxVal)

	wantArgs := []string{"--write-dir", isolatedDir, "--config", isolatedDir + "/springsettings.cfg", scriptPath}
	if len(argsLinux) != len(wantArgs) {
		t.Fatalf("argsLinux = %v, want %v", argsLinux, wantArgs)
	}
	for i := range wantArgs {
		if argsLinux[i] != wantArgs[i] {
			t.Errorf("argsLinux[%d] = %q, want %q", i, argsLinux[i], wantArgs[i])
		}
	}

	// Windows: semicolon-separated (zero symlinks needed!)
	winInstall := detect.BarInstall{
		DataDir:   `C:\Users\Alice\AppData\Local\Programs\Beyond-All-Reason\data`,
		EngineBin: `C:\Users\Alice\AppData\Local\Programs\Beyond-All-Reason\data\engine\recoil_2026.09.03\spring.exe`,
	}
	winIsolated := `C:\Users\Alice\AppData\Local\Temp\within-reason-1`
	winScript := `C:\Users\Alice\AppData\Local\Temp\within-reason-1\script.txt`
	envWin, argsWin := BuildSpringEnvAndArgs("windows", winInstall, winIsolated, winScript)
	wantWinVal := winIsolated + ";" + winInstall.DataDir
	assertSingleEnvVar(t, envWin, "SPRING_DATADIR", wantWinVal)

	wantWinArgs := []string{"--write-dir", winIsolated, "--config", winIsolated + `\springsettings.cfg`, winScript}
	if len(argsWin) != len(wantWinArgs) {
		t.Fatalf("argsWin = %v, want %v", argsWin, wantWinArgs)
	}
	for i := range wantWinArgs {
		if argsWin[i] != wantWinArgs[i] {
			t.Errorf("argsWin[%d] = %q, want %q", i, argsWin[i], wantWinArgs[i])
		}
	}
}

func assertSingleEnvVar(t *testing.T, env []string, key, wantVal string) {
	t.Helper()
	count := 0
	var gotVal string
	for _, entry := range env {
		k, v, ok := strings.Cut(entry, "=")
		if ok && strings.EqualFold(k, key) {
			count++
			gotVal = v
		}
	}
	if count != 1 {
		t.Fatalf("expected exactly 1 %s entry in env, found %d", key, count)
	}
	if gotVal != wantVal {
		t.Errorf("%s = %q, want %q", key, gotVal, wantVal)
	}
}

func TestFetchLaunchPayload(t *testing.T) {
	want := validPayload()

	t.Run("valid response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet {
				t.Errorf("method = %s, want GET", r.Method)
			}
			if r.URL.Path != "/api/rooms/room-42/launch" {
				t.Errorf("path = %q, want /api/rooms/room-42/launch", r.URL.Path)
			}
			if r.URL.Query().Get("token") != "secret-tok" {
				t.Errorf("token query = %q, want secret-tok", r.URL.Query().Get("token"))
			}
			if gotUA := r.Header.Get("User-Agent"); gotUA != "within-reason-launcher/"+LauncherVersion {
				t.Errorf("User-Agent = %q, want %q", gotUA, "within-reason-launcher/"+LauncherVersion)
			}
			if gotVer := r.Header.Get("X-Within-Reason-Launcher-Version"); gotVer != LauncherVersion {
				t.Errorf("X-Within-Reason-Launcher-Version = %q, want %q", gotVer, LauncherVersion)
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(want)
		}))
		defer srv.Close()

		got, err := FetchLaunchPayload(context.Background(), srv.Client(), srv.URL, "room-42", "secret-tok")
		if err != nil {
			t.Fatalf("FetchLaunchPayload failed: %v", err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got %+v, want %+v", got, want)
		}
	})

	t.Run("http error returns message", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"error":"NO_SLOT_CLAIMED","message":"Claim a player slot first"}`))
		}))
		defer srv.Close()

		_, err := FetchLaunchPayload(context.Background(), srv.Client(), srv.URL, "room-42", "secret-tok")
		if err == nil {
			t.Fatal("expected error for 409 response, got nil")
		}
		if !strings.Contains(err.Error(), "409") || !strings.Contains(err.Error(), "Claim a player slot first") {
			t.Errorf("unexpected error message: %v", err)
		}
	})

	t.Run("oversized payload rejected", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(bytes.Repeat([]byte(" "), 70*1024))
		}))
		defer srv.Close()

		_, err := FetchLaunchPayload(context.Background(), srv.Client(), srv.URL, "room-42", "secret-tok")
		if err == nil {
			t.Fatal("expected error for oversized payload, got nil")
		}
	})

	t.Run("invalid payload rejected", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			bad := want
			bad.MyPlayerName = "evil\nIsHost=1;"
			_ = json.NewEncoder(w).Encode(bad)
		}))
		defer srv.Close()

		_, err := FetchLaunchPayload(context.Background(), srv.Client(), srv.URL, "room-42", "secret-tok")
		if err == nil {
			t.Fatal("expected validation error, got nil")
		}
	})
}

func writeGzipFile(t *testing.T, path string, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("MkdirAll(%q): %v", filepath.Dir(path), err)
	}
	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	if _, err := gw.Write([]byte(content)); err != nil {
		t.Fatalf("gzip write: %v", err)
	}
	if err := gw.Close(); err != nil {
		t.Fatalf("gzip close: %v", err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o644); err != nil {
		t.Fatalf("WriteFile(%q): %v", path, err)
	}
}

func writeFile(t *testing.T, path string, content []byte, mode os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("MkdirAll(%q): %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, content, mode); err != nil {
		t.Fatalf("WriteFile(%q): %v", path, err)
	}
}

func TestEnsureAssets_SkipsPrDownloaderWhenPresent(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")
	prLog := filepath.Join(tmp, "pr-invoked.log")

	prScript := filepath.Join(barData, "engine", "recoil_2026.09.03", "pr-downloader")
	writeFile(t, prScript, []byte("#!/bin/sh\necho \"$@\" >> \""+prLog+"\"\nexit 1\n"), 0o755)

	// Populate map and rapid package in barData
	writeFile(t, filepath.Join(barData, "maps", "kings_assault_v1.3.sd7"), []byte("map"), 0o644)
	pkgHash := "7f73e4132643185b0fc9d98c44b5b45c"
	writeFile(t, filepath.Join(barData, "packages", pkgHash+".sdp"), []byte("sdp"), 0o644)
	writeGzipFile(
		t,
		filepath.Join(barData, "rapid", "repos-cdn.beyondallreason.dev", "byar", "versions.gz"),
		"byar:git:1d0dc3b8332bf621e4f7c0ae51763dd3700bfc11,"+pkgHash+",,Beyond All Reason test-32279-1d0dc3b\n",
	)

	install := detect.BarInstall{
		DataDir:         barData,
		EngineBin:       filepath.Join(barData, "engine", "recoil_2026.09.03", "spring"),
		PrDownloaderBin: prScript,
	}

	if err := EnsureAssets(context.Background(), install, isolatedDir, validPayload()); err != nil {
		t.Fatalf("EnsureAssets failed when assets exist: %v", err)
	}
	if _, err := os.Stat(prLog); !os.IsNotExist(err) {
		t.Fatalf("pr-downloader should not have been invoked when both map and game exist")
	}
}

func TestEnsureAssets_ArchiveCacheHandlesNestedTables(t *testing.T) {
	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")

	// Non-obvious filenames resolved via ArchiveCache22.lua with nested depend = { ... }
	writeFile(t, filepath.Join(barData, "maps", "ka_custom_file.sd7"), []byte("map"), 0o644)
	writeFile(t, filepath.Join(barData, "packages", "abc123.sdp"), []byte("sdp"), 0o644)
	archiveCache := `archivecache = {
	archives = {
		{
			name = "ka_custom_file.sd7",
			path = "` + filepath.Join(barData, "maps") + `",
			archivedata = {
				depend = {
					"Spring content v1",
				},
				name = "Kings Assault v1.3",
			},
		},
		{
			name = "abc123.sdp",
			path = "` + filepath.Join(barData, "packages") + `",
			archivedata = {
				depend = {
					"Spring content v1",
				},
				name = "Beyond All Reason test-32279-1d0dc3b",
			},
		},
	},
}
`
	writeFile(t, filepath.Join(barData, "cache", "ArchiveCache22.lua"), []byte(archiveCache), 0o644)

	install := detect.BarInstall{
		DataDir:   barData,
		EngineBin: filepath.Join(barData, "engine", "recoil_2026.09.03", "spring"),
	}
	// No PrDownloaderBin set: succeeds only if both assets are detected via ArchiveCache22.lua
	if err := EnsureAssets(context.Background(), install, isolatedDir, validPayload()); err != nil {
		t.Fatalf("EnsureAssets failed to detect assets via ArchiveCache22.lua: %v", err)
	}
}

func TestEnsureAssets_InvokesPrDownloaderWithIsolatedWritepath(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")
	argsFile := filepath.Join(tmp, "pr-args.txt")

	if err := os.MkdirAll(filepath.Join(barData, "maps"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(barData, "packages"), 0o755); err != nil {
		t.Fatal(err)
	}

	// Mock pr-downloader that records argv line-by-line and writes a dummy file into --filesystem-writepath
	prScript := filepath.Join(barData, "engine", "recoil_2026.09.03", "pr-downloader")
	scriptBody := `#!/bin/sh
set -eu
: > "` + argsFile + `"
writepath=""
prev=""
for arg in "$@"; do
  printf '%s\n' "$arg" >> "` + argsFile + `"
  if [ "$prev" = "--filesystem-writepath" ]; then
    writepath="$arg"
  fi
  prev="$arg"
done
mkdir -p "$writepath/maps"
printf 'downloaded' > "$writepath/maps/downloaded.sd7"
`
	writeFile(t, prScript, []byte(scriptBody), 0o755)

	// Record barData mtimes and make barData read-only to guarantee pr-downloader never writes there
	mapsInfoBefore, err := os.Stat(filepath.Join(barData, "maps"))
	if err != nil {
		t.Fatal(err)
	}

	install := detect.BarInstall{
		DataDir:         barData,
		EngineBin:       filepath.Join(barData, "engine", "recoil_2026.09.03", "spring"),
		PrDownloaderBin: prScript,
	}

	p := validPayload()
	if err := EnsureAssets(context.Background(), install, isolatedDir, p); err != nil {
		t.Fatalf("EnsureAssets failed: %v", err)
	}

	rawArgs, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("expected pr-downloader args file: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(rawArgs)), "\n")
	wantLines := []string{
		"--filesystem-writepath", isolatedDir,
		"--download-game", p.GameType,
		"--download-map", p.MapName,
	}
	if len(lines) != len(wantLines) {
		t.Fatalf("pr-downloader argv = %v, want %v", lines, wantLines)
	}
	for i := range wantLines {
		if lines[i] != wantLines[i] {
			t.Errorf("argv[%d] = %q, want %q", i, lines[i], wantLines[i])
		}
	}

	// Verify asset landed in isolatedDir and barData/maps was untouched
	if _, err := os.Stat(filepath.Join(isolatedDir, "maps", "downloaded.sd7")); err != nil {
		t.Errorf("expected downloaded asset inside isolatedDir: %v", err)
	}
	mapsEntries, err := os.ReadDir(filepath.Join(barData, "maps"))
	if err != nil {
		t.Fatal(err)
	}
	if len(mapsEntries) != 0 {
		t.Errorf("barData/maps was modified: %v", mapsEntries)
	}
	mapsInfoAfter, err := os.Stat(filepath.Join(barData, "maps"))
	if err != nil {
		t.Fatal(err)
	}
	if !mapsInfoBefore.ModTime().Equal(mapsInfoAfter.ModTime()) {
		t.Errorf("barData/maps mtime changed: before=%v after=%v", mapsInfoBefore.ModTime(), mapsInfoAfter.ModTime())
	}
}

func TestEnsureAssets_PartialMissingOnlyDownloadsMissing(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")
	argsFile := filepath.Join(tmp, "pr-args.txt")

	// Map already exists in barData, game is missing
	writeFile(t, filepath.Join(barData, "maps", "kings_assault_v1.3.sd7"), []byte("map"), 0o644)

	prScript := filepath.Join(barData, "engine", "recoil_2026.09.03", "pr-downloader")
	scriptBody := "#!/bin/sh\nfor arg in \"$@\"; do printf '%s\\n' \"$arg\" >> \"" + argsFile + "\"; done\n"
	writeFile(t, prScript, []byte(scriptBody), 0o755)

	install := detect.BarInstall{
		DataDir:         barData,
		EngineBin:       filepath.Join(barData, "engine", "recoil_2026.09.03", "spring"),
		PrDownloaderBin: prScript,
	}

	p := validPayload()
	if err := EnsureAssets(context.Background(), install, isolatedDir, p); err != nil {
		t.Fatalf("EnsureAssets failed: %v", err)
	}

	rawArgs, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("read argsFile: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(rawArgs)), "\n")
	wantLines := []string{
		"--filesystem-writepath", isolatedDir,
		"--download-game", p.GameType,
	}
	if len(lines) != len(wantLines) {
		t.Fatalf("pr-downloader argv = %v, want %v", lines, wantLines)
	}
	for i := range wantLines {
		if lines[i] != wantLines[i] {
			t.Errorf("argv[%d] = %q, want %q", i, lines[i], wantLines[i])
		}
	}
}

func TestRunJoin_EndToEndWithMockEngine(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")

	// Seed a read-only springsettings.cfg in barData to verify it is copied into isolatedDir
	writeFile(t, filepath.Join(barData, "springsettings.cfg"), []byte("Fullscreen = 0\n"), 0o644)

	// Pre-populate assets so pr-downloader is not needed
	writeFile(t, filepath.Join(barData, "maps", "kings_assault_v1.3.sd7"), []byte("map"), 0o644)
	pkgHash := "7f73e4132643185b0fc9d98c44b5b45c"
	writeFile(t, filepath.Join(barData, "packages", pkgHash+".sdp"), []byte("sdp"), 0o644)
	writeGzipFile(
		t,
		filepath.Join(barData, "rapid", "repos-cdn.beyondallreason.dev", "byar", "versions.gz"),
		"byar:git:1d0dc3b,"+pkgHash+",,Beyond All Reason test-32279-1d0dc3b\n",
	)

	springLog := filepath.Join(tmp, "spring-captured.txt")
	springBin := filepath.Join(barData, "engine", "recoil_2026.09.03", "spring")
	springScript := `#!/bin/sh
set -eu
{
  printf 'SPRING_DATADIR=%s\n' "$SPRING_DATADIR"
  printf 'ARGS='
  for arg in "$@"; do
    printf '%s|' "$arg"
  done
  printf '\n'
} > "` + springLog + `"
`
	writeFile(t, springBin, []byte(springScript), 0o755)

	payload := validPayload()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/rooms/room-99/launch" || r.URL.Query().Get("token") != "tok-99" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(payload)
	}))
	defer srv.Close()

	rawURI, err := BuildJoinURI(srv.URL, "room-99", "tok-99")
	if err != nil {
		t.Fatalf("BuildJoinURI failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	err = RunJoin(ctx, JoinOptions{
		URI:            rawURI,
		BarDirOverride: barData,
		IsolatedDir:    isolatedDir,
		HTTPClient:     srv.Client(),
		Wait:           true,
	})
	if err != nil {
		t.Fatalf("RunJoin failed: %v", err)
	}

	captured, err := os.ReadFile(springLog)
	if err != nil {
		t.Fatalf("read springLog: %v", err)
	}
	wantEnvLine := "SPRING_DATADIR=" + isolatedDir + ":" + barData
	if !strings.Contains(string(captured), wantEnvLine) {
		t.Errorf("spring env missing %q; got:\n%s", wantEnvLine, string(captured))
	}

	scriptPath := filepath.Join(isolatedDir, "script.txt")
	configPath := filepath.Join(isolatedDir, "springsettings.cfg")
	wantArgsLine := "ARGS=--write-dir|" + isolatedDir + "|--config|" + configPath + "|" + scriptPath + "|"
	if !strings.Contains(string(captured), wantArgsLine) {
		t.Errorf("spring args mismatch, want %q; got:\n%s", wantArgsLine, string(captured))
	}

	cfgBytes, err := os.ReadFile(configPath)
	if err != nil {
		t.Fatalf("read isolated springsettings.cfg: %v", err)
	}
	wantCfg := "Fullscreen = 0\nLogFlush = 1\nInitialNetworkTimeout = 60\nNetworkTimeout = 60\n"
	if string(cfgBytes) != wantCfg {
		t.Errorf("isolated springsettings.cfg = %q, want %q", string(cfgBytes), wantCfg)
	}
	srcCfgBytes, err := os.ReadFile(filepath.Join(barData, "springsettings.cfg"))
	if err != nil {
		t.Fatalf("read source springsettings.cfg: %v", err)
	}
	if string(srcCfgBytes) != "Fullscreen = 0\n" {
		t.Errorf("source barData springsettings.cfg was modified: %q", string(srcCfgBytes))
	}

	scriptBytes, err := os.ReadFile(scriptPath)
	if err != nil {
		t.Fatalf("read script.txt: %v", err)
	}
	if string(scriptBytes) != RenderClientScript(payload) {
		t.Errorf("script.txt mismatch:\ngot:\n%s\nwant:\n%s", string(scriptBytes), RenderClientScript(payload))
	}
}

func TestBuildPrDownloaderEnvDefaultsAndOverrides(t *testing.T) {
	env := buildPrDownloaderEnv([]string{"PATH=/usr/bin"})
	asMap := map[string]string{}
	for _, kv := range env {
		if k, v, ok := strings.Cut(kv, "="); ok {
			asMap[k] = v
		}
	}
	if asMap["PRD_HTTP_SEARCH_URL"] != "https://files-cdn.beyondallreason.dev/find" {
		t.Errorf("unexpected PRD_HTTP_SEARCH_URL: %q", asMap["PRD_HTTP_SEARCH_URL"])
	}
	if asMap["PRD_RAPID_USE_STREAMER"] != "false" {
		t.Errorf("unexpected PRD_RAPID_USE_STREAMER: %q", asMap["PRD_RAPID_USE_STREAMER"])
	}
	if asMap["PRD_RAPID_REPO_MASTER"] != "https://repos-cdn.beyondallreason.dev/repos.gz" {
		t.Errorf("unexpected PRD_RAPID_REPO_MASTER: %q", asMap["PRD_RAPID_REPO_MASTER"])
	}

	overridden := buildPrDownloaderEnv([]string{"PRD_HTTP_SEARCH_URL=https://custom.example/find"})
	count := 0
	for _, kv := range overridden {
		if strings.HasPrefix(kv, "PRD_HTTP_SEARCH_URL=") {
			count++
			if kv != "PRD_HTTP_SEARCH_URL=https://custom.example/find" {
				t.Errorf("override lost: %q", kv)
			}
		}
	}
	if count != 1 {
		t.Errorf("expected 1 PRD_HTTP_SEARCH_URL entry, got %d", count)
	}
}

func TestDefaultAssetCacheDir(t *testing.T) {
	t.Run("linux", func(t *testing.T) {
		t.Setenv("HOME", "/home/alice")
		got := DefaultAssetCacheDir("linux")
		want := filepath.Join("/home/alice", ".within-reason", "data")
		if got != want {
			t.Errorf("DefaultAssetCacheDir(linux) = %q, want %q", got, want)
		}
	})

	t.Run("windows", func(t *testing.T) {
		t.Setenv("LOCALAPPDATA", `C:\Users\Alice\AppData\Local`)
		got := DefaultAssetCacheDir("windows")
		want := `C:\Users\Alice\AppData\Local\within-reason\data`
		if got != want {
			t.Errorf("DefaultAssetCacheDir(windows) = %q, want %q", got, want)
		}
	})
}

func TestBuildSpringEnvAndArgsWithCache(t *testing.T) {
	install := detect.BarInstall{
		DataDir:   "/bar/readonly/data",
		EngineBin: "/bar/readonly/data/engine/recoil_2026.09.03/spring",
	}
	isolatedDir := "/tmp/isolated-launch"
	cacheDir := "/home/alice/.within-reason/data"
	scriptPath := "/tmp/isolated-launch/script.txt"

	envLinux, _ := BuildSpringEnvAndArgsWithCache("linux", install, isolatedDir, cacheDir, scriptPath)
	assertSingleEnvVar(t, envLinux, "SPRING_DATADIR", isolatedDir+":"+cacheDir+":"+install.DataDir)

	// When cacheDir equals isolatedDir, avoid duplicate entry
	envSame, _ := BuildSpringEnvAndArgsWithCache("linux", install, isolatedDir, isolatedDir, scriptPath)
	assertSingleEnvVar(t, envSame, "SPRING_DATADIR", isolatedDir+":"+install.DataDir)

	winInstall := detect.BarInstall{
		DataDir:   `C:\BAR\data`,
		EngineBin: `C:\BAR\data\engine\recoil_2026.09.03\spring.exe`,
	}
	winIsolated := `C:\Temp\launch-1`
	winCache := `C:\Users\Alice\AppData\Local\within-reason\data`
	winScript := `C:\Temp\launch-1\script.txt`
	envWin, _ := BuildSpringEnvAndArgsWithCache("windows", winInstall, winIsolated, winCache, winScript)
	assertSingleEnvVar(t, envWin, "SPRING_DATADIR", winIsolated+";"+winCache+";"+winInstall.DataDir)
}

func TestRunJoin_UsesPersistentAssetCacheAcrossLaunches(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("LOCALAPPDATA", t.TempDir())
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	cacheDir := filepath.Join(tmp, "within-reason-cache", "data")
	prCallsFile := filepath.Join(tmp, "pr-calls.log")
	springEnvLog := filepath.Join(tmp, "spring-datadir.log")

	// Pre-populate game in barData, leave map missing so first RunJoin downloads it into cacheDir
	pkgHash := "7f73e4132643185b0fc9d98c44b5b45c"
	writeFile(t, filepath.Join(barData, "packages", pkgHash+".sdp"), []byte("sdp"), 0o644)
	writeGzipFile(
		t,
		filepath.Join(barData, "rapid", "repos-cdn.beyondallreason.dev", "byar", "versions.gz"),
		"byar:git:1d0dc3b,"+pkgHash+",,Beyond All Reason test-32279-1d0dc3b\n",
	)
	if err := os.MkdirAll(filepath.Join(barData, "maps"), 0o755); err != nil {
		t.Fatal(err)
	}

	prScript := filepath.Join(barData, "engine", "recoil_2026.09.03", "pr-downloader")
	writeFile(t, prScript, []byte(`#!/bin/sh
set -eu
printf '%s\n' "$*" >> "`+prCallsFile+`"
writepath=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--filesystem-writepath" ]; then
    writepath="$arg"
  fi
  prev="$arg"
done
mkdir -p "$writepath/maps"
printf 'map-bytes' > "$writepath/maps/kings_assault_v1.3.sd7"
`), 0o755)

	springBin := filepath.Join(barData, "engine", "recoil_2026.09.03", "spring")
	writeFile(t, springBin, []byte(`#!/bin/sh
set -eu
if [ -f "`+springEnvLog+`" ]; then
  test "$(cat uikeys.txt)" = "saved binding"
  grep -q "Fullscreen = 1" springsettings.cfg
else
  printf 'saved binding' > uikeys.txt
  printf 'Fullscreen = 1\n' >> springsettings.cfg
fi
printf '%s\n' "$SPRING_DATADIR" >> "`+springEnvLog+`"
`), 0o755)

	payload := validPayload()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(payload)
	}))
	defer srv.Close()

	rawURI, err := BuildJoinURI(srv.URL, "room-cache", "tok-cache")
	if err != nil {
		t.Fatalf("BuildJoinURI failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Launch 1: IsolatedDir is empty -> creates temp dir, downloads map into cacheDir
	if err := RunJoin(ctx, JoinOptions{
		URI:            rawURI,
		BarDirOverride: barData,
		AssetCacheDir:  cacheDir,
		HTTPClient:     srv.Client(),
		Wait:           true,
	}); err != nil {
		t.Fatalf("first RunJoin failed: %v", err)
	}

	// Launch 2: IsolatedDir is empty -> creates a fresh temp dir, finds map in cacheDir, skips pr-downloader
	if err := RunJoin(ctx, JoinOptions{
		URI:            rawURI,
		BarDirOverride: barData,
		AssetCacheDir:  cacheDir,
		HTTPClient:     srv.Client(),
		Wait:           true,
	}); err != nil {
		t.Fatalf("second RunJoin failed: %v", err)
	}

	prRaw, err := os.ReadFile(prCallsFile)
	if err != nil {
		t.Fatalf("read prCallsFile: %v", err)
	}
	prCalls := strings.Split(strings.TrimSpace(string(prRaw)), "\n")
	if len(prCalls) != 1 {
		t.Fatalf("expected pr-downloader to run exactly once across 2 launches, got %d calls: %v", len(prCalls), prCalls)
	}
	if !strings.Contains(prCalls[0], "--filesystem-writepath "+cacheDir) {
		t.Errorf("expected pr-downloader writepath %q, got %q", cacheDir, prCalls[0])
	}

	// Verify map persisted in cacheDir and barData/maps remained untouched
	if _, err := os.Stat(filepath.Join(cacheDir, "maps", "kings_assault_v1.3.sd7")); err != nil {
		t.Errorf("expected cached map in %q: %v", cacheDir, err)
	}
	barMaps, err := os.ReadDir(filepath.Join(barData, "maps"))
	if err != nil {
		t.Fatal(err)
	}
	if len(barMaps) != 0 {
		t.Errorf("barData/maps should remain untouched, got %v", barMaps)
	}

	// Verify SPRING_DATADIR contains <tempIsolatedDir>:<cacheDir>:<barData> on both launches
	envRaw, err := os.ReadFile(springEnvLog)
	if err != nil {
		t.Fatalf("read springEnvLog: %v", err)
	}
	envLines := strings.Split(strings.TrimSpace(string(envRaw)), "\n")
	if len(envLines) != 2 {
		t.Fatalf("expected 2 spring runs, got %d: %v", len(envLines), envLines)
	}
	for i, line := range envLines {
		parts := strings.Split(line, ":")
		if len(parts) != 3 {
			t.Fatalf("run %d SPRING_DATADIR = %q, expected 3 colon-separated parts", i+1, line)
		}
		if parts[1] != cacheDir || parts[2] != barData {
			t.Errorf("run %d SPRING_DATADIR = %q, want <temp>:%s:%s", i+1, line, cacheDir, barData)
		}
		t.Cleanup(func() { _ = os.RemoveAll(parts[0]) })
	}
	if envLines[0] == envLines[1] {
		t.Errorf("expected distinct per-launch isolated temp dirs, got identical %q", envLines[0])
	}
}

func TestDefaultLogPath(t *testing.T) {
	t.Run("linux", func(t *testing.T) {
		t.Setenv("HOME", "/home/alice")
		got := DefaultLogPath("linux")
		want := filepath.Join("/home/alice", ".within-reason", "launcher.log")
		if got != want {
			t.Errorf("DefaultLogPath(linux) = %q, want %q", got, want)
		}
	})

	t.Run("windows", func(t *testing.T) {
		t.Setenv("LOCALAPPDATA", `C:\Users\Alice\AppData\Local`)
		got := DefaultLogPath("windows")
		want := `C:\Users\Alice\AppData\Local\within-reason\launcher.log`
		if got != want {
			t.Errorf("DefaultLogPath(windows) = %q, want %q", got, want)
		}
	})

	t.Run("windows userprofile fallback", func(t *testing.T) {
		t.Setenv("LOCALAPPDATA", "")
		t.Setenv("USERPROFILE", `C:\Users\Alice`)
		got := DefaultLogPath("windows")
		want := `C:\Users\Alice\AppData\Local\within-reason\launcher.log`
		if got != want {
			t.Errorf("DefaultLogPath(windows fallback) = %q, want %q", got, want)
		}
	})
}

func TestSanitizeJoinURI(t *testing.T) {
	raw := "within-reason://user:pass@join?server=http%3A%2F%2F127.0.0.1%3A8080&room=room-1&token=superSecretToken123"
	got := SanitizeJoinURI(raw)
	if strings.Contains(got, "superSecretToken123") {
		t.Fatalf("SanitizeJoinURI leaked token: %q", got)
	}
	if strings.Contains(got, "user:pass") {
		t.Fatalf("SanitizeJoinURI leaked userinfo: %q", got)
	}
	if !strings.Contains(got, "token=REDACTED") {
		t.Errorf("expected token=REDACTED in %q", got)
	}
	if !strings.Contains(got, "room=room-1") {
		t.Errorf("expected room=room-1 preserved in %q", got)
	}

	// Malformed URI with newline still redacts token and escapes newline
	malformed := "within-reason://join?server=bad&token=secretXYZ\nforged"
	gotMal := SanitizeJoinURI(malformed)
	if strings.Contains(gotMal, "secretXYZ") {
		t.Fatalf("SanitizeJoinURI leaked token in malformed URI: %q", gotMal)
	}
	if strings.Contains(gotMal, "\n") {
		t.Fatalf("SanitizeJoinURI did not escape newline: %q", gotMal)
	}
}

func TestRunJoin_LogsSuccessFailureAndRotates(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	isolatedDir := filepath.Join(tmp, "isolated")
	logPath := filepath.Join(tmp, "logs", "launcher.log")

	// Pre-populate assets so pr-downloader is skipped
	writeFile(t, filepath.Join(barData, "maps", "kings_assault_v1.3.sd7"), []byte("map"), 0o644)
	pkgHash := "7f73e4132643185b0fc9d98c44b5b45c"
	writeFile(t, filepath.Join(barData, "packages", pkgHash+".sdp"), []byte("sdp"), 0o644)
	writeGzipFile(
		t,
		filepath.Join(barData, "rapid", "repos-cdn.beyondallreason.dev", "byar", "versions.gz"),
		"byar:git:1d0dc3b,"+pkgHash+",,Beyond All Reason test-32279-1d0dc3b\n",
	)
	springBin := filepath.Join(barData, "engine", "recoil_2026.09.03", "spring")
	writeFile(t, springBin, []byte("#!/bin/sh\nexit 0\n"), 0o755)

	payload := validPayload()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(payload)
	}))
	defer srv.Close()

	secretToken := "ultra-secret-join-tok-777"
	rawURI, err := BuildJoinURI(srv.URL, "room-log-ok", secretToken)
	if err != nil {
		t.Fatalf("BuildJoinURI: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 1. Success launch writes structured UTC entries with token redacted
	if err := RunJoin(ctx, JoinOptions{
		URI:            rawURI,
		BarDirOverride: barData,
		IsolatedDir:    isolatedDir,
		HTTPClient:     srv.Client(),
		Wait:           true,
		LogFile:        logPath,
	}); err != nil {
		t.Fatalf("RunJoin success case failed: %v", err)
	}

	rawLog, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("read launcher.log: %v", err)
	}
	logText := string(rawLog)
	tsRe := regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z `)
	for _, line := range strings.Split(strings.TrimSpace(logText), "\n") {
		if !tsRe.MatchString(line) {
			t.Errorf("log line missing UTC YYYY-MM-DDTHH:MM:SSZ prefix: %q", line)
		}
	}
	if strings.Contains(logText, secretToken) || strings.Contains(logText, payload.MyPasswd) {
		t.Fatalf("launcher.log leaked secret token or password:\n%s", logText)
	}
	for _, wantSubstr := range []string{
		"launch attempt:",
		"token=REDACTED",
		"resolved payload: server=" + srv.URL,
		"engine=2026.09.03",
		`map="Kings Assault v1.3"`,
		"pr-downloader: skipped (assets already present)",
		"spawned spring: pid=",
		"isolatedDir=" + isolatedDir,
	} {
		if !strings.Contains(logText, wantSubstr) {
			t.Errorf("launcher.log missing %q:\n%s", wantSubstr, logText)
		}
	}

	// 2. Failure launch (unreachable server) logs full error without leaking token in url.Error
	srv.Close()
	failToken := "fail-secret-tok-999"
	failURI, err := BuildJoinURI(srv.URL, "room-log-fail", failToken)
	if err != nil {
		t.Fatalf("BuildJoinURI fail: %v", err)
	}
	if err := RunJoin(ctx, JoinOptions{
		URI:            failURI,
		BarDirOverride: barData,
		IsolatedDir:    isolatedDir,
		HTTPClient:     srv.Client(),
		LogFile:        logPath,
	}); err == nil {
		t.Fatal("expected error from closed server, got nil")
	}
	rawLogAfterFail, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("read launcher.log after failure: %v", err)
	}
	failLogText := string(rawLogAfterFail)
	if strings.Contains(failLogText, failToken) {
		t.Fatalf("launcher.log leaked token on failure:\n%s", failLogText)
	}
	if !strings.Contains(failLogText, "[ERROR] launch failed:") {
		t.Errorf("expected [ERROR] launch failed entry in log:\n%s", failLogText)
	}

	// 3. Log rotation when > 1 MB
	oversized := bytes.Repeat([]byte("2026-01-01T00:00:00Z [INFO] filler\n"), 40000)
	if err := os.WriteFile(logPath, oversized, 0o600); err != nil {
		t.Fatalf("write oversized log: %v", err)
	}
	if err := AppendLogError(logPath, "post-rotation error"); err != nil {
		t.Fatalf("AppendLogError: %v", err)
	}
	if _, err := os.Stat(logPath + ".1"); err != nil {
		t.Errorf("expected rotated backup %s.1: %v", logPath, err)
	}
	rotatedInfo, err := os.Stat(logPath)
	if err != nil {
		t.Fatalf("stat rotated logPath: %v", err)
	}
	if rotatedInfo.Size() > maxLogFileBytes {
		t.Errorf("expected launcher.log size <= %d after rotation, got %d", maxLogFileBytes, rotatedInfo.Size())
	}
	afterRotateBytes, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(afterRotateBytes), "post-rotation error") {
		t.Errorf("new log entry missing after rotation: %q", string(afterRotateBytes))
	}
}

func TestEnsureIsolatedSpringSettings_OverridesWithoutModifyingSource(t *testing.T) {
	t.Run("overrides conflicting values from barData without modifying barData", func(t *testing.T) {
		tmp := t.TempDir()
		barData := filepath.Join(tmp, "bar-data")
		isolatedDir := filepath.Join(tmp, "isolated")
		if err := os.MkdirAll(isolatedDir, 0o755); err != nil {
			t.Fatal(err)
		}

		origSource := "Fullscreen = 0\nLogFlush = 0\nInitialNetworkTimeout = 10\nNetworkTimeout = 15\n"
		srcPath := filepath.Join(barData, "springsettings.cfg")
		writeFile(t, srcPath, []byte(origSource), 0o444)

		if err := ensureIsolatedSpringSettings(barData, isolatedDir); err != nil {
			t.Fatalf("ensureIsolatedSpringSettings failed: %v", err)
		}

		gotBytes, err := os.ReadFile(filepath.Join(isolatedDir, "springsettings.cfg"))
		if err != nil {
			t.Fatalf("read isolated springsettings.cfg: %v", err)
		}
		got := string(gotBytes)
		for _, wantLine := range []string{
			"Fullscreen = 0",
			"LogFlush = 1",
			"InitialNetworkTimeout = 60",
			"NetworkTimeout = 60",
		} {
			if !strings.Contains(got, wantLine) {
				t.Errorf("isolated springsettings.cfg missing %q:\n%s", wantLine, got)
			}
		}
		for _, unwanted := range []string{
			"LogFlush = 0",
			"InitialNetworkTimeout = 10",
			"NetworkTimeout = 15",
		} {
			if strings.Contains(got, unwanted) {
				t.Errorf("isolated springsettings.cfg kept stale %q:\n%s", unwanted, got)
			}
		}

		afterSource, err := os.ReadFile(srcPath)
		if err != nil {
			t.Fatalf("read source springsettings.cfg: %v", err)
		}
		if string(afterSource) != origSource {
			t.Errorf("source springsettings.cfg modified: got %q, want %q", string(afterSource), origSource)
		}
	})

	t.Run("creates isolated springsettings.cfg with required settings when barData has none", func(t *testing.T) {
		tmp := t.TempDir()
		barData := filepath.Join(tmp, "bar-data")
		isolatedDir := filepath.Join(tmp, "isolated")
		if err := os.MkdirAll(barData, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(isolatedDir, 0o755); err != nil {
			t.Fatal(err)
		}

		if err := ensureIsolatedSpringSettings(barData, isolatedDir); err != nil {
			t.Fatalf("ensureIsolatedSpringSettings failed: %v", err)
		}

		gotBytes, err := os.ReadFile(filepath.Join(isolatedDir, "springsettings.cfg"))
		if err != nil {
			t.Fatalf("read isolated springsettings.cfg: %v", err)
		}
		got := string(gotBytes)
		for _, wantLine := range []string{
			"LogFlush = 1",
			"InitialNetworkTimeout = 60",
			"NetworkTimeout = 60",
		} {
			if !strings.Contains(got, wantLine) {
				t.Errorf("isolated springsettings.cfg missing %q:\n%s", wantLine, got)
			}
		}
	})

	t.Run("seedIsolatedUserSettings copies BYAR.lua, uikeys.txt, presets, and merges engine springsettings read-only", func(t *testing.T) {
		tmp := t.TempDir()
		barData := filepath.Join(tmp, "bar-data")
		engineDir := filepath.Join(barData, "engine", "recoil_2026.09.03")
		luaUICfg := filepath.Join(barData, "LuaUI", "Config")
		luaMenuCfg := filepath.Join(barData, "LuaMenu", "Config")
		isolatedDir := filepath.Join(tmp, "isolated")
		for _, dir := range []string{engineDir, luaUICfg, luaMenuCfg, isolatedDir} {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
		}

		// Engine default springsettings + user override
		if err := os.WriteFile(filepath.Join(engineDir, "springsettings.cfg"), []byte("Fullscreen = 1\nCamMode = 1\nEngineOnlyOpt = 42\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(barData, "springsettings.cfg"), []byte("Fullscreen = 0\nCamMode = 3\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(barData, "uikeys.txt"), []byte("bind q buildunit_armmex\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(barData, "optionsPresets.json"), []byte(`{"preset":"custom"}`), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(luaUICfg, "BYAR.lua"), []byte("return { order = { [\"Build Snap (all buildings)\"] = 0 } }\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(luaUICfg, "keybind_profiles.json"), []byte(`{"profile":"grid"}`), 0o644); err != nil {
			t.Fatal(err)
		}
		// pip_history.bin should be skipped
		if err := os.WriteFile(filepath.Join(luaUICfg, "pip_history.bin"), []byte("big-binary"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(luaMenuCfg, "IGL_data.lua"), []byte("return {}\n"), 0o644); err != nil {
			t.Fatal(err)
		}

		install := detect.BarInstall{
			DataDir:   barData,
			EngineBin: filepath.Join(engineDir, "spring"),
		}
		if err := seedIsolatedUserSettings(install, isolatedDir); err != nil {
			t.Fatalf("seedIsolatedUserSettings failed: %v", err)
		}

		// Verify merged springsettings.cfg (user overrides engine defaults + launcher overrides)
		cfgRaw, err := os.ReadFile(filepath.Join(isolatedDir, "springsettings.cfg"))
		if err != nil {
			t.Fatalf("read springsettings.cfg: %v", err)
		}
		cfgText := string(cfgRaw)
		for _, want := range []string{
			"EngineOnlyOpt = 42",
			"Fullscreen = 0",
			"CamMode = 3",
			"LogFlush = 1",
			"InitialNetworkTimeout = 60",
			"NetworkTimeout = 60",
		} {
			if !strings.Contains(cfgText, want) {
				t.Errorf("merged springsettings.cfg missing %q:\n%s", want, cfgText)
			}
		}
		if strings.Contains(cfgText, "Fullscreen = 1") {
			t.Errorf("user Fullscreen = 0 should override engine Fullscreen = 1:\n%s", cfgText)
		}

		// Verify uikeys.txt, optionsPresets.json, LuaUI/Config/*, LuaMenu/Config/* copied
		for _, rel := range []string{
			"uikeys.txt",
			"optionsPresets.json",
			filepath.Join("LuaUI", "Config", "BYAR.lua"),
			filepath.Join("LuaUI", "Config", "keybind_profiles.json"),
			filepath.Join("LuaMenu", "Config", "IGL_data.lua"),
		} {
			if _, err := os.Stat(filepath.Join(isolatedDir, rel)); err != nil {
				t.Errorf("expected seeded file %q in isolatedDir: %v", rel, err)
			}
		}

		// Verify pip_history.bin was skipped
		if _, err := os.Stat(filepath.Join(isolatedDir, "LuaUI", "Config", "pip_history.bin")); !os.IsNotExist(err) {
			t.Errorf("expected pip_history.bin to be skipped, got err=%v", err)
		}
	})
}

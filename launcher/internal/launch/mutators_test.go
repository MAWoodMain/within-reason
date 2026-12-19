package launch

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func sha256HexBytes(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func validMutatorSpec(content []byte) MutatorArchiveSpec {
	return MutatorArchiveSpec{
		ID:          "custom-pack-1",
		Name:        "Custom Pack v1",
		FileName:    "custom-pack-1.sdz",
		SHA256:      sha256HexBytes(content),
		DownloadURL: "/api/rooms/room-1/mutators/custom-pack-1.sdz",
		GameType:    "Custom Pack v1",
	}
}

func TestValidatePayload_MutatorsValid(t *testing.T) {
	content := []byte("fake-sdz-archive-bytes")
	cases := []struct {
		name   string
		mutate func(*MutatorArchiveSpec)
	}{
		{
			name:   "relative download url",
			mutate: func(m *MutatorArchiveSpec) {},
		},
		{
			name: "absolute https url and uppercase sha256 and uppercase .SDZ",
			mutate: func(m *MutatorArchiveSpec) {
				m.FileName = "My_Mutator-v2.SDZ"
				m.SHA256 = strings.ToUpper(m.SHA256)
				m.DownloadURL = "https://bar.example.com/api/rooms/r1/mutators/My_Mutator-v2.SDZ"
			},
		},
		{
			name: "filename at max length 160",
			mutate: func(m *MutatorArchiveSpec) {
				m.FileName = strings.Repeat("a", 156) + ".sdz"
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := validPayload()
			m := validMutatorSpec(content)
			tc.mutate(&m)
			p.Mutators = []MutatorArchiveSpec{m}
			if err := ValidatePayload(p); err != nil {
				t.Fatalf("ValidatePayload unexpected error: %v", err)
			}
		})
	}
}

func TestValidatePayload_MutatorsRejectsInvalid(t *testing.T) {
	content := []byte("fake-sdz-archive-bytes")
	cases := []struct {
		name   string
		mutate func(*MutatorArchiveSpec)
	}{
		{"empty id", func(m *MutatorArchiveSpec) { m.ID = "" }},
		{"empty name", func(m *MutatorArchiveSpec) { m.Name = "   " }},
		{"empty fileName", func(m *MutatorArchiveSpec) { m.FileName = "" }},
		{"empty sha256", func(m *MutatorArchiveSpec) { m.SHA256 = "" }},
		{"empty downloadUrl", func(m *MutatorArchiveSpec) { m.DownloadURL = "" }},
		{"empty gameType", func(m *MutatorArchiveSpec) { m.GameType = "" }},
		{"path traversal dotdot slash", func(m *MutatorArchiveSpec) { m.FileName = "../evil.sdz" }},
		{"path traversal subdir slash", func(m *MutatorArchiveSpec) { m.FileName = "a/b.sdz" }},
		{"path traversal backslash", func(m *MutatorArchiveSpec) { m.FileName = `a\b.sdz` }},
		{"path traversal embedded dotdot", func(m *MutatorArchiveSpec) { m.FileName = "a..b.sdz" }},
		{"colon in fileName", func(m *MutatorArchiveSpec) { m.FileName = "C:evil.sdz" }},
		{"nul in fileName", func(m *MutatorArchiveSpec) { m.FileName = "evil\x00.sdz" }},
		{"space in fileName", func(m *MutatorArchiveSpec) { m.FileName = "evil mod.sdz" }},
		{"leading dash in fileName", func(m *MutatorArchiveSpec) { m.FileName = "-evil.sdz" }},
		{"fileName too long", func(m *MutatorArchiveSpec) { m.FileName = strings.Repeat("a", 157) + ".sdz" }},
		{"non-sdz extension sd7", func(m *MutatorArchiveSpec) { m.FileName = "evil.sd7" }},
		{"non-sdz extension zip", func(m *MutatorArchiveSpec) { m.FileName = "evil.zip" }},
		{"empty stem .sdz", func(m *MutatorArchiveSpec) { m.FileName = ".sdz" }},
		{"sha256 too short", func(m *MutatorArchiveSpec) { m.SHA256 = "deadbeef" }},
		{"sha256 non-hex", func(m *MutatorArchiveSpec) { m.SHA256 = strings.Repeat("z", 64) }},
		{"sha256 with whitespace", func(m *MutatorArchiveSpec) { m.SHA256 = " " + m.SHA256[:63] }},
		{"tdf semicolon in gameType", func(m *MutatorArchiveSpec) { m.GameType = "Mod;IsHost=1" }},
		{"tdf newline in gameType", func(m *MutatorArchiveSpec) { m.GameType = "Mod\n[GAME]" }},
		{"tdf brace in gameType", func(m *MutatorArchiveSpec) { m.GameType = "Mod{1}" }},
		{"tdf bracket in id", func(m *MutatorArchiveSpec) { m.ID = "id[1]" }},
		{"tdf semicolon in fileName", func(m *MutatorArchiveSpec) { m.FileName = "mod;bad.sdz" }},
		{"downloadUrl file scheme", func(m *MutatorArchiveSpec) { m.DownloadURL = "file:///etc/passwd" }},
		{"downloadUrl ftp scheme", func(m *MutatorArchiveSpec) { m.DownloadURL = "ftp://example.com/m.sdz" }},
		{"downloadUrl relative without slash", func(m *MutatorArchiveSpec) { m.DownloadURL = "api/mutators/m.sdz" }},
		{"downloadUrl protocol relative", func(m *MutatorArchiveSpec) { m.DownloadURL = "//evil.com/m.sdz" }},
		{"downloadUrl embedded userinfo", func(m *MutatorArchiveSpec) { m.DownloadURL = "https://user:pass@example.com/m.sdz" }},
		{"downloadUrl with whitespace", func(m *MutatorArchiveSpec) { m.DownloadURL = "/api/mutators/my mod.sdz" }},
		{"downloadUrl with newline", func(m *MutatorArchiveSpec) { m.DownloadURL = "/api/mutators/m.sdz\n" }},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := validPayload()
			m := validMutatorSpec(content)
			tc.mutate(&m)
			p.Mutators = []MutatorArchiveSpec{m}
			if err := ValidatePayload(p); err == nil {
				t.Errorf("ValidatePayload(%s) expected error, got nil (mutator=%+v)", tc.name, m)
			}
		})
	}
}

func TestResolveMutatorDownloadURL(t *testing.T) {
	t.Run("relative path appends join token", func(t *testing.T) {
		got, err := resolveMutatorDownloadURL("http://127.0.0.1:8080/", "/api/rooms/r1/mutators/m1.sdz", "tok-123")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		want := "http://127.0.0.1:8080/api/rooms/r1/mutators/m1.sdz?token=tok-123"
		if got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	})

	t.Run("preserves existing query params and existing token", func(t *testing.T) {
		got, err := resolveMutatorDownloadURL("https://play.example.com", "/api/m.sdz?v=1&token=existing", "tok-123")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !strings.Contains(got, "token=existing") || strings.Contains(got, "tok-123") {
			t.Errorf("expected existing token preserved, got %q", got)
		}
	})

	t.Run("same-origin absolute URL allowed", func(t *testing.T) {
		got, err := resolveMutatorDownloadURL("https://play.example.com", "HTTPS://PLAY.EXAMPLE.COM/api/m.sdz", "tok-1")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		want := "https://PLAY.EXAMPLE.COM/api/m.sdz?token=tok-1"
		if got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	})

	t.Run("rejects cross-origin, scheme mismatch, port mismatch, userinfo", func(t *testing.T) {
		bad := []string{
			"http://evil.example.com/m.sdz",
			"http://127.0.0.1:9999/m.sdz",
			"https://127.0.0.1:8080/m.sdz",
			"//evil.example.com/m.sdz",
			"file:///etc/passwd",
			"http://user:pass@127.0.0.1:8080/m.sdz",
		}
		for _, dl := range bad {
			if _, err := resolveMutatorDownloadURL("http://127.0.0.1:8080", dl, "tok-1"); err == nil {
				t.Errorf("resolveMutatorDownloadURL(%q) expected error, got nil", dl)
			}
		}
	})
}

func TestEnsureMutators_DownloadCacheMountAndCacheHit(t *testing.T) {
	tmp := t.TempDir()
	cacheDir := filepath.Join(tmp, "cache")
	isolatedDir := filepath.Join(tmp, "isolated")
	logPath := filepath.Join(tmp, "launcher.log")
	logger := newDiagnosticLogger(logPath)

	archiveBytes := []byte("PK\x03\x04custom-mutator-archive-payload-v1")
	wantHash := sha256HexBytes(archiveBytes)

	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.URL.Path != "/api/rooms/room-1/mutators/custom-pack-1.sdz" {
			t.Errorf("unexpected path: %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.URL.Query().Get("token") != "secret-join-tok" {
			t.Errorf("token query = %q, want secret-join-tok", r.URL.Query().Get("token"))
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		wantUA := "within-reason-launcher/" + LauncherVersion
		if gotUA := r.Header.Get("User-Agent"); gotUA != wantUA {
			t.Errorf("User-Agent = %q, want %q", gotUA, wantUA)
		}
		if gotVer := r.Header.Get("X-Within-Reason-Launcher-Version"); gotVer != LauncherVersion {
			t.Errorf("X-Within-Reason-Launcher-Version = %q, want %q", gotVer, LauncherVersion)
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(archiveBytes)
	}))
	defer srv.Close()

	spec := validMutatorSpec(archiveBytes)
	spec.SHA256 = strings.ToUpper(wantHash) // verify lowercase normalization for cache filename

	status1, err := ensureMutatorsWithStatus(
		context.Background(),
		srv.URL,
		"secret-join-tok",
		cacheDir,
		isolatedDir,
		[]MutatorArchiveSpec{spec},
		srv.Client(),
		logger,
	)
	if err != nil {
		t.Fatalf("first ensureMutatorsWithStatus failed: %v", err)
	}
	if !strings.Contains(status1, "1 downloaded") {
		t.Errorf("unexpected first status: %q", status1)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected 1 HTTP hit, got %d", hits.Load())
	}

	// Verify cached under <cacheDir>/mutators/<sha256>.sdz (NOT <cacheDir>/games/)
	cachedPath := filepath.Join(cacheDir, "mutators", wantHash+".sdz")
	gotCached, err := os.ReadFile(cachedPath)
	if err != nil {
		t.Fatalf("expected cached mutator at %q: %v", cachedPath, err)
	}
	if !bytes.Equal(gotCached, archiveBytes) {
		t.Errorf("cached bytes mismatch")
	}
	if _, err := os.Stat(filepath.Join(cacheDir, "games")); !os.IsNotExist(err) {
		t.Errorf("cacheDir/games must NEVER be created, got err=%v", err)
	}

	// Verify mounted under <isolatedDir>/games/<fileName>
	mountedPath := filepath.Join(isolatedDir, "games", spec.FileName)
	gotMounted, err := os.ReadFile(mountedPath)
	if err != nil {
		t.Fatalf("expected mounted mutator at %q: %v", mountedPath, err)
	}
	if !bytes.Equal(gotMounted, archiveBytes) {
		t.Errorf("mounted bytes mismatch")
	}

	// Second run into a fresh isolatedDir must hit cache and make 0 HTTP calls
	isolatedDir2 := filepath.Join(tmp, "isolated-2")
	status2, err := ensureMutatorsWithStatus(
		context.Background(),
		srv.URL,
		"secret-join-tok",
		cacheDir,
		isolatedDir2,
		[]MutatorArchiveSpec{spec},
		srv.Client(),
		logger,
	)
	if err != nil {
		t.Fatalf("second ensureMutatorsWithStatus failed: %v", err)
	}
	if !strings.Contains(status2, "1 cached, 0 downloaded") {
		t.Errorf("unexpected second status: %q", status2)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected cache hit to skip HTTP, got %d total HTTP hits", hits.Load())
	}

	gotMounted2, err := os.ReadFile(filepath.Join(isolatedDir2, "games", spec.FileName))
	if err != nil {
		t.Fatalf("expected mounted mutator in second isolatedDir: %v", err)
	}
	if !bytes.Equal(gotMounted2, archiveBytes) {
		t.Errorf("second mounted bytes mismatch")
	}

	// Verify diagnostic log recorded cache hit and redacted secret token
	logBytes, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("read log: %v", err)
	}
	logText := string(logBytes)
	if strings.Contains(logText, "secret-join-tok") {
		t.Fatalf("log leaked join token:\n%s", logText)
	}
	if !strings.Contains(logText, "mutator cache hit:") {
		t.Errorf("expected mutator cache hit log entry:\n%s", logText)
	}
}

func TestEnsureMutators_CorruptCachedFileRedownloaded(t *testing.T) {
	tmp := t.TempDir()
	cacheDir := filepath.Join(tmp, "cache")
	isolatedDir := filepath.Join(tmp, "isolated")

	archiveBytes := []byte("valid-mutator-archive-bytes")
	wantHash := sha256HexBytes(archiveBytes)

	// Pre-seed corrupt cache file at <cacheDir>/mutators/<sha256>.sdz
	cachedPath := filepath.Join(cacheDir, "mutators", wantHash+".sdz")
	writeFile(t, cachedPath, []byte("corrupted-bytes"), 0o644)

	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(archiveBytes)
	}))
	defer srv.Close()

	spec := validMutatorSpec(archiveBytes)
	status, err := ensureMutatorsWithStatus(
		context.Background(),
		srv.URL,
		"tok-1",
		cacheDir,
		isolatedDir,
		[]MutatorArchiveSpec{spec},
		srv.Client(),
		nil,
	)
	if err != nil {
		t.Fatalf("ensureMutatorsWithStatus failed: %v", err)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected 1 HTTP re-download on corrupt cache, got %d", hits.Load())
	}
	if !strings.Contains(status, "1 downloaded") {
		t.Errorf("unexpected status: %q", status)
	}

	gotCached, err := os.ReadFile(cachedPath)
	if err != nil || !bytes.Equal(gotCached, archiveBytes) {
		t.Errorf("expected repaired cached file, err=%v", err)
	}
	gotMounted, err := os.ReadFile(filepath.Join(isolatedDir, "games", spec.FileName))
	if err != nil || !bytes.Equal(gotMounted, archiveBytes) {
		t.Errorf("expected valid mounted file, err=%v", err)
	}
}

func TestEnsureMutators_SHA256MismatchDeletesTempAndFails(t *testing.T) {
	tmp := t.TempDir()
	cacheDir := filepath.Join(tmp, "cache")
	isolatedDir := filepath.Join(tmp, "isolated")

	expectedBytes := []byte("expected-bytes")
	wrongBytes := []byte("tampered-bytes")
	spec := validMutatorSpec(expectedBytes)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(wrongBytes)
	}))
	defer srv.Close()

	_, err := ensureMutatorsWithStatus(
		context.Background(),
		srv.URL,
		"tok-1",
		cacheDir,
		isolatedDir,
		[]MutatorArchiveSpec{spec},
		srv.Client(),
		nil,
	)
	if err == nil {
		t.Fatal("expected SHA-256 mismatch error, got nil")
	}
	if !strings.Contains(err.Error(), "SHA-256 mismatch") {
		t.Errorf("unexpected error: %v", err)
	}

	// Verify no temp or cached files remain in mutator cache dir
	entries, readErr := os.ReadDir(filepath.Join(cacheDir, "mutators"))
	if readErr != nil {
		t.Fatalf("read mutators cache dir: %v", readErr)
	}
	if len(entries) != 0 {
		t.Errorf("expected 0 files in mutators cache dir after mismatch, got %d", len(entries))
	}
	if _, statErr := os.Stat(filepath.Join(isolatedDir, "games", spec.FileName)); !os.IsNotExist(statErr) {
		t.Errorf("expected no mounted file after SHA-256 mismatch, got err=%v", statErr)
	}
}

func TestEnsureMutators_RejectsCrossOriginDownloadAndRedirect(t *testing.T) {
	archiveBytes := []byte("mutator-bytes")

	t.Run("cross-origin downloadUrl rejected without contacting evil server", func(t *testing.T) {
		tmp := t.TempDir()
		var evilHits atomic.Int32
		evilSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			evilHits.Add(1)
			_, _ = w.Write(archiveBytes)
		}))
		defer evilSrv.Close()

		originSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		defer originSrv.Close()

		spec := validMutatorSpec(archiveBytes)
		spec.DownloadURL = evilSrv.URL + "/evil.sdz"

		_, err := ensureMutatorsWithStatus(
			context.Background(),
			originSrv.URL,
			"secret-token-should-not-leak",
			filepath.Join(tmp, "cache"),
			filepath.Join(tmp, "isolated"),
			[]MutatorArchiveSpec{spec},
			originSrv.Client(),
			nil,
		)
		if err == nil {
			t.Fatal("expected cross-origin downloadUrl error, got nil")
		}
		if !strings.Contains(err.Error(), "cross-origin") {
			t.Errorf("expected cross-origin error, got: %v", err)
		}
		if evilHits.Load() != 0 {
			t.Fatalf("evil server was contacted %d times!", evilHits.Load())
		}
	})

	t.Run("cross-origin 302 redirect rejected without leaking token", func(t *testing.T) {
		tmp := t.TempDir()
		var evilHits atomic.Int32
		evilSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			evilHits.Add(1)
			_, _ = w.Write(archiveBytes)
		}))
		defer evilSrv.Close()

		originSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, evilSrv.URL+"/steal?token=leaked", http.StatusFound)
		}))
		defer originSrv.Close()

		spec := validMutatorSpec(archiveBytes)
		_, err := ensureMutatorsWithStatus(
			context.Background(),
			originSrv.URL,
			"secret-token-should-not-leak",
			filepath.Join(tmp, "cache"),
			filepath.Join(tmp, "isolated"),
			[]MutatorArchiveSpec{spec},
			originSrv.Client(),
			nil,
		)
		if err == nil {
			t.Fatal("expected cross-origin redirect error, got nil")
		}
		if !strings.Contains(err.Error(), "cross-origin") {
			t.Errorf("expected cross-origin redirect error, got: %v", err)
		}
		if strings.Contains(err.Error(), "secret-token-should-not-leak") {
			t.Errorf("error leaked join token: %v", err)
		}
		if evilHits.Load() != 0 {
			t.Fatalf("evil redirect target was contacted %d times!", evilHits.Load())
		}
	})

	t.Run("exceeding 5 redirects rejected", func(t *testing.T) {
		tmp := t.TempDir()
		var hops atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			n := hops.Add(1)
			http.Redirect(w, r, fmt.Sprintf("/api/rooms/room-1/mutators/hop-%d.sdz", n), http.StatusFound)
		}))
		defer srv.Close()

		spec := validMutatorSpec(archiveBytes)
		_, err := ensureMutatorsWithStatus(
			context.Background(),
			srv.URL,
			"tok-redir",
			filepath.Join(tmp, "cache"),
			filepath.Join(tmp, "isolated"),
			[]MutatorArchiveSpec{spec},
			srv.Client(),
			nil,
		)
		if err == nil {
			t.Fatal("expected too-many-redirects error, got nil")
		}
		if !strings.Contains(err.Error(), "exceeded 5 redirects") {
			t.Errorf("unexpected error: %v", err)
		}
	})
}

func TestEnsureMutators_RejectsOversizedResponse(t *testing.T) {
	t.Run("content-length exceeds limit", func(t *testing.T) {
		tmp := t.TempDir()
		cacheDir := filepath.Join(tmp, "cache")
		isolatedDir := filepath.Join(tmp, "isolated")

		spec := validMutatorSpec([]byte("small"))
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Length", fmt.Sprintf("%d", int64(maxMutatorArchiveBytes)+1))
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		_, err := ensureMutatorsWithStatus(
			context.Background(),
			srv.URL,
			"tok-1",
			cacheDir,
			isolatedDir,
			[]MutatorArchiveSpec{spec},
			srv.Client(),
			nil,
		)
		if err == nil {
			t.Fatal("expected size-limit error, got nil")
		}
		if !strings.Contains(err.Error(), "exceeds maximum allowed") {
			t.Errorf("unexpected error: %v", err)
		}
	})

	t.Run("chunked streaming response exceeding limit cleans up temp file", func(t *testing.T) {
		origLimit := mutatorArchiveLimitBytes
		mutatorArchiveLimitBytes = 64
		defer func() { mutatorArchiveLimitBytes = origLimit }()

		tmp := t.TempDir()
		cacheDir := filepath.Join(tmp, "cache")
		isolatedDir := filepath.Join(tmp, "isolated")

		oversized := bytes.Repeat([]byte("A"), 65)
		spec := validMutatorSpec(oversized)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Force chunked transfer encoding by flushing before writing full body
			if flusher, ok := w.(http.Flusher); ok {
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(oversized[:32])
				flusher.Flush()
				_, _ = w.Write(oversized[32:])
				return
			}
			_, _ = w.Write(oversized)
		}))
		defer srv.Close()

		_, err := ensureMutatorsWithStatus(
			context.Background(),
			srv.URL,
			"tok-1",
			cacheDir,
			isolatedDir,
			[]MutatorArchiveSpec{spec},
			srv.Client(),
			nil,
		)
		if err == nil {
			t.Fatal("expected streaming size-limit error, got nil")
		}
		if !strings.Contains(err.Error(), "exceeds maximum allowed size") {
			t.Errorf("unexpected error: %v", err)
		}

		entries, readErr := os.ReadDir(filepath.Join(cacheDir, "mutators"))
		if readErr != nil {
			t.Fatalf("read mutators cache dir: %v", readErr)
		}
		if len(entries) != 0 {
			t.Errorf("expected temp file cleanup after oversized download, found %d entries", len(entries))
		}
	})
}

func TestRunJoin_WithMutatorsAndSkipAssetDownload(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock")
	}

	tmp := t.TempDir()
	barData := filepath.Join(tmp, "bar-data")
	cacheDir := filepath.Join(tmp, "cache")
	isolatedDir := filepath.Join(tmp, "isolated")
	logPath := filepath.Join(tmp, "launcher.log")

	if err := os.MkdirAll(filepath.Join(barData, "games"), 0o755); err != nil {
		t.Fatal(err)
	}
	springBin := filepath.Join(barData, "engine", "recoil_2026.09.03", "spring")
	springGamesSnapshot := filepath.Join(tmp, "mounted-in-spring.txt")
	writeFile(t, springBin, []byte("#!/bin/sh\nset -eu\nls -1 \""+isolatedDir+"/games\" > \""+springGamesSnapshot+"\"\n"), 0o755)

	mutatorBytes := []byte("PK\x03\x04e2e-custom-unit-pack")
	mutSpec := validMutatorSpec(mutatorBytes)
	payload := validPayload()
	payload.Mutators = []MutatorArchiveSpec{mutSpec}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/rooms/room-mut/launch":
			if r.URL.Query().Get("token") != "join-secret-abc" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(payload)
		case mutSpec.DownloadURL:
			if r.URL.Query().Get("token") != "join-secret-abc" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(mutatorBytes)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	rawURI, err := BuildJoinURI(srv.URL, "room-mut", "join-secret-abc")
	if err != nil {
		t.Fatalf("BuildJoinURI: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// SkipAssetDownload: true must still download and mount mutators
	if err := RunJoin(ctx, JoinOptions{
		URI:               rawURI,
		BarDirOverride:    barData,
		IsolatedDir:       isolatedDir,
		AssetCacheDir:     cacheDir,
		SkipAssetDownload: true,
		HTTPClient:        srv.Client(),
		Wait:              true,
		LogFile:           logPath,
	}); err != nil {
		t.Fatalf("RunJoin failed: %v", err)
	}

	mountedInSpring, err := os.ReadFile(springGamesSnapshot)
	if err != nil {
		t.Fatalf("read springGamesSnapshot: %v", err)
	}
	if strings.TrimSpace(string(mountedInSpring)) != mutSpec.FileName {
		t.Errorf("spring saw games=%q, want %q", strings.TrimSpace(string(mountedInSpring)), mutSpec.FileName)
	}

	// Verify barData/games was never modified
	barGames, err := os.ReadDir(filepath.Join(barData, "games"))
	if err != nil {
		t.Fatal(err)
	}
	if len(barGames) != 0 {
		t.Errorf("barData/games must remain untouched, got %v", barGames)
	}

	// Verify launcher.log redacted token in both join URI and mutator download URL
	rawLog, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("read logPath: %v", err)
	}
	logText := string(rawLog)
	if strings.Contains(logText, "join-secret-abc") {
		t.Fatalf("launcher.log leaked join token:\n%s", logText)
	}
	if !strings.Contains(logText, "token=REDACTED") {
		t.Errorf("expected token=REDACTED in launcher.log:\n%s", logText)
	}
}

func TestSanitizeJoinURI_RedactsMutatorDownloadURLToken(t *testing.T) {
	mutURL := "https://user:pass@bar.example.com/api/rooms/r1/mutators/mod.sdz?token=mutSecret999&v=2"
	got := SanitizeJoinURI(mutURL)
	if strings.Contains(got, "mutSecret999") {
		t.Fatalf("SanitizeJoinURI leaked mutator token: %q", got)
	}
	if strings.Contains(got, "user:pass") {
		t.Fatalf("SanitizeJoinURI leaked userinfo: %q", got)
	}
	if !strings.Contains(got, "token=REDACTED") {
		t.Errorf("expected token=REDACTED in %q", got)
	}
}

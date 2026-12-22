package launch

import (
	"bufio"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
	"unicode"

	"within-reason/launcher/internal/detect"
)

const (
	// LauncherVersion is the semantic version reported by --version and HTTP request headers.
	LauncherVersion        = "0.4.0"
	maxLaunchPayloadBytes  = 64 * 1024
	maxErrorBodyBytes      = 4 * 1024
	defaultHTTPTimeout     = 15 * time.Second
	mutatorDownloadTimeout = 120 * time.Second
	maxMutatorRedirects    = 5
	maxMutatorArchiveBytes = 100 * 1024 * 1024
	maxMutatorFileNameLen  = 160
	maxLogFileBytes        = 1024 * 1024
)

var (
	tokenQueryParamRe        = regexp.MustCompile(`(?i)([?&]token=)[^&#"'\s>)]*`)
	sha256HexRe              = regexp.MustCompile(`^[0-9a-fA-F]{64}$`)
	mutatorArchiveLimitBytes = int64(maxMutatorArchiveBytes)
)

// MutatorArchiveSpec describes an optional custom .sdz mutator archive
// required by a custom lobby match.
type MutatorArchiveSpec struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	FileName    string `json:"fileName"`
	SHA256      string `json:"sha256"`
	DownloadURL string `json:"downloadUrl"`
	GameType    string `json:"gameType"`
}

// LaunchPayload matches the JSON contract returned by
// GET /api/rooms/:id/launch?token=<joinToken> in Phase 2.
type LaunchPayload struct {
	ManagedMap    *ManagedMapSpec      `json:"managedMap,omitempty"`
	EngineVersion string               `json:"engineVersion"`
	GameType      string               `json:"gameType"`
	MapName       string               `json:"mapName"`
	HostIP        string               `json:"hostIp"`
	HostPort      int                  `json:"hostPort"`
	MyPlayerName  string               `json:"myPlayerName"`
	MyPasswd      string               `json:"myPasswd"`
	Mutators      []MutatorArchiveSpec `json:"mutators,omitempty"`
}

// JoinOptions configures RunJoin for CLI execution or headless integration tests.
type JoinOptions struct {
	OnStarted         func()
	URI               string
	BarDirOverride    string
	ConfigPath        string
	GOOS              string
	EngineBinOverride string
	SkipAssetDownload bool
	IsolatedDir       string
	AssetCacheDir     string
	HTTPClient        *http.Client
	Wait              bool
	LogFile           string
	Stdout            io.Writer
	Stderr            io.Writer
}

func defaultWithinReasonDir(goos string) string {
	if goos == "" {
		goos = runtime.GOOS
	}
	if goos == "windows" {
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData == "" {
			if userProfile := os.Getenv("USERPROFILE"); userProfile != "" {
				localAppData = joinPartsForOS(goos, userProfile, "AppData", "Local")
			}
		}
		if localAppData == "" {
			return ""
		}
		return joinPartsForOS(goos, localAppData, "within-reason")
	}

	home := os.Getenv("HOME")
	if home == "" {
		if h, err := os.UserHomeDir(); err == nil {
			home = h
		}
	}
	if home == "" {
		return ""
	}
	return filepath.Join(home, ".within-reason")
}

// DefaultAssetCacheDir returns the persistent per-user asset cache directory
// (~/.within-reason/data on Linux, %LOCALAPPDATA%\within-reason\data on Windows).
func DefaultAssetCacheDir(goos string) string {
	base := defaultWithinReasonDir(goos)
	if base == "" {
		return ""
	}
	if goos == "" {
		goos = runtime.GOOS
	}
	return joinChildForOS(goos, base, "data")
}

// DefaultLogPath returns the persistent per-user diagnostic log file path
// (~/.within-reason/launcher.log on Linux, %LOCALAPPDATA%\within-reason\launcher.log on Windows).
func DefaultLogPath(goos string) string {
	base := defaultWithinReasonDir(goos)
	if base == "" {
		return ""
	}
	if goos == "" {
		goos = runtime.GOOS
	}
	return joinChildForOS(goos, base, "launcher.log")
}

// SanitizeJoinURI returns a copy of rawURI suitable for diagnostic logs with
// any token query parameter and embedded userinfo redacted and control chars escaped.
func SanitizeJoinURI(rawURI string) string {
	sanitized := rawURI
	if u, err := url.Parse(rawURI); err == nil {
		if u.User != nil {
			u.User = url.User("REDACTED")
			sanitized = u.String()
		}
	}
	return sanitizeLogLine(sanitized)
}

// AppendLogError appends a single timestamped UTC error entry to logPath,
// creating parent directories and rotating the file if it exceeds 1 MB.
func AppendLogError(logPath, msg string) error {
	l := newDiagnosticLogger(logPath)
	if l == nil {
		return nil
	}
	return l.log("ERROR", msg)
}

type diagnosticLogger struct {
	path    string
	rotated bool
}

func newDiagnosticLogger(logPath string) *diagnosticLogger {
	trimmed := strings.TrimSpace(logPath)
	if trimmed == "" || strings.EqualFold(trimmed, "none") {
		return nil
	}
	return &diagnosticLogger{path: trimmed}
}

func (l *diagnosticLogger) logf(level, format string, args ...any) {
	if l == nil {
		return
	}
	_ = l.log(level, fmt.Sprintf(format, args...))
}

func (l *diagnosticLogger) log(level, msg string) error {
	if l == nil {
		return nil
	}
	if !l.rotated {
		l.rotated = true
		rotateLogIfNeeded(l.path)
	}
	dir := filepath.Dir(l.path)
	if dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()

	ts := time.Now().UTC().Format("2006-01-02T15:04:05Z")
	line := fmt.Sprintf("%s [%s] %s\n", ts, level, sanitizeLogLine(msg))
	_, err = io.WriteString(f, line)
	return err
}

func rotateLogIfNeeded(path string) {
	info, err := os.Stat(path)
	if err != nil || info.Size() <= maxLogFileBytes {
		return
	}
	backup := path + ".1"
	_ = os.Remove(backup)
	if err := os.Rename(path, backup); err != nil {
		_ = os.Truncate(path, 0)
	}
}

func sanitizeLogLine(s string) string {
	redacted := tokenQueryParamRe.ReplaceAllString(s, "${1}REDACTED")
	var b strings.Builder
	b.Grow(len(redacted))
	for _, r := range redacted {
		switch {
		case r == '\n':
			b.WriteString(`\n`)
		case r == '\r':
			b.WriteString(`\r`)
		case r == '\t':
			b.WriteString(`\t`)
		case r < 0x20 || r == 0x7f:
			fmt.Fprintf(&b, `\x%02x`, r)
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// BuildJoinURI builds a validated within-reason://join?... URI from its parts.
func BuildJoinURI(serverBase, roomID, token string) (string, error) {
	normalizedServer, err := validateServerBase(serverBase)
	if err != nil {
		return "", err
	}
	if err := validateSafeIdentifier("room", roomID, true); err != nil {
		return "", err
	}
	if err := validateSafeIdentifier("token", token, false); err != nil {
		return "", err
	}

	q := url.Values{}
	q.Set("server", normalizedServer)
	q.Set("room", roomID)
	q.Set("token", token)
	return "within-reason://join?" + q.Encode(), nil
}

// ParseJoinURI parses and validates a within-reason://join?server=...&room=...&token=... URI.
func ParseJoinURI(rawURI string) (serverBase, roomID, token string, err error) {
	if strings.TrimSpace(rawURI) == "" {
		return "", "", "", errors.New("join URI must not be empty")
	}
	if hasControlOrSpace(rawURI) {
		return "", "", "", errors.New("join URI must not contain whitespace or control characters")
	}
	if strings.Contains(rawURI, "#") {
		return "", "", "", errors.New("join URI must not contain a fragment")
	}

	u, err := url.Parse(rawURI)
	if err != nil {
		return "", "", "", fmt.Errorf("parse join URI: %w", err)
	}
	if !strings.EqualFold(u.Scheme, "within-reason") {
		return "", "", "", fmt.Errorf("unsupported URI scheme %q: expected within-reason", u.Scheme)
	}
	if u.User != nil {
		return "", "", "", errors.New("join URI must not contain user credentials")
	}
	if !strings.EqualFold(u.Host, "join") {
		return "", "", "", fmt.Errorf("unsupported within-reason action %q: expected join", u.Host)
	}
	if u.Path != "" && u.Path != "/" {
		return "", "", "", fmt.Errorf("unexpected path %q in join URI", u.Path)
	}

	q := u.Query()
	serverBase, err = validateServerBase(q.Get("server"))
	if err != nil {
		return "", "", "", fmt.Errorf("invalid server query parameter: %w", err)
	}
	roomID = q.Get("room")
	if err := validateSafeIdentifier("room", roomID, true); err != nil {
		return "", "", "", err
	}
	token = q.Get("token")
	if err := validateSafeIdentifier("token", token, false); err != nil {
		return "", "", "", err
	}

	return serverBase, roomID, token, nil
}

// ValidatePayload verifies that every field in LaunchPayload is well-formed and
// contains no TDF script.txt injection characters or path traversal segments.
func ValidatePayload(p LaunchPayload) error {
	fields := []struct {
		name  string
		value string
	}{
		{"engineVersion", p.EngineVersion},
		{"gameType", p.GameType},
		{"mapName", p.MapName},
		{"hostIp", p.HostIP},
		{"myPlayerName", p.MyPlayerName},
		{"myPasswd", p.MyPasswd},
	}

	for _, f := range fields {
		if strings.TrimSpace(f.value) == "" {
			return fmt.Errorf("launch payload field %s must not be empty", f.name)
		}
		if err := rejectTDFUnsafeChars(f.name, f.value); err != nil {
			return err
		}
	}

	if err := validateEngineVersion(p.EngineVersion); err != nil {
		return err
	}
	if strings.HasPrefix(strings.TrimSpace(p.GameType), "-") {
		return fmt.Errorf("invalid gameType %q: leading dash is not allowed", p.GameType)
	}
	if strings.HasPrefix(strings.TrimSpace(p.MapName), "-") {
		return fmt.Errorf("invalid mapName %q: leading dash is not allowed", p.MapName)
	}
	if p.HostPort < 1 || p.HostPort > 65535 {
		return fmt.Errorf("launch payload hostPort %d out of valid range 1..65535", p.HostPort)
	}
	if err := validateHostIP(p.HostIP); err != nil {
		return err
	}
	if p.ManagedMap != nil {
		if err := p.ManagedMap.validate(p.MapName); err != nil {
			return err
		}
	}
	for i, m := range p.Mutators {
		if err := validateMutatorSpec(m); err != nil {
			return fmt.Errorf("mutators[%d]: %w", i, err)
		}
	}

	return nil
}

// FetchLaunchPayload calls GET <serverBase>/api/rooms/<roomID>/launch?token=<token>,
// enforces a 64 KB response body limit, decodes the JSON payload, and validates it.
func FetchLaunchPayload(ctx context.Context, client *http.Client, serverBase, roomID, token string) (LaunchPayload, error) {
	normalizedServer, err := validateServerBase(serverBase)
	if err != nil {
		return LaunchPayload{}, fmt.Errorf("invalid server base: %w", err)
	}
	if err := validateSafeIdentifier("room", roomID, true); err != nil {
		return LaunchPayload{}, err
	}
	if err := validateSafeIdentifier("token", token, false); err != nil {
		return LaunchPayload{}, err
	}

	if client == nil {
		client = &http.Client{Timeout: defaultHTTPTimeout}
	}

	endpoint := fmt.Sprintf(
		"%s/api/rooms/%s/launch?token=%s",
		normalizedServer,
		url.PathEscape(roomID),
		url.QueryEscape(token),
	)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return LaunchPayload{}, fmt.Errorf("build launch request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	setLauncherHeaders(req)

	resp, err := client.Do(req)
	if err != nil {
		return LaunchPayload{}, fmt.Errorf("fetch launch payload: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))
		detail := extractServerErrorDetail(errBody)
		if detail != "" {
			return LaunchPayload{}, fmt.Errorf("launch request failed with HTTP %d: %s", resp.StatusCode, detail)
		}
		return LaunchPayload{}, fmt.Errorf("launch request failed with HTTP %d", resp.StatusCode)
	}

	limited := io.LimitReader(resp.Body, maxLaunchPayloadBytes+1)
	body, err := io.ReadAll(limited)
	if err != nil {
		return LaunchPayload{}, fmt.Errorf("read launch payload response: %w", err)
	}
	if len(body) > maxLaunchPayloadBytes {
		return LaunchPayload{}, fmt.Errorf("launch payload response exceeds %d bytes", maxLaunchPayloadBytes)
	}

	var payload LaunchPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		return LaunchPayload{}, fmt.Errorf("decode launch payload JSON: %w", err)
	}
	if err := ValidatePayload(payload); err != nil {
		return LaunchPayload{}, err
	}

	return payload, nil
}

func setLauncherHeaders(req *http.Request) {
	req.Header.Set("User-Agent", "within-reason-launcher/"+LauncherVersion)
	req.Header.Set("X-Within-Reason-Launcher-Version", LauncherVersion)
}

// RenderClientScript emits the exact Recoil client [GAME] TDF script.txt block.
func RenderClientScript(p LaunchPayload) string {
	return fmt.Sprintf(
		"[GAME]\n{\n    HostIP=%s;\n    HostPort=%d;\n    IsHost=0;\n    MyPlayerName=%s;\n    MyPasswd=%s;\n}\n",
		p.HostIP,
		p.HostPort,
		p.MyPlayerName,
		p.MyPasswd,
	)
}

// BuildSpringEnvAndArgs builds the isolated SPRING_DATADIR environment and
// direct argv slice for launching stock spring without any symlinks or shell.
// Passing --config <isolatedDir>/springsettings.cfg prevents Recoil's
// ConfigHandlerImpl::RemoveDeprecated/RemoveDefaults from rewriting read-only
// springsettings.cfg files inside install.DataDir or its engine directory.
func BuildSpringEnvAndArgs(goos string, install detect.BarInstall, isolatedDir string, scriptPath string) (env []string, args []string) {
	return BuildSpringEnvAndArgsWithCache(goos, install, isolatedDir, "", scriptPath)
}

// BuildSpringEnvAndArgsWithCache builds the SPRING_DATADIR environment (including
// an optional persistent cacheDir between isolatedDir and install.DataDir) and
// direct argv slice for launching stock spring without symlinks or a shell.
func BuildSpringEnvAndArgsWithCache(goos string, install detect.BarInstall, isolatedDir string, cacheDir string, scriptPath string) (env []string, args []string) {
	if goos == "" {
		goos = runtime.GOOS
	}
	sep := ":"
	if goos == "windows" {
		sep = ";"
	}
	dirs := []string{isolatedDir}
	if trimmedCache := strings.TrimSpace(cacheDir); trimmedCache != "" && trimmedCache != isolatedDir && trimmedCache != install.DataDir {
		dirs = append(dirs, trimmedCache)
	}
	if strings.TrimSpace(install.DataDir) != "" {
		dirs = append(dirs, install.DataDir)
	}
	springDataDir := strings.Join(dirs, sep)

	baseEnv := os.Environ()
	env = make([]string, 0, len(baseEnv)+1)
	for _, entry := range baseEnv {
		k, _, ok := strings.Cut(entry, "=")
		if ok && strings.EqualFold(k, "SPRING_DATADIR") {
			continue
		}
		env = append(env, entry)
	}
	env = append(env, "SPRING_DATADIR="+springDataDir)

	configPath := joinChildForOS(goos, isolatedDir, "springsettings.cfg")
	args = []string{"--write-dir", isolatedDir, "--config", configPath, scriptPath}
	return env, args
}

func joinPartsForOS(goos string, elem ...string) string {
	if goos == "linux" && len(elem) > 0 && path.IsAbs(elem[0]) {
		return path.Join(elem...)
	}
	if goos == "windows" && runtime.GOOS != "windows" && len(elem) > 0 && strings.Contains(elem[0], `\`) {
		cleaned := make([]string, 0, len(elem))
		for i, part := range elem {
			if i == 0 {
				cleaned = append(cleaned, strings.TrimRight(part, `\/`))
			} else {
				cleaned = append(cleaned, strings.Trim(part, `\/`))
			}
		}
		return strings.Join(cleaned, `\`)
	}
	return filepath.Join(elem...)
}

func joinChildForOS(goos, dir, child string) string {
	return joinPartsForOS(goos, dir, child)
}

// EnsureAssets verifies that the requested map and Rapid game archive are
// discoverable in either install.DataDir or isolatedDir. If either is missing,
// it runs pr-downloader with --filesystem-writepath <isolatedDir> so
// install.DataDir is never modified.
func EnsureAssets(ctx context.Context, install detect.BarInstall, isolatedDir string, p LaunchPayload) error {
	_, err := ensureAssetsWithStatus(ctx, install, isolatedDir, p)
	return err
}

func ensureAssetsWithStatus(ctx context.Context, install detect.BarInstall, isolatedDir string, p LaunchPayload) (string, error) {
	if err := ValidatePayload(p); err != nil {
		return "", err
	}
	if strings.TrimSpace(isolatedDir) == "" {
		return "", errors.New("isolatedDir must not be empty")
	}

	hasMap := p.ManagedMap != nil || hasMapAsset(install.DataDir, p.MapName) || hasMapAsset(isolatedDir, p.MapName)
	hasGame := hasGameAsset(install.DataDir, isolatedDir, p.GameType)
	if hasMap && hasGame {
		return "skipped (assets already present)", nil
	}

	if strings.TrimSpace(install.PrDownloaderBin) == "" {
		var missing []string
		if !hasGame {
			missing = append(missing, fmt.Sprintf("game %q", p.GameType))
		}
		if !hasMap {
			missing = append(missing, fmt.Sprintf("map %q", p.MapName))
		}
		return "", fmt.Errorf(
			"missing required assets (%s) and pr-downloader binary was not found in BAR install %q",
			strings.Join(missing, ", "),
			install.DataDir,
		)
	}

	if err := os.MkdirAll(isolatedDir, 0o755); err != nil {
		return "", fmt.Errorf("create isolated data directory %q: %w", isolatedDir, err)
	}

	args := []string{"--filesystem-writepath", isolatedDir}
	var downloaded []string
	if !hasGame {
		args = append(args, "--download-game", p.GameType)
		downloaded = append(downloaded, "game")
	}
	if !hasMap {
		args = append(args, "--download-map", p.MapName)
		downloaded = append(downloaded, "map")
	}

	cmd := exec.CommandContext(ctx, install.PrDownloaderBin, args...)
	cmd.Env = buildPrDownloaderEnv(os.Environ())
	output, err := cmd.CombinedOutput()
	if err != nil {
		trimmed := strings.TrimSpace(string(output))
		if trimmed != "" {
			return "", fmt.Errorf("pr-downloader failed: %w\n%s", err, trimmed)
		}
		return "", fmt.Errorf("pr-downloader failed: %w", err)
	}

	return fmt.Sprintf("downloaded %s", strings.Join(downloaded, "+")), nil
}

const (
	defaultBarHTTPSearchURL  = "https://files-cdn.beyondallreason.dev/find"
	defaultBarRapidUseStream = "false"
	defaultBarRapidMasterURL = "https://repos-cdn.beyondallreason.dev/repos.gz"
)

// buildPrDownloaderEnv returns a copy of baseEnv with BAR's official CDN
// endpoints populated for any PRD_* variable not already explicitly set.
// Without these, pr-downloader falls back to legacy springfiles.springrts.com.
func buildPrDownloaderEnv(baseEnv []string) []string {
	defaults := []struct{ key, val string }{
		{"PRD_HTTP_SEARCH_URL", defaultBarHTTPSearchURL},
		{"PRD_RAPID_USE_STREAMER", defaultBarRapidUseStream},
		{"PRD_RAPID_REPO_MASTER", defaultBarRapidMasterURL},
	}
	present := make(map[string]bool, len(defaults))
	env := make([]string, 0, len(baseEnv)+len(defaults))
	for _, entry := range baseEnv {
		env = append(env, entry)
		if k, v, ok := strings.Cut(entry, "="); ok && strings.TrimSpace(v) != "" {
			present[strings.ToUpper(k)] = true
		}
	}
	for _, d := range defaults {
		if !present[d.key] {
			env = append(env, d.key+"="+d.val)
		}
	}
	return env
}

// RunJoin parses the within-reason:// URI, fetches and validates the launch payload,
// locates the matching read-only BAR installation, ensures assets in an isolated
// directory, writes script.txt, and spawns stock spring.
func RunJoin(ctx context.Context, opts JoinOptions) error {
	logger := newDiagnosticLogger(opts.LogFile)
	logger.logf("INFO", "launch attempt: uri=%s", SanitizeJoinURI(opts.URI))

	serverBase, roomID, token, err := ParseJoinURI(opts.URI)
	if err != nil {
		logger.logf("ERROR", "launch failed: %v", err)
		return err
	}

	payload, err := FetchLaunchPayload(ctx, opts.HTTPClient, serverBase, roomID, token)
	if err != nil {
		logger.logf("ERROR", "launch failed: %v", err)
		return err
	}
	logger.logf(
		"INFO",
		"resolved payload: server=%s room=%s engine=%s map=%q game=%q host=%s:%d player=%q",
		serverBase,
		roomID,
		payload.EngineVersion,
		payload.MapName,
		payload.GameType,
		payload.HostIP,
		payload.HostPort,
		payload.MyPlayerName,
	)

	goos := opts.GOOS
	if goos == "" {
		goos = runtime.GOOS
	}

	barDirOverride := strings.TrimSpace(opts.BarDirOverride)
	if barDirOverride == "" && strings.TrimSpace(opts.ConfigPath) != "" {
		savedDir, cfgErr := detect.LoadConfigBarDir(opts.ConfigPath)
		if cfgErr != nil {
			logger.logf("ERROR", "launch failed: %v", cfgErr)
			return cfgErr
		}
		barDirOverride = savedDir
	}

	install, err := resolveInstall(goos, payload.EngineVersion, barDirOverride, opts.EngineBinOverride)
	if err != nil {
		var missing *detect.EngineVersionMissingError
		if errors.As(err, &missing) && len(missing.InstalledVersions) > 0 {
			logger.logf("ERROR", "launch failed: %v (dataDir=%s installed=%s)", err, missing.DataDir, strings.Join(missing.InstalledVersions, ","))
		} else {
			logger.logf("ERROR", "launch failed: %v", err)
		}
		return err
	}
	prBinDisplay := install.PrDownloaderBin
	if prBinDisplay == "" {
		prBinDisplay = "(none)"
	}
	logger.logf("INFO", "resolved install: dataDir=%s engineBin=%s prDownloader=%s", install.DataDir, install.EngineBin, prBinDisplay)

	isolatedDir := strings.TrimSpace(opts.IsolatedDir)
	cacheDir := strings.TrimSpace(opts.AssetCacheDir)
	if isolatedDir == "" {
		isolatedDir, err = os.MkdirTemp("", "within-reason-launch-*")
		if err != nil {
			err = fmt.Errorf("create isolated launch directory: %w", err)
			logger.logf("ERROR", "launch failed: %v", err)
			return err
		}
		if cacheDir == "" {
			cacheDir = DefaultAssetCacheDir(goos)
		}
		if cacheDir == "" {
			cacheDir = isolatedDir
		}
	} else {
		if err := os.MkdirAll(isolatedDir, 0o755); err != nil {
			err = fmt.Errorf("create isolated launch directory %q: %w", isolatedDir, err)
			logger.logf("ERROR", "launch failed: %v", err)
			return err
		}
		if cacheDir == "" {
			cacheDir = isolatedDir
		}
	}

	if payload.ManagedMap != nil {
		if err := ensureManagedMap(ctx, serverBase, token, cacheDir, isolatedDir, payload, opts.HTTPClient); err != nil {
			return fmt.Errorf("prepare managed map: %w", err)
		}
		logger.logf("INFO", "mounted map %s in isolated maps directory", payload.MapName)
	}
	if opts.SkipAssetDownload {
		logger.logf("INFO", "pr-downloader: skipped (--skip-download)")
	} else {
		prStatus, prErr := ensureAssetsWithStatus(ctx, install, cacheDir, payload)
		if prErr != nil {
			logger.logf("ERROR", "launch failed: %v", prErr)
			return prErr
		}
		logger.logf("INFO", "pr-downloader: %s (cacheDir=%s)", prStatus, cacheDir)
	}

	if len(payload.Mutators) > 0 {
		mutStatus, mutErr := ensureMutatorsWithStatus(
			ctx,
			serverBase,
			token,
			cacheDir,
			isolatedDir,
			payload.Mutators,
			opts.HTTPClient,
			logger,
		)
		if mutErr != nil {
			logger.logf("ERROR", "launch failed: %v", mutErr)
			return mutErr
		}
		logger.logf("INFO", "mutators: %s (isolatedGamesDir=%s)", mutStatus, filepath.Join(isolatedDir, "games"))
	}

	var save func() error
	if opts.IsolatedDir == "" {
		save, err = prepareSettings(install, isolatedDir, payload.settingsMode(), false)
	} else {
		err = seedIsolatedUserSettings(install, isolatedDir)
	}
	if err != nil {
		logger.logf("ERROR", "launch failed: %v", err)
		return err
	}

	scriptPath := filepath.Join(isolatedDir, "script.txt")
	if err := os.WriteFile(scriptPath, []byte(RenderClientScript(payload)), 0o600); err != nil {
		err = fmt.Errorf("write client script %q: %w", scriptPath, err)
		logger.logf("ERROR", "launch failed: %v", err)
		return err
	}

	env, args := BuildSpringEnvAndArgsWithCache(goos, install, isolatedDir, cacheDir, scriptPath)

	var cmd *exec.Cmd
	if opts.Wait {
		cmd = exec.CommandContext(ctx, install.EngineBin, args...)
	} else {
		cmd = exec.Command(install.EngineBin, args...)
	}
	cmd.Env = env
	cmd.Dir = isolatedDir
	if opts.Stdout != nil {
		cmd.Stdout = opts.Stdout
	}
	if opts.Stderr != nil {
		cmd.Stderr = opts.Stderr
	}

	if err := cmd.Start(); err != nil {
		err = fmt.Errorf("start spring: %w", err)
		logger.logf("ERROR", "launch failed: %v", err)
		return err
	}

	if opts.OnStarted != nil {
		opts.OnStarted()
	}
	pid := 0
	if cmd.Process != nil {
		pid = cmd.Process.Pid
	}
	logger.logf("INFO", "spawned spring: pid=%d isolatedDir=%s engineBin=%s wait=%t", pid, isolatedDir, install.EngineBin, opts.Wait || save != nil)

	if opts.Wait || save != nil {
		if err := cmd.Wait(); err != nil {
			err = fmt.Errorf("spring exited with error: %w", err)
			logger.logf("ERROR", "launch failed (pid=%d): %v", pid, err)
			return err
		}
		logger.logf("INFO", "spring exited cleanly: pid=%d", pid)
		if save != nil {
			if err := save(); err != nil {
				logger.logf("ERROR", "save game settings: %v", err)
				return fmt.Errorf("save game settings: %w", err)
			}
		}
	}

	return nil
}

var isolatedSpringSettingsOverrides = []struct {
	key   string
	value string
}{
	{"LogFlush", "1"},
	{"InitialNetworkTimeout", "60"},
	{"NetworkTimeout", "60"},
}

func applySpringSettingsOverrides(raw string) string {
	normalized := strings.ReplaceAll(raw, "\r\n", "\n")
	lines := strings.Split(normalized, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}

	seen := make(map[string]bool, len(isolatedSpringSettingsOverrides))
	out := make([]string, 0, len(lines)+len(isolatedSpringSettingsOverrides))

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		matchedKey := ""
		if trimmed != "" && !strings.HasPrefix(trimmed, "#") && !strings.HasPrefix(trimmed, ";") && !strings.HasPrefix(trimmed, "//") {
			if k, _, ok := strings.Cut(trimmed, "="); ok {
				key := strings.TrimSpace(k)
				for _, ov := range isolatedSpringSettingsOverrides {
					if strings.EqualFold(key, ov.key) {
						matchedKey = ov.key
						if !seen[ov.key] {
							seen[ov.key] = true
							out = append(out, ov.key+" = "+ov.value)
						}
						break
					}
				}
			}
		}
		if matchedKey == "" {
			out = append(out, line)
		}
	}

	for _, ov := range isolatedSpringSettingsOverrides {
		if !seen[ov.key] {
			out = append(out, ov.key+" = "+ov.value)
		}
	}

	return strings.Join(out, "\n") + "\n"
}

const maxSeedConfigFileBytes = 4 * 1024 * 1024 // 4 MiB cap (skips large perf caches like pip_history.bin)

var isolatedRootSettingsFiles = []string{
	"uikeys.txt",
	"optionsPresets.json",
	"chobby_config.json",
	"favourite_maps.txt",
}

var isolatedConfigSubdirs = []string{
	filepath.Join("LuaUI", "Config"),
	filepath.Join("LuaMenu", "Config"),
}

// mergeSpringSettingsText merges base defaults (e.g. engine springsettings.cfg)
// with user overrides (barDataDir/springsettings.cfg), where user keys win
// case-insensitively while preserving order.
func mergeSpringSettingsText(baseRaw, userRaw string) string {
	baseTrim := strings.TrimSpace(baseRaw)
	userTrim := strings.TrimSpace(userRaw)
	if baseTrim == "" {
		return userRaw
	}
	if userTrim == "" {
		return baseRaw
	}

	userKeys := make(map[string]bool)
	userLines := strings.Split(strings.ReplaceAll(userRaw, "\r\n", "\n"), "\n")
	for _, line := range userLines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") || strings.HasPrefix(trimmed, ";") || strings.HasPrefix(trimmed, "//") {
			continue
		}
		if k, _, ok := strings.Cut(trimmed, "="); ok {
			userKeys[strings.ToLower(strings.TrimSpace(k))] = true
		}
	}

	var out []string
	baseLines := strings.Split(strings.ReplaceAll(baseRaw, "\r\n", "\n"), "\n")
	for _, line := range baseLines {
		trimmed := strings.TrimSpace(line)
		if trimmed != "" && !strings.HasPrefix(trimmed, "#") && !strings.HasPrefix(trimmed, ";") && !strings.HasPrefix(trimmed, "//") {
			if k, _, ok := strings.Cut(trimmed, "="); ok {
				if userKeys[strings.ToLower(strings.TrimSpace(k))] {
					continue
				}
			}
		}
		out = append(out, line)
	}
	out = append(out, userLines...)
	return strings.Join(out, "\n")
}

// ensureIsolatedSpringSettings creates <isolatedDir>/springsettings.cfg if it
// does not already exist (seeding it with a read-only copy of
// <barDataDir>/springsettings.cfg when available) and ensures LogFlush = 1,
// InitialNetworkTimeout = 60, and NetworkTimeout = 60 are set without ever
// modifying barDataDir.
func ensureIsolatedSpringSettings(barDataDir, isolatedDir string) error {
	return ensureIsolatedSpringSettingsWithEngine(barDataDir, "", isolatedDir)
}

func ensureIsolatedSpringSettingsWithEngine(barDataDir, engineDir, isolatedDir string) error {
	dstPath := filepath.Join(isolatedDir, "springsettings.cfg")
	var base string
	if existing, err := os.ReadFile(dstPath); err == nil {
		base = string(existing)
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("read isolated springsettings.cfg %q: %w", dstPath, err)
	} else {
		var engineRaw string
		if strings.TrimSpace(engineDir) != "" {
			if raw, err := os.ReadFile(filepath.Join(engineDir, "springsettings.cfg")); err == nil {
				engineRaw = string(raw)
			}
		}
		var userRaw string
		if strings.TrimSpace(barDataDir) != "" {
			if raw, err := os.ReadFile(filepath.Join(barDataDir, "springsettings.cfg")); err == nil {
				userRaw = string(raw)
			}
		}
		base = mergeSpringSettingsText(engineRaw, userRaw)
	}

	updated := applySpringSettingsOverrides(base)
	if err := os.WriteFile(dstPath, []byte(updated), 0o644); err != nil {
		return fmt.Errorf("write isolated springsettings.cfg %q: %w", dstPath, err)
	}
	return nil
}

// copyFileIfMissingReadOnly copies src to dst if src is a regular file under
// maxSeedConfigFileBytes and dst does not yet exist. Never modifies src.
func copyFileIfMissingReadOnly(src, dst string) {
	if _, err := os.Stat(dst); err == nil {
		return
	}
	info, err := os.Stat(src)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxSeedConfigFileBytes {
		return
	}
	data, err := os.ReadFile(src)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return
	}
	_ = os.WriteFile(dst, data, 0o644)
}

// seedIsolatedUserSettings copies the player's read-only BAR settings
// (springsettings.cfg, uikeys.txt, optionsPresets.json, chobby_config.json,
// LuaUI/Config/* including BYAR.lua & keybind_profiles.json, and LuaMenu/Config/*)
// into isolatedDir so BAR's LuaUI (which loads BYAR.lua via raw io.open relative
// to --write-dir) and keybindings match the official BAR launcher without ever
// modifying install.DataDir.
func seedIsolatedUserSettings(install detect.BarInstall, isolatedDir string) error {
	engineDir := ""
	if strings.TrimSpace(install.EngineBin) != "" {
		engineDir = filepath.Dir(install.EngineBin)
	}
	if err := ensureIsolatedSpringSettingsWithEngine(install.DataDir, engineDir, isolatedDir); err != nil {
		return err
	}

	barDataDir := strings.TrimSpace(install.DataDir)
	if barDataDir == "" {
		return nil
	}

	for _, rel := range isolatedRootSettingsFiles {
		copyFileIfMissingReadOnly(
			filepath.Join(barDataDir, rel),
			filepath.Join(isolatedDir, rel),
		)
	}

	for _, subdir := range isolatedConfigSubdirs {
		srcDir := filepath.Join(barDataDir, subdir)
		entries, err := os.ReadDir(srcDir)
		if err != nil {
			continue
		}
		dstDir := filepath.Join(isolatedDir, subdir)
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			name := entry.Name()
			if strings.EqualFold(name, "pip_history.bin") {
				continue
			}
			copyFileIfMissingReadOnly(
				filepath.Join(srcDir, name),
				filepath.Join(dstDir, name),
			)
		}
	}

	return nil
}

func resolveInstall(goos, engineVersion, barDirOverride, engineBinOverride string) (detect.BarInstall, error) {
	install, err := detect.FindBarInstall(goos, engineVersion, barDirOverride, nil)
	if err == nil {
		if strings.TrimSpace(engineBinOverride) != "" {
			install.EngineBin = engineBinOverride
		}
		return install, nil
	}

	if strings.TrimSpace(engineBinOverride) != "" && barDirOverride != "" {
		dataDir := barDirOverride
		if info, statErr := os.Stat(filepath.Join(barDirOverride, "data")); statErr == nil && info.IsDir() {
			dataDir = filepath.Join(barDirOverride, "data")
		}
		if info, statErr := os.Stat(dataDir); statErr == nil && info.IsDir() {
			return detect.BarInstall{
				DataDir:   dataDir,
				EngineBin: engineBinOverride,
			}, nil
		}
	}

	return detect.BarInstall{}, err
}

func validateServerBase(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", errors.New("server URL must not be empty")
	}
	if hasControlOrSpace(raw) {
		return "", errors.New("server URL must not contain whitespace or control characters")
	}
	if strings.Contains(raw, "#") {
		return "", errors.New("server URL must not contain a fragment")
	}
	if strings.Contains(raw, "?") {
		return "", errors.New("server URL must not contain a query string")
	}

	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("parse server URL: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("server URL scheme must be http or https, got %q", u.Scheme)
	}
	if u.User != nil {
		return "", errors.New("server URL must not contain embedded credentials")
	}
	if u.Host == "" || u.Hostname() == "" {
		return "", errors.New("server URL must include a host")
	}
	if u.RawQuery != "" {
		return "", errors.New("server URL must not contain a query string")
	}
	if u.Fragment != "" {
		return "", errors.New("server URL must not contain a fragment")
	}

	u.Scheme = scheme
	u.Path = strings.TrimRight(u.Path, "/")
	u.RawPath = ""
	return strings.TrimRight(u.String(), "/"), nil
}

func validateSafeIdentifier(label, val string, rejectDotDot bool) error {
	if val == "" {
		return fmt.Errorf("%s must not be empty", label)
	}
	if strings.ContainsAny(val, `/\`) {
		return fmt.Errorf("%s must not contain path separators", label)
	}
	if rejectDotDot && (val == "." || strings.Contains(val, "..")) {
		return fmt.Errorf("%s must not be '.' or contain '..'", label)
	}
	if hasControlOrSpace(val) {
		return fmt.Errorf("%s must not contain whitespace or control characters", label)
	}
	return nil
}

func hasControlOrSpace(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f || unicode.IsSpace(r) {
			return true
		}
	}
	return false
}

func rejectTDFUnsafeChars(field, val string) error {
	for _, r := range val {
		if r < 0x20 || r == 0x7f {
			return fmt.Errorf("launch payload field %s contains disallowed control character", field)
		}
		switch r {
		case '\r', '\n', '\x00', '{', '}', ';', '[', ']':
			return fmt.Errorf("launch payload field %s contains disallowed TDF character %q", field, r)
		}
	}
	return nil
}

func validateEngineVersion(engineVersion string) error {
	if engineVersion != strings.TrimSpace(engineVersion) {
		return fmt.Errorf("invalid engineVersion %q: surrounding whitespace is not allowed", engineVersion)
	}
	if engineVersion == "." || strings.Contains(engineVersion, "..") || strings.ContainsAny(engineVersion, "/\\\x00") {
		return fmt.Errorf("invalid engineVersion %q: path traversal and separators are not allowed", engineVersion)
	}
	return nil
}

func validateHostIP(host string) error {
	if strings.HasPrefix(host, "-") {
		return fmt.Errorf("invalid hostIp %q: leading dash is not allowed", host)
	}
	if hasControlOrSpace(host) {
		return fmt.Errorf("invalid hostIp %q: whitespace and control characters are not allowed", host)
	}
	if net.ParseIP(host) != nil {
		return nil
	}
	if isValidHostname(host) {
		return nil
	}
	return fmt.Errorf("invalid hostIp %q: must be a valid IP address or hostname", host)
}

func isValidHostname(host string) bool {
	if len(host) == 0 || len(host) > 253 {
		return false
	}
	if strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") {
		return false
	}
	labels := strings.Split(host, ".")
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 {
			return false
		}
		if label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for i := 0; i < len(label); i++ {
			c := label[i]
			isAlphaNum := (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
			if !isAlphaNum && c != '-' {
				return false
			}
		}
	}
	return true
}

func extractServerErrorDetail(body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return ""
	}
	var errObj struct {
		Message string `json:"message"`
		Error   string `json:"error"`
	}
	if json.Unmarshal(body, &errObj) == nil {
		if errObj.Message != "" {
			return errObj.Message
		}
		if errObj.Error != "" {
			return errObj.Error
		}
	}
	return trimmed
}

func hasMapAsset(dir, mapName string) bool {
	if strings.TrimSpace(dir) == "" || strings.TrimSpace(mapName) == "" {
		return false
	}

	wantNorm := normalizeAssetName(mapName)
	mapsDir := filepath.Join(dir, "maps")
	if entries, err := os.ReadDir(mapsDir); err == nil {
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			name := entry.Name()
			ext := strings.ToLower(filepath.Ext(name))
			if ext != ".sd7" && ext != ".sdz" {
				continue
			}
			stem := strings.TrimSuffix(name, filepath.Ext(name))
			if stem == mapName || normalizeAssetName(stem) == wantNorm {
				return true
			}
		}
	}

	return archiveCacheHasAsset(dir, mapName, "maps")
}

func hasGameAsset(dataDir, isolatedDir, gameType string) bool {
	if strings.TrimSpace(gameType) == "" {
		return false
	}

	searchDirs := []string{}
	if strings.TrimSpace(dataDir) != "" {
		searchDirs = append(searchDirs, dataDir)
	}
	if strings.TrimSpace(isolatedDir) != "" && isolatedDir != dataDir {
		searchDirs = append(searchDirs, isolatedDir)
	}

	// 1. Check Rapid versions.gz -> packages/<md5>.sdp
	if rapidPackageInstalled(searchDirs, gameType) {
		return true
	}

	// 2. Check standalone archives in games/ or ArchiveCache*.lua
	wantNorm := normalizeAssetName(gameType)
	for _, dir := range searchDirs {
		gamesDir := filepath.Join(dir, "games")
		if entries, err := os.ReadDir(gamesDir); err == nil {
			for _, entry := range entries {
				name := entry.Name()
				ext := strings.ToLower(filepath.Ext(name))
				if ext != ".sd7" && ext != ".sdz" && ext != ".sdd" {
					continue
				}
				stem := strings.TrimSuffix(name, filepath.Ext(name))
				if stem == gameType || normalizeAssetName(stem) == wantNorm {
					return true
				}
			}
		}
		if archiveCacheHasAsset(dir, gameType, "packages") || archiveCacheHasAsset(dir, gameType, "games") {
			return true
		}
	}

	return false
}

func rapidPackageInstalled(searchDirs []string, gameType string) bool {
	targetTag := strings.TrimPrefix(gameType, "rapid://")
	for _, dir := range searchDirs {
		rapidRoot := filepath.Join(dir, "rapid")
		if info, err := os.Stat(rapidRoot); err != nil || !info.IsDir() {
			continue
		}

		var matchedHashes []string
		_ = filepath.WalkDir(rapidRoot, func(path string, d os.DirEntry, err error) error {
			if err != nil || d.IsDir() || d.Name() != "versions.gz" {
				return nil
			}
			hashes, scanErr := findHashesInVersionsGz(path, gameType, targetTag)
			if scanErr == nil {
				matchedHashes = append(matchedHashes, hashes...)
			}
			return nil
		})

		for _, hash := range matchedHashes {
			if packageExistsInAnyDir(searchDirs, hash+".sdp") {
				return true
			}
		}
	}
	return false
}

func findHashesInVersionsGz(gzPath, gameType, targetTag string) ([]string, error) {
	f, err := os.Open(gzPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	gr, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer gr.Close()

	var hashes []string
	scanner := bufio.NewScanner(gr)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, ",", 4)
		if len(parts) < 4 {
			continue
		}
		tag := parts[0]
		md5Hash := parts[1]
		displayName := parts[3]
		if md5Hash == "" {
			continue
		}
		if displayName == gameType || tag == targetTag {
			hashes = append(hashes, md5Hash)
		}
	}
	return hashes, scanner.Err()
}

func packageExistsInAnyDir(dirs []string, filename string) bool {
	for _, dir := range dirs {
		p := filepath.Join(dir, "packages", filename)
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return true
		}
	}
	return false
}

func archiveCacheHasAsset(dir, displayName, assetSubdir string) bool {
	matches, err := filepath.Glob(filepath.Join(dir, "cache", "ArchiveCache*.lua"))
	if err != nil || len(matches) == 0 {
		return false
	}

	wantArchiveNameLine := fmt.Sprintf(`name = %q,`, displayName)
	for _, cachePath := range matches {
		if scanArchiveCacheFile(cachePath, dir, assetSubdir, wantArchiveNameLine) {
			return true
		}
	}
	return false
}

func scanArchiveCacheFile(cachePath, dir, assetSubdir, wantNameLine string) bool {
	f, err := os.Open(cachePath)
	if err != nil {
		return false
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	var currentArchiveFile string
	var currentPath string
	archivedataDepth := 0

	for scanner.Scan() {
		trimmed := strings.TrimSpace(scanner.Text())
		if archivedataDepth == 0 {
			if trimmed == "archivedata = {" {
				archivedataDepth = 1
				continue
			}
			if strings.HasPrefix(trimmed, `name = "`) && strings.HasSuffix(trimmed, `",`) {
				currentArchiveFile = extractQuotedLuaValue(trimmed)
			} else if strings.HasPrefix(trimmed, `path = "`) && strings.HasSuffix(trimmed, `",`) {
				currentPath = extractQuotedLuaValue(trimmed)
			}
			continue
		}

		if strings.HasSuffix(trimmed, "{") {
			archivedataDepth++
			continue
		}
		if trimmed == "}," || trimmed == "}" {
			archivedataDepth--
			if archivedataDepth <= 0 {
				archivedataDepth = 0
				currentArchiveFile = ""
				currentPath = ""
			}
			continue
		}

		if archivedataDepth == 1 && trimmed == wantNameLine && currentArchiveFile != "" {
			if currentPath != "" {
				if info, statErr := os.Stat(filepath.Join(currentPath, currentArchiveFile)); statErr == nil && !info.IsDir() {
					return true
				}
			}
			if info, statErr := os.Stat(filepath.Join(dir, assetSubdir, currentArchiveFile)); statErr == nil && !info.IsDir() {
				return true
			}
		}
	}

	return false
}

func extractQuotedLuaValue(line string) string {
	start := strings.IndexByte(line, '"')
	end := strings.LastIndexByte(line, '"')
	if start == -1 || end <= start {
		return ""
	}
	return line[start+1 : end]
}

func normalizeAssetName(s string) string {
	return strings.ReplaceAll(strings.ToLower(strings.TrimSpace(s)), " ", "_")
}

func validateMutatorSpec(m MutatorArchiveSpec) error {
	required := []struct {
		name  string
		value string
	}{
		{"id", m.ID},
		{"name", m.Name},
		{"fileName", m.FileName},
		{"sha256", m.SHA256},
		{"downloadUrl", m.DownloadURL},
		{"gameType", m.GameType},
	}
	for _, f := range required {
		if strings.TrimSpace(f.value) == "" {
			return fmt.Errorf("mutator field %s must not be empty", f.name)
		}
	}

	if err := rejectTDFUnsafeChars("mutators[].gameType", m.GameType); err != nil {
		return err
	}
	if err := rejectTDFUnsafeChars("mutators[].fileName", m.FileName); err != nil {
		return err
	}
	if err := rejectTDFUnsafeChars("mutators[].id", m.ID); err != nil {
		return err
	}
	if err := validateMutatorFileName(m.FileName); err != nil {
		return err
	}
	if err := validateSHA256Hex(m.SHA256); err != nil {
		return err
	}
	if err := validateMutatorDownloadURL(m.DownloadURL); err != nil {
		return err
	}
	return nil
}

func validateMutatorFileName(f string) error {
	if f == "" {
		return errors.New("mutator fileName must not be empty")
	}
	if len(f) > maxMutatorFileNameLen {
		return fmt.Errorf("mutator fileName %q exceeds maximum length %d", f, maxMutatorFileNameLen)
	}
	if hasControlOrSpace(f) {
		return fmt.Errorf("mutator fileName %q must not contain whitespace or control characters", f)
	}
	if strings.HasPrefix(f, "-") {
		return fmt.Errorf("invalid mutator fileName %q: leading dash is not allowed", f)
	}
	if strings.ContainsAny(f, "/\\:\x00") || strings.Contains(f, "..") || f == "." || filepath.Base(f) != f {
		return fmt.Errorf("invalid mutator fileName %q: must be a single safe filename", f)
	}
	if !strings.HasSuffix(strings.ToLower(f), ".sdz") || len(f) <= len(".sdz") {
		return fmt.Errorf("invalid mutator fileName %q: must end with .sdz", f)
	}
	return nil
}

func validateSHA256Hex(s string) error {
	if !sha256HexRe.MatchString(s) {
		return fmt.Errorf("invalid mutator sha256 %q: expected 64 hex characters", s)
	}
	return nil
}

func validateMutatorDownloadURL(raw string) error {
	if raw == "" {
		return errors.New("mutator downloadUrl must not be empty")
	}
	if hasControlOrSpace(raw) {
		return fmt.Errorf("mutator downloadUrl %q must not contain whitespace or control characters", raw)
	}
	if strings.HasPrefix(raw, "/") {
		if strings.HasPrefix(raw, "//") || strings.HasPrefix(raw, `/\`) {
			return fmt.Errorf("invalid mutator downloadUrl %q: protocol-relative paths are not allowed", raw)
		}
		u, err := url.Parse(raw)
		if err != nil {
			return fmt.Errorf("parse mutator downloadUrl %q: %w", raw, err)
		}
		if u.Scheme != "" || u.Host != "" || u.User != nil {
			return fmt.Errorf("invalid mutator downloadUrl %q: relative path must not specify scheme, host, or userinfo", raw)
		}
		return nil
	}

	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("parse mutator downloadUrl %q: %w", raw, err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("invalid mutator downloadUrl %q: scheme must be http or https", raw)
	}
	if u.User != nil {
		return fmt.Errorf("invalid mutator downloadUrl %q: embedded user credentials are not allowed", raw)
	}
	if u.Host == "" || u.Hostname() == "" {
		return fmt.Errorf("invalid mutator downloadUrl %q: must include a host", raw)
	}
	return nil
}

func resolveMutatorDownloadURL(serverBase, downloadURL, joinToken string) (string, error) {
	normalizedServer, err := validateServerBase(serverBase)
	if err != nil {
		return "", fmt.Errorf("invalid server base for mutator download: %w", err)
	}
	if err := validateMutatorDownloadURL(downloadURL); err != nil {
		return "", err
	}
	if joinToken != "" {
		if err := validateSafeIdentifier("token", joinToken, false); err != nil {
			return "", err
		}
	}

	baseURL, err := url.Parse(normalizedServer)
	if err != nil {
		return "", fmt.Errorf("parse server base URL: %w", err)
	}
	dlURL, err := url.Parse(downloadURL)
	if err != nil {
		return "", fmt.Errorf("parse mutator downloadUrl: %w", err)
	}
	if dlURL.User != nil {
		return "", errors.New("mutator downloadUrl must not contain embedded user credentials")
	}

	resolved := baseURL.ResolveReference(dlURL)
	resolved.Scheme = strings.ToLower(resolved.Scheme)
	if resolved.User != nil {
		return "", errors.New("resolved mutator download URL must not contain embedded user credentials")
	}
	if resolved.Scheme != baseURL.Scheme || !strings.EqualFold(resolved.Host, baseURL.Host) {
		return "", fmt.Errorf(
			"cross-origin mutator download URL rejected (resolved=%s://%s, expected=%s://%s)",
			resolved.Scheme,
			resolved.Host,
			baseURL.Scheme,
			baseURL.Host,
		)
	}
	resolved.Fragment = ""

	if joinToken != "" {
		q := resolved.Query()
		if q.Get("token") == "" {
			q.Set("token", joinToken)
			resolved.RawQuery = q.Encode()
		}
	}
	return resolved.String(), nil
}

func newMutatorHTTPClient(baseClient *http.Client, origin *url.URL) *http.Client {
	var transport http.RoundTripper
	var existingCheck func(*http.Request, []*http.Request) error
	if baseClient != nil {
		transport = baseClient.Transport
		existingCheck = baseClient.CheckRedirect
	}
	return &http.Client{
		Transport: transport,
		Timeout:   mutatorDownloadTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > maxMutatorRedirects {
				return fmt.Errorf("mutator download exceeded %d redirects", maxMutatorRedirects)
			}
			if req.URL == nil {
				return errors.New("mutator redirect target URL is nil")
			}
			if req.URL.User != nil {
				return errors.New("mutator redirect target must not contain user credentials")
			}
			if !strings.EqualFold(req.URL.Scheme, origin.Scheme) || !strings.EqualFold(req.URL.Host, origin.Host) {
				return fmt.Errorf(
					"cross-origin mutator redirect rejected (%s://%s != %s://%s)",
					strings.ToLower(req.URL.Scheme),
					req.URL.Host,
					origin.Scheme,
					origin.Host,
				)
			}
			if existingCheck != nil {
				return existingCheck(req, via)
			}
			return nil
		},
	}
}

func sanitizeURLError(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr != nil {
		copyErr := *urlErr
		copyErr.URL = SanitizeJoinURI(urlErr.URL)
		return &copyErr
	}
	return err
}

func ensureMutatorsWithStatus(
	ctx context.Context,
	serverBase string,
	joinToken string,
	cacheDir string,
	isolatedDir string,
	mutators []MutatorArchiveSpec,
	httpClient *http.Client,
	logger *diagnosticLogger,
) (string, error) {
	if len(mutators) == 0 {
		return "skipped (no mutators)", nil
	}
	if strings.TrimSpace(isolatedDir) == "" {
		return "", errors.New("isolatedDir must not be empty")
	}
	if strings.TrimSpace(cacheDir) == "" {
		return "", errors.New("cacheDir must not be empty")
	}

	normalizedServer, err := validateServerBase(serverBase)
	if err != nil {
		return "", fmt.Errorf("invalid server base: %w", err)
	}
	originURL, err := url.Parse(normalizedServer)
	if err != nil {
		return "", fmt.Errorf("parse server base URL: %w", err)
	}

	for i, m := range mutators {
		if err := validateMutatorSpec(m); err != nil {
			return "", fmt.Errorf("mutators[%d]: %w", i, err)
		}
	}

	mutatorCacheDir := filepath.Join(cacheDir, "mutators")
	if err := os.MkdirAll(mutatorCacheDir, 0o755); err != nil {
		return "", fmt.Errorf("create mutator cache directory %q: %w", mutatorCacheDir, err)
	}
	gamesDir := filepath.Join(isolatedDir, "games")
	if err := os.MkdirAll(gamesDir, 0o755); err != nil {
		return "", fmt.Errorf("create isolated games directory %q: %w", gamesDir, err)
	}

	dlClient := newMutatorHTTPClient(httpClient, originURL)
	cachedHits := 0
	downloaded := 0

	for _, m := range mutators {
		wantHash := strings.ToLower(strings.TrimSpace(m.SHA256))
		cachedPath := filepath.Join(mutatorCacheDir, wantHash+".sdz")

		gotHash, hashErr := fileSHA256Hex(cachedPath)
		if hashErr == nil && gotHash == wantHash {
			cachedHits++
			logger.logf("INFO", "mutator cache hit: id=%s file=%s sha256=%s", m.ID, m.FileName, wantHash)
		} else {
			if hashErr != nil && !errors.Is(hashErr, os.ErrNotExist) {
				logger.logf("WARN", "removing corrupt cached mutator %s: %v", cachedPath, hashErr)
				_ = os.Remove(cachedPath)
			} else if hashErr == nil && gotHash != wantHash {
				logger.logf("WARN", "removing mismatched cached mutator %s: got=%s want=%s", cachedPath, gotHash, wantHash)
				_ = os.Remove(cachedPath)
			}

			dlURL, err := resolveMutatorDownloadURL(normalizedServer, m.DownloadURL, joinToken)
			if err != nil {
				return "", err
			}
			logger.logf("INFO", "downloading mutator: id=%s file=%s url=%s", m.ID, m.FileName, SanitizeJoinURI(dlURL))
			if err := downloadAndVerifyArchive(ctx, dlClient, dlURL, m.FileName, wantHash, mutatorCacheDir, cachedPath, 0); err != nil {
				return "", err
			}
			downloaded++
		}

		if err := mountMutatorFile(cachedPath, gamesDir, m.FileName); err != nil {
			return "", err
		}
	}

	return fmt.Sprintf("mounted %d mutator(s) (%d cached, %d downloaded)", len(mutators), cachedHits, downloaded), nil
}

func downloadAndVerifyArchive(
	ctx context.Context,
	client *http.Client,
	dlURL string,
	fileName string,
	wantHash string,
	mutatorCacheDir string,
	cachedPath string,
	expectedSize int64,
) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, dlURL, nil)
	if err != nil {
		return fmt.Errorf("build mutator request for %q: %w", fileName, err)
	}
	setLauncherHeaders(req)

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("download mutator %q: %w", fileName, sanitizeURLError(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))
		detail := extractServerErrorDetail(errBody)
		if detail != "" {
			return fmt.Errorf("download mutator %q failed with HTTP %d: %s", fileName, resp.StatusCode, detail)
		}
		return fmt.Errorf("download mutator %q failed with HTTP %d", fileName, resp.StatusCode)
	}

	if resp.ContentLength > mutatorArchiveLimitBytes {
		return fmt.Errorf(
			"mutator %q content-length %d bytes exceeds maximum allowed %d bytes",
			fileName,
			resp.ContentLength,
			mutatorArchiveLimitBytes,
		)
	}

	tmpFile, err := os.CreateTemp(mutatorCacheDir, wantHash+".*.tmp")
	if err != nil {
		return fmt.Errorf("create temp file for mutator %q: %w", fileName, err)
	}
	tmpPath := tmpFile.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	limited := io.LimitReader(resp.Body, mutatorArchiveLimitBytes+1)
	written, copyErr := io.Copy(io.MultiWriter(tmpFile, hasher), limited)
	closeErr := tmpFile.Close()
	if copyErr != nil {
		return fmt.Errorf("stream mutator %q: %w", fileName, copyErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close temp mutator %q: %w", fileName, closeErr)
	}
	if written > mutatorArchiveLimitBytes {
		return fmt.Errorf("mutator %q exceeds maximum allowed size of %d bytes", fileName, mutatorArchiveLimitBytes)
	}

	if expectedSize > 0 && written != expectedSize {
		return fmt.Errorf("archive %q size mismatch: got %d, want %d", fileName, written, expectedSize)
	}
	gotHash := hex.EncodeToString(hasher.Sum(nil))
	if gotHash != wantHash {
		return fmt.Errorf("mutator %q SHA-256 mismatch: got %s, want %s", fileName, gotHash, wantHash)
	}

	if err := os.Chmod(tmpPath, 0o644); err != nil {
		return fmt.Errorf("chmod cached mutator %q: %w", fileName, err)
	}
	if err := renameReplace(tmpPath, cachedPath); err != nil {
		return fmt.Errorf("store cached mutator %q: %w", fileName, err)
	}
	cleanupTemp = false
	return nil
}

func mountMutatorFile(cachedPath, gamesDir, fileName string) error {
	absGames, err := filepath.Abs(gamesDir)
	if err != nil {
		return fmt.Errorf("resolve isolated games directory %q: %w", gamesDir, err)
	}
	targetPath := filepath.Join(absGames, fileName)
	absTarget, err := filepath.Abs(targetPath)
	if err != nil {
		return fmt.Errorf("resolve mutator target %q: %w", targetPath, err)
	}
	rel, err := filepath.Rel(absGames, absTarget)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || strings.ContainsAny(rel, `/\`) {
		return fmt.Errorf("mutator target path %q escapes games directory %q", fileName, gamesDir)
	}

	src, err := os.Open(cachedPath)
	if err != nil {
		return fmt.Errorf("open cached mutator %q: %w", cachedPath, err)
	}
	defer src.Close()

	tmpFile, err := os.CreateTemp(absGames, "."+fileName+".*.tmp")
	if err != nil {
		return fmt.Errorf("create temp mounted mutator %q: %w", fileName, err)
	}
	tmpPath := tmpFile.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()

	_, copyErr := io.Copy(tmpFile, src)
	closeErr := tmpFile.Close()
	if copyErr != nil {
		return fmt.Errorf("copy mutator %q to isolated games dir: %w", fileName, copyErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close mounted mutator %q: %w", fileName, closeErr)
	}
	if err := os.Chmod(tmpPath, 0o644); err != nil {
		return fmt.Errorf("chmod mounted mutator %q: %w", fileName, err)
	}
	if err := renameReplace(tmpPath, absTarget); err != nil {
		return fmt.Errorf("mount mutator %q: %w", fileName, err)
	}
	cleanupTemp = false
	return nil
}

func renameReplace(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	} else if removeErr := os.Remove(dst); removeErr == nil || errors.Is(removeErr, os.ErrNotExist) {
		if err2 := os.Rename(src, dst); err2 == nil {
			return nil
		} else {
			return err2
		}
	} else {
		return err
	}
}

func fileSHA256Hex(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("%q is not a regular file", path)
	}
	if info.Size() > mutatorArchiveLimitBytes {
		return "", fmt.Errorf("%q exceeds maximum mutator size %d bytes", path, mutatorArchiveLimitBytes)
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(h, io.LimitReader(f, mutatorArchiveLimitBytes+1)); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

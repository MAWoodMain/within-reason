package detect

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

// BarInstall describes a discovered read-only Beyond All Reason installation
// and the specific Recoil engine binary requested for a match.
type BarInstall struct {
	DataDir         string
	EngineBin       string
	PrDownloaderBin string
}

// EngineVersionMissingError indicates that a BAR installation was found, but
// the requested Recoil engine version is not installed.
type EngineVersionMissingError struct {
	DataDir           string
	RequestedVersion  string
	InstalledVersions []string
}

func (e *EngineVersionMissingError) Error() string {
	return fmt.Sprintf(
		"Required Recoil engine %s not found in your BAR install — please open Beyond All Reason to update",
		e.RequestedVersion,
	)
}

// DefaultCandidates returns the standard BAR data directory candidates for goos
// ("linux" or "windows") in priority order.
func DefaultCandidates(goos string) []string {
	if goos == "" {
		goos = runtime.GOOS
	}

	var raw []string
	switch goos {
	case "windows":
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData == "" {
			if userProfile := os.Getenv("USERPROFILE"); userProfile != "" {
				localAppData = joinForOS(goos, userProfile, "AppData", "Local")
			}
		}
		if localAppData != "" {
			raw = append(raw, joinForOS(goos, localAppData, "Programs", "Beyond-All-Reason", "data"))
		}
		if programFiles := os.Getenv("ProgramFiles"); programFiles != "" {
			raw = append(raw, joinForOS(goos, programFiles, "Beyond-All-Reason", "data"))
		}
	default:
		home := os.Getenv("HOME")
		if home == "" {
			if h, err := os.UserHomeDir(); err == nil {
				home = h
			}
		}
		if home != "" {
			raw = append(raw, filepath.Join(home, ".var", "app", "info.beyondallreason.bar", "data"))
		}
		if stateHome := os.Getenv("XDG_STATE_HOME"); stateHome != "" {
			raw = append(raw, filepath.Join(stateHome, "Beyond All Reason"))
		}
		if home != "" {
			raw = append(raw, filepath.Join(home, ".local", "state", "Beyond All Reason"))
			raw = append(raw, filepath.Join(home, ".local", "share", "Beyond All Reason"))
		}
	}

	return dedupStrings(raw)
}

// DefaultConfigPath returns the per-user within-reason config file path for goos.
func DefaultConfigPath(goos string) string {
	if goos == "" {
		goos = runtime.GOOS
	}

	if goos == "windows" {
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData == "" {
			if userProfile := os.Getenv("USERPROFILE"); userProfile != "" {
				localAppData = joinForOS(goos, userProfile, "AppData", "Local")
			}
		}
		if localAppData == "" {
			return ""
		}
		return joinForOS(goos, localAppData, "within-reason", "config.json")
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
	return filepath.Join(home, ".within-reason", "config.json")
}

// ResolveBarDataDir resolves a user-supplied folder path (root install folder,
// its data/ subdirectory, or its data/engine/ subdirectory) to a valid BAR data
// directory containing an engine/ folder, along with any installed Recoil engine
// versions found inside it.
func ResolveBarDataDir(raw string, goos string) (dataDir string, installedEngines []string, ok bool) {
	if goos == "" {
		goos = runtime.GOOS
	}
	dataDir, ok = resolveDataDir(raw)
	if !ok {
		return "", nil, false
	}
	springName, _ := binaryNames(goos)
	return dataDir, listInstalledEngines(filepath.Join(dataDir, "engine"), springName), true
}

// FindAnyBarDataDir searches overrideDataDir (if non-empty) and candidates
// (defaulting to DefaultCandidates(goos)) for any valid BAR data directory.
func FindAnyBarDataDir(goos string, overrideDataDir string, candidates []string) (dataDir string, installedEngines []string, checked []string, ok bool) {
	if goos == "" {
		goos = runtime.GOOS
	}
	springName, _ := binaryNames(goos)

	if strings.TrimSpace(overrideDataDir) != "" {
		checked = append(checked, strings.TrimSpace(overrideDataDir))
		if resolved, found := resolveDataDir(overrideDataDir); found {
			return resolved, listInstalledEngines(filepath.Join(resolved, "engine"), springName), checked, true
		}
	}

	if candidates == nil {
		candidates = DefaultCandidates(goos)
	}
	for _, candidate := range candidates {
		checked = append(checked, candidate)
		if resolved, found := resolveDataDir(candidate); found {
			return resolved, listInstalledEngines(filepath.Join(resolved, "engine"), springName), checked, true
		}
	}

	return "", nil, dedupStrings(checked), false
}

// FindBarInstall locates a read-only BAR installation and verifies that the
// requested Recoil engineVersion binary exists.
//
// If overrideDataDir is non-empty, only that path (or its data/ subdirectory if
// <overrideDataDir>/data/engine exists) is searched. Otherwise, candidates is
// searched; if candidates is nil, DefaultCandidates(goos) is used.
func FindBarInstall(goos string, engineVersion string, overrideDataDir string, candidates []string) (BarInstall, error) {
	if goos == "" {
		goos = runtime.GOOS
	}
	if err := validateEngineVersion(engineVersion); err != nil {
		return BarInstall{}, err
	}

	springName, prName := binaryNames(goos)
	engineDirName := formatEngineDirName(engineVersion)

	if strings.TrimSpace(overrideDataDir) != "" {
		dataDir, ok := resolveDataDir(overrideDataDir)
		if !ok {
			return BarInstall{}, fmt.Errorf(
				"BAR install not found at %q (expected an engine directory inside it or its data subdirectory)",
				overrideDataDir,
			)
		}
		return inspectInstall(dataDir, engineVersion, engineDirName, springName, prName)
	}

	if candidates == nil {
		candidates = DefaultCandidates(goos)
	}
	if len(candidates) == 0 {
		return BarInstall{}, errors.New("no Beyond All Reason candidate directories to search; specify --bar-dir")
	}

	var firstMissing *EngineVersionMissingError
	for _, candidate := range candidates {
		dataDir, ok := resolveDataDir(candidate)
		if !ok {
			continue
		}
		install, err := inspectInstall(dataDir, engineVersion, engineDirName, springName, prName)
		if err == nil {
			return install, nil
		}
		var missing *EngineVersionMissingError
		if errors.As(err, &missing) && firstMissing == nil {
			firstMissing = missing
			continue
		}
		return BarInstall{}, err
	}

	if firstMissing != nil {
		return BarInstall{}, firstMissing
	}

	return BarInstall{}, fmt.Errorf(
		"no Beyond All Reason installation found (checked: %s); pass --bar-dir to set a custom location",
		strings.Join(candidates, ", "),
	)
}

// SaveConfigBarDir persists barDir into the JSON config file at configPath,
// creating parent directories if needed and preserving any other JSON keys.
func SaveConfigBarDir(configPath string, barDir string) error {
	if strings.TrimSpace(configPath) == "" {
		return errors.New("configPath must not be empty")
	}
	barDir = strings.TrimSpace(barDir)
	if barDir == "" {
		return errors.New("barDir must not be empty")
	}

	cfg := make(map[string]any)
	if existing, err := os.ReadFile(configPath); err == nil && len(strings.TrimSpace(string(existing))) > 0 {
		if err := json.Unmarshal(existing, &cfg); err != nil {
			return fmt.Errorf("parse existing config %q: %w", configPath, err)
		}
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("read config %q: %w", configPath, err)
	}

	cfg["barDir"] = barDir
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}
	data = append(data, '\n')

	dir := filepath.Dir(configPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create config directory %q: %w", dir, err)
	}

	tmpFile, err := os.CreateTemp(dir, ".config-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp config file: %w", err)
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.Write(data); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("write temp config file: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		return fmt.Errorf("close temp config file: %w", err)
	}
	if err := os.Rename(tmpPath, configPath); err != nil {
		return fmt.Errorf("replace config %q: %w", configPath, err)
	}
	cleanup = false
	return nil
}

// LoadConfigBarDir reads the saved barDir from configPath. If configPath does
// not exist, it returns ("", nil).
func LoadConfigBarDir(configPath string) (string, error) {
	if strings.TrimSpace(configPath) == "" {
		return "", nil
	}

	raw, err := os.ReadFile(configPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", nil
		}
		return "", fmt.Errorf("read config %q: %w", configPath, err)
	}

	var cfg struct {
		BarDir string `json:"barDir"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return "", fmt.Errorf("parse config %q: %w", configPath, err)
	}
	return strings.TrimSpace(cfg.BarDir), nil
}

func inspectInstall(dataDir, requestedVersion, engineDirName, springName, prName string) (BarInstall, error) {
	engineRoot := filepath.Join(dataDir, "engine")
	engineDir := filepath.Join(engineRoot, engineDirName)
	engineBin := filepath.Join(engineDir, springName)

	if !isFile(engineBin) {
		return BarInstall{}, &EngineVersionMissingError{
			DataDir:           dataDir,
			RequestedVersion:  requestedVersion,
			InstalledVersions: listInstalledEngines(engineRoot, springName),
		}
	}

	return BarInstall{
		DataDir:         dataDir,
		EngineBin:       engineBin,
		PrDownloaderBin: findPrDownloader(dataDir, engineDir, prName),
	}, nil
}

func resolveDataDir(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	cleaned := filepath.Clean(trimmed)
	if isDir(filepath.Join(cleaned, "engine")) {
		return cleaned, true
	}
	subData := filepath.Join(cleaned, "data")
	if isDir(filepath.Join(subData, "engine")) {
		return subData, true
	}
	if strings.EqualFold(filepath.Base(cleaned), "engine") && isDir(cleaned) {
		parent := filepath.Dir(cleaned)
		if parent != cleaned && isDir(filepath.Join(parent, "engine")) {
			return parent, true
		}
	}
	return "", false
}

func findPrDownloader(dataDir, engineDir, prName string) string {
	candidates := []string{
		filepath.Join(engineDir, prName),
		filepath.Join(dataDir, "bin", prName),
		filepath.Join(dataDir, prName),
		filepath.Join(filepath.Dir(dataDir), "bin", prName),
	}
	for _, p := range candidates {
		if isFile(p) {
			return p
		}
	}
	return ""
}

func listInstalledEngines(engineRoot, springName string) []string {
	entries, err := os.ReadDir(engineRoot)
	if err != nil {
		return nil
	}
	var versions []string
	for _, entry := range entries {
		name := entry.Name()
		dirPath := filepath.Join(engineRoot, name)
		if !isDir(dirPath) {
			continue
		}
		if !isFile(filepath.Join(dirPath, springName)) {
			continue
		}
		versions = append(versions, strings.TrimPrefix(name, "recoil_"))
	}
	sort.Strings(versions)
	return versions
}

func validateEngineVersion(engineVersion string) error {
	if strings.TrimSpace(engineVersion) == "" || engineVersion != strings.TrimSpace(engineVersion) {
		return fmt.Errorf("invalid engine version %q: must be non-empty without surrounding whitespace", engineVersion)
	}
	if engineVersion == "." || strings.Contains(engineVersion, "..") || strings.ContainsAny(engineVersion, "/\\\x00") {
		return fmt.Errorf("invalid engine version %q: path separators and traversal segments are not allowed", engineVersion)
	}
	return nil
}

func formatEngineDirName(engineVersion string) string {
	if strings.HasPrefix(engineVersion, "recoil_") {
		return engineVersion
	}
	return "recoil_" + engineVersion
}

func binaryNames(goos string) (springName, prName string) {
	if goos == "windows" {
		return "spring.exe", "pr-downloader.exe"
	}
	return "spring", "pr-downloader"
}

func joinForOS(goos string, elem ...string) string {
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

func dedupStrings(items []string) []string {
	seen := make(map[string]struct{}, len(items))
	out := make([]string, 0, len(items))
	for _, item := range items {
		if item == "" {
			continue
		}
		if _, ok := seen[item]; ok {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

package detect

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func mustMkFile(t *testing.T, path string, mode os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("MkdirAll(%q): %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"), mode); err != nil {
		t.Fatalf("WriteFile(%q): %v", path, err)
	}
}

func TestFindBarInstall_LinuxFlatpakLayout(t *testing.T) {
	tmp := t.TempDir()
	flatpakData := filepath.Join(tmp, ".var", "app", "info.beyondallreason.bar", "data")
	springPath := filepath.Join(flatpakData, "engine", "recoil_2026.09.03", "spring")
	prPath := filepath.Join(flatpakData, "engine", "recoil_2026.09.03", "pr-downloader")
	mustMkFile(t, springPath, 0o755)
	mustMkFile(t, prPath, 0o755)

	install, err := FindBarInstall("linux", "2026.09.03", "", []string{flatpakData})
	if err != nil {
		t.Fatalf("FindBarInstall returned unexpected error: %v", err)
	}
	if install.DataDir != flatpakData {
		t.Errorf("DataDir = %q, want %q", install.DataDir, flatpakData)
	}
	if install.EngineBin != springPath {
		t.Errorf("EngineBin = %q, want %q", install.EngineBin, springPath)
	}
	if install.PrDownloaderBin != prPath {
		t.Errorf("PrDownloaderBin = %q, want %q", install.PrDownloaderBin, prPath)
	}
}

func TestFindBarInstall_WindowsLayout(t *testing.T) {
	tmp := t.TempDir()
	winData := filepath.Join(tmp, "AppData", "Local", "Programs", "Beyond-All-Reason", "data")
	springExe := filepath.Join(winData, "engine", "recoil_2026.09.03", "spring.exe")
	prExe := filepath.Join(winData, "engine", "recoil_2026.09.03", "pr-downloader.exe")
	mustMkFile(t, springExe, 0o644)
	mustMkFile(t, prExe, 0o644)

	install, err := FindBarInstall("windows", "2026.09.03", "", []string{winData})
	if err != nil {
		t.Fatalf("FindBarInstall returned unexpected error: %v", err)
	}
	if install.DataDir != winData {
		t.Errorf("DataDir = %q, want %q", install.DataDir, winData)
	}
	if install.EngineBin != springExe {
		t.Errorf("EngineBin = %q, want %q", install.EngineBin, springExe)
	}
	if install.PrDownloaderBin != prExe {
		t.Errorf("PrDownloaderBin = %q, want %q", install.PrDownloaderBin, prExe)
	}
}

func TestFindBarInstall_OverrideDataDir_DirectAndParentResolution(t *testing.T) {
	tmp := t.TempDir()
	// Simulate custom drive path like D:\Games\Beyond-All-Reason\data
	customRoot := filepath.Join(tmp, "D_Drive", "Games", "Beyond-All-Reason")
	customData := filepath.Join(customRoot, "data")
	springExe := filepath.Join(customData, "engine", "recoil_2026.09.03", "spring.exe")
	prRootBin := filepath.Join(customRoot, "bin", "pr-downloader.exe")
	mustMkFile(t, springExe, 0o644)
	mustMkFile(t, prRootBin, 0o644)

	// Also create a different candidate install to ensure overrideDataDir takes precedence
	otherCandidate := filepath.Join(tmp, "default", "data")
	mustMkFile(t, filepath.Join(otherCandidate, "engine", "recoil_2026.09.03", "spring.exe"), 0o644)

	// 1. Direct data dir override
	install, err := FindBarInstall("windows", "2026.09.03", customData, []string{otherCandidate})
	if err != nil {
		t.Fatalf("direct override failed: %v", err)
	}
	if install.DataDir != customData {
		t.Errorf("DataDir = %q, want %q", install.DataDir, customData)
	}
	if install.EngineBin != springExe {
		t.Errorf("EngineBin = %q, want %q", install.EngineBin, springExe)
	}
	if install.PrDownloaderBin != prRootBin {
		t.Errorf("PrDownloaderBin = %q, want %q", install.PrDownloaderBin, prRootBin)
	}

	// 2. Parent folder override (Beyond-All-Reason -> auto-resolves Beyond-All-Reason/data)
	installParent, err := FindBarInstall("windows", "2026.09.03", customRoot, []string{otherCandidate})
	if err != nil {
		t.Fatalf("parent override failed: %v", err)
	}
	if installParent.DataDir != customData {
		t.Errorf("parent DataDir = %q, want %q", installParent.DataDir, customData)
	}
	if installParent.EngineBin != springExe {
		t.Errorf("parent EngineBin = %q, want %q", installParent.EngineBin, springExe)
	}
}

func TestFindBarInstall_PrDownloaderDiscoveryLocations(t *testing.T) {
	cases := []struct {
		name string
		goos string
		rel  func(root, data string) string
	}{
		{
			name: "linux in dataDir/bin",
			goos: "linux",
			rel: func(root, data string) string {
				return filepath.Join(data, "bin", "pr-downloader")
			},
		},
		{
			name: "linux in parent bin",
			goos: "linux",
			rel: func(root, data string) string {
				return filepath.Join(root, "bin", "pr-downloader")
			},
		},
		{
			name: "windows in dataDir root",
			goos: "windows",
			rel: func(root, data string) string {
				return filepath.Join(data, "pr-downloader.exe")
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			tmp := t.TempDir()
			root := filepath.Join(tmp, "Beyond-All-Reason")
			data := filepath.Join(root, "data")
			binName := "spring"
			if tc.goos == "windows" {
				binName = "spring.exe"
			}
			mustMkFile(t, filepath.Join(data, "engine", "recoil_2026.09.03", binName), 0o755)
			prPath := tc.rel(root, data)
			mustMkFile(t, prPath, 0o755)

			install, err := FindBarInstall(tc.goos, "2026.09.03", data, nil)
			if err != nil {
				t.Fatalf("FindBarInstall failed: %v", err)
			}
			if install.PrDownloaderBin != prPath {
				t.Errorf("PrDownloaderBin = %q, want %q", install.PrDownloaderBin, prPath)
			}
		})
	}
}

func TestFindBarInstall_EngineVersionMissingError(t *testing.T) {
	tmp := t.TempDir()
	dataDir := filepath.Join(tmp, "bar-data")
	mustMkFile(t, filepath.Join(dataDir, "engine", "recoil_2026.07.04", "spring"), 0o755)
	mustMkFile(t, filepath.Join(dataDir, "engine", "recoil_2026.08.01", "spring"), 0o755)
	// Empty directory without spring binary should not be reported as installed
	if err := os.MkdirAll(filepath.Join(dataDir, "engine", "recoil_2026.09.03"), 0o755); err != nil {
		t.Fatal(err)
	}

	_, err := FindBarInstall("linux", "2026.09.03", "", []string{dataDir})
	if err == nil {
		t.Fatal("expected EngineVersionMissingError, got nil")
	}

	var missingErr *EngineVersionMissingError
	if !errors.As(err, &missingErr) {
		t.Fatalf("expected *EngineVersionMissingError, got %T: %v", err, err)
	}
	if missingErr.DataDir != dataDir {
		t.Errorf("DataDir = %q, want %q", missingErr.DataDir, dataDir)
	}
	if missingErr.RequestedVersion != "2026.09.03" {
		t.Errorf("RequestedVersion = %q, want %q", missingErr.RequestedVersion, "2026.09.03")
	}
	if len(missingErr.InstalledVersions) != 2 ||
		missingErr.InstalledVersions[0] != "2026.07.04" ||
		missingErr.InstalledVersions[1] != "2026.08.01" {
		t.Errorf("InstalledVersions = %v, want [2026.07.04 2026.08.01]", missingErr.InstalledVersions)
	}

	wantMsg := "Required Recoil engine 2026.09.03 not found in your BAR install — please open Beyond All Reason to update"
	if err.Error() != wantMsg {
		t.Errorf("Error() = %q, want %q", err.Error(), wantMsg)
	}
}

func TestFindBarInstall_RejectsInvalidEngineVersion(t *testing.T) {
	tmp := t.TempDir()
	dataDir := filepath.Join(tmp, "bar-data")
	mustMkFile(t, filepath.Join(dataDir, "engine", "recoil_2026.09.03", "spring"), 0o755)

	badVersions := []string{
		"",
		"..",
		"../2026.09.03",
		"2026.09.03/../../etc",
		`2026.09.03\..\evil`,
		"a/b",
		`a\b`,
	}
	for _, ver := range badVersions {
		if _, err := FindBarInstall("linux", ver, dataDir, nil); err == nil {
			t.Errorf("expected error for invalid engineVersion %q, got nil", ver)
		}
	}
}

func TestFindBarInstall_UsesDefaultCandidatesWhenNil(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("HOME", tmp)
	t.Setenv("XDG_STATE_HOME", "")

	nativeData := filepath.Join(tmp, ".local", "state", "Beyond All Reason")
	springPath := filepath.Join(nativeData, "engine", "recoil_2026.09.03", "spring")
	mustMkFile(t, springPath, 0o755)

	install, err := FindBarInstall("linux", "2026.09.03", "", nil)
	if err != nil {
		t.Fatalf("FindBarInstall with nil candidates failed: %v", err)
	}
	if install.DataDir != nativeData || install.EngineBin != springPath {
		t.Errorf("unexpected install: %+v", install)
	}
}

func TestDefaultCandidatesAndConfigPath(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("HOME", filepath.Join(tmp, "linuxhome"))
	t.Setenv("XDG_STATE_HOME", "")
	t.Setenv("LOCALAPPDATA", `C:\Users\Alice\AppData\Local`)

	linuxCandidates := DefaultCandidates("linux")
	if len(linuxCandidates) < 2 {
		t.Fatalf("expected at least 2 linux candidates, got %v", linuxCandidates)
	}
	if !strings.HasSuffix(linuxCandidates[0], filepath.Join(".var", "app", "info.beyondallreason.bar", "data")) {
		t.Errorf("first linux candidate = %q, want flatpak data dir", linuxCandidates[0])
	}
	if !strings.HasSuffix(linuxCandidates[1], filepath.Join(".local", "state", "Beyond All Reason")) {
		t.Errorf("second linux candidate = %q, want native state dir", linuxCandidates[1])
	}

	winCandidates := DefaultCandidates("windows")
	if len(winCandidates) == 0 {
		t.Fatal("expected at least 1 windows candidate")
	}
	if winCandidates[0] != `C:\Users\Alice\AppData\Local\Programs\Beyond-All-Reason\data` {
		t.Errorf("first windows candidate = %q", winCandidates[0])
	}

	linuxCfg := DefaultConfigPath("linux")
	if linuxCfg != filepath.Join(tmp, "linuxhome", ".within-reason", "config.json") {
		t.Errorf("linux config path = %q", linuxCfg)
	}

	winCfg := DefaultConfigPath("windows")
	if winCfg != `C:\Users\Alice\AppData\Local\within-reason\config.json` {
		t.Errorf("windows config path = %q", winCfg)
	}
}

func TestSaveAndLoadConfigBarDir(t *testing.T) {
	tmp := t.TempDir()
	cfgPath := filepath.Join(tmp, "nested", "within-reason", "config.json")

	// Missing config file returns empty string and nil error
	got, err := LoadConfigBarDir(cfgPath)
	if err != nil {
		t.Fatalf("LoadConfigBarDir on missing file returned error: %v", err)
	}
	if got != "" {
		t.Errorf("LoadConfigBarDir on missing file = %q, want empty", got)
	}

	wantDir := `D:\Games\Beyond-All-Reason\data`
	if err := SaveConfigBarDir(cfgPath, wantDir); err != nil {
		t.Fatalf("SaveConfigBarDir failed: %v", err)
	}

	got, err = LoadConfigBarDir(cfgPath)
	if err != nil {
		t.Fatalf("LoadConfigBarDir failed: %v", err)
	}
	if got != wantDir {
		t.Errorf("LoadConfigBarDir = %q, want %q", got, wantDir)
	}
}

func TestFindBarInstall_FallsThroughCandidateMissingVersionToMatchingCandidate(t *testing.T) {
	tmp := t.TempDir()
	oldInstall := filepath.Join(tmp, "native")
	newInstall := filepath.Join(tmp, "flatpak")
	mustMkFile(t, filepath.Join(oldInstall, "engine", "recoil_2026.07.04", "spring"), 0o755)
	newSpring := filepath.Join(newInstall, "engine", "recoil_2026.09.03", "spring")
	mustMkFile(t, newSpring, 0o755)

	install, err := FindBarInstall("linux", "2026.09.03", "", []string{oldInstall, newInstall})
	if err != nil {
		t.Fatalf("FindBarInstall failed: %v", err)
	}
	if install.DataDir != newInstall || install.EngineBin != newSpring {
		t.Errorf("got %+v, want DataDir=%q EngineBin=%q", install, newInstall, newSpring)
	}
}

func TestFindBarInstall_OverrideDoesNotFallbackToCandidates(t *testing.T) {
	tmp := t.TempDir()
	missingOverride := filepath.Join(tmp, "does-not-exist")
	validCandidate := filepath.Join(tmp, "valid")
	mustMkFile(t, filepath.Join(validCandidate, "engine", "recoil_2026.09.03", "spring"), 0o755)

	if _, err := FindBarInstall("linux", "2026.09.03", missingOverride, []string{validCandidate}); err == nil {
		t.Fatal("expected error when overrideDataDir is missing, got nil")
	}
}

package main

import (
	"encoding/json"
	"io"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"within-reason/launcher/internal/detect"
)

type desktopEngine struct {
	Data    string `json:"data"`
	Version string `json:"version"`
}

// Discover installations without reading a game index or writing launcher config.
// An explicit selection may also point to an individual engine version.
func desktopEngines(paths []string) []desktopEngine {
	result := []desktopEngine{}
	for _, candidate := range paths {
		if !filepath.IsAbs(candidate) {
			continue
		}
		version := ""
		if strings.EqualFold(filepath.Base(filepath.Dir(candidate)), "engine") && strings.HasPrefix(filepath.Base(candidate), "recoil_") {
			version = strings.TrimPrefix(filepath.Base(candidate), "recoil_")
			candidate = filepath.Dir(candidate)
		}
		data, versions, ok := detect.ResolveBarDataDir(candidate, runtime.GOOS)
		if !ok {
			continue
		}
		slices.Reverse(versions)
		for _, v := range versions {
			if version != "" && v != version {
				continue
			}
			if _, err := detect.FindBarInstall(runtime.GOOS, v, data, nil); err != nil {
				continue
			}
			item := desktopEngine{data, v}
			if !slices.Contains(result, item) {
				result = append(result, item)
			}
		}
	}
	return result
}

func listEngines(args []string, stdout io.Writer) int {
	if len(args) > 1 {
		return 2
	}
	if len(args) == 0 {
		saved, _ := detect.LoadConfigBarDir(detect.DefaultConfigPath(runtime.GOOS))
		args = append([]string{envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"), saved}, detect.DefaultCandidates(runtime.GOOS)...)
	}
	if json.NewEncoder(stdout).Encode(desktopEngines(args)) != nil {
		return 1
	}
	return 0
}

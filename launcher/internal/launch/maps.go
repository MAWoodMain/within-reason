package launch

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// Managed maps are room assets. Never accept a host-provided filesystem path.
type ManagedMapSpec struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	FileName    string `json:"fileName"`
	SizeBytes   int64  `json:"sizeBytes"`
	SHA256      string `json:"sha256"`
	DownloadURL string `json:"downloadUrl"`
}

// Keep the name and destination paired. The room supplies the expected
// byte count and digest, but cannot choose where the archive is mounted.
var managedMapFiles = map[string]string{
	"Whaletail Pier 1.0":   "whaletail_pier_1.0.sd7",
	"Muster Yard 1.0":      "lt_01_1.0.sd7",
	"The Switchback 1.0":   "lt_02_1.0.sd7",
	"Copper Weir 1.0":      "lt_03_1.0.sd7",
	"Needle Strait 1.0":    "lt_04_1.0.sd7",
	"The Hush 1.0":         "lt_05_1.0.sd7",
	"Kite Steps 1.0":       "lt_06_1.0.sd7",
	"The Carbon Vault 1.0": "lt_07_1.0.sd7",
	"The Long Pour 1.0":    "lt_08_1.0.sd7",
	"Mercy Basin 1.0":      "lt_09_1.0.sd7",
}

func (m ManagedMapSpec) validate(name string) error {
	fileName, allowed := managedMapFiles[name]
	if !allowed || m.Name != name || m.Version != "1.0" ||
		m.FileName != fileName || !sha256HexRe.MatchString(m.SHA256) ||
		m.SizeBytes <= 0 || m.SizeBytes > maxMutatorArchiveBytes {
		return errors.New("invalid managed map descriptor")
	}
	return validateMutatorDownloadURL(m.DownloadURL)
}

func ensureManagedMap(ctx context.Context, server, token, cache, isolated string, p LaunchPayload, client *http.Client) error {
	m := p.ManagedMap
	if err := m.validate(p.MapName); err != nil {
		return err
	}
	base, err := validateServerBase(server)
	if err != nil {
		return err
	}
	origin, err := url.Parse(base)
	if err != nil {
		return err
	}
	src, err := resolveMutatorDownloadURL(base, m.DownloadURL, token)
	if err != nil {
		return err
	}
	archiveDir, maps := filepath.Join(cache, "managed-maps"), filepath.Join(isolated, "maps")
	for _, dir := range []string{archiveDir, maps} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
		info, err := os.Lstat(dir)
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("expected real directory for managed map: %s", dir)
		}
	}
	hash := strings.ToLower(m.SHA256)
	file := filepath.Join(archiveDir, hash+".sd7")
	info, statErr := os.Stat(file)
	if statErr == nil && info.Size() == m.SizeBytes {
		if actual, err := fileSHA256Hex(file); err == nil && actual == hash {
			return mountMutatorFile(file, maps, m.FileName)
		}
	}
	if err := downloadAndVerifyArchive(ctx, newMutatorHTTPClient(client, origin), src, m.FileName, hash, archiveDir, file, m.SizeBytes); err != nil {
		return err
	}
	return mountMutatorFile(file, maps, m.FileName)
}

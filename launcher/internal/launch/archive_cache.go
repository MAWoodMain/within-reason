package launch

import (
	"bufio"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type archiveEntry struct {
	file, path string // Outer archive record
	name, kind string // Display name and modtype from archivedata
}

// Read Recoil's line-based ArchiveCache without executing Lua. Only direct
// fields of an archive and its archivedata table count. Nested dependencies
// can have their own name fields. Return true from visit to stop early.
func scanArchiveCache(r io.Reader, visit func(archiveEntry) bool) error {
	scan := bufio.NewScanner(r)
	scan.Buffer(nil, 1024*1024)
	var entry archiveEntry
	depth, recordDepth, dataDepth := 0, -1, -1
	for scan.Scan() {
		line := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(scan.Text()), ","))
		key, value, _ := strings.Cut(line, "=")
		key, value = strings.TrimSpace(key), strings.TrimSpace(value)
		switch {
		case strings.HasSuffix(line, "{"):
			if key == "archivedata" && dataDepth == -1 {
				dataDepth = depth + 1
				recordDepth = depth
			}
			depth++
		case line == "}":
			if depth == dataDepth {
				dataDepth = -1
			} else if depth == recordDepth {
				if entry.file != "" && entry.name != "" && visit(entry) {
					return nil
				}
				recordDepth, entry = -1, archiveEntry{}
			}
			depth--
		case depth == dataDepth:
			if key == "name" {
				entry.name = quotedValue(value)
			} else if key == "modtype" {
				entry.kind = strings.Trim(value, `"`)
			}
		case dataDepth == -1 && (key == "name" || key == "path"):
			if recordDepth == -1 {
				recordDepth = depth
			}
			if depth == recordDepth {
				if key == "name" {
					entry.file = quotedValue(value)
				} else {
					entry.path = quotedValue(value)
				}
			}
		}
	}
	return scan.Err()
}

func quotedValue(value string) string {
	if len(value) < 2 || value[0] != '"' || value[len(value)-1] != '"' {
		return ""
	}
	return value[1 : len(value)-1]
}

func archiveCacheHasAsset(dir, displayName, assetSubdir string) bool {
	matches, _ := filepath.Glob(filepath.Join(dir, "cache", "ArchiveCache*.lua"))
	for _, cachePath := range matches {
		f, err := os.Open(cachePath)
		if err != nil {
			continue
		}
		found := false
		// Online lookup also supports external archives recorded by Recoil.
		_ = scanArchiveCache(f, func(entry archiveEntry) bool {
			if entry.name != displayName {
				return false
			}
			for _, folder := range []string{entry.path, filepath.Join(dir, assetSubdir)} {
				if folder != "" {
					if info, err := os.Stat(filepath.Join(folder, entry.file)); err == nil && !info.IsDir() {
						found = true
						return true
					}
				}
			}
			return false
		})
		f.Close()
		if found {
			return true
		}
	}
	return false
}

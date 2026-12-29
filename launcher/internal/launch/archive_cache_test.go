package launch

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"within-reason/launcher/internal/detect"
)

func TestArchiveCacheLookupPolicies(t *testing.T) {
	data, other := t.TempDir(), t.TempDir()
	writeFile(t, filepath.Join(data, "maps", "map.sd7"), []byte("local"), 0600)
	writeFile(t, filepath.Join(data, "packages", "game.sdp"), []byte("game"), 0600)
	writeFile(t, filepath.Join(other, "external.sd7"), []byte("external"), 0600)
	record := func(file, folder, kind, name string) string {
		return fmt.Sprintf(`    {
      name = "%s",
      path = "%s",
      archivedata = {
        name = "%s",
        modtype = %s,
        depend = {
          name = "Nested",
        },
      },
    },
`, file, folder, name, kind)
	}
	index := "archivecache = {\n  archives = {\n" +
		record("map.sd7", "", "3", "Some Map") +
		record("game.sdp", "", "1", "Beyond All Reason example") +
		record("external.sd7", other, "3", "External") +
		record("gone.sd7", "", "3", "Missing") +
		"  },\n}\n"
	for _, indent := range []string{"  ", "\t"} {
		cache := strings.ReplaceAll(index, "  ", indent)
		writeFile(t, filepath.Join(data, "cache", "ArchiveCache22.lua"), []byte(cache), 0600)
		c := LocalCatalog{install: detect.BarInstall{DataDir: data}}
		got, err := c.readIndex(strings.NewReader(cache))
		if err != nil || got.Game != "Beyond All Reason example" || !slices.Equal(got.Maps, []string{"Some Map"}) {
			t.Fatalf("unexpected offline catalog %+v, err %v", got, err)
		}
		for name, want := range map[string]bool{"Some Map": true, "External": true, "Nested": false, "Missing": false} {
			if found := archiveCacheHasAsset(data, name, "maps"); found != want {
				t.Errorf("online lookup %s: got %t, want %t", name, found, want)
			}
		}
	}
}

package launch

import (
	_ "embed"
	"encoding/json"
	"errors"
	"strings"
)

// The desktop release job can read this record even when verifying a signed
// helper for a different OS. The CLI and executable must expose identical data.
const infoStart = "WR_CLIENT_INFO_V1="
const infoEnd = "=END_WR_CLIENT_INFO"

var clientRecord = infoStart + `{"version":"` + LauncherVersion + `","capabilities":["pier-map","lasttoll-maps","mode-profiles-v2"]}` + infoEnd

func ClientInfoJSON() string {
	return clientRecord[len(infoStart) : len(clientRecord)-len(infoEnd)]
}

// ErrUpdateRequired never incorporates text or links from a remote server.
var ErrUpdateRequired = errors.New("HTTP 426: this room needs a newer Within Reason client")

//go:embed map-capabilities.json
var mapCatalog []byte

type mapCapability struct {
	DesktopCapability string
	Minimum           string
	Files             []ManagedMapSpec
}

// The server supplies the size and digest for the specific hosted revision.
// Only locally registered name, version and filename combinations can mount.
var managedMaps = func() map[string]ManagedMapSpec {
	var catalog []mapCapability
	if err := json.Unmarshal(mapCatalog, &catalog); err != nil {
		panic(err)
	}
	maps := make(map[string]ManagedMapSpec)
	for _, entry := range catalog {
		for _, file := range entry.Files {
			_, duplicate := maps[file.Name]
			if duplicate || file.Name == "" || file.Version == "" || strings.ContainsAny(file.FileName, "/\\:") || !strings.HasSuffix(file.FileName, ".sd7") {
				panic("invalid embedded map allowlist")
			}
			maps[file.Name] = file
		}
	}
	return maps
}()

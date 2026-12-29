package launch

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestClientInfoMatchesEmbeddedContracts(t *testing.T) {
	var info struct {
		Version      string
		Capabilities []string
	}
	if err := json.Unmarshal([]byte(ClientInfoJSON()), &info); err != nil {
		t.Fatal(err)
	}
	if info.Version != LauncherVersion {
		t.Fatal("client-info version differs from HTTP version")
	}
	var catalog []mapCapability
	if err := json.Unmarshal(mapCatalog, &catalog); err != nil {
		t.Fatal(err)
	}
	var expected []string
	for _, entry := range catalog {
		if entry.DesktopCapability == "" || len(entry.Files) == 0 {
			t.Fatal("empty map capability")
		}
		expected = append(expected, entry.DesktopCapability)
		for _, spec := range entry.Files {
			spec.DownloadURL = "/api/rooms/r/maps/" + spec.FileName
			if err := spec.validate(spec.Name); err != nil {
				t.Fatalf("embedded map %s: %v", spec.Name, err)
			}
		}
	}
	for _, id := range []string{"lasttoll", "scav"} {
		if p, ok := findProfile(id); !ok || !p.InheritRegular {
			t.Fatalf("missing separate profile for %s", id)
		}
	}
	expected = append(expected, "mode-profiles-v2")
	if !reflect.DeepEqual(info.Capabilities, expected) {
		t.Fatalf("capabilities %v, want %v", info.Capabilities, expected)
	}
}

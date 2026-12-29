package launch

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestLastTollMapAllowlist(t *testing.T) {
	data, err := os.ReadFile("../../../maps/last-toll/layouts.json")
	if err != nil {
		t.Fatal(err)
	}
	var maps []struct{ Name string }
	if err := json.Unmarshal(data, &maps); err != nil {
		t.Fatal(err)
	}
	for i, layout := range maps {
		file := fmt.Sprintf("lt_%02d_1.0.sd7", i+1)
		spec := ManagedMapSpec{
			Name: layout.Name + " 1.0", Version: "1.0", FileName: file, SizeBytes: 1,
			SHA256: strings.Repeat("a", 64), DownloadURL: "/api/rooms/r/maps/" + file,
		}
		if err := spec.validate(spec.Name); err != nil {
			t.Fatalf("%s: %v", spec.Name, err)
		}
		spec.FileName = fmt.Sprintf("lt_%02d_1.0.sd7", (i+1)%len(maps)+1)
		if spec.validate(spec.Name) == nil {
			t.Fatalf("accepted %s for %s", spec.FileName, spec.Name)
		}
	}
}

func TestManagedMapCacheAndIntegrity(t *testing.T) {
	for _, name := range []string{"Whaletail Pier 1.0", "Muster Yard 1.0"} {
		t.Run(name, func(t *testing.T) {
			testManagedMapCache(t, name, managedMaps[name].FileName)
		})
	}
}

func testManagedMapCache(t *testing.T, name, file string) {
	var calls atomic.Int32
	const data = "example map archive"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("token") != "join" {
			t.Error("missing token")
		}
		fmt.Fprint(w, data)
	}))
	defer srv.Close()
	m := &ManagedMapSpec{Name: name, Version: "1.0", FileName: file, SizeBytes: int64(len(data)), SHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(data))), DownloadURL: "/api/rooms/r/maps/" + file}
	p := LaunchPayload{ManagedMap: m, MapName: m.Name}
	cache := t.TempDir()
	install := func(wantErr bool) {
		dir := t.TempDir()
		err := ensureManagedMap(context.Background(), srv.URL, "join", cache, dir, p, srv.Client())
		if (err != nil) != wantErr {
			t.Fatalf("managed map error: %v, wantErr %v", err, wantErr)
		}
		b, readErr := os.ReadFile(filepath.Join(dir, "maps", file))
		if wantErr && !os.IsNotExist(readErr) {
			t.Fatal("mounted invalid map")
		}
		if !wantErr && (readErr != nil || string(b) != data) {
			t.Fatal("missing map")
		}
	}
	install(false)
	install(false)
	if calls.Load() != 1 {
		t.Fatal("cache miss")
	}
	if err := os.WriteFile(filepath.Join(cache, "managed-maps", m.SHA256+".sd7"), []byte(strings.Repeat("x", len(data))), 0644); err != nil {
		t.Fatal(err)
	}
	install(false)
	if calls.Load() != 2 {
		t.Fatal("corrupt cache accepted")
	}
	m.SizeBytes++
	install(true)
	m.SizeBytes--
	m.SHA256 = strings.Repeat("0", 64)
	install(true)
	m.DownloadURL = "https://other.invalid/map.sd7"
	install(true)
	m.FileName = "../pier.sd7"
	if m.validate(p.MapName) == nil {
		t.Fatal("invalid filename accepted")
	}
}

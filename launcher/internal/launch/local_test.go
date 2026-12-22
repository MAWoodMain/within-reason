package launch

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestOfflineSkirmish(t *testing.T) {
	data := t.TempDir()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("LOCALAPPDATA", home)
	write := func(name, content string) {
		t.Helper()
		path := filepath.Join(data, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0700); err != nil {
			t.Fatal(err)
		}
	}
	entry := func(file, kind, name string) string {
		return fmt.Sprintf("\t\t{\n\t\t\tname = %q,\n\t\t\tarchivedata = {\n\t\t\t\tmodtype = %s,\n\t\t\t\tname = %q,\n\t\t\t},\n\t\t},\n", file, kind, name)
	}
	write("cache/ArchiveCache22.lua", entry("game.sdp", "1", "Beyond All Reason test-123")+
		entry("map.sd7", "3", "Some Map")+entry("gone.sd7", "3", "Deleted")+
		entry("map.sd7", "3", "Some Map")+entry("map.sd7", "3", "Map;IsHost=1"))
	write("maps/map.sd7", "content")
	write("packages/game.sdp", "game")
	const engine = "engine/recoil_2026.09.03/"
	bin := "spring"
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	write(engine+bin, "#!/bin/sh\nset -e\ntest \"$1\" = --write-dir\ntest \"$2\" = \"$PWD\"\ntest -f AI/Skirmish/BARb/stable/AIInfo.lua\ntest -f base/springcontent.sdz\ntest -f luaui.lua\ntest -f \"$5\"\n")
	write(engine+"AI/Skirmish/BARb/stable/AIInfo.lua", "stable")
	write(engine+"base/springcontent.sdz", "base")
	write(engine+"luaui.lua", "lua")
	c, err := DiscoverLocal(data)
	if err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal(c)
	if err != nil || string(out) != `{"engine":"2026.09.03","game":"Beyond All Reason test-123","maps":["Some Map"],"replays":[],"tdMap":""}` {
		t.Fatalf("bad catalog %s %v", out, err)
	}
	write("demos/game.sdfz", "replay")
	write("demos/no.txt", "irrelevant")
	write("demos/empty.sdfz", "")
	write("demos/nested/other.sdfz", "nested")
	demos := c.findReplays()
	if len(demos) != 1 || demos[0].Name != "game.sdfz" || len(demos[0].ID) != 64 {
		t.Fatalf("unexpected demos: %v", demos)
	}
	if c.Watch(context.Background(), "../game.sdfz", func() { t.Fatal("unexpected process") }) == nil {
		t.Fatal("accepted replay path")
	}
	multi, err := c.gameScript("Some Map", "Cortex", LocalOptions{Mode: "standard", Allies: 2, Enemies: 3}, "")
	if err != nil || strings.Count(multi, "ShortName=BARb;") != 5 || strings.Count(multi, "AllyTeam=0;") != 3 || strings.Count(multi, "AllyTeam=1;") != 3 {
		t.Fatalf("unexpected teams: %v %s", err, multi)
	}
	if _, err = c.gameScript("Some Map", "Cortex", LocalOptions{Mode: "standard", Enemies: 5}, ""); err == nil {
		t.Fatal("accepted too many bots")
	}
	write("within-reason-library.json", `{"game":"Beyond All Reason test-456","maps":["Full Metal Plate 1.7"]}`)
	managed, err := DiscoverLocal(data)
	if err != nil || managed.Game != "Beyond All Reason test-456" || managed.Maps[0] != tdLevel {
		t.Fatal("invalid managed data", err)
	}
	td, err := managed.gameScript(tdLevel, "Armada", LocalOptions{Mode: "td", Enemies: 1}, "td_mode=1;")
	if err != nil || !strings.Contains(td, "ShortName=NullAI;") || !strings.Contains(td, "td_mode=1;") {
		t.Fatal("invalid TD script", err, td)
	}
	write("within-reason-library.json", `{"game":"Beyond All Reason test-456","maps":["map;cheat=1"]}`)
	if _, err = DiscoverLocal(data); err == nil {
		t.Fatal("invalid map accepted")
	}
	write("tower-defense/pack.json", "{}")
	write("tower-defense/units/test.lua", "return {}")
	version, archive, err := tdArchive(data, c.Game)
	if err != nil {
		t.Fatal(err)
	}
	reader, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil || len(reader.File) != 2 || reader.File[1].Name != "modinfo.lua" {
		t.Fatal("invalid archive", err)
	}
	write("tower-defense/units/test.lua", "return {test=true}")
	changed, _, err := tdArchive(data, c.Game)
	if err != nil || version == changed {
		t.Fatal("archive not versioned")
	}
	script, err := c.script("Some Map", "Cortex")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"HostIP=127.0.0.1;", "HostPort=0;", "Side=Cortex;", "Side=Armada;", "ShortName=BARb;", "Spectator=0;"} {
		if !strings.Contains(script, want) {
			t.Errorf("missing %s", want)
		}
	}
	for _, bad := range [][2]string{{"Deleted", "Cortex"}, {"Some Map", "Armada;Cheats=1"}, {"Some Map\n", "Armada"}} {
		if _, err := c.script(bad[0], bad[1]); err == nil {
			t.Errorf("accepted %v", bad)
		}
	}
	if runtime.GOOS != "windows" {
		for i := 0; i < 2; i++ {
			started := false
			if err := c.Play(context.Background(), "Some Map", "Armada", func() { started = true }); err != nil || !started {
				t.Fatalf("launch: %v", err)
			}
		}
	}
}

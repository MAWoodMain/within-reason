package launch

import (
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
	if err != nil || string(out) != `{"engine":"2026.09.03","game":"Beyond All Reason test-123","maps":["Some Map"]}` {
		t.Fatalf("bad catalog %s %v", out, err)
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

package launch

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"within-reason/launcher/internal/detect"
)

func TestSettingsModes(t *testing.T) {
	for id, want := range map[string]string{
		"raptor-siege": "siege", "raptor-siege-plus-123": "siege",
		"armsrace": "standard", "armsrace-plus-abc": "standard",
		"reverse-td": "rtd", "reverse-td-invalid": "standard",
		"glasswake": "glasswake", "glasswake-invalid": "standard",
		"scavenger-siege": "scav", "scavenger-siege-plus-abc": "scav", "lasttoll": "lasttoll",
		"tower-defense": "td", "tower-defense-plus-123": "td", "moba-rift": "moba", "moba-rift-plus-abc": "moba",
		"tower-defense-invalid": "standard", "custom-units": "standard", "../../": "standard",
	} {
		p := LaunchPayload{Mutators: []MutatorArchiveSpec{{ID: id}}}
		if got := p.settingsMode(); got != want {
			t.Errorf("%s: got %s, want %s", id, got, want)
		}
	}
}

func TestGameSettingsLifecycle(t *testing.T) {
	root := t.TempDir()
	t.Setenv("HOME", root)
	t.Setenv("LOCALAPPDATA", root)
	bar, offline := t.TempDir(), t.TempDir()
	install := detect.BarInstall{DataDir: bar}
	write := func(dir, name, value string) { writeFile(t, filepath.Join(dir, name), []byte(value), 0600) }
	check := func(dir, name, want string) {
		t.Helper()
		b, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || !strings.Contains(string(b), want) {
			t.Fatalf("%s: got %q, want %q (%v)", name, b, want, err)
		}
	}
	start := func(dir, mode string) func() {
		t.Helper()
		save, err := prepareSettings(install, dir, mode, dir == offline)
		if err != nil {
			t.Fatal(err)
		}
		return func() {
			if save != nil {
				if err := save(); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	set := func(value string) {
		if err := SetSettingsScope(value); err != nil {
			t.Fatal(err)
		}
	}
	write(bar, "springsettings.cfg", "Fullscreen = 1\nLogFlush = 0\n")
	write(bar, widgetConfig, "original HUD")
	write(bar, "uikeys.txt", "bar")
	write(bar, "script.txt", "private")
	first := t.TempDir()
	finish := start(first, "standard")
	write(first, "uikeys.txt", "global keys")
	write(first, widgetConfig, "global HUD")
	write(first, "script.txt", "private")
	finish()
	finish = start(offline, "td")
	check(offline, "uikeys.txt", "global keys")
	check(offline, widgetFile("td", true), "global HUD")
	write(offline, widgetFile("td", true), "new global HUD")
	finish()
	other := t.TempDir()
	start(other, "moba")
	check(other, widgetFile("moba", false), "new global HUD")
	if _, err := os.Stat(filepath.Join(other, "script.txt")); !os.IsNotExist(err) {
		t.Fatal("copied launch script")
	}
	set("mode")
	finish = start(offline, "standard")
	check(offline, "uikeys.txt", "bar")
	write(offline, "uikeys.txt", "regular")
	finish()
	finish = start(offline, "td")
	check(offline, "uikeys.txt", "bar")
	write(offline, "uikeys.txt", "TD keys")
	write(offline, widgetFile("td", true), "TD HUD")
	finish()
	td := t.TempDir()
	start(td, "td")
	check(td, widgetFile("td", false), "TD HUD")
	check(td, "uikeys.txt", "TD keys")
	rtd := t.TempDir()
	finish = start(rtd, "rtd")
	check(rtd, "uikeys.txt", "bar")
	write(rtd, widgetConfig, "RTD HUD")
	finish()
	otherRtd := t.TempDir()
	start(otherRtd, "rtd")
	check(otherRtd, widgetFile("rtd", false), "RTD HUD")
	if err := ImportSettings(bar, "rtd"); err != nil {
		t.Fatal(err)
	}
	start(otherRtd, "rtd")
	check(otherRtd, widgetConfig, "original HUD")
	siege := t.TempDir()
	finish = start(siege, "siege")
	check(siege, "uikeys.txt", "bar")
	write(siege, widgetConfig, "siege HUD")
	finish()
	next := t.TempDir()
	start(next, "siege")
	check(next, widgetFile("siege", false), "siege HUD")
	for _, mode := range []string{"scav", "lasttoll"} {
		dir := t.TempDir()
		finish = start(dir, mode)
		check(dir, "uikeys.txt", "regular")
		write(dir, "uikeys.txt", mode+" keys")
		finish()
	}
	for _, mode := range []string{"scav", "lasttoll"} {
		dir := t.TempDir()
		start(dir, mode)
		check(dir, "uikeys.txt", mode+" keys")
		if err := ImportSettings(bar, mode); err != nil {
			t.Fatal(err)
		}
		start(dir, mode)
		check(dir, "uikeys.txt", "bar")
	}
	start(offline, "standard")
	check(offline, "uikeys.txt", "regular")
	set("off")
	finish = start(offline, "standard")
	write(offline, "uikeys.txt", "discard")
	finish()
	start(offline, "standard")
	check(offline, "uikeys.txt", "bar")
	set("mode")
	start(offline, "standard")
	check(offline, "uikeys.txt", "regular")
	if err := ImportSettings(bar, "td"); err != nil {
		t.Fatal(err)
	}
	if err := ImportSettings(t.TempDir(), "td"); err == nil {
		t.Fatal("accepted empty import")
	}
	if err := ImportSettings(bar, "../invalid"); err == nil {
		t.Fatal("accepted bad destination")
	}
	start(offline, "td")
	check(offline, "uikeys.txt", "bar")
	check(offline, widgetFile("td", true), "original HUD")
	check(offline, "springsettings.cfg", "LogFlush = 1")
	check(bar, "springsettings.cfg", "LogFlush = 0")
	check(bar, widgetConfig, "original HUD")
	check(bar, "uikeys.txt", "bar")
	set("global")
	start(offline, "standard")
	check(offline, "uikeys.txt", "global keys")
}

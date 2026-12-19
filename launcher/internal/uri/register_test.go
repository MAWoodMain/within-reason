package uri

import (
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

func TestRenderLinuxDesktopEntry(t *testing.T) {
	got, err := RenderLinuxDesktopEntry("/opt/within reason/within-reason-launcher")
	if err != nil {
		t.Fatalf("RenderLinuxDesktopEntry unexpected error: %v", err)
	}

	requiredLines := []string{
		"[Desktop Entry]",
		"Type=Application",
		"Name=Within Reason Launcher",
		`Exec="/opt/within reason/within-reason-launcher" join %u`,
		"Terminal=false",
		"NoDisplay=true",
		"MimeType=x-scheme-handler/within-reason;",
	}
	for _, want := range requiredLines {
		if !strings.Contains(got, want) {
			t.Errorf("desktop entry missing line %q:\n%s", want, got)
		}
	}
}

func TestRenderLinuxDesktopEntry_EscapesSpecialChars(t *testing.T) {
	got, err := RenderLinuxDesktopEntry(`/home/alice/$dir/100%/"bin"\launcher`)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	wantLine := `Exec="/home/alice/\$dir/100%%/\"bin\"\\launcher" join %u`
	if !strings.Contains(got, wantLine) {
		t.Errorf("expected escaped Exec line %q, got:\n%s", wantLine, got)
	}
}

func TestRenderLinuxDesktopEntry_RejectsInvalidPaths(t *testing.T) {
	for _, bad := range []string{"", "   ", "/tmp/bad\nExec=evil", "/tmp/bad\rpath", "/tmp/bad\x00path"} {
		if _, err := RenderLinuxDesktopEntry(bad); err == nil {
			t.Errorf("RenderLinuxDesktopEntry(%q) expected error, got nil", bad)
		}
	}
}

func TestLinuxDesktopEntryPath(t *testing.T) {
	xdgDir := filepath.Join(t.TempDir(), "xdg-data")
	t.Setenv("XDG_DATA_HOME", xdgDir)
	t.Setenv("HOME", filepath.Join(t.TempDir(), "home-unused"))

	got, err := LinuxDesktopEntryPath()
	if err != nil {
		t.Fatalf("LinuxDesktopEntryPath unexpected error: %v", err)
	}
	want := filepath.Join(xdgDir, "applications", DesktopFilename)
	if got != want {
		t.Errorf("LinuxDesktopEntryPath = %q, want %q", got, want)
	}

	homeDir := filepath.Join(t.TempDir(), "home")
	t.Setenv("XDG_DATA_HOME", "")
	t.Setenv("HOME", homeDir)

	gotHome, err := LinuxDesktopEntryPath()
	if err != nil {
		t.Fatalf("LinuxDesktopEntryPath fallback unexpected error: %v", err)
	}
	wantHome := filepath.Join(homeDir, ".local", "share", "applications", DesktopFilename)
	if gotHome != wantHome {
		t.Errorf("LinuxDesktopEntryPath fallback = %q, want %q", gotHome, wantHome)
	}
}

func TestWindowsRegistryArgs(t *testing.T) {
	exe := `C:\Users\Alice\AppData\Local\within-reason\within-reason-launcher.exe`
	got, err := WindowsRegistryArgs(exe)
	if err != nil {
		t.Fatalf("WindowsRegistryArgs unexpected error: %v", err)
	}

	want := [][]string{
		{"add", `HKCU\Software\Classes\within-reason`, "/ve", "/t", "REG_SZ", "/d", "URL:Within Reason Protocol", "/f"},
		{"add", `HKCU\Software\Classes\within-reason`, "/v", "URL Protocol", "/t", "REG_SZ", "/d", "", "/f"},
		{"add", `HKCU\Software\Classes\within-reason\shell\open\command`, "/ve", "/t", "REG_SZ", "/d", `"` + exe + `" join "%1"`, "/f"},
	}

	if !reflect.DeepEqual(got, want) {
		t.Errorf("WindowsRegistryArgs mismatch:\ngot:  %#v\nwant: %#v", got, want)
	}
}

func TestWindowsRegistryArgs_WithSpacesAndRejectsBadPaths(t *testing.T) {
	exeWithSpace := `C:\Program Files\Within Reason\within-reason-launcher.exe`
	got, err := WindowsRegistryArgs(exeWithSpace)
	if err != nil {
		t.Fatalf("unexpected error for path with spaces: %v", err)
	}
	wantCmd := `"` + exeWithSpace + `" join "%1"`
	if got[2][6] != wantCmd {
		t.Errorf("command value = %q, want %q", got[2][6], wantCmd)
	}

	for _, bad := range []string{"", "  ", `C:\bad"quote\launcher.exe`, "C:\\bad\npath.exe", "C:\\bad\x00.exe"} {
		if _, err := WindowsRegistryArgs(bad); err == nil {
			t.Errorf("WindowsRegistryArgs(%q) expected error, got nil", bad)
		}
	}
}

func TestRegisterLinux_IsolatedXDG(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux-only registration test")
	}

	tmp := t.TempDir()
	xdgDataHome := filepath.Join(tmp, "xdg-data")
	fakeBinDir := filepath.Join(tmp, "bin")
	if err := os.MkdirAll(fakeBinDir, 0o755); err != nil {
		t.Fatalf("mkdir fakeBinDir: %v", err)
	}

	argsLog := filepath.Join(tmp, "xdg-mime-args.txt")
	fakeXdgMime := filepath.Join(fakeBinDir, "xdg-mime")
	script := "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"" + argsLog + "\"\nexit 0\n"
	if err := os.WriteFile(fakeXdgMime, []byte(script), 0o755); err != nil {
		t.Fatalf("write fake xdg-mime: %v", err)
	}

	t.Setenv("XDG_DATA_HOME", xdgDataHome)
	t.Setenv("HOME", filepath.Join(tmp, "home"))
	t.Setenv("PATH", fakeBinDir)

	exePath := "/opt/within-reason/within-reason-launcher"
	res, err := Register(exePath)
	if err != nil {
		t.Fatalf("Register failed: %v", err)
	}

	wantDesktopPath := filepath.Join(xdgDataHome, "applications", DesktopFilename)
	if res.Location != wantDesktopPath {
		t.Errorf("Result.Location = %q, want %q", res.Location, wantDesktopPath)
	}

	rawDesktop, err := os.ReadFile(wantDesktopPath)
	if err != nil {
		t.Fatalf("read written desktop file: %v", err)
	}
	desktopText := string(rawDesktop)
	if !strings.Contains(desktopText, `Exec="/opt/within-reason/within-reason-launcher" join %u`) {
		t.Errorf("unexpected Exec line in desktop file:\n%s", desktopText)
	}
	if !strings.Contains(desktopText, "MimeType=x-scheme-handler/within-reason;") {
		t.Errorf("missing MimeType in desktop file:\n%s", desktopText)
	}

	rawArgs, err := os.ReadFile(argsLog)
	if err != nil {
		t.Fatalf("read xdg-mime args log: %v", err)
	}
	gotArgs := strings.Split(strings.TrimSpace(string(rawArgs)), "\n")
	wantArgs := []string{"default", DesktopFilename, MimeType}
	if !reflect.DeepEqual(gotArgs, wantArgs) {
		t.Errorf("xdg-mime args = %#v, want %#v", gotArgs, wantArgs)
	}
}

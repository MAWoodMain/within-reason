package uri

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	// Scheme is the custom URI scheme handled by within-reason-launcher.
	Scheme = "within-reason"
	// DesktopFilename is the per-user XDG desktop entry filename on Linux.
	DesktopFilename = "within-reason-launcher.desktop"
	// MimeType is the xdg-mime scheme handler type for within-reason://.
	MimeType = "x-scheme-handler/within-reason"
	// WindowsRegKey is the user-level HKCU registry key (no Admin rights required).
	WindowsRegKey = `HKCU\Software\Classes\within-reason`
)

// Result describes where the user-level URI handler was registered.
type Result struct {
	Location string
	Detail   string
}

// LinuxDesktopEntryPath returns the per-user XDG desktop entry file path,
// honoring XDG_DATA_HOME when set and otherwise falling back to
// ~/.local/share/applications/within-reason-launcher.desktop.
func LinuxDesktopEntryPath() (string, error) {
	if xdgDataHome := strings.TrimSpace(os.Getenv("XDG_DATA_HOME")); xdgDataHome != "" {
		return filepath.Join(xdgDataHome, "applications", DesktopFilename), nil
	}

	home := strings.TrimSpace(os.Getenv("HOME"))
	if home == "" {
		var err error
		home, err = os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("resolve user home directory: %w", err)
		}
	}
	if home == "" {
		return "", errors.New("could not determine user home directory for XDG desktop entry")
	}
	return filepath.Join(home, ".local", "share", "applications", DesktopFilename), nil
}

// RenderLinuxDesktopEntry builds the .desktop entry content that registers
// within-reason-launcher as the x-scheme-handler/within-reason handler.
func RenderLinuxDesktopEntry(exePath string) (string, error) {
	cleaned, err := validateExecutablePath(exePath)
	if err != nil {
		return "", err
	}

	escaped := escapeDesktopExecQuoted(cleaned)
	lines := []string{
		"[Desktop Entry]",
		"Type=Application",
		"Name=Within Reason Launcher",
		"Comment=Launch Beyond All Reason into Within Reason lobbies",
		fmt.Sprintf(`Exec="%s" join %%u`, escaped),
		"Terminal=false",
		"NoDisplay=true",
		"Categories=Game;Network;",
		"MimeType=" + MimeType + ";",
		"",
	}
	return strings.Join(lines, "\n"), nil
}

// WindowsRegistryArgs returns the exact reg.exe argument lists needed to
// register HKCU\Software\Classes\within-reason without administrator privileges.
func WindowsRegistryArgs(exePath string) ([][]string, error) {
	cleaned, err := validateExecutablePath(exePath)
	if err != nil {
		return nil, err
	}
	if strings.Contains(cleaned, `"`) {
		return nil, fmt.Errorf("executable path %q must not contain double quotes", exePath)
	}

	commandValue := fmt.Sprintf(`"%s" join "%%1"`, cleaned)
	return [][]string{
		{"add", WindowsRegKey, "/ve", "/t", "REG_SZ", "/d", "URL:Within Reason Protocol", "/f"},
		{"add", WindowsRegKey, "/v", "URL Protocol", "/t", "REG_SZ", "/d", "", "/f"},
		{"add", WindowsRegKey + `\shell\open\command`, "/ve", "/t", "REG_SZ", "/d", commandValue, "/f"},
	}, nil
}

func validateExecutablePath(exePath string) (string, error) {
	trimmed := strings.TrimSpace(exePath)
	if trimmed == "" {
		return "", errors.New("executable path must not be empty")
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f {
			return "", fmt.Errorf("executable path %q contains disallowed control characters", exePath)
		}
	}
	return trimmed, nil
}

// escapeDesktopExecQuoted escapes characters that have special meaning inside
// a double-quoted Exec= argument according to the Freedesktop Desktop Entry Spec.
func escapeDesktopExecQuoted(s string) string {
	var b strings.Builder
	b.Grow(len(s) + 8)
	for _, r := range s {
		switch r {
		case '"', '`', '$', '\\':
			b.WriteByte('\\')
			b.WriteRune(r)
		case '%':
			b.WriteString("%%")
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func resolveExecutablePath(exePath string) (string, error) {
	if strings.TrimSpace(exePath) != "" {
		return strings.TrimSpace(exePath), nil
	}
	self, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("determine current executable path: %w", err)
	}
	if resolved, evalErr := filepath.EvalSymlinks(self); evalErr == nil {
		return resolved, nil
	}
	return self, nil
}

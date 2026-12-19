//go:build linux

package uri

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Register writes the user-level XDG .desktop handler for within-reason:// and
// binds it via xdg-mime without requiring root privileges.
func Register(exePath string) (Result, error) {
	resolvedExe, err := resolveExecutablePath(exePath)
	if err != nil {
		return Result{}, err
	}

	desktopContent, err := RenderLinuxDesktopEntry(resolvedExe)
	if err != nil {
		return Result{}, err
	}

	desktopPath, err := LinuxDesktopEntryPath()
	if err != nil {
		return Result{}, err
	}

	appsDir := filepath.Dir(desktopPath)
	if err := os.MkdirAll(appsDir, 0o755); err != nil {
		return Result{}, fmt.Errorf("create applications directory %q: %w", appsDir, err)
	}

	tmpFile, err := os.CreateTemp(appsDir, ".within-reason-desktop-*.tmp")
	if err != nil {
		return Result{}, fmt.Errorf("create temporary desktop entry: %w", err)
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.WriteString(desktopContent); err != nil {
		_ = tmpFile.Close()
		return Result{}, fmt.Errorf("write temporary desktop entry: %w", err)
	}
	if err := tmpFile.Chmod(0o644); err != nil {
		_ = tmpFile.Close()
		return Result{}, fmt.Errorf("chmod temporary desktop entry: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		return Result{}, fmt.Errorf("close temporary desktop entry: %w", err)
	}
	if err := os.Rename(tmpPath, desktopPath); err != nil {
		return Result{}, fmt.Errorf("install desktop entry %q: %w", desktopPath, err)
	}
	cleanup = false

	cmd := exec.Command("xdg-mime", "default", DesktopFilename, MimeType)
	output, err := cmd.CombinedOutput()
	if err != nil {
		trimmed := strings.TrimSpace(string(output))
		if trimmed != "" {
			return Result{}, fmt.Errorf("xdg-mime default failed (desktop file written to %q): %w\n%s", desktopPath, err, trimmed)
		}
		return Result{}, fmt.Errorf("xdg-mime default failed (desktop file written to %q): %w", desktopPath, err)
	}

	// Best-effort refresh of the desktop database if available.
	if updateBin, lookErr := exec.LookPath("update-desktop-database"); lookErr == nil {
		_ = exec.Command(updateBin, appsDir).Run()
	}

	return Result{
		Location: desktopPath,
		Detail:   fmt.Sprintf("Registered %s:// via xdg-mime (%s)", Scheme, DesktopFilename),
	}, nil
}

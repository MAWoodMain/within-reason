//go:build !windows

package picker

import (
	"bytes"
	"os"
	"os/exec"
	"strings"
)

// SelectFolder opens a native desktop folder picker on Linux/Unix when a
// graphical session and zenity or kdialog are available; otherwise returns
// ErrUnavailable so setup falls back cleanly to a terminal text prompt.
func SelectFolder(title string) (string, error) {
	if strings.TrimSpace(os.Getenv("DISPLAY")) == "" && strings.TrimSpace(os.Getenv("WAYLAND_DISPLAY")) == "" {
		return "", ErrUnavailable
	}

	if zenityPath, err := exec.LookPath("zenity"); err == nil {
		return runDialog(zenityPath, "--file-selection", "--directory", "--title="+title)
	}
	if kdialogPath, err := exec.LookPath("kdialog"); err == nil {
		return runDialog(kdialogPath, "--getexistingdirectory", ".", "--title", title)
	}
	return "", ErrUnavailable
}

func runDialog(bin string, args ...string) (string, error) {
	cmd := exec.Command(bin, args...)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok && exitErr.ExitCode() == 1 {
			return "", ErrCancelled
		}
		return "", ErrUnavailable
	}
	selected := strings.TrimSpace(stdout.String())
	if selected == "" {
		return "", ErrCancelled
	}
	return selected, nil
}

//go:build windows

package uri

import (
	"fmt"
	"os/exec"
	"strings"
)

// Register registers the within-reason:// protocol handler under
// HKCU\Software\Classes\within-reason using reg.exe (no administrator rights needed).
func Register(exePath string) (Result, error) {
	resolvedExe, err := resolveExecutablePath(exePath)
	if err != nil {
		return Result{}, err
	}

	commands, err := WindowsRegistryArgs(resolvedExe)
	if err != nil {
		return Result{}, err
	}

	for _, args := range commands {
		cmd := exec.Command("reg.exe", args...)
		output, runErr := cmd.CombinedOutput()
		if runErr != nil {
			trimmed := strings.TrimSpace(string(output))
			if trimmed != "" {
				return Result{}, fmt.Errorf("reg.exe %s failed: %w\n%s", strings.Join(args, " "), runErr, trimmed)
			}
			return Result{}, fmt.Errorf("reg.exe %s failed: %w", strings.Join(args, " "), runErr)
		}
	}

	return Result{
		Location: WindowsRegKey,
		Detail:   fmt.Sprintf("Registered %s:// protocol handler in %s", Scheme, WindowsRegKey),
	}, nil
}

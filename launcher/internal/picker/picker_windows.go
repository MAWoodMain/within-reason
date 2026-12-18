//go:build windows

package picker

import (
	"bytes"
	"fmt"
	"os/exec"
	"strings"
)

// SelectFolder opens a native Windows Explorer folder picker dialog via
// PowerShell + System.Windows.Forms using a TopMost owner form so the dialog
// reliably appears in front of the launcher console window.
func SelectFolder(title string) (string, error) {
	safeTitle := strings.ReplaceAll(title, "'", "''")
	script := fmt.Sprintf(`
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'CenterScreen'
$owner.Opacity = 0
$owner.ShowInTaskbar = $false
$owner.Show()
$owner.Activate()
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '%s'
$dlg.ShowNewFolderButton = $false
$res = $dlg.ShowDialog($owner)
$owner.Close()
$owner.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.Write($dlg.SelectedPath)
    exit 0
}
exit 2
`, safeTitle)

	psExe, err := exec.LookPath("powershell.exe")
	if err != nil {
		psExe, err = exec.LookPath("powershell")
		if err != nil {
			return "", ErrUnavailable
		}
	}

	cmd := exec.Command(psExe, "-NoProfile", "-STA", "-Command", script)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok && exitErr.ExitCode() == 2 {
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

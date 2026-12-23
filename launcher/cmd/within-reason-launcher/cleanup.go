package main

import (
	"debug/buildinfo"
	"errors"
	"os"
	"runtime"

	"within-reason/launcher/internal/uri"
)

// Desktop invokes this only after verifying its protocol association. Never
// derive a deletion target from registry values, links or command arguments.
func removeStandalone() error {
	target, err := defaultSelfInstallPath(runtime.GOOS)
	if err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if sameFilePath(target, self) {
		return nil
	}
	if err := removeLauncherBinary(target); err != nil {
		return err
	}
	if runtime.GOOS != "linux" {
		return nil
	}
	entry, err := uri.LinuxDesktopEntryPath()
	if err != nil {
		return err
	}
	expected, err := uri.RenderLinuxDesktopEntry(target)
	if err != nil {
		return err
	}
	info, err := os.Lstat(entry)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() != int64(len(expected)) {
		return nil
	}
	data, err := os.ReadFile(entry)
	if err != nil || string(data) != expected {
		return err
	}
	return os.Remove(entry)
}

func removeLauncherBinary(target string) error {
	info, err := os.Lstat(target)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	// Inspect Go metadata without executing the old download.
	build, err := buildinfo.ReadFile(target)
	if err != nil || build.Path != "within-reason/launcher/cmd/within-reason-launcher" {
		return nil
	}
	return os.Remove(target)
}

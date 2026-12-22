package launch

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
	"unicode"

	"within-reason/launcher/internal/detect"
)

// LocalCatalog is a snapshot of content present in BAR's own archive index.
// The installation and executable paths never cross the desktop IPC boundary.
type LocalCatalog struct {
	Engine  string        `json:"engine"`
	Game    string        `json:"game"`
	Maps    []string      `json:"maps"`
	Replays []LocalReplay `json:"replays"`
	TDMap   string        `json:"tdMap"`
	install detect.BarInstall
}

func DiscoverLocal(data string) (LocalCatalog, error) {
	var c LocalCatalog
	if data == "" {
		saved, err := detect.LoadConfigBarDir(detect.DefaultConfigPath(runtime.GOOS))
		if err != nil {
			return c, err
		}
		data = saved
	}
	dir, versions, _, ok := detect.FindAnyBarDataDir(runtime.GOOS, data, nil)
	if !ok || len(versions) == 0 {
		return c, errors.New("install BAR and start it once to prepare offline play")
	}
	for i := len(versions) - 1; i >= 0; i-- {
		if selected := os.Getenv("WITHIN_REASON_LOCAL_ENGINE"); selected != "" && selected != versions[i] {
			continue
		}
		install, err := detect.FindBarInstall(runtime.GOOS, versions[i], dir, nil)
		if err != nil {
			continue
		}
		info := filepath.Join(filepath.Dir(install.EngineBin), "AI", "Skirmish", "BARb", "stable", "AIInfo.lua")
		if stat, err := os.Stat(info); err == nil && stat.Mode().IsRegular() {
			c.Engine, c.install = versions[i], install
			break
		}
	}
	if c.Engine == "" {
		return c, errors.New("no installed Recoil engine with stable BARb found")
	}
	if err := c.loadContent(dir); err != nil {
		return c, err
	}
	c.Replays = c.findReplays()
	if slices.Contains(c.Maps, tdLevel) && hasTD(c.install.EngineBin) {
		c.TDMap = tdLevel
	}
	return c, nil
}

func (c *LocalCatalog) loadContent(dir string) error {
	file, err := os.Open(filepath.Join(dir, "within-reason-library.json"))
	if err == nil {
		defer file.Close()
		var data struct {
			Game string
			Maps []string
		}
		if json.NewDecoder(io.LimitReader(file, 1<<20)).Decode(&data) != nil || !safeValue(data.Game) || !strings.HasPrefix(data.Game, "Beyond All Reason ") || len(data.Maps) == 0 {
			return errors.New("invalid managed library")
		}
		for _, name := range data.Maps {
			if !safeValue(name) {
				return errors.New("invalid managed map")
			}
		}
		slices.Sort(data.Maps)
		c.Game, c.Maps = data.Game, slices.Compact(data.Maps)
		return nil
	}
	if !os.IsNotExist(err) {
		return err
	}
	entries, err := os.ReadDir(filepath.Join(dir, "cache"))
	if err != nil {
		return errors.New("open BAR once to index installed games and maps")
	}
	var newest time.Time
	var index string
	for _, entry := range entries {
		if !strings.HasPrefix(entry.Name(), "ArchiveCache") || !strings.HasSuffix(entry.Name(), ".lua") {
			continue
		}
		if stat, err := entry.Info(); err == nil && stat.Mode().IsRegular() && stat.ModTime().After(newest) {
			newest, index = stat.ModTime(), entry.Name()
		}
	}
	if index == "" {
		return errors.New("open BAR once to index installed games and maps")
	}
	f, err := os.Open(filepath.Join(dir, "cache", index))
	if err != nil {
		return err
	}
	defer f.Close()
	catalog, err := c.readIndex(f)
	*c = catalog
	return err
}

func safeValue(v string) bool {
	return v != "" && len(v) <= 255 && !strings.ContainsAny(v, ";{}[]\"/\\") && strings.IndexFunc(v, unicode.IsControl) < 0
}

// Parse only known fields in Recoil's tab-indented archive cache. Never
// execute the Lua or accept absolute paths from archive metadata.
func (c LocalCatalog) readIndex(r io.Reader) (LocalCatalog, error) {
	var archive, name, kind string
	var latest time.Time
	scan := bufio.NewScanner(r)
	scan.Buffer(nil, 1024*1024)
	for scan.Scan() {
		line := strings.TrimSuffix(scan.Text(), "\r")
		key, value, _ := strings.Cut(line, " = ")
		value = strings.Trim(strings.TrimSuffix(value, ","), "\"")
		switch key {
		case "\t\t\tname":
			archive, name, kind = value, "", ""
		case "\t\t\t\tname":
			name = value
		case "\t\t\t\tmodtype":
			kind = value
		case "\t\t},":
			if !safeValue(archive) || !safeValue(name) || !filepath.IsLocal(archive) || filepath.Base(archive) != archive {
				continue
			}
			folder := "maps"
			if kind == "1" && strings.HasPrefix(name, "Beyond All Reason ") {
				folder = "games"
				if strings.EqualFold(filepath.Ext(archive), ".sdp") {
					folder = "packages"
				}
			} else if kind != "3" {
				continue
			}
			stat, err := os.Stat(filepath.Join(c.install.DataDir, folder, archive))
			if err != nil || !stat.Mode().IsRegular() {
				continue
			}
			if kind == "3" {
				c.Maps = append(c.Maps, name)
			} else if stat.ModTime().After(latest) {
				latest, c.Game = stat.ModTime(), name
			}
		}
	}
	if err := scan.Err(); err != nil {
		return c, err
	}
	if c.Game == "" {
		return c, errors.New("no indexed BAR game found, update and open BAR once")
	}
	if len(c.Maps) == 0 {
		return c, errors.New("no indexed maps found, download a map in BAR first")
	}
	slices.Sort(c.Maps)
	c.Maps = slices.Compact(c.Maps)
	return c, nil
}

func (c LocalCatalog) script(level, side string) (string, error) {
	return c.gameScript(level, side, LocalOptions{Mode: "standard", Enemies: 1}, "")
}

// BARb writes caches relative to its AI folder. Give it a private copy
// (including the native interface) instead of linking writable directories.
func copyEngineContent(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			if d.Name() == "log" || d.Name() == "cache" {
				return filepath.SkipDir
			}
			return os.MkdirAll(target, 0700)
		}
		if !d.Type().IsRegular() {
			return nil
		}
		in, err := os.Open(path)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, in)
		return errors.Join(err, out.Close())
	})
}

func (c LocalCatalog) Play(ctx context.Context, level, side string, onStarted func()) error {
	return c.PlayWith(ctx, level, side, LocalOptions{Mode: "standard", Enemies: 1}, onStarted)
}

func (c LocalCatalog) runScript(ctx context.Context, script string, onStarted func()) error {
	return c.run(ctx, script, "", "standard", onStarted)
}

func (c LocalCatalog) run(ctx context.Context, script, replay, mode string, onStarted func()) error {
	dir, err := c.prepareProfile()
	if err != nil {
		return err
	}
	save, err := prepareSettings(c.install, dir, mode, true)
	if err != nil {
		return err
	}
	path := replay
	if path == "" {
		path = filepath.Join(dir, "skirmish.txt")
		if err := os.WriteFile(path, []byte(script), 0600); err != nil {
			return err
		}
	}
	env, args := BuildSpringEnvAndArgs(runtime.GOOS, c.install, dir, path)
	cmd := exec.CommandContext(ctx, c.install.EngineBin, args...)
	cmd.Env, cmd.Dir = env, dir
	if err := cmd.Start(); err != nil {
		return err
	}
	onStarted()
	if err := cmd.Wait(); err != nil {
		return err
	}
	if save != nil {
		return save()
	}
	return nil
}

func (c LocalCatalog) prepareProfile() (string, error) {
	root := defaultWithinReasonDir(runtime.GOOS)
	if root == "" {
		return "", errors.New("cannot locate player settings directory")
	}
	engine := filepath.Dir(c.install.EngineBin)
	profiles := filepath.Join(root, "offline")
	dir := filepath.Join(profiles, filepath.Base(engine))
	if err := os.MkdirAll(profiles, 0700); err != nil {
		return "", err
	}
	if _, err := os.Stat(dir); os.IsNotExist(err) {
		tmp, err := os.MkdirTemp(profiles, "install-")
		if err != nil {
			return "", err
		}
		defer os.RemoveAll(tmp)
		for _, item := range []string{"AI", "base", "fonts", "luaui.lua", "cmdcolors.txt", "ctrlpanel.txt"} {
			src := filepath.Join(engine, item)
			if _, err := os.Stat(src); os.IsNotExist(err) && item != "AI" && item != "base" {
				continue
			}
			if err := copyEngineContent(src, filepath.Join(tmp, item)); err != nil {
				return "", err
			}
		}
		if err := os.Rename(tmp, dir); err != nil {
			return "", err
		}
	}
	return dir, nil
}

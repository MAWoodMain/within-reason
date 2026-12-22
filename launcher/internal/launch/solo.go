package launch

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

const tdLevel = "Full Metal Plate 1.7"

type LocalOptions struct {
	Mode            string
	Allies, Enemies int
}
type LocalReplay struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Modified time.Time `json:"modified"`
	path     string
}

func (c LocalCatalog) profile() string {
	return filepath.Join(defaultWithinReasonDir(runtime.GOOS), "offline", filepath.Base(filepath.Dir(c.install.EngineBin)))
}

// Enumerate only regular files immediately under known demo folders. A renderer
// never sees paths and cannot ask the engine to open an arbitrary file.
func (c LocalCatalog) findReplays() []LocalReplay {
	demos := []LocalReplay{}
	for _, root := range []string{c.profile(), c.install.DataDir} {
		dir := filepath.Join(root, "demos")
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
			continue
		}
		files, _ := os.ReadDir(dir)
		for _, file := range files {
			if !strings.EqualFold(filepath.Ext(file.Name()), ".sdfz") {
				continue
			}
			info, err := file.Info()
			if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
				continue
			}
			path := filepath.Join(dir, file.Name())
			demos = append(demos, LocalReplay{fmt.Sprintf("%x", sha256.Sum256([]byte(path))), file.Name(), info.ModTime().UTC(), path})
		}
	}
	slices.SortFunc(demos, func(a, b LocalReplay) int { return b.Modified.Compare(a.Modified) })
	return demos
}

func (c LocalCatalog) Watch(ctx context.Context, id string, onStarted func()) error {
	for _, demo := range c.findReplays() {
		if demo.ID == id {
			return c.run(ctx, "", demo.path, "standard", onStarted)
		}
	}
	return errors.New("unknown local replay")
}

func bundled() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	return filepath.Dir(exe)
}

func hasTD(bin string) bool {
	if bundled() == "" {
		return false
	}
	for _, file := range []string{filepath.Join(bundled(), "td-options.json"), filepath.Join(bundled(), "tower-defense", "pack.json"), filepath.Join(filepath.Dir(bin), "AI", "Skirmish", "NullAI", "0.1", "AIInfo.lua")} {
		if info, err := os.Stat(file); err != nil || !info.Mode().IsRegular() {
			return false
		}
	}
	return true
}

// Content-address the overlay so older TD replays keep their original dependency.
func tdArchive(base, game string) (string, []byte, error) {
	if !safeValue(game) {
		return "", nil, errors.New("invalid BAR game")
	}
	hash := sha256.New()
	hash.Write([]byte(game))
	var content bytes.Buffer
	z := zip.NewWriter(&content)
	pack := os.DirFS(filepath.Join(base, "tower-defense"))
	err := fs.WalkDir(pack, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || name == "pack.json" {
			return nil
		}
		if !d.Type().IsRegular() || name == "modinfo.lua" {
			return errors.New("invalid TD asset")
		}
		raw, err := fs.ReadFile(pack, name)
		if err != nil {
			return err
		}
		fmt.Fprintf(hash, "\x00%s\x00%d:", name, len(raw))
		hash.Write(raw)
		out, err := z.Create(name)
		if err != nil {
			return err
		}
		_, err = out.Write(raw)
		return err
	})
	if err != nil {
		return "", nil, err
	}
	version := fmt.Sprintf("td-%x", hash.Sum(nil)[:10])
	mod, err := z.Create("modinfo.lua")
	if err != nil {
		return "", nil, err
	}
	_, err = fmt.Fprintf(mod, `return {name="Within Reason Offline", shortName="WRTD", version=%q, mutator="WithinReasonTowerDefense", game="Beyond All Reason", shortGame="BYAR", modtype=1, depend={%q}}`, version, game)
	if err != nil {
		return "", nil, err
	}
	if err = z.Close(); err != nil {
		return "", nil, err
	}
	return version, content.Bytes(), nil
}

func (c LocalCatalog) PlayWith(ctx context.Context, level, side string, opts LocalOptions, onStarted func()) error {
	extras := ""
	if opts.Mode == "td" {
		if c.TDMap == "" || level != c.TDMap || defaultWithinReasonDir(runtime.GOOS) == "" {
			return errors.New("Tower Defense content missing")
		}
		base := bundled()
		raw, err := os.ReadFile(filepath.Join(base, "td-options.json"))
		if err != nil {
			return err
		}
		var settings map[string]string
		if err = json.Unmarshal(raw, &settings); err != nil {
			return err
		}
		keys := make([]string, 0, len(settings))
		for k := range settings {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		var mod strings.Builder
		for _, k := range keys {
			if !safeValue(k) || strings.ContainsAny(settings[k], ";{}[]\n\r") {
				return errors.New("invalid TD options")
			}
			fmt.Fprintf(&mod, " %s=%s;\n", k, settings[k])
		}
		extras = mod.String()
		version, archive, err := tdArchive(base, c.Game)
		if err != nil {
			return err
		}
		dir := filepath.Join(c.profile(), "games")
		// Create the private engine profile before writing the mutator.
		if _, err = c.prepareProfile(); err != nil {
			return err
		}
		if err = os.MkdirAll(dir, 0700); err != nil {
			return err
		}
		if err = os.WriteFile(filepath.Join(dir, version+".sdz"), archive, 0600); err != nil {
			return err
		}
		c.Game = "Within Reason Offline " + version
	}
	script, err := c.gameScript(level, side, opts, extras)
	if err != nil {
		return err
	}
	return c.run(ctx, script, "", opts.Mode, onStarted)
}

func (c LocalCatalog) gameScript(level, side string, opts LocalOptions, extras string) (string, error) {
	if !safeValue(level) || !safeValue(c.Game) || !slices.Contains(c.Maps, level) {
		return "", errors.New("choose an installed map")
	}
	opponent := "Cortex"
	if side == "Cortex" {
		opponent = "Armada"
	} else if side != "Armada" {
		return "", errors.New("choose Armada or Cortex")
	}
	if opts.Allies < 0 || opts.Allies > 3 || opts.Enemies < 1 || opts.Enemies > 4 {
		return "", errors.New("unsupported bot count")
	}
	ai, version := "BARb", "stable"
	switch opts.Mode {
	case "standard":
	case "td":
		if level != tdLevel || extras == "" || opts.Allies != 0 || opts.Enemies != 1 {
			return "", errors.New("invalid Tower Defense settings")
		}
		ai, version = "NullAI", "0.1"
	default:
		return "", errors.New("unknown local mode")
	}
	var script strings.Builder
	fmt.Fprintf(&script, `[GAME]
{
 GameType=%s;
 MapName=%s;
 StartPosType=0;
 IsHost=1;
 HostIP=127.0.0.1;
 HostPort=0;
 MyPlayerName=Player;
 NoHelperAIs=0;
 [PLAYER0]{Name=Player; Team=0; Spectator=0;}
 [TEAM0]{TeamLeader=0; AllyTeam=0; Side=%s; RGBColor=0.2 0.6 1.0;}
`, c.Game, level, side)
	for i := 1; i <= opts.Allies+opts.Enemies; i++ {
		ally, faction, color := 1, opponent, "1.0 0.25 0.25"
		if i <= opts.Allies {
			ally, faction, color = 0, side, "0.2 0.9 0.6"
		}
		fmt.Fprintf(&script, " [TEAM%d]{TeamLeader=0; AllyTeam=%d; Side=%s; RGBColor=%s;}\n", i, ally, faction, color)
		fmt.Fprintf(&script, " [AI%d]{Name=%s_%d; ShortName=%s; Version=%s; Team=%d; Host=0;}\n", i-1, ai, i, ai, version, i)
	}
	if extras != "" {
		fmt.Fprintf(&script, " [MODOPTIONS]{\n%s }\n", extras)
	}
	script.WriteString(" [ALLYTEAM0]{NumAllies=0;}\n [ALLYTEAM1]{NumAllies=0;}\n}\n")
	return script.String(), nil
}

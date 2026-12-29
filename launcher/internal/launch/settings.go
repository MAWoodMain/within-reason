package launch

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"within-reason/launcher/internal/detect"
)

// Persist only gameplay preferences. Never collect launch scripts, account
// state, engine binaries, caches or arbitrary files from the write directory.
var widgetConfig = filepath.Join("LuaUI", "Config", "BYAR.lua")
var gameFiles = []string{
	"springsettings.cfg", "uikeys.txt", "optionsPresets.json",
	widgetConfig,
	filepath.Join("LuaUI", "Config", "keybind_profiles.json"),
}

func settingsRoot() string {
	root := defaultWithinReasonDir(runtime.GOOS)
	if root == "" {
		return ""
	}
	return filepath.Join(root, "settings")
}

func SettingsScope() (string, error) {
	root := settingsRoot()
	if root == "" {
		return "", errors.New("missing settings directory")
	}
	b, err := os.ReadFile(filepath.Join(root, "scope"))
	if os.IsNotExist(err) {
		return "global", nil
	}
	if err != nil {
		return "", err
	}
	switch string(b) {
	case "global", "mode", "off":
		return string(b), nil
	default:
		return "", errors.New("invalid settings scope")
	}
}

func SetSettingsScope(scope string) error {
	switch scope {
	case "global", "mode", "off":
		return saveSettingsFile("scope", []byte(scope))
	default:
		return errors.New("invalid settings scope")
	}
}

// Publish whole snapshots so an interrupted save leaves the old profile intact.
func saveSettingsFile(name string, data []byte) error {
	root := settingsRoot()
	if err := os.MkdirAll(root, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(root, ".saving-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err = errors.Join(err, f.Close()); err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(root, name))
}

// Desktop packages this same catalog for its settings import menu.
//
//go:embed settings-profiles.json
var profileCatalog []byte

type modeProfile struct {
	ID             string
	Pack           string
	InheritRegular bool
}

var modeProfiles []modeProfile

func init() {
	if err := json.Unmarshal(profileCatalog, &modeProfiles); err != nil {
		panic(err)
	}
}

func findProfile(id string) (modeProfile, bool) {
	for _, profile := range modeProfiles {
		if profile.ID == id {
			return profile, true
		}
	}
	return modeProfile{}, false
}

func (p LaunchPayload) settingsMode() string {
	for _, m := range p.Mutators {
		id, _, _ := strings.Cut(m.ID, "-plus-")
		for _, profile := range modeProfiles {
			if id != "" && profile.Pack == id {
				return profile.ID
			}
		}
	}
	return "standard"
}

type gameSettings map[string][]byte

func readGameSettings(dir string, names ...string) (gameSettings, error) {
	files := gameSettings{}
	for _, name := range names {
		path := filepath.Join(dir, name)
		info, err := os.Lstat(path)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() || info.Size() > maxSeedConfigFileBytes {
			return nil, errors.New("invalid settings file: " + name)
		}
		files[name], err = os.ReadFile(path)
		if err != nil {
			return nil, err
		}
	}
	return files, nil
}

func (files gameSettings) save(profile string) error {
	data, err := json.Marshal(files)
	if err != nil {
		return err
	}
	return saveSettingsFile(profile+".json", data)
}

func ImportSettings(dir, profile string) error {
	if _, ok := findProfile(profile); profile != "global" && !ok {
		return errors.New("invalid destination profile")
	}
	files, err := readGameSettings(dir, gameFiles...)
	if err != nil {
		return err
	}
	if len(files) == 0 {
		return errors.New("no BAR settings found")
	}
	return files.save(profile)
}

// BAR looks up widget preferences by game short name. Use one canonical
// filename in the profile even when crossing between online and offline TD.
func widgetFile(mode string, offline bool) string {
	switch mode {
	case "td":
		if offline {
			return filepath.Join("LuaUI", "Config", "WRTD.lua")
		}
		return filepath.Join("LuaUI", "Config", "TD.lua")
	case "moba":
		return filepath.Join("LuaUI", "Config", "MOBA.lua")
	default:
		return widgetConfig
	}
}

func loadProfile(profile string) (gameSettings, error) {
	if profile == "off" {
		return nil, nil
	}
	data, err := os.ReadFile(filepath.Join(settingsRoot(), profile+".json"))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var files gameSettings
	err = json.Unmarshal(data, &files)
	return files, err
}

// Preserve the old per-engine offline settings before reusing its write
// directory. Only the first launch can inherit these pre-profile settings.
func clearOfflineSettings(dir string) (gameSettings, error) {
	// Never clear files through a redirected configuration directory.
	for _, sub := range []string{".", "LuaUI", filepath.Join("LuaUI", "Config")} {
		info, err := os.Lstat(filepath.Join(dir, sub))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			return nil, errors.New("invalid offline configuration directory")
		}
	}
	names := append([]string{widgetFile("td", true)}, gameFiles...)
	old, err := readGameSettings(dir, names...)
	if err != nil {
		return nil, err
	}
	backup := "previous-" + filepath.Base(dir)
	var legacy gameSettings
	if _, err = os.Stat(filepath.Join(settingsRoot(), backup+".json")); os.IsNotExist(err) {
		if err = old.save(backup); err != nil {
			return nil, err
		}
		if len(old) > 0 {
			legacy = old
		}
	} else if err != nil {
		return nil, err
	}
	for name := range old {
		if err = os.Remove(filepath.Join(dir, name)); err != nil {
			return nil, err
		}
	}
	return legacy, nil
}

func restoreFile(path string, data []byte) error {
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	if data == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0600)
}

func prepareSettings(install detect.BarInstall, dir, mode string, offline bool) (func() error, error) {
	scope, err := SettingsScope()
	if err != nil {
		return nil, err
	}
	profile := scope
	inheritRegular := false
	if scope == "mode" {
		profile = "standard"
		if selected, ok := findProfile(mode); ok {
			profile = selected.ID
			inheritRegular = selected.InheritRegular
		}
	}
	files, err := loadProfile(profile)
	// Modes that previously shared Regular start with the player's existing
	// preferences, then save independently after their first clean exit.
	if err == nil && files == nil && inheritRegular {
		files, err = loadProfile("standard")
	}
	if err != nil {
		return nil, err
	}
	widget := widgetFile(mode, offline)
	if offline {
		legacy, err := clearOfflineSettings(dir)
		if err != nil {
			return nil, err
		}
		if files == nil && scope != "off" && legacy != nil {
			files = legacy
			if data, ok := legacy[widget]; ok {
				files[widgetConfig] = data
			}
		}
	}
	if err = seedIsolatedUserSettings(install, dir); err != nil {
		return nil, err
	}
	if files != nil {
		for _, name := range gameFiles {
			data := files[name]
			if name == "springsettings.cfg" {
				if data == nil {
					continue
				}
				data = []byte(applySpringSettingsOverrides(string(data)))
			}
			if err = restoreFile(filepath.Join(dir, name), data); err != nil {
				return nil, err
			}
		}
	}
	var initial []byte
	if widget != widgetConfig {
		base, err := readGameSettings(dir, widgetConfig)
		if err != nil {
			return nil, err
		}
		initial = base[widgetConfig]
		if err = restoreFile(filepath.Join(dir, widget), initial); err != nil {
			return nil, err
		}
	}
	if scope == "off" {
		return nil, nil
	}
	return func() error {
		saved, err := readGameSettings(dir, gameFiles...)
		if err != nil {
			return err
		}
		if widget != widgetConfig {
			active, err := readGameSettings(dir, widget)
			if err != nil {
				return err
			}
			if data, ok := active[widget]; ok && !bytes.Equal(data, initial) {
				saved[widgetConfig] = data
			}
		}
		return saved.save(profile)
	}, nil
}

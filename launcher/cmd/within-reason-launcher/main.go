package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"

	"within-reason/launcher/internal/detect"
	"within-reason/launcher/internal/launch"
	"within-reason/launcher/internal/picker"
	"within-reason/launcher/internal/uri"
)

const version = launch.LauncherVersion

// Only returned when fetching the launch descriptor requires a client update.
// Desktop translates this exit code into its own settings instructions.
const exitUpdateRequired = 42
const standaloneUpdateMessage = "This room needs a newer Within Reason client. Install the latest Within Reason Desktop or download the updated lightweight launcher if your lobby offers it. Then join the room again."

func main() {
	interactive := len(os.Args) <= 1 && isInteractiveTerminal(os.Stdin)
	reader := bufio.NewReader(os.Stdin)
	code := runWithIO(os.Args[1:], reader, os.Stdout, os.Stderr, interactive, picker.SelectFolder)
	if code == exitUpdateRequired && slices.ContainsFunc(os.Args[1:], hasWithinReasonScheme) {
		picker.ShowWarning(standaloneUpdateMessage)
	}
	if interactive {
		fmt.Fprint(os.Stdout, "\nPress Enter to close...")
		_, _ = reader.ReadString('\n')
	}
	os.Exit(code)
}

func run(args []string, stdout, stderr io.Writer) int {
	return runWithIO(args, nil, stdout, stderr, false, picker.SelectFolder)
}

func runWithIO(
	args []string,
	stdin *bufio.Reader,
	stdout, stderr io.Writer,
	interactive bool,
	pickFolder func(title string) (string, error),
) int {
	if len(args) == 0 {
		return runSelfInstall(stdin, stdout, stderr, interactive, pickFolder)
	}

	cmd := args[0]
	rest := args[1:]

	// Support direct OS protocol handler invocation: within-reason-launcher "within-reason://join?..."
	if hasWithinReasonScheme(cmd) {
		return runJoin(args, stdin, stdout, stderr)
	}

	switch cmd {
	case "settings":
		switch len(rest) {
		case 0:
			scope, err := launch.SettingsScope()
			if err == nil {
				fmt.Fprintln(stdout, scope)
				return 0
			}
		case 1:
			if launch.SetSettingsScope(rest[0]) == nil {
				return 0
			}
		case 2:
			if launch.ImportSettings(rest[1], rest[0]) == nil {
				return 0
			}
		}
		fmt.Fprintln(stderr, "Unable to read or save game settings.")
		return 1
	case "local-engines":
		return listEngines(rest, stdout)
	case "lan-host", "lan-join":
		return runLAN(cmd, rest, stdin, stdout, stderr)
	case "local-list", "local-play", "local-replay":
		return runLocal(cmd, rest, stdout, stderr)
	case "join":
		return runJoin(rest, stdin, stdout, stderr)
	case "install", "setup":
		return runSelfInstall(stdin, stdout, stderr, interactive, pickFolder)
	case "desktop-cleanup":
		if removeStandalone() != nil {
			return 1
		}
		return 0
	case "install-uri":
		return runInstallURI(rest, stdout, stderr)
	case "set-bar-dir":
		return runSetBarDir(rest, stdout, stderr)
	case "check":
		return runCheck(rest, stdout, stderr)
	case "client-info":
		fmt.Fprintln(stdout, launch.ClientInfoJSON())
		return 0
	case "version", "--version", "-v":
		fmt.Fprintf(stdout, "within-reason-launcher %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
		return 0
	case "help", "--help", "-h":
		printUsage(stdout)
		return 0
	default:
		fmt.Fprintf(stderr, "error: unknown subcommand %q\n\n", cmd)
		printUsage(stderr)
		return 2
	}
}

func runLocal(command string, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet(command, flag.ContinueOnError)
	fs.SetOutput(stderr)
	var mapName, side, replay string
	var options launch.LocalOptions
	if command == "local-replay" {
		fs.StringVar(&replay, "id", "", "Local replay identifier")
	}
	if command == "local-play" {
		fs.StringVar(&options.Mode, "mode", "standard", "standard or td")
		fs.IntVar(&options.Allies, "allies", 0, "Additional allied bots (0-3)")
		fs.IntVar(&options.Enemies, "enemies", 1, "Enemy bots (1-4)")
		fs.StringVar(&mapName, "map", "", "Installed map name")
		fs.StringVar(&side, "side", "Armada", "Player faction")
	}
	if fs.Parse(args) != nil || fs.NArg() != 0 {
		return 2
	}
	catalog, err := launch.DiscoverLocal(envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"))
	if err == nil {
		if command == "local-list" {
			err = json.NewEncoder(stdout).Encode(catalog)
		} else {
			ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			started := func() { fmt.Fprintln(stdout, "WR_STARTED") }
			if command == "local-replay" {
				err = catalog.Watch(ctx, replay, started)
			} else {
				err = catalog.PlayWith(ctx, mapName, side, options, started)
			}
		}
	}
	if err != nil {
		fmt.Fprintln(stderr, "error:", err)
		return 1
	}
	return 0
}

func runJoin(args []string, stdin *bufio.Reader, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("join", flag.ContinueOnError)
	fs.SetOutput(stderr)

	barDir := fs.String("bar-dir", envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"), "Override Beyond All Reason data directory (read-only)")
	isolatedDir := fs.String("isolated-dir", "", "Isolated writable directory for script.txt, logs, and downloaded assets")
	engineBin := fs.String("engine-bin", envWithFallback("WITHIN_REASON_ENGINE_BIN", "BAR_RESUME_ENGINE_BIN"), "Override Recoil engine binary path (defaults to detected spring)")
	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to within-reason launcher config.json")
	logFile := fs.String("log-file", resolveDefaultLogFile(runtime.GOOS), "Path to diagnostic log file (empty or 'none' to disable)")
	fromStdin := fs.Bool("stdin", false, "Read the launch URI from stdin and report process startup")
	wait := fs.Bool("wait", false, "Wait for the launched Recoil process to exit")
	skipDownload := fs.Bool("skip-download", false, "Skip pr-downloader asset check/download")

	normalized := reorderFlagsFirst(args, map[string]bool{
		"bar-dir":      true,
		"isolated-dir": true,
		"engine-bin":   true,
		"config":       true,
		"log-file":     true,
	})

	if err := fs.Parse(normalized); err != nil {
		return 2
	}

	resolvedLogFile := strings.TrimSpace(*logFile)
	if strings.EqualFold(resolvedLogFile, "none") {
		resolvedLogFile = ""
	}

	pos := fs.Args()
	if *fromStdin {
		if len(pos) != 0 || stdin == nil {
			fmt.Fprintln(stderr, "--stdin requires only a URI on standard input")
			return 2
		}
		const maxURI = 16384
		data, err := io.ReadAll(io.LimitReader(stdin, maxURI+1))
		if err != nil || len(data) > maxURI || len(data) == 0 {
			fmt.Fprintln(stderr, "invalid launch input")
			return 2
		}
		pos = []string{strings.TrimSpace(string(data))}
	}
	if len(pos) != 1 {
		fmt.Fprintln(stderr, "usage: within-reason-launcher join <within-reason://join?...> [flags]")
		if resolvedLogFile != "" {
			if logErr := launch.AppendLogError(resolvedLogFile, fmt.Sprintf("join failed: invalid arguments (expected 1 URI, got %d)", len(pos))); logErr == nil {
				fmt.Fprintf(stderr, "(details logged to %s)\n", resolvedLogFile)
			}
		}
		return 2
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	opts := launch.JoinOptions{
		URI:               pos[0],
		BarDirOverride:    strings.TrimSpace(*barDir),
		ConfigPath:        strings.TrimSpace(*configPath),
		GOOS:              runtime.GOOS,
		EngineBinOverride: strings.TrimSpace(*engineBin),
		SkipAssetDownload: *skipDownload,
		IsolatedDir:       strings.TrimSpace(*isolatedDir),
		Wait:              *wait,
		LogFile:           resolvedLogFile,
		Stdout:            stdout,
		Stderr:            stderr,
	}

	if *fromStdin {
		opts.Stdout = nil
		opts.Stderr = nil
		opts.OnStarted = func() { fmt.Fprintln(stdout, "WR_STARTED") }
	}
	if err := launch.RunJoin(ctx, opts); err != nil {
		if errors.Is(err, launch.ErrUpdateRequired) {
			if !*fromStdin {
				fmt.Fprintln(stderr, standaloneUpdateMessage)
			}
			return exitUpdateRequired
		}
		fmt.Fprintf(stderr, "error: %v\n", err)
		if resolvedLogFile != "" {
			if _, statErr := os.Stat(resolvedLogFile); statErr == nil {
				fmt.Fprintf(stderr, "(details logged to %s)\n", resolvedLogFile)
			}
		}
		return 1
	}

	if !*wait {
		fmt.Fprintln(stdout, "Launched Beyond All Reason.")
	}
	return 0
}

func defaultSelfInstallPath(goos string) (string, error) {
	if goos == "windows" {
		if localAppData := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); localAppData != "" {
			return filepath.Join(localAppData, "Within-Reason", "within-reason-launcher.exe"), nil
		}
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("resolve home directory: %w", err)
		}
		return filepath.Join(home, ".within-reason", "within-reason-launcher.exe"), nil
	}

	home := strings.TrimSpace(os.Getenv("HOME"))
	if home == "" {
		var err error
		home, err = os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("resolve home directory: %w", err)
		}
	}
	return filepath.Join(home, ".local", "bin", "within-reason-launcher"), nil
}

func sameFilePath(a, b string) bool {
	ca, errA := filepath.Abs(a)
	cb, errB := filepath.Abs(b)
	if errA != nil || errB != nil {
		return false
	}
	if ra, err := filepath.EvalSymlinks(ca); err == nil {
		ca = ra
	}
	if rb, err := filepath.EvalSymlinks(cb); err == nil {
		cb = rb
	}
	if runtime.GOOS == "windows" {
		return strings.EqualFold(ca, cb)
	}
	return ca == cb
}

func installSelfBinary(srcExe, dstExe string) error {
	if sameFilePath(srcExe, dstExe) {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(dstExe), 0o755); err != nil {
		return fmt.Errorf("create install directory: %w", err)
	}
	in, err := os.Open(srcExe)
	if err != nil {
		return fmt.Errorf("open current executable: %w", err)
	}
	defer in.Close()

	tmpPath := dstExe + ".tmp"
	out, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return fmt.Errorf("create temp installer binary: %w", err)
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(tmpPath)
		return fmt.Errorf("copy launcher binary: %w", err)
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("close launcher binary: %w", err)
	}
	if err := os.Rename(tmpPath, dstExe); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("install launcher to %s: %w", dstExe, err)
	}
	return nil
}

func runSelfInstall(
	stdin *bufio.Reader,
	stdout, stderr io.Writer,
	interactive bool,
	pickFolder func(title string) (string, error),
) int {
	selfExe, err := os.Executable()
	if err != nil {
		fmt.Fprintf(stderr, "error: could not locate launcher executable: %v\n", err)
		return 1
	}

	targetExe, err := defaultSelfInstallPath(runtime.GOOS)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	installedExe := selfExe
	if err := installSelfBinary(selfExe, targetExe); err != nil {
		// Fall back to registering current executable in-place if copy fails
		fmt.Fprintf(stderr, "warning: could not copy to %s (%v); registering current location instead\n", targetExe, err)
	} else {
		installedExe = targetExe
	}

	res, err := uri.Register(installedExe)
	if err != nil {
		fmt.Fprintf(stderr, "============================================================\n")
		fmt.Fprintf(stderr, "  Within Reason Launcher — Setup Failed\n")
		fmt.Fprintf(stderr, "============================================================\n")
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	cfgPath := detect.DefaultConfigPath(runtime.GOOS)
	barDataDir, engines, configured := configureBarInstallOnSetup(
		runtime.GOOS,
		cfgPath,
		installedExe,
		nil,
		stdin,
		stdout,
		stderr,
		interactive,
		pickFolder,
	)

	fmt.Fprintf(stdout, "============================================================\n")
	fmt.Fprintf(stdout, "  Within Reason Launcher — Setup Complete!\n")
	fmt.Fprintf(stdout, "============================================================\n")
	fmt.Fprintf(stdout, "  Installed to: %s\n", installedExe)
	fmt.Fprintf(stdout, "  Registered:   %s (%s)\n", res.Detail, res.Location)
	if configured {
		engineSummary := "no engine versions found yet — open BAR once to update"
		if len(engines) > 0 {
			engineSummary = strings.Join(engines, ", ")
		}
		fmt.Fprintf(stdout, "  BAR Install:  %s\n", barDataDir)
		fmt.Fprintf(stdout, "  Engines:      %s\n", engineSummary)
	} else {
		fmt.Fprintf(stdout, "  BAR Install:  NOT CONFIGURED (set later with set-bar-dir)\n")
	}
	fmt.Fprintf(stdout, "\n")
	fmt.Fprintf(stdout, "  You can now close this window and click\n")
	fmt.Fprintf(stdout, "  \"Launch BAR & Join Match\" in your web browser.\n")
	fmt.Fprintf(stdout, "============================================================\n")
	return 0
}

func stripWrappingQuotes(s string) string {
	trimmed := strings.TrimSpace(s)
	if len(trimmed) >= 2 {
		if (trimmed[0] == '"' && trimmed[len(trimmed)-1] == '"') ||
			(trimmed[0] == '\'' && trimmed[len(trimmed)-1] == '\'') {
			return strings.TrimSpace(trimmed[1 : len(trimmed)-1])
		}
	}
	return trimmed
}

func configureBarInstallOnSetup(
	goos string,
	cfgPath string,
	installedExe string,
	candidates []string,
	stdin *bufio.Reader,
	stdout, stderr io.Writer,
	interactive bool,
	pickFolder func(title string) (string, error),
) (dataDir string, engines []string, ok bool) {
	override := strings.TrimSpace(envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"))
	if override == "" && strings.TrimSpace(cfgPath) != "" {
		if saved, err := detect.LoadConfigBarDir(cfgPath); err == nil {
			override = saved
		}
	}

	foundDir, foundEngines, checked, found := detect.FindAnyBarDataDir(goos, override, candidates)
	if found {
		return foundDir, foundEngines, true
	}

	fmt.Fprintf(stdout, "\n")
	fmt.Fprintf(stdout, "============================================================\n")
	fmt.Fprintf(stdout, "  WARNING: Beyond All Reason Installation Not Found\n")
	fmt.Fprintf(stdout, "============================================================\n")
	fmt.Fprintf(stdout, "Could not automatically locate your Beyond All Reason folder.\n")
	if len(checked) > 0 {
		fmt.Fprintf(stdout, "Checked:\n")
		for _, c := range checked {
			fmt.Fprintf(stdout, "  - %s\n", c)
		}
	}
	fmt.Fprintf(stdout, "\n")

	if !interactive || stdin == nil {
		fmt.Fprintf(stdout, "To point the launcher at your custom BAR install folder, run:\n")
		if goos == "windows" {
			fmt.Fprintf(stdout, "  & %q set-bar-dir \"D:\\Path\\To\\Beyond-All-Reason\"\n\n", installedExe)
		} else {
			fmt.Fprintf(stdout, "  %q set-bar-dir \"/path/to/Beyond-All-Reason\"\n\n", installedExe)
		}
		return "", nil, false
	}

	pickerAvailable := pickFolder != nil

	for {
		if pickerAvailable {
			fmt.Fprintf(stdout, "Press Enter to open a folder picker, paste your BAR folder path, or type 'skip': ")
		} else {
			fmt.Fprintf(stdout, "Paste your Beyond All Reason folder path (or type 'skip'): ")
		}

		line, readErr := stdin.ReadString('\n')
		if readErr != nil && len(strings.TrimSpace(line)) == 0 {
			return "", nil, false
		}

		input := stripWrappingQuotes(line)
		if strings.EqualFold(input, "skip") || strings.EqualFold(input, "s") || strings.EqualFold(input, "n") {
			fmt.Fprintf(stdout, "Skipped — you can re-run this installer anytime to select your BAR folder.\n\n")
			return "", nil, false
		}

		chosen := input
		if chosen == "" {
			if !pickerAvailable {
				continue
			}
			fmt.Fprintf(stdout, "Opening folder picker...\n")
			selected, pickErr := pickFolder("Select your Beyond All Reason installation folder")
			if pickErr != nil {
				if errors.Is(pickErr, picker.ErrUnavailable) {
					pickerAvailable = false
					fmt.Fprintf(stdout, "Folder picker unavailable — please paste your BAR folder path directly.\n")
				} else if errors.Is(pickErr, picker.ErrCancelled) {
					fmt.Fprintf(stdout, "Folder selection cancelled. Press Enter to try again, paste a path, or type 'skip'.\n")
				} else {
					fmt.Fprintf(stderr, "Folder picker error: %v\n", pickErr)
				}
				continue
			}
			chosen = stripWrappingQuotes(selected)
		}

		resolvedDir, resolvedEngines, valid := detect.ResolveBarDataDir(chosen, goos)
		if !valid {
			fmt.Fprintf(stdout, "Could not find an 'engine' folder inside %q (or its 'data' subfolder).\n", chosen)
			fmt.Fprintf(stdout, "Tip: Select your Beyond-All-Reason folder (or its 'data' subfolder) and try again.\n\n")
			continue
		}

		absDir, err := filepath.Abs(resolvedDir)
		if err == nil {
			resolvedDir = absDir
		}
		if err := detect.SaveConfigBarDir(cfgPath, resolvedDir); err != nil {
			fmt.Fprintf(stderr, "error: failed to save BAR directory to %s: %v\n", cfgPath, err)
			return "", nil, false
		}
		fmt.Fprintf(stdout, "Saved BAR directory: %s\n\n", resolvedDir)
		return resolvedDir, resolvedEngines, true
	}
}

func isInteractiveTerminal(f *os.File) bool {
	if f == nil {
		return false
	}
	info, err := f.Stat()
	if err != nil {
		return false
	}
	return (info.Mode() & os.ModeCharDevice) != 0
}

func runInstallURI(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("install-uri", flag.ContinueOnError)
	fs.SetOutput(stderr)

	exePath := fs.String("exe", "", "Override executable path recorded in the URI handler (defaults to current binary)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if fs.NArg() != 0 {
		fmt.Fprintln(stderr, "usage: within-reason-launcher install-uri [--exe <path>]")
		return 2
	}

	res, err := uri.Register(strings.TrimSpace(*exePath))
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	fmt.Fprintf(stdout, "%s\nLocation: %s\n", res.Detail, res.Location)
	return 0
}

func runSetBarDir(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("set-bar-dir", flag.ContinueOnError)
	fs.SetOutput(stderr)

	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to within-reason launcher config.json")
	normalized := reorderFlagsFirst(args, map[string]bool{
		"config": true,
	})
	if err := fs.Parse(normalized); err != nil {
		return 2
	}

	pos := fs.Args()
	if len(pos) != 1 || strings.TrimSpace(pos[0]) == "" {
		fmt.Fprintln(stderr, "usage: within-reason-launcher set-bar-dir <path> [--config <config.json>]")
		return 2
	}

	absDir, err := filepath.Abs(strings.TrimSpace(pos[0]))
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve path %q: %v\n", pos[0], err)
		return 1
	}

	info, err := os.Stat(absDir)
	if err != nil {
		fmt.Fprintf(stderr, "error: BAR directory %q does not exist: %v\n", absDir, err)
		return 1
	}
	if !info.IsDir() {
		fmt.Fprintf(stderr, "error: BAR path %q is not a directory\n", absDir)
		return 1
	}

	cfgPath := strings.TrimSpace(*configPath)
	if err := detect.SaveConfigBarDir(cfgPath, absDir); err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	fmt.Fprintf(stdout, "Saved BAR directory: %s\nConfig: %s\n", absDir, cfgPath)
	return 0
}

func runCheck(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("check", flag.ContinueOnError)
	fs.SetOutput(stderr)

	barDir := fs.String("bar-dir", envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"), "Override Beyond All Reason data directory")
	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to within-reason launcher config.json")
	normalized := reorderFlagsFirst(args, map[string]bool{
		"bar-dir": true,
		"config":  true,
	})
	if err := fs.Parse(normalized); err != nil {
		return 2
	}

	pos := fs.Args()
	if len(pos) != 1 || strings.TrimSpace(pos[0]) == "" {
		fmt.Fprintln(stderr, "usage: within-reason-launcher check <engineVersion> [--bar-dir <path>]")
		return 2
	}

	override := strings.TrimSpace(*barDir)
	if override == "" && strings.TrimSpace(*configPath) != "" {
		saved, err := detect.LoadConfigBarDir(strings.TrimSpace(*configPath))
		if err != nil {
			fmt.Fprintf(stderr, "error: %v\n", err)
			return 1
		}
		override = saved
	}

	install, err := detect.FindBarInstall(runtime.GOOS, pos[0], override, nil)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		var missing *detect.EngineVersionMissingError
		if errors.As(err, &missing) && len(missing.InstalledVersions) > 0 {
			fmt.Fprintf(stderr, "Installed Recoil engines in %s: %s\n", missing.DataDir, strings.Join(missing.InstalledVersions, ", "))
		}
		return 1
	}

	prBin := install.PrDownloaderBin
	if prBin == "" {
		prBin = "(not found)"
	}
	fmt.Fprintf(stdout, "BAR DataDir:    %s\n", install.DataDir)
	fmt.Fprintf(stdout, "Recoil Engine:  %s\n", install.EngineBin)
	fmt.Fprintf(stdout, "pr-downloader:  %s\n", prBin)
	return 0
}

func envWithFallback(primary, fallback string) string {
	if v, ok := os.LookupEnv(primary); ok {
		return v
	}
	return os.Getenv(fallback)
}

func hasWithinReasonScheme(arg string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(arg)), uri.Scheme+"://")
}

func resolveDefaultLogFile(goos string) string {
	for _, envKey := range []string{"WITHIN_REASON_LOG_FILE", "BAR_RESUME_LOG_FILE"} {
		if envVal, ok := os.LookupEnv(envKey); ok {
			trimmed := strings.TrimSpace(envVal)
			if trimmed == "" || strings.EqualFold(trimmed, "none") {
				return ""
			}
			return trimmed
		}
	}
	return launch.DefaultLogPath(goos)
}

// reorderFlagsFirst moves flags before positional arguments so callers can pass
// either `join [flags] <uri>` or `join <uri> [flags]` with Go's stdlib flag set.
func reorderFlagsFirst(args []string, valueFlags map[string]bool) []string {
	var flagsPart []string
	var posPart []string
	sawDoubleDash := false

	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			sawDoubleDash = true
			posPart = append(posPart, args[i+1:]...)
			break
		}
		if strings.HasPrefix(arg, "-") && arg != "-" {
			flagsPart = append(flagsPart, arg)
			trimmed := strings.TrimLeft(arg, "-")
			if !strings.Contains(trimmed, "=") && valueFlags[trimmed] && i+1 < len(args) {
				i++
				flagsPart = append(flagsPart, args[i])
			}
			continue
		}
		posPart = append(posPart, arg)
	}

	if sawDoubleDash {
		flagsPart = append(flagsPart, "--")
	}
	return append(flagsPart, posPart...)
}

func printUsage(w io.Writer) {
	fmt.Fprintln(w, "within-reason-launcher — launch stock Beyond All Reason into Within Reason lobbies")
	fmt.Fprintln(w, "")
	fmt.Fprintln(w, "Usage:")
	fmt.Fprintln(w, "  within-reason-launcher                      Self-install & register within-reason:// links")
	fmt.Fprintln(w, "  within-reason-launcher join <within-reason://join?...> [flags]")
	fmt.Fprintln(w, "  within-reason-launcher <within-reason://join?...> [flags]")
	fmt.Fprintln(w, "  within-reason-launcher install-uri [--exe <path>]")
	fmt.Fprintln(w, "  within-reason-launcher set-bar-dir <path>")
	fmt.Fprintln(w, "  within-reason-launcher settings [global|mode|off]")
	fmt.Fprintln(w, "  within-reason-launcher settings global|<mode> <BAR data folder>")
	fmt.Fprintln(w, "  within-reason-launcher local-list | local-play --map <name> --side Armada|Cortex [--mode standard|td] [--allies N --enemies N] | local-replay --id <id>")
	fmt.Fprintln(w, "  within-reason-launcher check <engineVersion> [--bar-dir <path>]")
	fmt.Fprintln(w, "  within-reason-launcher version | client-info")
	fmt.Fprintln(w, "")
	fmt.Fprintln(w, "Join flags:")
	fmt.Fprintln(w, "  --bar-dir <path>       Override read-only Beyond All Reason data directory")
	fmt.Fprintln(w, "  --isolated-dir <path>  Use this session directory and bypass profile saving")
	fmt.Fprintln(w, "  --engine-bin <path>    Override engine binary (env: WITHIN_REASON_ENGINE_BIN)")
	fmt.Fprintln(w, "  --log-file <path>      Override diagnostic log path (empty or 'none' to disable)")
	fmt.Fprintln(w, "  --skip-download        Skip automatic pr-downloader check")
	fmt.Fprintln(w, "  --wait                 Wait for Recoil even when profile saving is disabled")
}

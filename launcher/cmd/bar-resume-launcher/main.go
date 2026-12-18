package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"

	"bar-resume/launcher/internal/detect"
	"bar-resume/launcher/internal/launch"
	"bar-resume/launcher/internal/uri"
)

const version = "0.1.0"

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		printUsage(stderr)
		return 2
	}

	cmd := args[0]
	rest := args[1:]

	// Support direct OS protocol handler invocation: bar-resume-launcher "bar-resume://join?..."
	if hasBarResumeScheme(cmd) {
		return runJoin(args, stdout, stderr)
	}

	switch cmd {
	case "join":
		return runJoin(rest, stdout, stderr)
	case "install-uri":
		return runInstallURI(rest, stdout, stderr)
	case "set-bar-dir":
		return runSetBarDir(rest, stdout, stderr)
	case "check":
		return runCheck(rest, stdout, stderr)
	case "version", "--version", "-v":
		fmt.Fprintf(stdout, "bar-resume-launcher %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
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

func runJoin(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("join", flag.ContinueOnError)
	fs.SetOutput(stderr)

	barDir := fs.String("bar-dir", os.Getenv("BAR_RESUME_BAR_DIR"), "Override Beyond All Reason data directory (read-only)")
	isolatedDir := fs.String("isolated-dir", "", "Isolated writable directory for script.txt, logs, and downloaded assets")
	engineBin := fs.String("engine-bin", os.Getenv("BAR_RESUME_ENGINE_BIN"), "Override Recoil engine binary path (defaults to detected spring)")
	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to bar-resume launcher config.json")
	logFile := fs.String("log-file", resolveDefaultLogFile(runtime.GOOS), "Path to diagnostic log file (empty or 'none' to disable)")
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
	if len(pos) != 1 {
		fmt.Fprintln(stderr, "usage: bar-resume-launcher join <bar-resume://join?...> [flags]")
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

	if err := launch.RunJoin(ctx, opts); err != nil {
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

func runInstallURI(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("install-uri", flag.ContinueOnError)
	fs.SetOutput(stderr)

	exePath := fs.String("exe", "", "Override executable path recorded in the URI handler (defaults to current binary)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if fs.NArg() != 0 {
		fmt.Fprintln(stderr, "usage: bar-resume-launcher install-uri [--exe <path>]")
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

	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to bar-resume launcher config.json")
	normalized := reorderFlagsFirst(args, map[string]bool{
		"config": true,
	})
	if err := fs.Parse(normalized); err != nil {
		return 2
	}

	pos := fs.Args()
	if len(pos) != 1 || strings.TrimSpace(pos[0]) == "" {
		fmt.Fprintln(stderr, "usage: bar-resume-launcher set-bar-dir <path> [--config <config.json>]")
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

	barDir := fs.String("bar-dir", os.Getenv("BAR_RESUME_BAR_DIR"), "Override Beyond All Reason data directory")
	configPath := fs.String("config", detect.DefaultConfigPath(runtime.GOOS), "Path to bar-resume launcher config.json")
	normalized := reorderFlagsFirst(args, map[string]bool{
		"bar-dir": true,
		"config":  true,
	})
	if err := fs.Parse(normalized); err != nil {
		return 2
	}

	pos := fs.Args()
	if len(pos) != 1 || strings.TrimSpace(pos[0]) == "" {
		fmt.Fprintln(stderr, "usage: bar-resume-launcher check <engineVersion> [--bar-dir <path>]")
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

func hasBarResumeScheme(arg string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(arg)), uri.Scheme+"://")
}

func resolveDefaultLogFile(goos string) string {
	if envVal, ok := os.LookupEnv("BAR_RESUME_LOG_FILE"); ok {
		trimmed := strings.TrimSpace(envVal)
		if trimmed == "" || strings.EqualFold(trimmed, "none") {
			return ""
		}
		return trimmed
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
	fmt.Fprintln(w, "bar-resume-launcher — launch stock Beyond All Reason into a resumed match")
	fmt.Fprintln(w, "")
	fmt.Fprintln(w, "Usage:")
	fmt.Fprintln(w, "  bar-resume-launcher join <bar-resume://join?...> [flags]")
	fmt.Fprintln(w, "  bar-resume-launcher <bar-resume://join?...> [flags]")
	fmt.Fprintln(w, "  bar-resume-launcher install-uri [--exe <path>]")
	fmt.Fprintln(w, "  bar-resume-launcher set-bar-dir <path>")
	fmt.Fprintln(w, "  bar-resume-launcher check <engineVersion> [--bar-dir <path>]")
	fmt.Fprintln(w, "  bar-resume-launcher version")
	fmt.Fprintln(w, "")
	fmt.Fprintln(w, "Join flags:")
	fmt.Fprintln(w, "  --bar-dir <path>       Override read-only Beyond All Reason data directory")
	fmt.Fprintln(w, "  --isolated-dir <path>  Override isolated writable session directory")
	fmt.Fprintln(w, "  --engine-bin <path>    Override engine binary (env: BAR_RESUME_ENGINE_BIN)")
	fmt.Fprintln(w, "  --log-file <path>      Override diagnostic log path (empty or 'none' to disable)")
	fmt.Fprintln(w, "  --skip-download        Skip automatic pr-downloader check")
	fmt.Fprintln(w, "  --wait                 Wait until Recoil exits")
}

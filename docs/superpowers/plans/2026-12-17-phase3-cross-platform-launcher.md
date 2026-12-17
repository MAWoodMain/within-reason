# Phase 3: Cross-Platform Local Launcher Helper (Windows + Linux) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a tiny, zero-dependency cross-platform launcher (`bar-resume-launcher` for Linux and `bar-resume-launcher.exe` for Windows) invoked via `bar-resume://join?...` or CLI fallback that detects a player's existing BAR install read-only, verifies the exact Recoil engine version, fetches any missing map/game archive into an isolated cache via `pr-downloader`, writes a temporary `script.txt`, and launches stock `spring`.

**Architecture:** Single-binary Go CLI (`launcher/`, pure Go stdlib — zero runtime dependencies on friends' Windows PCs and effortless 1-second cross-compilation `GOOS=windows GOARCH=amd64 go build` from this Linux machine). Supports `install-uri` (registers `bar-resume://` in Windows Registry `HKCU\Software\Classes\bar-resume` or Linux XDG `.desktop` entry) and `join <uri>` (fetches `LaunchPayload` from the lobby server, prepares isolated `--write-dir`, runs `pr-downloader` if needed, spawns stock `spring`).

**Tech Stack:** Go 1.22+ (stdlib only: `net/http`, `net/url`, `os/exec`, `encoding/json`, `testing`; cross-compiled to `linux/amd64` and `windows/amd64`; note: Go is not yet installed on the host and should be installed cleanly when starting Phase 3).

**Spec:** `docs/superpowers/specs/2026-12-17-bar-resume-design.md`  
**Depends On:** Phase 2 (`GET /api/rooms/:id/launch?token=<joinToken>` returning `LaunchPayload`)

## Global Constraints
- Must support **both Windows (friends) and Linux (host)** from a single codebase.
- **Strictly read-only** against existing BAR installations (`%LOCALAPPDATA%\Programs\Beyond-All-Reason\data`, `~/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`, or user-configured `--bar-dir`). All writes (`script.txt`, `infolog.txt`, `pr-downloader` downloads) go strictly into `~/.bar-resume/` (Linux) or `%LOCALAPPDATA%\bar-resume\` (Windows).
- v1 Engine Check: fail fast with an actionable message ("Required Recoil engine `<ver>` not found in your BAR install — please open Beyond All Reason to update") if the exact engine binary is absent (historical engine auto-download is post-v1 roadmap).
- Supports both `bar-resume://join?...` one-click launch and copy-paste CLI fallback (`bar-resume-launcher join "<uri>"`).
- Update `docs/DEV_NOTEBOOK.md` (with UTC timestamps) and `HANDOFF.md` on completion.

## Review Focus
- **Non-default Windows BAR install path:** A friend who installed BAR on `D:\Games\Beyond-All-Reason` must be able to pass `--bar-dir` (saved once in `bar-resume` config) instead of failing permanently on `%LOCALAPPDATA%`. (Pinned in Task 1.)
- **Windows symlink privilege limitations:** On Windows without Developer Mode, `os.Symlink` can fail with `ERROR_PRIVILEGE_NOT_HELD`; instead of symlinking BAR data dirs on Windows, pass multiple read-only data directories via `SPRING_DATADIR` (colon-separated on Linux, semicolon-separated on Windows) + `--write-dir` so zero symlinks or admin privileges are required! (Pinned in Task 2.)
- **Command-injection / malformed `bar-resume://` URI:** A crafted URI or malicious `LaunchPayload` with newlines/semicolons in `myPlayerName`/`myPasswd`/`hostIp` or shell metacharacters in `mapName`/`gameType` must be validated/sanitized and passed via `exec.Command` argv (never a shell). (Pinned in Task 2 & Task 3.)
- **Missing map or BAR Rapid version:** If the player has the right engine (`2026.09.03`) but lacks the public replay's map or exact Rapid `gameType`, the launcher must invoke BAR's existing `pr-downloader` with `--filesystem-writepath <isolated_cache>` so the user's BAR dir stays untouched. (Pinned in Task 2.)
- **Windows vs. Linux URI registration:** `install-uri` must work without Administrator/root rights (`HKCU` on Windows, `~/.local/share/applications/` + `xdg-mime` on Linux). (Pinned in Task 3.)

---

## File Structure

- Create: `launcher/go.mod` — Go module (`bar-resume/launcher`, stdlib only)
- Create: `launcher/internal/detect/detect.go` — detects BAR data dir, Recoil engine binary (`spring` / `spring.exe`), and `pr-downloader` binary across Windows & Linux (plus saved custom `--bar-dir` config)
- Create: `launcher/internal/launch/launch.go` — parses `bar-resume://` URI, fetches & validates `LaunchPayload`, ensures assets via isolated `pr-downloader`, generates isolated client `script.txt`, sets `SPRING_DATADIR` + `--write-dir`, spawns stock `spring`
- Create: `launcher/internal/uri/register_linux.go`, `launcher/internal/uri/register_windows.go` — user-level `bar-resume://` URI handler registration
- Create: `launcher/cmd/bar-resume-launcher/main.go` — CLI entrypoint (`join`, `install-uri`, `set-bar-dir`, `check`)
- Create: `launcher/scripts/build-all.sh` — builds `dist/bar-resume-launcher-linux-amd64` and `dist/bar-resume-launcher-windows-amd64.exe`
- Test: `launcher/internal/detect/detect_test.go`, `launcher/internal/launch/launch_test.go`

---

### Task 1: BAR Install & Engine Auto-Detection (Windows + Linux)

**Files:**
- Create: `launcher/go.mod`
- Create: `launcher/internal/detect/detect.go`
- Test: `launcher/internal/detect/detect_test.go`

**Interfaces:**
- Produces:
  ```go
  type BarInstall struct { DataDir string; EngineBin string; PrDownloaderBin string }
  func FindBarInstall(goos string, engineVersion string, overrideDataDir string, candidates []string) (BarInstall, error)
  func SaveConfigBarDir(configPath string, barDir string) error
  func LoadConfigBarDir(configPath string) (string, error)
  ```

- [ ] **Step 1: Write failing tests in `launcher/internal/detect/detect_test.go`**
  - Finds `spring` in Linux Flatpak layout (`engine/recoil_2026.09.03/spring`) and `spring.exe` in Windows layout (`engine\recoil_2026.09.03\spring.exe`).
  - Respects `overrideDataDir` (for custom drives like `D:\Games\Beyond-All-Reason\data`).
  - Returns clear actionable `EngineVersionMissingError` when BAR is found but requested `engineVersion` is missing.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd launcher && go test ./internal/detect -v`  
Expected: FAIL

- [ ] **Step 3: Implement `launcher/internal/detect/detect.go`**

- [ ] **Step 4: Run tests to verify PASS**

Run: `cd launcher && go test ./internal/detect -v`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add launcher/go.mod launcher/internal/detect/
git commit -m "feat(phase3): add cross-platform BAR install and engine version detection"
```

---

### Task 2: URI Parsing, Payload Validation, Isolated Asset Fetch & Stock `spring` Launcher

**Files:**
- Create: `launcher/internal/launch/launch.go`
- Test: `launcher/internal/launch/launch_test.go`

**Interfaces:**
- Consumes: `FindBarInstall` (Task 1), `GET /api/rooms/:id/launch?token=<token>` (`LaunchPayload` from Phase 2)
- Produces:
  ```go
  type LaunchPayload struct { EngineVersion, GameType, MapName, HostIP, MyPlayerName, MyPasswd string; HostPort int }
  func ParseJoinURI(rawURI string) (serverBase, roomID, token string, err error)
  func ValidatePayload(p LaunchPayload) error
  func RenderClientScript(p LaunchPayload) string
  func BuildSpringEnvAndArgs(goos string, install BarInstall, isolatedDir string, scriptPath string) (env []string, args []string)
  ```

- [ ] **Step 1: Write failing tests in `launcher/internal/launch/launch_test.go`**
  - `ParseJoinURI`: parses valid `bar-resume://join?server=...&room=...&token=...`; rejects missing fields or non-`http(s)` server schemes.
  - `ValidatePayload`: rejects newlines, braces, or semicolons in `MyPlayerName`/`MyPasswd`/`HostIP` (preventing TDF `script.txt` injection) and invalid port ranges.
  - `RenderClientScript`: produces exact Recoil client `[GAME]` block (`IsHost=0; HostIP=...; HostPort=...; MyPlayerName=...; MyPasswd=...;`).
  - `BuildSpringEnvAndArgs`: uses `SPRING_DATADIR=<isolatedDir>:<barDataDir>` on Linux and `<isolatedDir>;<barDataDir>` on Windows (zero symlinks needed!), passes `--write-dir <isolatedDir>` and `<scriptPath>` directly via argv.
  - Runs `pr-downloader` invocation check (mocked executable) verifying `--filesystem-writepath <isolatedDir>` is always passed so `barDataDir` is never written.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd launcher && go test ./internal/launch -v`  
Expected: FAIL

- [ ] **Step 3: Implement `launcher/internal/launch/launch.go`**

- [ ] **Step 4: Run tests to verify PASS**

Run: `cd launcher && go test ./internal/launch -v`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add launcher/internal/launch/
git commit -m "feat(phase3): add URI parser, isolated SPRING_DATADIR launcher, and pr-downloader integration"
```

---

### Task 3: CLI Entrypoint, User-Level `bar-resume://` Registration & Cross-Compilation

**Files:**
- Create: `launcher/internal/uri/register_linux.go`, `launcher/internal/uri/register_windows.go`
- Create: `launcher/cmd/bar-resume-launcher/main.go`
- Create: `launcher/scripts/build-all.sh`
- Test: `tests/phase3/test_launcher_e2e.py` (launches `bar-resume-launcher join` against a live Phase 2 lobby server + Phase 1 `spring-dedicated` using `spring-headless` as the engine override to verify the entire Phase 1 + 2 + 3 pipeline end-to-end!)

**Interfaces:**
- Produces:
  - `launcher/dist/bar-resume-launcher-linux-amd64`
  - `launcher/dist/bar-resume-launcher-windows-amd64.exe`

- [ ] **Step 1: Write `launcher/internal/uri/register_{linux,windows}.go` and `main.go`**
  - Linux: writes `~/.local/share/applications/bar-resume-launcher.desktop` and runs `xdg-mime default bar-resume-launcher.desktop x-scheme-handler/bar-resume`.
  - Windows: writes `HKCU\Software\Classes\bar-resume` (via `reg.exe` or `golang.org/x/sys/windows/registry` — using `reg.exe` keeps zero external deps!) pointing `shell\open\command` to `"<exe>" join "%1"`.
  - Subcommands: `join <uri>`, `install-uri`, `set-bar-dir <path>`, `check <engineVersion>`.

- [ ] **Step 2: Implement `launcher/scripts/build-all.sh` and cross-compile both binaries**

Run: `bash launcher/scripts/build-all.sh`  
Expected: Both `bar-resume-launcher-linux-amd64` and `bar-resume-launcher-windows-amd64.exe` compile cleanly with zero warnings; `file` confirms ELF64 Linux and PE32+ Windows executables.

- [ ] **Step 3: Write and run full-stack E2E test `tests/phase3/test_launcher_e2e.py`**
  - Starts Phase 2 lobby server, uploads copied `.sdfz` fixture, creates room, joins 2 players, starts match, invokes built Linux `bar-resume-launcher` binary (pointed at `spring-headless` via test override) with the lobby's `bar-resume://join?...` URI, and verifies the match reaches `STATE=LIVE` with zero desyncs and zero modifications to the user's BAR directory.

Run: `pytest tests/phase3/test_launcher_e2e.py -v`  
Expected: PASS

- [ ] **Step 4: Update `docs/DEV_NOTEBOOK.md` (timestamped) and `HANDOFF.md`, then commit**

```bash
git add launcher/ tests/phase3/ docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "feat(phase3): add cross-platform Windows/Linux bar-resume-launcher and full-stack E2E test"
```

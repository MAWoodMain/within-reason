# BAR Resume — Development Notebook

A concise, high-level blow-by-blow log of how `bar-resume` was designed and built: major milestones, surprises, problems hit, and why key decisions were made. Every entry includes a UTC timestamp (`YYYY-MM-DD HH:MM UTC`) for context. Keep entries short and educational.

---

## Entry 1 — 2026-12-17 23:04 UTC: Feasibility, Recon & Design Alignment

**Goal:** Determine whether a Beyond All Reason custom client could resume a `.sdfz` replay at an arbitrary timestamp `T` with swapped players (and AI fill-ins), then lock down a clean design and implementation plan.

### Key Findings & Surprises
- **No client engine patch needed:** Recoil Engine's `spring-dedicated` (`CGameServer`) does not run the simulation—it only sequences and relays UDP packets, caching them in `packetCache` so reconnecting players can fast-forward from frame `0`. Resuming a replay at `T` maps almost 1:1 onto Recoil's existing reconnect/catch-up flow if `CGameServer` seeds `packetCache` from a filtered `.sdfz` stream and pauses at `T` until all live clients sync up.
- **Official BAR Teiserver is off-limits for custom autohosts:** So this must run standalone (host's PC + port-forwarding) launching stock Recoil in direct-connect mode (`IsHost=0`).
- **Pre-game wall-clock pitfall caught early:** Inspecting a real local `recoil_2026.09.03` `.sdfz` replay (`Kings Assault v1.3`) showed `modGameTime = 297.333s` on `NETMSG_STARTPLAYING` because players sat in the pre-game lobby for ~5 minutes. Target timestamp `T` must be counted strictly in **simulation frames** (`30 fps` via `NETMSG_KEYFRAME`/`NETMSG_NEWFRAME`), never raw packet `modGameTime`.
- **Scaling `BARb` AIs for 8v8 "what-if" games:** `spring-dedicated` can't run Skirmish AIs (`BARb`/CircuitAI) because it doesn't simulate, and cramming 12–15 `BARb` AIs into a *single* `spring-headless` process can peg one core and slow the lockstep game. Solution: shard AIs across a pool of `spring-headless` workers (~4 AIs/worker) on the host's 16-core Ryzen 9 9950X3D.
- **Zero-human-intervention testing is possible:** The host's Flatpak BAR install already includes `spring-headless` (`recoil_2026.09.03`) alongside fresh `.sdfz` replays. We can copy fixtures into an isolated `.test-sandbox/` and run full multi-client headless sync tests without ever touching the host's BAR installation.

### Design Decisions Locked In
- **Approach A chosen:** Patched `spring-dedicated` (C++ on Linux host) + Node/TS Web Lobby + tiny cross-platform local launcher (Windows `.exe` + Linux binary) invoked via `bar-resume://` URI.
- **Builder Review caught 5 real gaps before coding:** clarified port-forwarded single-match hosting + SSRF/passcode guardrails, fast packet-only replay status analysis (<100ms + `lastCommandTime` hint instead of slow headless sim), sharded `spring-headless` AI pool, reconnect-ready `packetCache` pipeline, and v1 current-engine fail-fast (with historical engine auto-download placed on the roadmap).

### Next Step
- Review and approve the three-phase implementation plans (`phase1-engine-resume-poc`, `phase2-lobby-and-analyzer`, `phase3-cross-platform-launcher`), then start Phase 1.

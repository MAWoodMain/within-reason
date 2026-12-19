# Within Reason — Coding Agent Guide

Welcome to `within-reason`, a self-hosted Beyond All Reason (BAR) multiplayer hub for custom lobbies, 5v5 Summoner's Rift MOBA mode, and `.sdfz` replay resume.

---

## Adding Custom Units or Buildings?

> **Read [`docs/CUSTOM_UNIT_AGENT_GUIDE.md`](docs/CUSTOM_UNIT_AGENT_GUIDE.md) first.**

Contributing a new custom unit or building is designed to be **zero-conflict**:
- Add **one self-contained folder** under `mutators/units/<unit_id>/` (with `unit.json` and standard BAR VFS subfolders).
- **Modify zero existing files** — `MutatorService`, the Custom Units Manager UI, tests, Docker builds, and CI auto-discover everything under `mutators/units/`.
- Validate before opening a merge request:
  ```bash
  npm run validate:units -- <unit_id>
  npm run build && npm test
  # Optional (if BAR is installed locally — isolated inside .test-sandbox/):
  npm run verify:unit -- <unit_id> [<unit_id_2> ...]
  ```
- **Visual checkpoints & playtesting:** Share concept art / multi-angle 3D renders early so the user can steer aesthetics, and run automated headless Recoil balance/progression playtests inside `.test-sandbox/` before hand-off (see [`docs/CUSTOM_UNIT_AGENT_GUIDE.md`](docs/CUSTOM_UNIT_AGENT_GUIDE.md) §8 & §10).

---

## Extending Tier Start (Skip-Start Mode)?

> **Read [`docs/TIER_START_GUIDE.md`](docs/TIER_START_GUIDE.md) before modifying Tier Start.**

- All starting factories, constructors, economy blueprints, and placement constants live declaratively in [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua) (consumed by `zzz_tier_start.lua`).
- Validate any Tier Start changes with `npm run build && npm test` and, when BAR is installed locally, the isolated headless Recoil + `BARb` harness:
  ```bash
  npm run verify:tier-start
  ```

---

## Standing Safety Rules

1. **NEVER modify any local BAR installation** (e.g., `~/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`, or Windows `Beyond-All-Reason/data`). Always run Recoil/Spring binaries with `--isolation-dir` / `--write-dir` pointing inside `.test-sandbox/`.
2. **Always prefix custom unit IDs and custom LuaRules gadgets with `zzz_`** (e.g., `zzz_alice_siege_walker`) so stock BAR `UnitDefID`s never shift during `0..T` replay catch-up.
3. **Never ship `modinfo.lua` inside a unit folder** — `MutatorService` generates `modinfo.lua` and `luarules/gadgets/zzz_mutator_buildoptions.lua` dynamically per match.

---

## Quick Repo Map & Commands

| Path | Responsibility |
| :--- | :--- |
| `mutators/units/<unit_id>/` | Drop-in standalone custom units & buildings (auto-discovered via `unit.json`) |
| `mutators/features/tier-start/` | Tier Start (T2/T3/T4 skip-start) feature pack (`zzz_tier_start_config.lua` + `zzz_tier_start.lua`) |
| `mutators/moba-rift/` | Full 5v5 MOBA game mode (`pack.json` with `kind: "mode"`) |
| `shared/src/types.ts` | Shared REST, WebSocket, room state, Tier Start, and custom unit manifest contracts |
| `server/src/mutators/` | `MutatorService`, unit validator (`unitValidator.ts`), CLI validators, deterministic `.sdz` builder |
| `web/src/components/ModOptionsPanel.ts` | Custom Units Manager modal, Tier Start controls, mode filtering, per-unit options drawer |
| `scripts/validate-custom-units.mjs` | Zero-BAR-required static + `.sdz` validator (`npm run validate:units`) |
| `scripts/verify-unit-engine.mjs` | Isolated headless Recoil smoke verifier (`npm run verify:unit -- <id>`) |
| `scripts/verify-tier-start.mjs` | Isolated headless Recoil + `BARb` Tier Start verifier (`npm run verify:tier-start`) |
| `docs/TIER_START_GUIDE.md` | Agent maintenance & extension guide for Tier Start (T3 cons, T4 factories, Sea starts) |
| `HANDOFF.md` | Current project status and development conventions |

### Common Commands

```bash
npm install                              # Install workspace dependencies
npm run build                            # Build shared, server, and web UI
npm run typecheck                        # Full TypeScript typecheck
npm run validate:units                   # Validate all custom units & buildings
npm run validate:units -- <unit_id>      # Validate a single custom unit/building
npm run verify:unit -- <unit_id>         # Optional local headless Recoil engine smoke test
npm run verify:tier-start                # Optional local headless Recoil + BARb Tier Start verifier
npm test                                 # Run full Vitest suite (shared, server, web)
```

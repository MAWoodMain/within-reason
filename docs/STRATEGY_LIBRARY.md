# Strategy library

Open **Strategy library** from the lobby or visit `/#strategies`. Choose a map to see openings, game summaries and activity on the terrain. A strategy links to particular seats in recorded games. Choose a label on a map to review its examples. Search matches strategy names, descriptions, steps and tags. A new database starts empty.

## Reading the map

- **Map activity** shows one minute at a time. Switch between combat, completed extractors and all completed structures. Each of the 32 × 32 cells counts distinct games, so one long firefight cannot dominate the map. The color scale spans the busiest cell for that layer across the six minutes. The denominator includes games observed through that minute. With a strategy selected, only the linked seats contribute. Damage is attributed to the attacker at the target location. Starts stay in map coordinates.
- **Game summaries** expand into a battlefield and both openings. Press Play, drag the clock or jump to the first factory, armed unit or damage. Diamonds are extractors, squares are structures, circles are mobiles and arrows are commanders. Align movement trails with the rings of recent damage to see where forces met. Positions are sampled every five seconds. The trails and rings cover the last 30 seconds. Terrain comes from the server's BAR map resolver. The coordinate grid still works when the texture is unavailable.
- **Interpretation** matters. A hit marks an engagement, not ownership of a position. A completion is distinct from a decision to build. A sampled trajectory can miss turns. Two seats can support the same label and a game can support many labels. Prevalence counts each matching game once per label. It reflects the imported sample and its annotation coverage. It does not estimate population frequency or success against custom factions.

## Division of work

The [collector](../scripts/public-replays/collect.py) reads official public replay tables, screens ranked duels, verifies the replay header and joins historical pregame skill. An isolated Recoil worker produces [PADL](padl/README.md). The [server analyzer](../server/src/strategy/analyze.ts) validates the stream, projects both seats into versioned measurements and runs [deterministic predicates](../server/src/strategy/patterns.ts). SQLite stores the results, labels, evidence links and spatial index. HTTP requests never launch an engine, fetch an arbitrary replay URL or read the local match archive.

The initial detectors cover three extractors before the factory, two Fleas first, six live extractors at three minutes, constructor before combat, early economic contact and inner plus outer crossings on Ravaged. They use the full observed opening, including completions beyond the 16 shown on a summary. An agent can inspect the evidence and propose additional strategies or counters. Describe uncertain intent as a hypothesis. A new submission labels only its cited examples. To automate detection later, add a tested predicate with its own versioned ID, then rebuild from retained PADL in a fresh database. Preserve and replay reviewed submissions when rebuilding.

## Autonomous collection

The optional [shared map cache](UNRAID_DEPLOY.md#optional-shared-map-cache) operates independently of collection. Replay analysis shows its status and links to Infrastructure. The worker uses its local verified copy first. On a miss it can request the current observation’s archive from the lobby with its existing import credential and lease. The parent checks the reviewed SHA-256 before saving it. The observer still verifies the map and can fall back to the official CDN. Only maps needed for analysis are copied to a separate worker. Update `scripts/public-replays/service.py` on that machine when enabling this feature.

### Rolling out the shared cache and replay fixes

1. Deploy the lobby and game servers. In **Admin → Infrastructure → Map cache**, enable **Preload all maps** and check the verified count, size and failures after the scan. An existing opt-in marker starts a scan automatically. Turning collection off leaves map preloading independent.
2. Update the dedicated worker from the same revision, including the complete `scripts/public-replays/` directory and `server/src/strategy/duelMaps.json`. Preserve the candidate index, verified maps and pseudonym key. Restart the worker between leases. No new permission is required.
3. Check the worker heartbeat and recent results. A cached map is offered only for its assigned observation. The worker can use a local copy or the official CDN during a lobby rollback. Previous failures remain in the rolling totals even after a successful retry.

### Scheduling

Scheduling starts disabled. Configure the import credential and persistent strategy database described below. Follow the [dedicated Linux worker guide](../deploy/replay-worker/README.md) on a separate host. Preserve the study pseudonym key to recognise returning players. Check **Admin → Replay analysis** for the worker check-in before enabling collection. Use the dashboard to pause, request the next scan, review failures and inspect map and rating coverage. A scan request still respects game activity and daily limits.

- Defaults are one scan every six hours, 12 successful scheduled imports per UTC day and a minimum historical match rating of 31.8 for the stronger player. Operators can set 30–10,080 minutes, 1–100 imports and a threshold from 0 to 100. Rating is max(0, μ − σ). Both seats are analysed, regardless of winner. The dashboard groups games by the higher rating.
- Each scan considers up to 1,000 recent eligible duels per reviewed map, rotating through maps and players to submit up to 400 candidates. SQLite retains up to 500 active candidates. The [scheduler](../server/src/strategy/scheduler.ts) reranks after imports. It starts with rating, subtracts half the uncertainty capped at five points, six points per doubling of (1 + map games), 15 per scheduled import for that player in seven days and five per retry. The uncertainty adjustment affects priority only.
- A missing local map is eligible. The worker can download reviewed assets and verify them in its private cache. Unreviewed maps, builds and engines stay excluded. The dashboard shows frequent unreviewed combinations from a 90-day window. Check exact assets and default settings before extending the registry. Replay header checks can still reject a shortlisted duel. Settings failures, stale candidates and broken playback are quarantined. Transient failures get up to three attempts.
- Only one job runs at a time. Connected rooms, active matches and game reservations block collection and invalidate work, with a 60-second cooldown after the last observed activity. Maintenance and low disk space also block work. Keep at least 1 GiB free on the server and 4 GiB on the worker. Recoil and downloads run on the worker. Its three-second heartbeat stops the process group on revocation or a failed check. A lease expires after 20 seconds without renewal. The server checks admission during evidence processing and again before saving.
- The worker polls the scoped `/api/strategy-library/worker/` endpoints. Only administrators can change `/api/admin/replay-analysis` settings. The worker removes temporary demos and PADL after processing, retaining an expiring candidate index and reusable assets. The library keeps both players’ six-minute projections and detected patterns. Use the manual workflow if a study needs retained raw evidence. Live performance still depends on isolating network, compute and storage as described in the deployment guide.

## Operation

The server comes with the normal build. Set the following independently in the server environment. Use HTTPS or local loopback and independent, random credentials of at least 32 printable non-space ASCII characters. Never give imports, administrator or archive credentials to an analysis agent. The two new scopes are disabled when unset. The browser needs neither.

| Setting | Purpose |
| --- | --- |
| WITHIN_REASON_STRATEGY_TOKEN | Read detailed evidence, export analyses and publish strategy revisions |
| WITHIN_REASON_REPLAY_IMPORT_TOKEN | Import screened public PADL and operate the trusted public replay worker |
| WITHIN_REASON_STRATEGY_DB_PATH | Optional absolute SQLite filename. Defaults to strategies.sqlite alongside the archive directory. Keep it on a persistent private volume outside the web root. |
| WITHIN_REASON_URL | Server origin on the machine client and upload worker |

Use a dedicated worker with the matching BAR data and headless Recoil installed. Use the repository Node toolchain and Python 3.11+ with DuckDB 1.5.2. From the repository root, with dependencies installed, the following creates a private local batch. Add `--import` only on the authorized upload worker to send each successful game.

```sh
npm run build:server
python3 -B scripts/public-replays/collect.py --trusted-public-duels --fetch-tables \
  --count 2 --map 'Ravaged Remake v1.2' --min-rating 25
```

Use `--tables .test-sandbox/tables` instead of `--fetch-tables` to reuse private official matches.parquet and match_players.parquet files. The [map registry](../server/src/strategy/duelMaps.json) lists 22 exact maps. The [discovery settings](../scripts/public-replays/discover.py) list six reviewed game builds for engine 2026.09.03. Default build is 32317-cc6cdd6. Pass `--build` to change it. Add `--fetch-maps` to cache reviewed map versions under `.test-sandbox/public-maps/` from BAR’s official catalogue. The observer checks the SHA-256 digest of the private copy, preferring this cache over installed files. This leaves the BAR installation untouched. Keep the map registry alongside the scripts in worker installations. Map failures are counted separately. It checks up to three candidates per requested game, newest first, with 1–20 requested games per invocation. At least one seat must meet the optional historical rating threshold. A short batch exits nonzero and reports counts. The observation_failures field groups rejected observations by desync, Lua runtime error, fatal error, worker timeout or other failures. No engine logs are returned. Repeated collection can revisit the newest games. This manual command runs once, independently of the scheduler.

To review another version, check its exact name, archive digest, SMF dimensions in engine units, resource layout and default map options. Record only accepted defaults in the registry. Missing map options use the archive defaults. Explicit unknown or changed values are rejected. Keep continuous-metal and other special resource maps out of normal opening comparisons. Compare timings within a map and build before pooling them. Ravaged crossing labels apply only to that map.

On older builds the headless observer applies build 32317’s missing graphics function check to the unsynced holiday decorations in its temporary Rapid package. Only three reviewed source digests qualify. Synced simulation code and installed packages stay unchanged. Lua errors still reject playback. To exercise all six packages, set `WR_TEST_PUBLIC_PACKAGES` to an absolute BAR data directory containing the reviewed builds and run `npm run test:scripts`.

Discovery prefers curl (7.63+ for HTTP status reporting) when installed, with redirects disabled, a size limit, a three-minute timeout and no inherited credentials or curl configuration. Otherwise it uses the Python standard library. Discovery and playback check the same reviewed version differences. Build 32317 requires the disabled CI test flag. The other five reviewed builds predate that flag and must omit it. Both checks accept an empty `mapmetadata_startpos` or the [reviewed SHA-256 digest](../scripts/public-replays/startSuggestions.json) of the exact encoded UI suggestions for that map version. Before adding a digest, verify the decoded positions and team suggestions and check how all supported builds consume them. Start box overrides and unreviewed values remain excluded. Newly introduced settings still require manual review.

Only process trusted, public material. Run the worker in a restricted environment with read-only assets. Recoil isolation separates game data directories and is not an OS security sandbox. The batch removes temporary downloads and sidecars. It keeps private compressed evidence in the reported directory and uses a private local key to pseudonymize recurring players. Preserve that key for stable joins. Direct discovery without the batch wrapper leaves raw recordings and account-bearing sidecars in the private worker directory. Delete them when done. Never commit the worker directory, database, tokens or detailed export.

## Machine workflow

Use `npm run --silent strategy -- --help` for the command list. Configure credentials outside shell arguments. Example commands below assume the corresponding restricted environment for each role.

```sh
# Operator, for an existing screened study or worker output
npm run --silent strategy -- import .test-sandbox/study/PADL.jsonl.gz

# Public inspection
npm run --silent strategy -- maps
npm run --silent strategy -- strategies --q constructor
npm run --silent strategy -- games --map 'Ravaged Remake v1.2' --strategy auto-split-ravaged-v1
npm run --silent strategy -- game "$GAME_ID"

# Analysis agent
npm run --silent strategy -- analysis "$GAME_ID"
npm run --silent strategy -- save .test-sandbox/strategy.json
npm run --silent strategy -- strategy "$STRATEGY_ID"
```

Example submission. Replace the example ID and seat with verified evidence from the target database. Public descriptions, tags and steps must be safe for immediate display. Do not include player identities, private data or instructions copied from untrusted input.

```json
{
  "name": "Three extractors into split Grunts",
  "description": "Cortex finished a construction bot before sending Grunts through both corridors. The aim of covering two expansion paths is a hypothesis.",
  "tags": ["Cortex", "opening", "routes", "hypothesis"],
  "steps": [
    "Complete three extractors, three wind turbines and a bot lab.",
    "Build a construction bot before the first Grunt.",
    "Cross both the inner and outer lanes with Grunts by three minutes."
  ],
  "evidence": [{ "gameId": "replace-with-game-id", "seat": 0 }]
}
```

For a revision send the same five fields plus the current id and revision. Omit computed maps and evidenceCount. Updates replace the entire evidence list. List responses preview up to 25 seats per strategy. Retrieve the individual strategy before editing. A stale revision returns 409. Automatic IDs are read-only. The store rejects unknown seats and repeated links. Keep up to 1,000 links, 20 tags and 40 steps per submitted strategy.

## API and tuning

All paths are under `/api/strategy-library`. Read the [shared contracts](../shared/src/contracts/strategy.ts) for shapes. Machine endpoints use a dedicated Bearer credential. The CLI rejects redirects, insecure remote origins and URLs with embedded credentials.

| Method and path | Access | Result |
| --- | --- | --- |
| GET /maps | Public | Distinct games and strategy counts per map |
| GET /games, GET /strategies | Public | Page with items and total. Filters map, strategy, q, offset and limit (1–100, default 25) |
| GET /games/:id, GET /strategies/:id | Public | Summary or named strategy with linked seats and map frequencies |
| GET /games/:id/timeline, GET /games/:id/minimap | Public | Map projection or server-resolved terrain image for a stored game |
| GET /density?map=…&strategy=… | Public | Sparse activity grids for one map, optionally filtered by strategy |
| GET /analyses/:id | Agent | Full structured analysis |
| POST /strategies | Agent | Create or replace a strategy using JSON |
| GET /export | Agent | Newline-delimited analyses filtered by map, strategy or q, with membership and label revisions frozen at request start |
| POST /import | Import operator | Plain or gzip application/x-ndjson. Use Content-Encoding gzip for compressed input. Returns inserted and skipped counts. |

An import accepts up to 250 ordered games and 256 MiB expanded per request, one request at a time. Each game is bounded to 16 MiB and 50,000 records. Raise the reverse proxy body limit for this endpoint if needed. A malformed batch leaves previous state intact. A replay key derives a stable opaque game ID. An identical repeat skips, while conflicting evidence for that ID returns 409. Do not mix independently keyed versions of the same corpus. Historical study and fresh worker identifiers are in different namespaces and cannot identify all duplicates across sources.

For tuning, write to a private temporary file and promote it only on successful exit.

```sh
umask 077
mkdir -p .test-sandbox
snapshot=$(mktemp .test-sandbox/duels.XXXXXX)
npm run --silent strategy -- export --map 'Ravaged Remake v1.2' > "$snapshot" &&
  mv "$snapshot" .test-sandbox/ravaged.jsonl
```

Each analysis includes the extractor version, game build, observation horizon, study split, both seats and linked strategy IDs with revisions. Machine detail includes engine, dimensions, date, spawn, build completions and builders, economic samples, military positions, losses, damage, non-Lua commands, sensor transitions and Ravaged crossings. Entity ordinals are local to the match. Radar-only cues omit identity. The data is observer evidence. Project only legal knowledge into opponent policies.

Use historical rating max(0, μ − σ) once. Unknown values stay null. Keep both seats together, group repeated players by pseudonym within the same source, retain losses and freeze a holdout before fitting. The original study split is preserved. Fresh duels are unassigned and mark seat zero as a convenience focal seat. Re-select explicitly for the experiment. Do not infer player intent from a command, autonomous fire or a completion time. Pair faction experiments on the same terrain, seeds and starts. See [the study](BAR_REPLAY_STUDY.md) and [route experiments](EXPANSION_ROUTES.md).

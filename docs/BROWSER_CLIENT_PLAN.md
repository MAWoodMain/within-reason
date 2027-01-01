# A browser client for Within Reason

Feasibility proposal · No browser engine has been built or benchmarked here.

**Fund a compatibility experiment first.** A free-camera GPU replay viewer is plausible. The deciding test for a local client is whether browser Recoil can reproduce a native match exactly and fast enough. Run that test before building a complete renderer.

The target is a desktop browser with hardware acceleration. A player opens a local compatible .sdfz, downloads the required content once, disconnects and watches the whole match with free camera, inspection, pause, speed and seek. No launcher, replay upload, remote simulation or video stream is required. Later the same build can accept orders offline and join a Within Reason match alongside desktop players. Mobile and arbitrary historical engine builds can wait.

## Why this is an engine project

A replay records inputs. It doesn't tell the renderer where every shell landed. The [tactical preview](../server/src/archive/tacticalReplay.ts) deliberately reduces orders to sampled locations. Drawing paths between them would miss collisions, economy, combat and Lua behaviour. [Recoil's discussion of this exact proposal](https://github.com/beyond-all-reason/RecoilEngine/issues/2977) identifies bit-level simulation agreement and content loading as prerequisites.

| Approach | What it delivers | Critical limitation |
| --- | --- | --- |
| Headless Recoil compiled to WebAssembly with a browser renderer | Local replay, offline play and a candidate for native multiplayer | Porting, deterministic maths, memory and tick throughput are unproven |
| Native Recoil exports indexed scene files once | Local playback after conversion, easy reverse seeks, useful renderer fixtures | Can't open an arbitrary raw replay offline or take command from scene data |
| Native Recoil streams state and receives orders | Lightweight browser play with a different server model, as illustrated by [Metalstorm](https://github.com/SpliFF/metalstorm) | Requires ongoing server simulation, visibility filtering and protocol work. Doesn't meet the local requirement |

Use the first approach. Use short scene files as test fixtures from day one. If local simulation fails, make a separate product decision about converted replays. Don't quietly introduce a server requirement.

## First experiment

Timebox the investigation to two engineer-weeks for someone familiar with C++ build systems and browser graphics. This buys evidence and a blocker list. A working engine port may take much longer.

1. **Establish the reference.** Generate a short synthetic Standard duel with one pinned engine, game package and map. Include construction, pathfinding around terrain, fire, death and reclaim. Follow the isolated execution pattern in [the duel observer](../scripts/public-replays/observe.mjs) under .test-sandbox/. Keep its trusted-input restrictions and research output unchanged. Run twice with identical instrumentation. Save frame-indexed engine sync checks plus per-subsystem diagnostics for units, projectiles, RNG, terrain, economy and synced Lua. Validate that a deliberately changed order is detected. Record a short scene trace and fixed-camera native reference shots separately.
2. **Attempt the smallest real port.** Pin the same upstream Recoil revision in a separate experimental build. Target Emscripten in a worker. Start single-threaded, remove desktop display, audio, sockets and external AI loading from the replay path. Inventory native dependencies and CPU-specific floating-point code. Bring up archive access, map, models, synced Lua and demo packet delivery, then step a frame and attempt 1,800 frames. Keep sync checks enabled. Compare at every available check, narrow the first mismatch with extra instrumentation and repeat across browsers. A matching final score is insufficient.
3. **Prove the picture independently.** Feed the native trace through the proposed scene interface. Reuse [Field guide](FIELD_GUIDE.md) model and texture handling from [the Three.js viewer](../web/src/atlas/viewer.ts) where compatible. Render real terrain, moving units, a turning turret, projectile and impact. Test picking, zoom and pause while moving the camera. Measure draw calls, GPU time, asset bytes and frame pacing with repeated units. Repetition tests rendering load only.
4. **Return a decision.** Deliver build recipe, dependency gaps, first divergent frame or last verified frame, side-by-side views, transfer size, peak memory, ticks per second and browser/hardware matrix. If blocked before frame one, estimate the remaining port from concrete blockers before funding further UI work. If parity fails, address simulation first. If only throughput fails, profile Lua, pathfinding, memory copies and threading separately.

## Keep the viewer usable for play

- **Simulation worker** owns the virtual filesystem, replay reader, fixed 30 Hz game clock and synced state. Let replay packets, local orders and later network packets enter the same engine command path. Only the source of commands and permission to advance time change. Keep GPU calculations outside authoritative simulation.
- **Presentation** consumes versioned typed buffers keyed by frame and stable entity identity with generation counters. Publish transforms, piece poses, build progress, visibility, terrain changes and timed effects. Transfer pooled buffers first. Interpolate between states and discard stale frames after seeks. Keep the final view responsive while the worker catches up. Test the cost of extracting poses from headless Recoil early.
- **GPU and audio** start with the existing WebGL 2 stack, instancing, culling, texture compression and strategic icons. Benchmark [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) on the same scene before committing to a second backend. Rebuild desktop shader effects and Lua drawing features selectively. Use simulation timestamps for positional audio and particles. Avoid replaying every skipped sound on seek.
- **Controls** share camera, minimap, selection, hit tests, command descriptions and hotkeys. Replay mode has no order sender. Offline play adds a local sender. Multiplayer uses the assigned seat and engine permissions. Treat mode-specific Lua UI and custom commands as explicit compatibility work.
- **Content** keys manifests by engine build, game, map and mutator hashes. Cache verified packages locally with size estimates and eviction controls. Load cosmetic detail on demand, retaining all simulation-critical geometry and definitions before frame zero. Check redistribution rights and source obligations before publishing builds or asset packs. Reject missing versions with an actionable message. Never silently substitute current content.
- **Isolation** keeps replay parsing and approved game scripts away from lobby credentials. Bound decompression, memory and worker time. Accept only reviewed content builds. Keep local recordings local. Any archive integration must respect [masking and deletion](REPLAY_ACCOUNT_DELETION.md), including derived caches. If threading is necessary, test [Emscripten's isolation requirements](https://emscripten.org/docs/porting/pthreads.html) on a dedicated client origin before affecting lobby windows or sign-in.

## Playback and fidelity tests

Use elapsed simulation frames for the timeline. Offer pause, single-frame advance and 0.25×, 0.5×, 1×, 2× and 4×. At 4× the worker must sustain 120 ticks per second. Skip rendering work first, never simulation ticks. Display achieved speed when CPU limited. Start with restart and fast-forward for rewind. Then test bounded checkpoints including Lua state, pending commands, RNG and demo cursor. Require restored and uninterrupted runs to agree through match end. A render snapshot alone cannot resume play.

Proposed acceptance targets, to calibrate on named integrated and discrete GPU machines in Chromium and Firefox with hardware acceleration verified.

| Gate | Evidence required |
| --- | --- |
| Correctness | Zero observed sync mismatches over complete native reference matches, repeated runs, all playback speeds and seeks. Expand from a duel to a dense team fight and a scripted Within Reason mode. |
| Responsiveness | At 1080p, target 60 fps for the duel and 30 fps in the dense fight at 1×. Report 95th percentile frame times, sustained tick rate with rendering on, and actual 2× and 4× results. |
| Near-full fidelity | Compare matched cameras at tactical and close zoom. Check slopes, water, wrecks, team colours, turret aim, projectiles, explosions, construction, fog, icons, sounds and HUD values. Require correct event timing and visibility. Track visual differences such as shadows and particles separately. |
| Lightweight operation | Measure cold download, warm startup, cache size, peak worker and GPU memory and a long replay on an 8 GB laptop. Verify offline reopen after caching. Set download and memory budgets from these measurements before expanding content. |

## Release sequence

1. **Local viewer** for one supported Standard build after the gates above. Link from Replay Resume alongside the existing preview. Keep native launch available. Add further versions and modes only against matching fixtures.
2. **Offline practice** with move, queue, build, attack, reclaim, economy and win/loss. Test taking control at a replay frame by switching order sources in the running simulation. Compare a newly recorded branch against native playback. Add AI separately.
3. **Live spectator** in a private test room. Browsers need a [transport adapter](https://emscripten.org/docs/porting/networking.html) for native UDP. Prototype a session-bound relay restricted to the assigned match. Test ordering, latency, loss, catch-up, tab suspension and reconnect. Keep game simulation local.
4. **Mixed multiplayer** after sustained native/browser sync in long private matches. Validate seat ownership, visibility, command rejection, input latency and recovery under load. Disable replay time controls in live play. Expand the command UI and supported modes against a published compatibility matrix before general availability.

A local lockstep client may hold hidden information. Rendering fog alone cannot prevent inspection. Review competitive fairness separately before allowing ranked play. If browser builds agree only with each other, keep them out of native rooms and reassess compatibility before release.

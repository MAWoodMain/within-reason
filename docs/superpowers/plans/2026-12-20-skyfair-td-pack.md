# Skyfair · A Tower Defense pack for Within Reason

**Design proposal · 20 December 2026**

**First release** — Six player buildings, twelve enemy units, original models and sound effects, and one standalone map, **Whaletail Pier**. Designed for the existing co-op TD mode. All balance values below are starting points for playtests.

![Skyfair concept art. Spring Needle, Confetti Mortar and Lantern House above a Pip, a splitting Twinpod and the Grand Whale.](../../images/skyfair-concept.png)

## How a round should feel

A wind-up parade is running away down a seaside pier. Stop the floats before they reach the ferry. Brass wheels clatter, a seam tears open, and two little canvas balls shoot out of a much slower shell. The first shot can turn one easy target into two urgent ones.

The key decision is **where to pop a float**. Put a heavy gun at the entrance and the runners have a long way to go. Put it by the exit and its last hit might send both children straight through the gate. A player watching the far end should be able to see the danger and call for an EMP.

Keep the shared metal and lives, prep controls, early sends, XP, paid ranks, selling, EMP and Juno. Offer **Play Skyfair** in the TD lobby with Quick 15, Normal, 600 metal, 20 lives and all seven domains. Leave the existing TD defaults alone. Themed towers and creeps should also work on the four existing layouts.

## Whaletail Pier

![Top-down layout of Whaletail Pier, with a hook at each end and a narrow central terrace.](../../images/skyfair-pier.svg)

One uninterrupted lane. No crossings, portals or alternate air shortcut. The two outer hooks resemble the flukes of the parade's giant whale. The ground is sun-bleached planking with painted directional chevrons. Teal rubber decking marks legal pads. Put surf, striped awnings and moored boats outside the playing area so the camera can always see the road.

| Position | Suggested play | Trade-off |
| --- | --- | --- |
| A · Ticket booth | Break shells here with a Rivet Press. A Spring Needle can pick off runners. | Bad place for the only detector if the rest of the firepower is downstream. |
| B · Midway | A gun at grid (14,13) sits 320 elmos from either straight. Cover both with a mortar and a lantern. | The short-range spinner cannot reach either centreline from the middle. Place it closer to the turn. |
| C · Ferry queue | Place fast cleanup fire on the inside of the last hook. Save EMP for a late split. | Slow shots can waste damage on single Pips. |

**Two opening builds to test** with the same team budget

- Spend 180 on two Needles near A and C and 300 on a Mortar at B. Bank 120 for detection.
- Spend 420 on a Press at A and 180 on two Needles near B and C. Earn the next purchase by stopping the first waves.

### Six buildings

Prices are metal. Size is the UnitDef footprint, separate from the much larger arena tiles. Range is in elmos. The last column defines the custom model animation and its matching sound.

| Building | TD category | Price · size · range | Combat job | Motion and sound |
| --- | --- | --- | --- | --- |
| Spring Needle | basic | 90 · 2×2 · 435 | Quick single shots track ground runners. Cheap exit insurance. | Exposed coil compresses and a needle snaps forward with a dry *tik*. |
| Spool Spinner | splash | 180 · 2×2 · 285 | Frequent small bursts around a ground target. Best against tightly packed Pips. | A horizontal carousel of bobbins spins up with a wooden ratchet. |
| Confetti Mortar | splash | 300 · 3×3 · 720 | Slow arcing ground shots with wide splash. Strong on packs, prone to missing stragglers. | Striped bell kicks back with a hollow *thoom* and a brief paper flutter. |
| Rivet Press | heavy | 420 · 3×3 · 820 | Slow, high single-hit damage against armored floats and bosses. | Twin pistons drive a brass bolt with a double hammer blow. |
| Kite Reel | anti_air | 260 · 2×2 · 760 | Tracking hooks engage air only. Fast reload compensates for thin coverage. | Forked arms pivot up, cable unwinds with a rising zip. |
| Lantern House | support | 120 · 2×2 · 650 | Reveals stealth in a full circle. Needs a gun nearby. | Rotating Fresnel lens and a soft glass chime on first contact. |

Start with the existing ten ranks and 75% default sale refund. Show rank 3, 6 and 10 with a brass band, pennant and gilded crest respectively. Keep the footprint fixed. Disable paid ranks for a detector with no damage benefit. Defer branching upgrades until the placement choices have been tested.

### Twelve enemy units

All are unarmed. Wheels mean ground movement even on the largest inflatable. Only the two kites fly. Each row has its own silhouette, rig and icon. The numbers are **per body before wave and difficulty scaling**. Speed is in elmos per second. A leak removes the listed lives and yields no children or bounty.

| Unit and shape | Domain · tier | HP | Speed | Metal | Lives | Releases on kill |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Pip · coral ball with key | standard 1 | 100 | 85 | 6 | 1 | — |
| Twinpod · teal shell with two lobes | standard 2 | 120 | 62 | 4 | 2 | 2 Pips |
| Concertina · pleated cylinder | standard 3 | 410 | 68 | 14 | 2 | 2 Pips |
| Carousel · striped canopy | standard 4 | 610 | 56 | 12 | 4 | 2 Twinpods |
| Button · single-wheel disc | swarm 1 | 50 | 102 | 4 | 1 | — |
| Whistler · swept tail fins | fast 2 | 155 | 135 | 12 | 1 | — |
| Clamp · riveted crab shell | armored 3 | 2,150 | 40 | 53 | 2 | 2 Pips |
| Mistbell · translucent bell with cutouts | stealth 2 | 260 | 78 | 20 | 1 | — |
| Skimmer · triangular paper kite | air 1 | 205 | 115 | 16 | 1 | — |
| Manta · broad double wing | air 3 | 820 | 78 | 42 | 2 | — |
| Drum Major · towering bass drum | boss 4 | 8,300 | 44 | 248 | 5 | 2 Twinpods |
| Grand Whale · navy parade float | boss 5 | 12,000 | 38 | 320 | 5 | 2 Clamps |

**Example** — A Twinpod takes 120 damage to open. Finishing both Pips takes another 200. The whole family pays 4 + 6 + 6 = 16 metal, about the cost and durability of the built-in tier 2 Mace. A Grand Whale family totals 16,700 HP and 450 metal across seven bodies. Keep the two-generation cap. Splitting should never increase the maximum lives at risk.

### Quick 15 pacing

Use the existing wave generator and its closest-tier selection. Give Skyfair waves names based on the actual enemies picked, including when hosts disable domains. Show the next threat and its counter during prep.

| Wave | What the player learns |
| --- | --- |
| 1–2 | Track Pips and read the road. Teach the sound of a clean pop. |
| 3–4 | Buttons reward splash. Whistlers punish relying on slow shells. |
| 5–6 | Twinpods introduce splitting, then Clamps demand heavy fire. Preview the two Pips inside before the first split. |
| 7–8 | Mistbells need Lantern or Juno. The first Skimmers need Kite Reel. Warn before each wave. |
| 9–10 | Concertinas lead into Drum Major. Listen for two snare taps before the boss enters. |
| 11–14 | Alternate crowds, kites, stealth and armor. Test whether players kept enough coverage after selling early guns. |
| 15 | Grand Whale arrives with a Manta and eight Carousels. A low foghorn signals the final push. The last surviving child must count toward wave completion. |

## Production plan

### 1. Prove the two highest-risk pieces first

- [ ] **Map delivery.** Build a flat, test-textured version of Whaletail Pier. Launch it on a dedicated server and join from a launcher with an empty cache. Confirm both resolve the same map name and bytes before spending time on terrain art.
- [ ] **One playable encounter.** Make the Needle, Mortar, Pip and Twinpod with final-quality models, animations and sound. Force a Twinpod encounter on the first bend and again near the exit. Confirm both children stay on the route and the burst reads at normal zoom. Use the existing developer map for early combat tests while map delivery is in progress.
- [ ] **Art and audio review.** Share isometric, top-down, two team-color and 128 px icon views alongside a short clip of one split and a dense crowd. Check that the seam, size change and sound communicate the split even without the HUD. Refine this encounter before producing the other fourteen models.

### 2. Build the map and connect the lobby

The existing [TD design](../specs/2026-12-20-tower-defense-design.md) deferred map authoring and distribution. A fifth layout alone would still load Full Metal Plate 1.7. Ship one versioned map archive, **Whaletail Pier 1.0** (`whaletail_pier_1.0.sd7`), separately from the TD game mutator.

- [ ] Keep map sources, artwork and reproducible build instructions under a proposed `maps/whaletail-pier/`. Package terrain, tile textures, map metadata, minimap and lighting. Target 6,144 × 6,144 elmos with the existing 4,480 × 3,200 arena centred at origin (832,1472). Keep the centre flat above water. Leave a clear border of at least 160 elmos. Let [the arena gadget](../../../mutators/tower-defense/luarules/gadgets/zzz_td_arena.lua) raise pads by 24 once. It clears features near the board, so paint markings into the surface and place scenery farther out.
- [ ] Define `whaletail_pier` in [the layout catalog](../../../mutators/tower-defense/luarules/configs/zzz_td_layouts.lua). Use one `main` lane, team 0, 160 elmos per tile. Sweep a two-tile corridor along the points below with square corners. Mark the first and last tile pairs S/E, use W around the outside and P for remaining cells. Generate the surface mask and preview from the same route and check parity against Lua.
- [ ] Extend `TdLayoutId` and [the shared catalog](../../../shared/src/tdCatalog.ts) with an allowlisted layout-to-map mapping. Derive the map and filename server-side on room creation, layout changes, reset, preset restore and launch in `server/src/index.ts` and `rooms/roomManager.ts`. Preserve the map lock and the existing four mappings. Reject mismatched pairs. Update `CreateRoom`, `MapAndBoxesPanel` and `ModOptionsPanel` to show the right preview, pack and download size.
- [ ] Serve the immutable archive from the host. Add a room-scoped map descriptor with name, version, filename, byte length, SHA-256 and same-origin download path to the launch payload. In [the Go launcher](../../../launcher/internal/launch/launch.go) and [match runner](../../../server/src/orchestrator/matchRunner.ts), verify the pinned file before engine startup. Use a temporary download, verify, then atomically publish into the isolated map cache and mount under `maps/`. Include any headless worker. Bypass public map lookup only for this managed asset. Keep normal game downloads intact. Block incompatible launcher versions with a clear update message. Fail visibly on missing or corrupt files and allow retry.

Grid waypoints (x,z), measured from the northwest corner, positive z southward

```text
(1.5,16) → (8,16) → (8,10) → (4,10) → (4,4) → (12,4) → (12,16)
         → (16,16) → (16,4) → (24,4) → (24,10) → (20,10) → (20,16) → (26.5,16)
```

The centreline is 89 tiles or 14,240 elmos. At base speed a Pip takes about 168 seconds to traverse it unopposed. Measure actual travel and dead time after the last kill. If rounds drag, tune movement and spawn intervals before changing the artwork.

### 3. Package the roster and handle splits

- [ ] Follow the [custom unit guide](../../CUSTOM_UNIT_AGENT_GUIDE.md) for each self-contained `mutators/units/zzz_skyfair_<name>/` folder. Use `modes: ["td"]`, `group: "Skyfair"`, `td.packTag: "skyfair"`, and the [TD manifest types](../../../shared/src/types.ts). Set `kind` to `building` for towers and `unit` for creeps. Use `td.role` of `tower` or `creep`. No RTS builders, hand-written generated catalog or `modinfo.lua`. Prefix new LuaRules gadgets with `zzz_`. Keep mode integration changes separate from unit folders.
- [ ] In the preset, enable all 18 custom unit IDs, set `td_enabled_towers` to the six tower IDs, `td_creep_pack=skyfair` and `td_layout=whaletail_pier` together. [MutatorService](../../../server/src/mutators/mutatorService.ts) builds the Lua catalog from selected units. A tag alone can silently leave the lobby playing built-in enemies. Validate the selection on the server, include all descendants and reject missing references or cycles. Retain host controls for mixed rosters.
- [ ] Set ground or air targeting in actual WeaponDefs. Match movement speed in the UnitDef and manifest, set flying and stealth capabilities explicitly, use zero energy upkeep and suppress corpses. [Built-in tweakdefs](../../../server/src/rooms/tdTweakDefs.ts) cover stock clones. Check anti-air damage against actual armor classes. Mark Lantern with `counters: ["stealth"]` for the existing 650-elmo sensor logic. Disable its paid rank command in both HUD and synced checks.
- [ ] Use `splitInto` with one child ID and count 2. [The wave gadget](../../../mutators/tower-defense/luarules/gadgets/zzz_td_waves.lua) already defers children one frame and carries lane, waypoint and scaling forward. Check spawn offsets at bends. Extend previews with the child tree, full-clear HP and payout using per-body rounding. Preserve existing parent-based early-send rewards. Suppress splits on leaks, cleanup and game over. Test custom-only and mixed pools with optional domains disabled.

### 4. Finish models and sounds

- [ ] Author 18 original articulated S3O models, each with a Lua animation script, diffuse/team-color texture, material texture, collision volume and 128 px icon. Store editable sources and renders in each unit's excluded `source/` directory. Model the canopy, wheelbase, fins and whale tail in geometry. Paint small stitching and rivets. Keep team colors on plinths and preserve enemy pattern cues in grayscale. Check the whale turns cleanly in a 320-elmo corridor.
- [ ] Record or synthesize **24 original cues**. Make six building signatures from the roster, four soft pop variants, two seam tears, two armor cracks, two boss arrivals, four build/sell/rank/leak cues, three wave-start/win/loss stings and one looping waterfront ambience. Keep dry masters and provenance with the sources. Export short mono WAV effects and a seamless stereo OGG loop. Defer music.
- [ ] Keep weapon sounds with their units, and common cues in a namespaced TD sound directory. Use an unsynced `snd_td_skyfair.lua` widget for shared events. Gate ambience on the pier and unit effects on Skyfair units. Keep [stock audio suppression](../../../mutators/tower-defense/luarules/gadgets/zzz_td_silence_bar_audio.lua) intact. Group nearby pops over 60 ms, cap simultaneous pops at eight and prioritize leaks and boss cues. Respect mute and volume settings. Stop the loop on shutdown. Keep all audio choices out of synced gameplay.

### 5. Release checks

- [ ] Run `npm run validate:units`, `npm run build && npm test`, `npm run typecheck` and `go test ./...` from `launcher/` for the Go changes. Verify deterministic archives, valid model pieces, sound references and the complete split graph. Test clean, cached, interrupted and corrupt map downloads, plus switching back to every original layout.
- [ ] Extend [verify-td](../../../scripts/verify-td.mjs) beyond its fixed map and built-in rosters. Run `npm run verify:td` and new Skyfair scenarios with Recoil isolation and write directories under `.test-sandbox/` only. Leave local BAR installations untouched. Check legal placement, pathing through all twelve bends, stealth, air, EMP, Juno, rank, refund, split payouts, leaks and the last queued child.
- [ ] Run both scripted openings on Normal Quick 15. Target no forced leaks through wave 5, affordable answers before waves 7 and 8, and at least two winning strategies with appropriate follow-up purchases. Confirm neglecting air defense costs lives. Log clear times, per-tower damage per metal, remaining lives, peak bodies, frame times and total income. Stress Standard 30 and Endless for runaway payouts or stalls. Tune against the logs.
- [ ] Play solo and with two to four people on graphical clients. Confirm clients agree on the map, economy and wave result. Listen to a full boss split at speed, check that warnings are audible and verify silence when muted. Confirm standard, MOBA and unmodified TD still launch normally.

**Expansion after the first map** — Use the results to decide whether the next addition should be a tower specialization choice or a second route. Keep the first release playable as a complete pack.

<details>
<summary>Concept sheet generation record</summary>

The built-in image generation tool produced the planning illustration above. The final prompt follows.

> A polished original game art direction board for SKYFAIR, a playful industrial tower defense game set on a seaside amusement pier. Landscape format. Overhead three-quarter isometric orthographic asset studies, chunky hand-painted low-poly 3D miniatures with beautifully bevelled edges, warm ivory background with very faint engineering grid, soft contact shadows and generous spacing. Exact text "SKYFAIR" small bold navy condensed lettering at upper left with a tiny coral pennant logo. No other words or numbers. Top row: three distinct individual mechanical defense towers on compact octagonal riveted dark teal plinths, each with a broad turquoise ownership stripe. Left a small spring-loaded single harpoon needle launcher with a huge visible coil. Middle a squat red and cream striped confetti mortar with a brass flared muzzle pointing upward, shooting a few pieces of paper confetti. Right a tall elegant Fresnel lighthouse searchlight with golden lens, sea green cap, and small triangular flag. Bottom row: on left a pea-sized coral round inflated fabric ball on little brass windup wheels with a tied nozzle and winding key, then a larger turquoise segmented pumpkin-shaped inflated shell on wheels popping at a seam to reveal TWO little coral spheres, on right the giant boss, a magnificent wheeled carnival parade float of a majestic stylised navy whale with gold star details and red and cream striped inflated fabric belly, chunky visible brass wheels, little pennants. Keep each asset clear and distinct with a strong game-readable silhouette. Handmade canvas seams, enamel paint and brass mechanisms. Minimal decoration, exceptional clarity at distance. No characters, no human figures, no monkeys, no franchise assets, no UI.

</details>

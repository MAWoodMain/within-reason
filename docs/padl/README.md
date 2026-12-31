# PADL v0.1 · Player Action Description Language

A record describes evidence or one interpretation of it. Recompute labels when a rule changes. Never rewrite an observation to match a hypothesis. See the [synthetic stream](example.jsonl) and [study](../BAR_REPLAY_STUDY.md).

## Interchange

UTF-8 JSONL, optionally compressed with gzip. Sort by match_key, frame, seq. The first two are a study-local string and an integer simulation frame starting at zero. Each object also has schema_version ("0.1"), kind, seat (integer, null for match facts) and seq (integer unique within match). Deduplicate identical match_key/seq pairs within one extractor/rule version, reject conflicting duplicates, and keep run IDs outside the canonical stream. Evidence references are seq numbers within the match, including forward references. A rerun with different instrumentation needs a new dataset revision. Times use MATCH.fps. Intervals are half-open. A null or omitted field means unavailable. A missing event after observed_until is censored.

Keep raw evidence and pseudonym mappings local and private. No names, chat, account IDs or network addresses in PADL. A player_key persists across matches only within a study. Use both seats to partition by player. A match outcome must never be a policy input.

## Fact records and study encoding

| kind | Fields and meaning |
| --- | --- |
| MATCH | map including revision, dimensions [width,height], build, engine, date, fps, duration_s, observed_until (exclusive frame), ranked, mode, settings_baseline, options, inclusion, extractor, taxonomy, split, coverage, missing_intervals, stop and repeat_equal. The screening ledger holds exclusions separately. |
| PLAYER | team, ally, spawn, faction, player_key, focal, mu, sigma, rating, lobby, lobby_sigma, delta (lobby minus rounded rating), provisional, source, reference, percentile, gap and won. Use the official historical pair first. For this BAR season rating = max(0, mu − sigma). Never adjust the displayed rating a second time. |
| EVENT | event_type, source, visibility, actor_id, subject_id, target_id, unit_def, role, position and event-specific facts. An entity key is engine ID plus creation ordinal scoped to match. Unresolved IDs stay null. The seat is the issuing side for ORDER, owner for construction, victim for DESTROY, attacker for DAMAGE, recipient for TRANSFER and observing seat for sensor transitions. |
| STATE | Every 150 frames at 30 fps. Each resource has stock and storage in game units, demand, income and use in units/s. reclaim and overflow remain null in this study. Includes commander position, roles of finished live units, extractors_completed, extractors_alive, army_metal, factory_building, factory_not_building, builders_building and positions. |
| OBSERVATION | cue, evidence, contact and known fields. Damage positions refer to the victim. Sensor transitions record engine visibility, which does not prove human awareness. |
| INTENTION | Prior observable commitment and evidence. A command is evidence of an order, not a mental state. |
| DEVIATION | Change, previous order reference, redirection flag and evidence. Queue replacements, withdrawals and changed priorities need separate rules. |

STATE.positions tuples are [entity, position, complete, opponent_sensor, build_target, current_command]. Positions carry x,z in engine units and nx,nz in map fractions. Sensor 2 means LOS, 1 radar only, 0 neither. This is observer truth. A policy may use its own units and LOS contacts. A radar projection may expose a radar blip only, never the actual type, exact position or joinable truth ID. If a last-known position is needed, use the last LOS sample, retain its frame and compute age. Never propagate the actual hidden trajectory. The study records LOS and radar transitions, omits radar identities from observations and has no shared-team matches. Command payloads are privileged evidence.

START_BUILD means UnitCreated including initial units. FINISH_BUILD means UnitFinished. Both carry subject_id, builder_id if known, metal_cost, factory and mobile_armed. DESTROY carries killer_id when resolved. A missing completion does not prove cancellation. ORDER records UnitCommand with command ID, build_def, selected position/target fields, shift and Lua flags. It can include automation. Explicit CANCEL is reserved for confirmed cancellation. TRANSFER records from_team. LOS_ENTER, LOS_EXIT, RADAR_ENTER and RADAR_EXIT use subject_id in the private truth stream. DAMAGE groups positive damage by source, target, owners, paralyser status and simulation second. frame is the first hit, last_frame the last, hits the count and amount the sum of engine damage. Position is from the first hit. Destruction and damage are separate.

## Map-specific strategy evidence

For [Ravaged route tests](../EXPANSION_ROUTES.md), STRATEGY can include an optional routes list. Each entry records rule_version, map revision, mobility class if known, lane, estimated crossing frame, evidence sequence numbers and observation window. Keep a planned waypoint, an issued command and a sampled crossing separate. Compare strategies within compatible starts, terrain and mobility classes. An observed crossing does not establish intent, path safety or the reason for a detour.

The [ravaged-1 reader](../../scripts/simulation/ravaged-routes.mjs) derives the first observed outbound crossing per completed armed mobile during the first 180 seconds. It references completion and two adjacent STATE samples. It reports aggregate seat coverage only. Missing samples break interpolation. Other maps need separate geometry and validation. Expansion assignments, retry reasons, terrain sampling and waypoint visits are scripted telemetry only.

## Offline interpretation

All derived records use rule_version and reference facts. Study rule duel-1 uses these definitions.

- EPISODE groups opposing economy damage by mobile armed non-commanders outside their own home, by seat and region, with up to 450 frames between hits. Participants and targets are sets, destroyed lists independent destruction records within five seconds after the group or during it. Incidental fire is possible. An extractor completion outside 700 elmos is an expansion candidate. Home and enemy_home are fixed 700-elmo spawn circles, outside is the remainder. No flank or resource-cluster attribution without a reviewed map rule.
- STRATEGY carries episode identifiers, pre_factory completion tokens, milestones, builder/armed ordering, third extractor relative to factory, completed and alive extractors at 180s, completed investment in metal by role and first damage references. Same-frame comparisons return tie. First production covers mapped constructors, reclaim bots and armed mobile units. Investment is cumulative.
- REACTION describes the first LOS of a previously unseen armed mobile non-commander and the first subsequent non-queued, non-Lua explicit attack order against that exact entity before 30 seconds. Prior orders and incomplete windows are separate statuses. Report none only for a complete opportunity. Latency is in frames from LOS to the new command. The study records concurrent contacts, not a causal attribution. Movement, autonomous fire, prior radar cues, economic changes and unobserved player attention complicate interpretation.
- RECOVERY compares metal income with the last sample at or before the cue. A fall below 90% followed by a return to at least 90% inside the window is a measured dip and recovery only. No causal cost is inferred. Episodes may overlap.
- THREAT records the visible capability and confidence. ASSESSMENT records current force and known matchup evidence. COUNTER describes candidate tactic, legal production, timing and supporting trials. EXPERIENCE links observed outcome and change in knowledge. The latter two belong to offline experiments. Leave them absent for human games without evidence.
- POLICY describes a frozen, versioned test controller, context, ordered goals, legal substitutions, observed timing ranges, prerequisites, triggers, commitment, retry and fallback behaviour. Compare resistance, execution, adaptation and counterplay separately. Use test-only seeds for evaluation. Never update policy knowledge during a frozen evaluation.

Taxonomy bar-1 preserves original IDs and assigns one primary role. Examples include economy.extractor (mex), economy.generator (solar, win), factory.bot (lab), factory.vehicle (vp), factory.air (ap), factory.naval (sy), builder.mobile (ck, cv), combat.scout (fav, flea), combat.raider (pw, ak, gator, flash), combat.assault (raid, stump), combat.skirmisher (storm, rock), combat.artillery (arty), combat.aa (sam), defence.static (llt), support.reclaim (necro, rectr), commander and other. This is a partial mapping. No role follows from speed alone. Secondary roles and map-aware region refinements are extensions. A tactical fingerprint supplements the role with effective attributes, known build paths, tests, uncertainties and candidate analogues.

Familiarity is independent of OpenSkill. Unfamiliar uses visible cues and generic actions. Informed adds public specifications and build paths. Experienced may use a frozen set of earlier measured encounters. Expert requires validated transferable policies, timing and mixed-force combinations. Never use hidden state or future scores at any level. A trial with no qualifying expert evidence cannot be labelled expert.

## Readable rendering of the synthetic excerpt

```text
00:10 P1 FINISH_BUILD economy.extractor #11.1
00:18 P1 FINISH_BUILD economy.extractor #17.1
00:58 P1 FINISH_BUILD factory.bot #25.1
01:01 P1 FINISH_BUILD combat.scout #29.1 FROM #25.1
02:05 P1 FINISH_BUILD economy.extractor #41.1
```

Two extractors preceded the bot lab. A scout came first and the third extractor finished at 125 seconds. The example deliberately omits unrelated events.

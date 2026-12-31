# Testing Standard factions with public BAR openings

The [120-duel study](BAR_REPLAY_STUDY.md) extends the pilot with historical ratings, observed openings and faction tests.

See the [ten-game pilot results](BAR_REPLAY_PILOT.md) for rating discrepancies, modifier checks and observed openings.

**Proposed pilot.** Can Dust Column survive the first raid and keep expanding against a Cortex opening that experienced players actually use? Compare with Armada defending against the same pressure. Start with ordinary 1v1 land games. Keep the existing [Standard balance tests](NORMAL_FACTION_BALANCE.md) as repeatable controls.

BAR matches can tell us what opponents do, when an attack is affordable and what it costs to defend. Only new games with our content can show how a custom faction responds.

## 1. Prove the data path with ten games

- Use BAR's [official datasets](https://github.com/beyond-all-reason/data-processing) and [schema documentation](https://beyond-all-reason.github.io/data-processing/) to inspect matches and match_players. Verify join keys, rating pool, pregame values, uncertainty, versions and public replay availability against individual games. Record missing fields and coverage. A current player snapshot cannot establish historical skill.
- Pick ten recent ranked games from one compatible balance version on two locally available maps with different expansion routes. Include wins and losses, short games and different skill levels. Exclude AI, unusual settings, substitutions and disconnects from the clean baseline. Record exclusion counts.
- Select files manually from [public replays](https://www.beyondallreason.info/replays) first. Check permitted access, retention and request limits before automating downloads. Keep raw files and temporary player keys in the ignored task sandbox. Collect no chat or names in analysis tables. Publish only aggregate profiles and synthetic fixtures.
- Try exact-version stock playback with matching engine, game and map in an isolated Recoil process. Set both isolation and write directories under .test-sandbox/. Test a read-only spectator observer with full visibility, no gameplay changes and no network access during playback. Reject desyncs and incomplete traces. Never inject custom units into historical playback.
- Compare the first factory, first combat unit and third extractor completion with manual viewing, including absent events. Repeat playback and compare event traces. Proceed if at least eight games reproduce and observed completions agree within two seconds. Investigate any systematic mismatch. If playback fails, hand-label a small set. If only command data works, report intended queues separately and defer economy claims. If historical ratings are unavailable, keep the pilot descriptive and defer skill-weighted conclusions.

## 2. Separate competitive strength from ease of use

Follow [BAR's OpenSkill explanation](https://www.beyondallreason.info/microblogs/136). Check the formula for the sampled season. BAR describes match rating as max(0, skill minus uncertainty). Use the official pregame match rating when available. Apply the adjustment only once. Keep provisional, highly uncertain and missing ratings separate. Use BAR's provisional flag where available, otherwise flag the highest uncertainty quartile for sensitivity analysis.

Compute percentiles across distinct active players in the same rating pool and balance period before selecting replays. Use each player's latest pregame observation in that period for the reference distribution. Classify each opening by its author's pregame rating. Record opponent percentile and rating gap separately. Start with close opponents within 15 percentile points and report mismatches separately.

| Proposed band | Use in tests |
| --- | --- |
| Top 10% | Stress-test early pressure, efficient expansion and punishable weaknesses |
| 50th to 90th percentile | Check that common competent openings are viable |
| Below median | Test recovery from delays, overbuilding, idle factories and stalls |
| Unknown or provisional | Check coverage separately |

Give each player equal total weight within a band. Report bands separately. Require a competitive finding to survive removing uncertain players and the most frequent contributors. Include losing openings and measure actual output and waste even for strong players. Avoid calling a deliberate resource reserve a mistake without checking what follows.

## 3. Build a library of observed openings

Target 120 usable games across two maps and three rated bands, aiming for 20 distinct focal players per cell. Pick one focal opening per match before looking at outcomes. Keep both sides together and reserve 25% of games for validation with no shared players across splits. Expand the sample or label sparse cells exploratory. Report missing replay rates by band.

- Capture game-time events for the first ten minutes or until defeat. Track orders, starts, cancellations, completions and losses separately. Sample stocks, income, spending, storage, reclaim, overflow and construction progress every five seconds where observable. Mark unavailable fields unknown. Count a stall only when shortage coincides with unmet demand.
- Record factory choice, power source and wind, extractor progression, constructor allocation, commander route, first scout, first damage, raiding force, defensive spend and tech transition. Separate conditions before contact from responses to damage. Keep early defeats in the denominator and mark events beyond observation as unknown.
- Group by map, spawn, faction and observed sequence. Start with raid, expansion and early tech if supported. Report frequency, distinct players, median and 10th–90th percentile timings. Choose a real representative sequence and a fast feasible example per group. Combining the fastest steps from different games can create an impossible build.
- Validate stock scripts against held-out factory, expansion, first-contact and army-value distributions. Investigate deviations outside the observed range or consistent bias in the median before testing custom content. Keep rare but dangerous strategies as labelled stress cases.

## 4. Run paired counterfactual games

Extend [normal campaigns](../scripts/normal-campaign.mjs) with versioned profiles. Express each step as a goal with resource, construction and scouting prerequisites. Map roles to legal faction options and document missing equivalents. Let the engine enforce travel, costs and build time. Use normal resources, private rosters and no Tier Start, boosts or shared unlocks. Scripts should react only to information their side can see.

For the first raid, measure the defender's metal committed before contact, extractors lost, seconds of lost production, surviving army and time to restore income. Run an unpressured control for each defender to distinguish slow openings from raid vulnerability. For a new standalone unit, repeat with that unit enabled and disabled on the same faction, allowing the control to spend its budget on the best available substitute. Check the earliest affordable counter and the expansion or tech sacrificed to field it.

Start with two maps × two spawn directions × five seeds × two defenders × raid or control = 80 runs. Pair identical conditions and record timeouts separately. Report paired differences by map alongside individual failures. Seeds measure repeatability, not independent human strategies. Confirm any suspected imbalance with a second opening, fresh opponents and human playtests before tuning. Use [arena trials](../scripts/verify-factions.mjs) to isolate combat issues and [resampling](../scripts/simulate-normal.mjs) only for questions its combat model covers.

## 5. Decide whether to expand

Deliver a coverage report, tested extraction fixtures, versioned anonymous profiles, stock calibration charts and a paired comparison with reproducible commands. Keep a small fixed regression set and refresh profiles after balance patches. Advance to team games only after stock calibration succeeds. Separate frontline, backline economy, air and naval roles, account for transfers and ally protection, and recompute skill bands in each appropriate pool. Report a fragile beginner opening separately from an advantage found in competitive play. Neither alone estimates ladder win rate.

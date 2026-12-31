# 🎛️ Live co-op director

In Tower Defense Settings the host chooses a mode before launch. Off is the default. Versus always disables the director. Existing matches keep their launch pack.

| Mode | What players agree to |
| --- | --- |
| Observe only | Share anonymous wave progress with administrators and approved agents |
| Manual tuning | Also allow operators to adjust future enemy health |
| Adaptive tuning | Also run an automatic rule after each wave |

Any defender can enter `/directorstop` to permanently freeze the current target in this match. Admin pause is reversible. Both keep previously scheduled changes. The game announces each decision. Manual and adaptive games count as modified runs. No action edits a preset or permanent balance.

## Watching and intervening

Open **Admin → Activity → Live director** at `/admin/director`. The worker retains up to 30 recent client reports per active match. Expect samples every five simulation seconds plus transport delay. An absent HUD, a pause or disconnection can leave reports stale. The last target holds in manual mode. Adaptive decisions run in the simulation even if the lobby or operator disconnects.

Use `wr director list` for snapshots and history or `wr director watch` for a stream. MCP exposes `director_games` and `director_change`. GET and POST use `/api/v1/agents/director` with separate admin scopes `director.read` and `director.manage`. Pair through the browser to grant them. Existing grants stay unchanged.

Choose a listed action and use the exact attempt, wave and revision you reviewed. For example, `wr director easier ATTEMPT --wave 5 --revision 1` requests a five-point decrease for wave 7 onward. The corresponding JSON fields are attempt, wave, revision and action. Other actions are harder (+5), ease10 (−10), raise10 (+10), pause, resume, manual and adaptive. Only a game launched as adaptive can switch back to adaptive. A sent response means dispatch. Check for a new revision and the matching reason before making another decision. Never retry blindly.

## Feedback and pressure

During active adaptive waves, each defending player can enter `/directoreasy` or `/directortough`. The first vote per player counts. Admin, CLI and MCP operators collectively have one additional vote per wave using **Vote too easy** or **Vote too tough**. For example, `wr director votetough ATTEMPT --wave 14 --revision 8` requires director.manage. The same actions work through director_change. Check pressure.operatorVoted before retrying. A vote consumes no HP adjustment cooldown. The simulation decides at wave clear and discards votes before the next wave. Only totals are reported.

The dashboard and the pressure object in live agent reports show the following values for the current or last cleared wave.

| Fields | Meaning |
| --- | --- |
| seconds, expected | Combat time and estimated budget in simulation seconds. Budget covers the scheduled spawn span rounded up, plus 18 seconds, the wave number capped at 60 and 20 extra seconds for a boss. |
| furthest | Highest percentage reached along a lane, measured at navigation checks using distance along the path. |
| peakDps, requiredDps | Best damage per second in fixed five-second intervals using effective tower hits, compared with planned enemy HP divided by the time budget. A partial interval also uses five seconds. |
| startingMetal | Unspent team metal when combat began, before income from this wave. |
| easy, tough, operatorVoted | Vote counts and whether the shared operator vote was used. |

## Simulation and verification

The following initial thresholds are heuristics. Review them against additional maps and parties.

- Lower the target five points after losing two lives or more, or any loss at half lives or below. Also ease when combat reaches 150% of budget, enemies reach 85% of the route, or tough votes outnumber easy votes.
- If peak tower damage falls short of required damage and the team started with less than 150 unspent metal, block increases and ease when over budget.
- Increase five points after two consecutive clean clears within budget, below 65% route progress, with at least three quarters of lives and no tough votes. An easy vote can shorten this to one qualifying clear. Conflicting votes block an increase.
- Wait two waves or 120 simulation seconds, with at most one adjustment per wave. Targets stay within 70–130% of baseline. Current enemies and the announced next wave are unchanged. Requests beyond the final wave are ignored.

Client samples are untrusted observations. They contain no player identifiers, chat or coordinates. The worker checks playing slots, opt-in, freshness and attempt. Recoil carries a narrow server action in the recorded command stream. Synced Lua checks the server sender, revision, wave, age, launch permissions and bounds again. Automatic decisions depend on simulation state alone. Player stop takes priority. The admin audit records requests. The latest snapshot shows the simulation outcome as reported by a client.

Run `npm test -- server/tests/director server/tests/tdRoomApi` and `npm run verify:td -- td-mechanics` in an isolated worktree. The latter starts a local player, submits a HUD vote, sends an autohost pause and checks both the synced rules parameter and the returning HUD packet.

## Standard-start playtest

An isolated Recoil run on Serpentine with Normal difficulty, 600 starting metal, 20 lives and 30 waves finished with all lives, 80 towers and 1,285 kills. A scripted defender used legal build, early-send and EMP actions. The operator voted easy on waves 7 and 10 and tough on 14. Wave 7 was still in cooldown. Wave 10 earned a five-point increase. The director eased wave 16 after wave 14 took 136 seconds against 41 expected. Without a vote, wave 24 took 97 seconds against 60 expected and eased wave 26 to 125%. These timings describe one strategy. A long cleanup can signal poor pacing even when the furthest enemy remains far from the exit.

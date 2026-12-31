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

## Simulation and verification

Two consecutive clean waves with at least three quarters of lives remaining raise the target by five percentage points. Losing two or more lives in a wave, or any loss at half lives or below, lowers it by five. Wait two waves or 120 simulation seconds, with at most one adjustment per wave. Targets stay within 70–130% of baseline. Current enemies and the announced next wave are unchanged. Requests beyond the final wave are ignored.

Client samples are untrusted observations. They contain no player identifiers, chat or coordinates. The worker checks playing slots, opt-in, freshness and attempt. Recoil carries a narrow server action in the recorded command stream. Synced Lua checks the server sender, revision, wave, age, launch permissions and bounds again. Automatic decisions depend on simulation state alone. Player stop takes priority. The admin audit records requests. The latest snapshot shows the simulation outcome as reported by a client.

Run `npm test -- server/tests/director server/tests/tdRoomApi` and `npm run verify:td -- td-mechanics` in an isolated worktree. The latter starts a local player, sends an autohost pause and checks both the synced rules parameter and the returning HUD packet.

-- The director calls this after every launch and once more before GameOver.
-- Keep the complete history in each snapshot so missing a message is harmless.
local get = Spring.GetGameRulesParam
local supplies, repairs = 0, 0
return function(frame)
	if not GG.WR_EmitTelemetry then return end
	local wave = get("gw_wave")
	if get("gw_state") == 1 then
		local result = get("gw_vote_result")
		if result == 1 then supplies = supplies + 1 end
		if result == 2 then repairs = repairs + 1 end
	end
	local waves = GG.WR_JsonArray({})
	for i = 1, wave do
		waves[i] = { wave = i, count = get("gw_spawned_" .. i) or 0 }
	end
	local maxHP = get("gw_boss_max")
	local crownHealthPercent
	if maxHP > 0 then
		crownHealthPercent = math.min(100, math.ceil(100 * get("gw_boss_hp") / maxHP))
	end
	GG.WR_EmitTelemetry({
		gameMode = "glasswake",
		gameFrame = frame,
		durationSec = math.floor(frame / 30),
		waveReached = wave,
		waves = waves,
		glasswake = {
			swarmKills = get("gw_kills"),
			commanders = get("gw_commanders"),
			crownHealthPercent = crownHealthPercent,
			supplies = supplies,
			repairs = repairs,
		},
	})
end

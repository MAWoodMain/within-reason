-- Shared policy for the three stock widget overrides. See
-- scripts/moba_assets/widgets/README.md for the pinned BAR version and patch.
local gaia = Spring.GetGaiaTeamID()
local function isHiddenTeam(teamID)
    if teamID == nil or teamID == gaia then return true end
    return Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(teamID, "moba_hidden_team") == 1
end

-- Query the current team rules each time. An allied force can be hidden after
-- the widget has initialized, and the team list belongs to the engine.
local function visibleTeams(allyTeamID)
    local all
    if allyTeamID == nil then
        all = Spring.GetTeamList()
    else
        all = Spring.GetTeamList(allyTeamID)
    end
    local visible = {}
    for _, id in ipairs(all or {}) do
        if not isHiddenTeam(id) then visible[#visible + 1] = id end
    end
    return visible
end

local options = Spring.GetModOptions and Spring.GetModOptions() or {}
return {
    isHiddenTeam = isHiddenTeam,
    visibleTeams = visibleTeams,
    -- A nil override preserves the stock top bar and chat bounds.
    chat = tostring(options.moba_mode) == "1" and {
        left = 0.008, right = 0.255, top = 0.985,
        minLineWidth = 96, consoleWidthRatio = 0.86,
    } or nil,
}

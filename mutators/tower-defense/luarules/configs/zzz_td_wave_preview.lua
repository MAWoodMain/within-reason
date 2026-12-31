-- Public subset of a wave plan consumed by gui_td_hud via td_json.lua.
local function jsonStringArray(arr, jsonEscape)
	local parts = {}
	if type(arr) == "table" then
		for i = 1, #arr do
			parts[#parts + 1] = jsonEscape(arr[i])
		end
	end
	return "[" .. table.concat(parts, ",") .. "]"
end

local function encodeWavePlanJson(plan, jsonEscape, jsonNumber)
	if not plan then
		return "{}"
	end
	local entryParts = {}
	for i = 1, #plan.entries do
		local e = plan.entries[i]
		entryParts[#entryParts + 1] = table.concat({
			"{",
			'"defName":', jsonEscape(e.defName), ",",
			'"name":', jsonEscape(e.name), ",",
			'"count":', jsonNumber(e.count), ",",
			'"hp":', jsonNumber(e.hp), ",",
			'"children":', jsonEscape(e.children or ""), ",",
			'"domains":', jsonStringArray(e.domains, jsonEscape),
			"}",
		})
	end
	return table.concat({
		"{",
		'"wave":', jsonNumber(plan.wave), ",",
		'"title":', jsonEscape(plan.title), ",",
		'"domains":', jsonStringArray(plan.domains, jsonEscape), ",",
		'"totalHp":', jsonNumber(plan.totalHp), ",",
		'"bountyTotal":', jsonNumber(plan.bountyTotal), ",",
		'"entries":[', table.concat(entryParts, ","), "]",
		"}",
	})
end

return encodeWavePlanJson

-- Both the shop and the action bar use the same four-by-four texture.
-- Keep the atlas indices independent of sort order and category filters.
local atlas = "luaui/images/moba/items.png"
local cells = {
	boots_swift = 0, infinity_core = 1, rapid_coil = 2, titan_plate = 3,
	mana_reactor = 4, siege_optics = 5, vampiric_siphon = 6, aegis_cloak = 7,
	oracle_sweeper = 8, ember_lance = 9, aegis_shield = 10, vector_jets = 11,
	field_kit = 12, signal_array = 13, storm_prism = 14, chrono_drive = 15,
}

return function(item, x1, y1, x2, y2)
	local cell = cells[item.id]
	gl.Color(1, 1, 1, 1)
	if cell and gl.Texture(atlas) then
		local u, v = (cell % 4) / 4, math.floor(cell / 4) / 4
		-- Inset the sample to avoid adjacent artwork bleeding into small slots.
		-- The lower edge of a Spring texture rectangle takes the larger V.
		local inset = 0.006
		gl.TexRect(x1, y1, x2, y2, u + inset, v + 0.25 - inset, u + 0.25 - inset, v + inset)
		gl.Texture(false)
	else
		gl.Text(item.shortName or "?", (x1 + x2) / 2, (y1 + y2) / 2, (y2 - y1) * 0.34, "cvo")
	end
end

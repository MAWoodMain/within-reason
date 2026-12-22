-- Mounted only in the local two-client launch test.
function gadget:GetInfo()
	return {name="TD shared team test", layer=200, enabled=true}
end

if not gadgetHandler:IsSyncedCode() then
	function gadget:GameFrame(frame)
		local id = Spring.GetMyPlayerID()
		if frame == 15 then
			local x = Spring.GetGameRulesParam("td_test_x" .. id)
			local z = Spring.GetGameRulesParam("td_test_z")
			Spring.SendLuaRulesMsg("td_build:zzz_td_twr_claw:" .. x .. ":" .. z .. ":0")
		elseif frame == 60 and id == 1 then
			Spring.SendLuaRulesMsg("td_send_now")
		elseif (frame == 85 or frame == 110) and id == 0 then
			local ids = Spring.GetGameRulesParam("td_test_ids")
			if ids then Spring.SendLuaRulesMsg("td_sell_many:" .. (frame == 85 and "999" or "330") .. ":" .. ids) end
		elseif frame == 106 or frame == 151 then
			-- The dedicated server records client messages, not client-side Lua logs.
			Spring.SendLuaRulesMsg("TD_COOP_CHECK " .. id .. " " .. Spring.GetGameRulesParam("td_test_result"))
		elseif frame == 210 then
			Spring.Quit()
		end
	end
	return
end

function gadget:GameFrame(frame)
	local td = GG.TD
	if frame == 3 then
		for i=0,1 do
			local x,z = td.GridToWorld(5+i*3,5.6)
			Spring.SetGameRulesParam("td_test_x"..i,x,{public=true})
			Spring.SetGameRulesParam("td_test_z",z,{public=true})
		end
	elseif frame == 70 then
		local ids = {}
		for uid in pairs(td.towers) do ids[#ids+1] = uid end
		table.sort(ids)
		Spring.SetGameRulesParam("td_test_ids",table.concat(ids,","),{public=true})
	elseif frame == 105 or frame == 150 then
		local built = Spring.GetGameRulesParam("td_stats_towers_built")
		local wave = Spring.GetGameRulesParam("td_wave")
		local metal = Spring.GetTeamResources(0,"metal")
		Spring.SetGameRulesParam("td_test_result","built="..built.." wave="..wave.." metal="..math.floor(metal)..";",{public=true})
		elseif frame == 185 then
		Spring.GameOver({0})
	end
end

-- Only simulation state drives decisions. Clients report the result for display.
return function(mode, total, fps)
	local percent, previous, effective, revision = 100, 100, 0, 0
	local paused, stopped, clean = false, false, 0
	local lastWave, lastFrame
	local pressure = VFS.Include("luarules/configs/zzz_td_pressure.lua")(fps)
	local automatic = mode == "adaptive"
	local function publish(reason)
		local values = { percent, effective, revision, paused and 1 or 0, stopped and 1 or 0,
			automatic and 1 or 0, reason, lastWave or 0, lastFrame or 0 }
		Spring.SetGameRulesParam("td_director_status", table.concat(values, ":"), {public=true})
	end
	local function change(reason)
		revision = revision + 1
		publish(reason)
	end
	local function adjust(step, wave, frame, reason)
		if wave < 1 or paused or (total > 0 and wave + 2 > total) then return end
		if lastWave and (wave == lastWave or (wave < lastWave + 2 and frame < lastFrame + 120 * fps)) then return end
		local target = math.max(70, math.min(130, percent + step))
		if target == percent then return end
		-- Wave + 1 has already been announced and may be rebuilt at clear.
		previous, percent, effective = percent, target, wave + 2
		lastWave, lastFrame, clean = wave, frame, 0
		change(reason)
	end
	publish("start")
	return {
		pressure = pressure,
		feedback = function(id,choice,frame)
			return automatic and not paused and pressure.vote(id,choice,frame)
		end,
		percent = function(wave) return wave >= effective and percent or previous end,
		stop = function()
			if stopped or mode == "observe" then return end
			stopped, paused = true, true
			change("stopped")
		end,
		clear = function(wave, frame, lost, lives, maxLives)
			local s = pressure.finish(frame)
			if not automatic or paused then return end
			if lost >= 2 or (lost > 0 and lives * 2 <= maxLives) then
				clean = 0
				adjust(-5, wave, frame, "leaks")
				return
			end
			if not s then return end
			local slow = s.seconds > s.expected
			local stretched = s.peak < s.required and s.metal < 150
			local reason
			if s.seconds * 2 >= s.expected * 3 then reason = "duration"
			elseif s.furthest >= 85 then reason = "distance"
			elseif slow and stretched then reason = "capacity"
			elseif s.tough > s.easy then reason = "feedback" end
			if reason then
				clean = 0
				adjust(-5, wave, frame, reason)
			elseif lost == 0 and not slow and s.furthest < 65 and not stretched
				and lives * 4 >= maxLives * 3 and s.tough == 0 then
				clean = clean + 1
				if clean >= 2 or s.easy > 0 then
					adjust(5, wave, frame, s.easy > 0 and "feedback" or "clean")
				end
			else
				clean = 0
			end
		end,
		command = function(msg, wave, frame)
			if stopped or mode == "observe" then return end
			local rev, expected, sent, action = msg:match("^wrd (%d+) (%d+) (%d+) (%w+)$")
			if not rev or tonumber(rev) ~= revision then return end
			if action == "pause" and not paused then
				paused, clean = true, 0
				change(action)
				return true
			end
			if tonumber(expected) ~= wave or frame < tonumber(sent) or frame - tonumber(sent) > 20 * fps then return end
			if paused then
				if action == "resume" then paused = false; change(action) end
			elseif automatic and (action == "voteeasy" or action == "votetough") then
				if pressure.vote("operator",action:sub(5),frame) then change(action) end
			elseif action == "manual" and automatic then
				automatic, clean = false, 0
				change(action)
			elseif action == "adaptive" and mode == "adaptive" and not automatic then
				automatic = true
				change(action)
			else
				local step = ({ easier=-5, harder=5, ease10=-10, raise10=10 })[action]
				if step then adjust(step, wave, frame, action) end
			end
			return true
		end,
	}
end

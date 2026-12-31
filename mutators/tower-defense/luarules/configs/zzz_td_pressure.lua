-- One synced accumulator per opted-in match. Distances are along the route,
-- so a lane with short corners is comparable to one with long straight runs.
return function(fps)
	local floor, min, max = math.floor, math.min, math.max
	local routes, current = {}, nil
	local function path(points)
		if routes[points] then return routes[points] end
		local route = {length=0}
		for i=2,#points do
			local a,b = points[i-1], points[i]
			local dx,dz = b.x-a.x,b.z-a.z
			local len = math.sqrt(dx*dx+dz*dz)
			route[i] = {a=a, dx=dx, dz=dz, len=len, start=route.length}
			route.length = route.length + len
		end
		routes[points] = route
		return route
	end
	local function report(frame)
		local s = current
		if not s then return end
		s.seconds = floor((frame-s.start)/fps)
		local fields = {s.seconds,s.expected,s.furthest,s.peak,s.required,s.metal,s.easy,s.tough,s.operator}
		Spring.SetGameRulesParam("td_pressure",table.concat(fields,":"),{public=true})
	end
	local function begin(plan, queue, frame, metal)
		local last = frame
		for _,spawn in ipairs(queue) do last = max(last,spawn.frame) end
		local expected = math.ceil((last-frame)/fps) + 18 + min(plan.wave,60)
		for _,domain in ipairs(plan.domains or {}) do
			if domain == "boss" then expected = expected + 20 end
		end
		current = {start=frame, expected=expected, furthest=0, peak=0, required=math.ceil(plan.totalHp/expected),
			metal=max(0,floor(metal)), easy=0, tough=0, operator=0, votes={}, bucket=0, damage=0}
		report(frame)
	end
	local function damage(amount,frame)
		local s = current
		if not s then return end
		local bucket = floor((frame-s.start)/(5*fps))
		if bucket ~= s.bucket then s.bucket,s.damage = bucket,0 end
		s.damage = s.damage + amount
		s.peak = max(s.peak,floor(s.damage/5))
	end
	local function progress(points,index,x,z)
		if not current then return end
		local route = path(points)
		local p = route[index]
		if not p or p.len == 0 or route.length == 0 then return end
		local along = ((x-p.a.x)*p.dx+(z-p.a.z)*p.dz)/p.len
		local pct = floor(100*(p.start+min(p.len,max(0,along)))/route.length)
		current.furthest = max(current.furthest,pct)
	end
	local function vote(id,choice,frame)
		local s = current
		if not s or s.votes[id] or (choice ~= "easy" and choice ~= "tough") then return false end
		s.votes[id] = true
		s[choice] = s[choice]+1
		if id == "operator" then s.operator = 1 end
		report(frame)
		return true
	end
	local function finish(frame)
		report(frame)
		local s = current
		current = nil
		return s
	end
	return {begin=begin, damage=damage, progress=progress, report=report, vote=vote, finish=finish}
end

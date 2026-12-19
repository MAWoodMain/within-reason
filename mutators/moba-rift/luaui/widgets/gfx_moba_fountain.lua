function widget:GetInfo()
	return {
		name = "MOBA Fountain, Nexus & Turret Range FX",
		desc = "Draws LoL-style glowing fountain summoning circles, nexus ground halos, enemy turret range indicators, and subtle friendly ward rings.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -5,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetModOptions = Spring.GetModOptions
local spGetViewGeometry = Spring.GetViewGeometry
local spGetGroundHeight = Spring.GetGroundHeight
local spGetAllUnits = Spring.GetAllUnits
local spGetTeamUnits = Spring.GetTeamUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitAllyTeam = Spring.GetUnitAllyTeam
local spGetUnitIsDead = Spring.GetUnitIsDead
local spValidUnitID = Spring.ValidUnitID
local spIsUnitSelected = Spring.IsUnitSelected
local spGetLocalTeamID = Spring.GetLocalTeamID
local spGetLocalAllyTeamID = Spring.GetLocalAllyTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetMouseState = Spring.GetMouseState
local spTraceScreenRay = Spring.TraceScreenRay
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers

local glPushAttrib = gl.PushAttrib
local glPopAttrib = gl.PopAttrib
local glDepthTest = gl.DepthTest
local glDepthMask = gl.DepthMask
local glBlending = gl.Blending
local glColor = gl.Color
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_ALL_ATTRIB_BITS = GL.ALL_ATTRIB_BITS
local GL_SRC_ALPHA = GL.SRC_ALPHA
local GL_ONE_MINUS_SRC_ALPHA = GL.ONE_MINUS_SRC_ALPHA
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_LINE_STRIP = GL.LINE_STRIP
local GL_LINES = GL.LINES
local GL_TRIANGLE_STRIP = GL.TRIANGLE_STRIP
local GL_TRIANGLE_FAN = GL.TRIANGLE_FAN

local mathMax = math.max
local mathMin = math.min
local mathSin = math.sin
local mathCos = math.cos
local mathSqrt = math.sqrt
local mathAtan2 = math.atan2
local mathPi = math.pi
local stringSub = string.sub

--------------------------------------------------------------------------------
-- Constants & Palette
--------------------------------------------------------------------------------
local SIM_FPS = 30
local POLL_INTERVAL = 0.12

local FOUNTAIN_RING_SEGS = 64
local INNER_RING_SEGS = 48
local NEXUS_RING_SEGS = 48
local TURRET_RING_SEGS = 64
local WARD_RING_SEGS = 28
local PAD_RING_SEGS = 24
local MOSAIC_PANELS = 16
local SHIMMER_RING_SEGS = 40

local TURRET_WARN_DIST = 820
local WARD_RING_RADIUS = 36

local Y_OFF_BAND = 4.5
local Y_OFF_DAIS_FX = 6.2
local Y_OFF_LINE = 6.0
local Y_OFF_TURRET = 7.0
local Y_OFF_WARD = 5.0

local FALLBACK_LAYOUT = {
	fountainRadius = 460,
	turretRange = 540,
	sides = {
		[0] = {
			fountain = { x = 0.044, z = 0.956 },
			nexus = { x = 0.104, z = 0.896 },
		},
		[1] = {
			fountain = { x = 0.956, z = 0.044 },
			nexus = { x = 0.896, z = 0.104 },
		},
	},
}

local SIDE_COLORS = {
	[0] = { 0.25, 0.72, 1.00 }, -- Blue
	[1] = { 1.00, 0.28, 0.28 }, -- Red
}

local SIDE_MARBLE_TINTS = {
	[0] = { 0.14, 0.28, 0.52 }, -- Royal Blue inlaid marble
	[1] = { 0.48, 0.12, 0.16 }, -- Crimson inlaid marble
}

local COL_DARK_MARBLE = { 0.09, 0.11, 0.16 }
local COL_GOLD = { 0.98, 0.80, 0.35 }
local COL_SHOP_GOLD = { 1.00, 0.84, 0.34 }
local COL_HEAL_MOTE = { 0.62, 1.00, 0.82 }
local COL_AMBER = { 1.00, 0.72, 0.22 }
local COL_CRIMSON = { 1.00, 0.18, 0.18 }
local COL_WARD = { 0.18, 0.92, 0.85 }

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local vsx, vsy = 0, 0
local mapSizeX, mapSizeZ = 8192, 8192
local layout = FALLBACK_LAYOUT
local startTimer

local fountainRadius = 460
local turretRange = 540
local heightsRecached = false

local cachedFountains = {}
local cachedNexuses = {}
local turretDefIDs = {}
local wardDefID = nil

local pollAccum = POLL_INTERVAL
local nearbyTurrets = {}
local nearbyTurretCount = 0
local activeWards = {}
local activeWardCount = 0

local function isMobaMode()
	local opts = spGetModOptions and spGetModOptions() or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function groundY(x, z, yOff)
	local gy = (spGetGroundHeight and spGetGroundHeight(x, z)) or 0
	return gy + (yOff or 0)
end

local function buildRingSamples(cx, cz, radius, segments, yOff, phaseRad)
	local pts = {}
	local phase = phaseRad or 0
	for i = 0, segments - 1 do
		local ang = phase + (i / segments) * mathPi * 2
		local vx = cx + mathCos(ang) * radius
		local vz = cz + mathSin(ang) * radius
		pts[i + 1] = { x = vx, y = groundY(vx, vz, yOff), z = vz }
	end
	return pts
end

local function buildArcBandSamples(cx, cz, rIn, rOut, angStart, angEnd, steps, yOff)
	local inPts = {}
	local outPts = {}
	for i = 0, steps do
		local t = i / steps
		local ang = angStart + (angEnd - angStart) * t
		local ca, sa = mathCos(ang), mathSin(ang)
		local ix, iz = cx + ca * rIn, cz + sa * rIn
		local ox, oz = cx + ca * rOut, cz + sa * rOut
		inPts[i + 1] = { x = ix, y = groundY(ix, iz, yOff), z = iz }
		outPts[i + 1] = { x = ox, y = groundY(ox, oz, yOff), z = oz }
	end
	return inPts, outPts
end

local function buildConduitSamples(cx, cz, rStart, rEnd, ang, steps, yOff)
	local pts = {}
	local ca, sa = mathCos(ang), mathSin(ang)
	for i = 0, steps do
		local t = i / steps
		local r = rStart + (rEnd - rStart) * t
		local vx, vz = cx + ca * r, cz + sa * r
		pts[i + 1] = { x = vx, y = groundY(vx, vz, yOff), z = vz }
	end
	return pts
end

local function cacheStaticZones()
	cachedFountains = {}
	cachedNexuses = {}
	local sides = layout.sides or FALLBACK_LAYOUT.sides
	fountainRadius = tonumber(layout.fountainRadius) or 460
	turretRange = tonumber(layout.turretRange) or 540

	for side = 0, 1 do
		local sData = sides[side]
		local col = SIDE_COLORS[side]
		local marbleCol = SIDE_MARBLE_TINTS[side] or COL_DARK_MARBLE
		if sData and sData.fountain and sData.fountain.x and sData.fountain.z then
			local fx = sData.fountain.x * mapSizeX
			local fz = sData.fountain.z * mapSizeZ
			local fwdX = (side == 0) and 0.70710678 or -0.70710678
			local fwdZ = (side == 0) and -0.70710678 or 0.70710678
			if sData.nexus and sData.nexus.x and sData.nexus.z then
				local nx = sData.nexus.x * mapSizeX
				local nz = sData.nexus.z * mapSizeZ
				local vx, vz = nx - fx, nz - fz
				local len = mathSqrt(vx * vx + vz * vz)
				if len > 0.001 then
					fwdX, fwdZ = vx / len, vz / len
				end
			end
			local fwdAng = mathAtan2(fwdZ, fwdX)
			local octPhase = fwdAng + mathPi / 8.0

			-- Pre-cache tiled Sanctuary ground mosaic radial panels (r = 212..348 across terrace ramp)
			local mosaicPanels = {}
			local panelArc = (mathPi * 2) / MOSAIC_PANELS
			for i = 0, MOSAIC_PANELS - 1 do
				local a0 = fwdAng + i * panelArc + 0.015
				local a1 = fwdAng + (i + 1) * panelArc - 0.015
				local pIn, pOut = buildArcBandSamples(fx, fz, 214, 350, a0, a1, 3, Y_OFF_BAND - 1.2)
				mosaicPanels[i + 1] = {
					inPts = pIn,
					outPts = pOut,
					isTeam = (i % 2 == 0),
				}
			end

			-- 8 radiating arcane conduit lines extending from terrace rim (r = 242) to outer border (r = 460)
			local conduits = {}
			for i = 0, 7 do
				local ang = fwdAng + (i / 8) * mathPi * 2
				conduits[i + 1] = {
					pts = buildConduitSamples(fx, fz, 240, fountainRadius, ang, 8, Y_OFF_LINE),
					nodeRing = buildRingSamples(
						fx + mathCos(ang) * fountainRadius,
						fz + mathSin(ang) * fountainRadius,
						12, 12, Y_OFF_LINE + 0.4
					),
				}
			end

			-- 5 Iconic LoL Commander Summoning Pads in forward-facing semicircle arc (r = 112)
			local spawnPads = {}
			local padAnglesDeg = { -56, -28, 0, 28, 56 }
			for i = 1, #padAnglesDeg do
				local ang = fwdAng + padAnglesDeg[i] * (mathPi / 180)
				local px = fx + mathCos(ang) * 112
				local pz = fz + mathSin(ang) * 112
				spawnPads[i] = {
					x = px,
					y = groundY(px, pz, Y_OFF_DAIS_FX),
					z = pz,
					innerRing = buildRingSamples(px, pz, 20, PAD_RING_SEGS, Y_OFF_DAIS_FX),
					outerRing = buildRingSamples(px, pz, 26, PAD_RING_SEGS, Y_OFF_DAIS_FX),
					bandIn = buildRingSamples(px, pz, 11, PAD_RING_SEGS, Y_OFF_DAIS_FX - 0.5),
					bandOut = buildRingSamples(px, pz, 22, PAD_RING_SEGS, Y_OFF_DAIS_FX - 0.5),
				}
			end

			-- Twin Golden Shop Zone Flank Arcs (left & right alcoves around Shopkeeper pedestals)
			local shopArcs = {}
			for _, sign in ipairs({ -1, 1 }) do
				local a0 = fwdAng + sign * (52 * mathPi / 180)
				local a1 = fwdAng + sign * (126 * mathPi / 180)
				if a0 > a1 then
					a0, a1 = a1, a0
				end
				local sIn, sOut = buildArcBandSamples(fx, fz, 178, 244, a0, a1, 14, Y_OFF_DAIS_FX - 0.4)
				local oIn, oOut = buildArcBandSamples(fx, fz, fountainRadius, fountainRadius + 76, a0, a1, 14, Y_OFF_BAND - 0.3)
				shopArcs[#shopArcs + 1] = {
					innerIn = sIn,
					innerOut = sOut,
					outerIn = oIn,
					outerOut = oOut,
				}
			end

			cachedFountains[#cachedFountains + 1] = {
				side = side,
				x = fx,
				y = groundY(fx, fz, Y_OFF_LINE),
				z = fz,
				fwdAng = fwdAng,
				col = col,
				marbleCol = marbleCol,
				rotDir = (side == 0) and 1 or -1,
				-- Outer healing/shop border (r = 460) + subtle outer shop rim (r = 536)
				outerLine = buildRingSamples(fx, fz, fountainRadius, FOUNTAIN_RING_SEGS, Y_OFF_LINE),
				outerBandIn = buildRingSamples(fx, fz, fountainRadius - 32, FOUNTAIN_RING_SEGS, Y_OFF_BAND),
				outerBandOut = buildRingSamples(fx, fz, fountainRadius, FOUNTAIN_RING_SEGS, Y_OFF_BAND),
				outerInset = buildRingSamples(fx, fz, fountainRadius - 14, FOUNTAIN_RING_SEGS, Y_OFF_LINE),
				shopOuterLine = buildRingSamples(fx, fz, fountainRadius + 76, FOUNTAIN_RING_SEGS, Y_OFF_LINE - 0.5),
				shopOuterBandIn = buildRingSamples(fx, fz, fountainRadius + 4, FOUNTAIN_RING_SEGS, Y_OFF_BAND - 0.6),
				shopOuterBandOut = buildRingSamples(fx, fz, fountainRadius + 76, FOUNTAIN_RING_SEGS, Y_OFF_BAND - 0.6),
				-- Octagonal gilded terrace rim hugging the sculpted +16 elmo terrace edge (r = 246)
				terraceOctOuter = buildRingSamples(fx, fz, 248, 8, Y_OFF_LINE + 0.3, octPhase),
				terraceOctInner = buildRingSamples(fx, fz, 238, 8, Y_OFF_LINE + 0.3, octPhase),
				terraceRimIn = buildRingSamples(fx, fz, 224, 8, Y_OFF_BAND + 0.2, octPhase),
				terraceRimOut = buildRingSamples(fx, fz, 248, 8, Y_OFF_BAND + 0.2, octPhase),
				rampOuterRing = buildRingSamples(fx, fz, 350, FOUNTAIN_RING_SEGS, Y_OFF_LINE - 0.8),
				-- Mosaic, conduits, summoning pads, shop flank arcs
				mosaicPanels = mosaicPanels,
				conduits = conduits,
				spawnPads = spawnPads,
				shopArcs = shopArcs,
				-- Inner summoning floor rings on top of the marble dais
				summonOuter = buildRingSamples(fx, fz, 186, INNER_RING_SEGS, Y_OFF_DAIS_FX),
				summonMain = buildRingSamples(fx, fz, 172, INNER_RING_SEGS, Y_OFF_DAIS_FX),
				summonBandIn = buildRingSamples(fx, fz, 152, INNER_RING_SEGS, Y_OFF_DAIS_FX - 0.6),
				summonBandOut = buildRingSamples(fx, fz, 172, INNER_RING_SEGS, Y_OFF_DAIS_FX - 0.6),
				goldOuter = buildRingSamples(fx, fz, 90, INNER_RING_SEGS, Y_OFF_DAIS_FX),
				goldBandIn = buildRingSamples(fx, fz, 64, INNER_RING_SEGS, Y_OFF_DAIS_FX - 0.5),
				goldBandOut = buildRingSamples(fx, fz, 90, INNER_RING_SEGS, Y_OFF_DAIS_FX - 0.5),
				coreRing = buildRingSamples(fx, fz, 34, 32, Y_OFF_DAIS_FX),
			}
		end

		if sData and sData.nexus and sData.nexus.x and sData.nexus.z then
			local nx = sData.nexus.x * mapSizeX
			local nz = sData.nexus.z * mapSizeZ
			cachedNexuses[#cachedNexuses + 1] = {
				side = side,
				x = nx,
				y = groundY(nx, nz, Y_OFF_LINE),
				z = nz,
				col = col,
				rotDir = (side == 0) and -1 or 1,
				outerLine = buildRingSamples(nx, nz, 165, NEXUS_RING_SEGS, Y_OFF_LINE),
				outerBandIn = buildRingSamples(nx, nz, 128, NEXUS_RING_SEGS, Y_OFF_BAND),
				outerBandOut = buildRingSamples(nx, nz, 165, NEXUS_RING_SEGS, Y_OFF_BAND),
				innerGold = buildRingSamples(nx, nz, 118, NEXUS_RING_SEGS, Y_OFF_LINE),
			}
		end
	end
end

local function isCommanderDef(ud)
	local cp = ud and ud.customParams
	if not cp then
		return false
	end
	local val = cp.iscommander
	if val == nil or val == false then
		return false
	end
	local str = tostring(val)
	return str ~= "" and str ~= "0" and str ~= "false"
end

local function cacheUnitDefs()
	turretDefIDs = {}
	wardDefID = nil
	if UnitDefs then
		for defID, ud in pairs(UnitDefs) do
			if ud and type(ud.name) == "string" then
				if stringSub(ud.name, 1, 16) == "zzz_moba_turret_" then
					turretDefIDs[defID] = true
				elseif ud.name == "zzz_moba_ward" then
					wardDefID = defID
				end
			end
		end
	end
	if not wardDefID and UnitDefNames and UnitDefNames["zzz_moba_ward"] and UnitDefNames["zzz_moba_ward"].id then
		wardDefID = UnitDefNames["zzz_moba_ward"].id
	end
end

--------------------------------------------------------------------------------
-- Drawing Helpers
--------------------------------------------------------------------------------
local function drawCachedLineRing(pts, r, g, b, a, lineW)
	glLineWidth(lineW or 1.5)
	glColor(r, g, b, a)
	glBeginEnd(GL_LINE_LOOP, function()
		for i = 1, #pts do
			local p = pts[i]
			glVertex(p.x, p.y, p.z)
		end
	end)
end

local function drawCachedBand(inPts, outPts, ir, ig, ib, ia, or_, og, ob, oa)
	local n = #inPts
	glBeginEnd(GL_TRIANGLE_STRIP, function()
		for i = 1, n do
			local pi = inPts[i]
			local po = outPts[i]
			glColor(ir, ig, ib, ia)
			glVertex(pi.x, pi.y, pi.z)
			glColor(or_, og, ob, oa)
			glVertex(po.x, po.y, po.z)
		end
		local pi1 = inPts[1]
		local po1 = outPts[1]
		glColor(ir, ig, ib, ia)
		glVertex(pi1.x, pi1.y, pi1.z)
		glColor(or_, og, ob, oa)
		glVertex(po1.x, po1.y, po1.z)
	end)
end

local function drawCachedOpenBand(inPts, outPts, ir, ig, ib, ia, or_, og, ob, oa)
	local n = #inPts
	glBeginEnd(GL_TRIANGLE_STRIP, function()
		for i = 1, n do
			local pi = inPts[i]
			local po = outPts[i]
			glColor(ir, ig, ib, ia)
			glVertex(pi.x, pi.y, pi.z)
			glColor(or_, og, ob, oa)
			glVertex(po.x, po.y, po.z)
		end
	end)
end

local function drawCachedLineStrip(pts, r, g, b, a, lineW)
	glLineWidth(lineW or 1.5)
	glColor(r, g, b, a)
	glBeginEnd(GL_LINE_STRIP, function()
		for i = 1, #pts do
			local p = pts[i]
			glVertex(p.x, p.y, p.z)
		end
	end)
end

local function drawFountain(f, nowSec, pulse)
	local c = f.col
	local cr, cg, cb = c[1], c[2], c[3]
	local mc = f.marbleCol
	local mr, mg, mb = mc[1], mc[2], mc[3]

	-- 1. Tiled Sanctuary Ground Mosaic (r = 214..350 alternating dark marble & royal team stone)
	if f.mosaicPanels then
		for i = 1, #f.mosaicPanels do
			local p = f.mosaicPanels[i]
			if p.isTeam then
				drawCachedOpenBand(p.inPts, p.outPts, mr, mg, mb, 0.24, mr, mg, mb, 0.06)
			else
				drawCachedOpenBand(
					p.inPts, p.outPts,
					COL_DARK_MARBLE[1], COL_DARK_MARBLE[2], COL_DARK_MARBLE[3], 0.28,
					COL_DARK_MARBLE[1], COL_DARK_MARBLE[2], COL_DARK_MARBLE[3], 0.06
				)
			end
		end
	end
	drawCachedLineRing(f.rampOuterRing, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.22 + 0.08 * pulse, 1.3)

	-- 2. Octagonal Gilded Terrace Rim hugging sculpted +16 elmo plateau edge (r = 248)
	drawCachedBand(f.terraceRimIn, f.terraceRimOut, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.03, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.24 + 0.10 * pulse)
	drawCachedLineRing(f.terraceOctOuter, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.68 + 0.22 * pulse, 2.6)
	drawCachedLineRing(f.terraceOctInner, cr, cg, cb, 0.42 + 0.16 * pulse, 1.5)

	-- 3. 8 Radiating Arcane Conduit Lines extending from terrace rim to r = 460 outer healing/shop border
	if f.conduits then
		for i = 1, #f.conduits do
			local cond = f.conduits[i]
			drawCachedLineStrip(cond.pts, cr * 0.55 + COL_GOLD[1] * 0.45, cg * 0.55 + COL_GOLD[2] * 0.45, cb * 0.55 + COL_GOLD[3] * 0.45, 0.34 + 0.16 * pulse, 1.8)
			drawCachedLineRing(cond.nodeRing, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.48 + 0.20 * pulse, 1.6)
		end
	end

	-- 4. Golden Shop Zone Flank Arcs & Outer Shop Radius Halo (r = 460..536)
	drawCachedBand(f.shopOuterBandIn, f.shopOuterBandOut, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.09 + 0.04 * pulse, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.0)
	drawCachedLineRing(f.shopOuterLine, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.26 + 0.10 * pulse, 1.4)
	if f.shopArcs then
		for i = 1, #f.shopArcs do
			local arc = f.shopArcs[i]
			drawCachedOpenBand(arc.innerIn, arc.innerOut, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.04, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.26 + 0.12 * pulse)
			drawCachedOpenBand(arc.outerIn, arc.outerOut, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.16 + 0.06 * pulse, COL_SHOP_GOLD[1], COL_SHOP_GOLD[2], COL_SHOP_GOLD[3], 0.02)
		end
	end

	-- 5. Soft outer fountain healing boundary glow band + crisp ring (r = 460)
	drawCachedBand(f.outerBandIn, f.outerBandOut, cr, cg, cb, 0.0, cr, cg, cb, 0.20 + 0.08 * pulse)
	drawCachedLineRing(f.outerLine, cr, cg, cb, 0.58 + 0.22 * pulse, 2.8)
	drawCachedLineRing(f.outerInset, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.22 + 0.10 * pulse, 1.2)

	-- 6. Inner summoning circle on marble dais (r = 172) + companion gold trim (r = 186)
	drawCachedBand(f.summonBandIn, f.summonBandOut, cr, cg, cb, 0.02, cr, cg, cb, 0.24 + 0.08 * pulse)
	drawCachedLineRing(f.summonMain, cr, cg, cb, 0.68 + 0.18 * pulse, 2.2)
	drawCachedLineRing(f.summonOuter, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.38 + 0.14 * pulse, 1.3)

	-- 7. 5 Iconic LoL Commander Summoning Pads in forward semicircle arc (r = 112)
	if f.spawnPads then
		for i = 1, #f.spawnPads do
			local pad = f.spawnPads[i]
			local padPulse = 0.5 + 0.5 * mathSin(nowSec * 3.0 + i * 0.75)
			drawCachedBand(pad.bandIn, pad.bandOut, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.04, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.22 + 0.12 * padPulse)
			drawCachedLineRing(pad.innerRing, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.64 + 0.24 * padPulse, 1.9)
			drawCachedLineRing(pad.outerRing, cr, cg, cb, 0.34 + 0.14 * padPulse, 1.2)
		end
	end

	-- 8. 12 slowly rotating arcane chevron tick-marks pointing inward
	local baseRot = nowSec * 0.14 * f.rotDir
	local chevOuter = 168
	local chevMid = 142
	local chevSpread = 0.10
	glLineWidth(2.0)
	glColor(cr * 0.65 + COL_GOLD[1] * 0.35, cg * 0.65 + COL_GOLD[2] * 0.35, cb * 0.65 + COL_GOLD[3] * 0.35, 0.48 + 0.20 * pulse)
	glBeginEnd(GL_LINES, function()
		for i = 0, 11 do
			local ang = baseRot + (i / 12) * mathPi * 2
			local tipX = f.x + mathCos(ang) * chevMid
			local tipZ = f.z + mathSin(ang) * chevMid
			local tipY = groundY(tipX, tipZ, Y_OFF_DAIS_FX + 0.4)

			local aL = ang - chevSpread
			local lx = f.x + mathCos(aL) * chevOuter
			local lz = f.z + mathSin(aL) * chevOuter
			local ly = groundY(lx, lz, Y_OFF_DAIS_FX + 0.4)

			local aR = ang + chevSpread
			local rx = f.x + mathCos(aR) * chevOuter
			local rz = f.z + mathSin(aR) * chevOuter
			local ry = groundY(rx, rz, Y_OFF_DAIS_FX + 0.4)

			glVertex(lx, ly, lz)
			glVertex(tipX, tipY, tipZ)
			glVertex(tipX, tipY, tipZ)
			glVertex(rx, ry, rz)
		end
	end)

	-- 9. Soft golden inner Commander summoning ring (r = 90)
	drawCachedBand(f.goldBandIn, f.goldBandOut, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.03, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.26 + 0.12 * pulse)
	drawCachedLineRing(f.goldOuter, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.64 + 0.22 * pulse, 2.0)
	drawCachedLineRing(f.coreRing, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.34 + 0.14 * pulse, 1.3)

	-- 10. Animated Expanding Healing Shimmer Rings + Rising Healing Motes across the terrace
	for k = 0, 1 do
		local phase = ((nowSec * 0.24) + k * 0.5) % 1.0
		local shimmerR = 78 + phase * 265
		local shimmerAlpha = mathSin(phase * mathPi) * 0.34
		if shimmerAlpha > 0.02 then
			glLineWidth(1.8)
			glColor(
				cr * 0.45 + COL_HEAL_MOTE[1] * 0.55,
				cg * 0.45 + COL_HEAL_MOTE[2] * 0.55,
				cb * 0.45 + COL_HEAL_MOTE[3] * 0.55,
				shimmerAlpha
			)
			glBeginEnd(GL_LINE_LOOP, function()
				for i = 0, SHIMMER_RING_SEGS - 1 do
					local ang = (i / SHIMMER_RING_SEGS) * mathPi * 2
					local vx = f.x + mathCos(ang) * shimmerR
					local vz = f.z + mathSin(ang) * shimmerR
					glVertex(vx, groundY(vx, vz, Y_OFF_DAIS_FX + 0.6), vz)
				end
			end)
		end
	end

	-- Rising luminous healing motes gently drifting upward over the terrace
	glLineWidth(2.2)
	glBeginEnd(GL_LINES, function()
		for m = 1, 12 do
			local life = ((nowSec * 0.32) + (m * 0.173)) % 1.0
			local ang = f.fwdAng + (m * 2.39996) + nowSec * 0.12 * f.rotDir
			local rad = 60 + ((m * 37) % 165)
			local mx = f.x + mathCos(ang) * rad
			local mz = f.z + mathSin(ang) * rad
			local baseY = groundY(mx, mz, Y_OFF_DAIS_FX + 2.0) + life * 42.0
			local mAlpha = mathSin(life * mathPi) * 0.58
			if mAlpha > 0.02 then
				local isGold = (m % 3 == 0)
				if isGold then
					glColor(COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], mAlpha)
				else
					glColor(COL_HEAL_MOTE[1], COL_HEAL_MOTE[2], COL_HEAL_MOTE[3], mAlpha)
				end
				glVertex(mx, baseY, mz)
				glVertex(mx, baseY + 10.5, mz)
			end
		end
	end)
end

local function drawNexusHalo(n, nowSec, pulse)
	local c = n.col
	local cr, cg, cb = c[1], c[2], c[3]

	drawCachedBand(n.outerBandIn, n.outerBandOut, cr, cg, cb, 0.02, cr, cg, cb, 0.22 + 0.08 * pulse)
	drawCachedLineRing(n.outerLine, cr, cg, cb, 0.54 + 0.20 * pulse, 2.4)
	drawCachedLineRing(n.innerGold, COL_GOLD[1], COL_GOLD[2], COL_GOLD[3], 0.38 + 0.14 * pulse, 1.6)

	-- Slowly rotating 4 cardinal rune arcs framing the enlarged Nexus (arcRadius = 182)
	local rot = nowSec * 0.18 * n.rotDir
	local arcRadius = 182
	local halfSpan = 0.30
	local steps = 7
	glLineWidth(2.6)
	glColor(cr * 0.55 + COL_GOLD[1] * 0.45, cg * 0.55 + COL_GOLD[2] * 0.45, cb * 0.55 + COL_GOLD[3] * 0.45, 0.48 + 0.20 * pulse)
	for q = 0, 3 do
		local centerAng = rot + (q / 4) * mathPi * 2
		glBeginEnd(GL_LINE_STRIP, function()
			for s = 0, steps do
				local ang = centerAng - halfSpan + (s / steps) * (halfSpan * 2)
				local vx = n.x + mathCos(ang) * arcRadius
				local vz = n.z + mathSin(ang) * arcRadius
				glVertex(vx, groundY(vx, vz, Y_OFF_LINE + 0.5), vz)
			end
		end)
	end
end

local function drawTurretRangeRing(t, pulse)
	local r = turretRange
	local cx, cz = t.x, t.z
	local cr, cg, cb
	local alphaLine, alphaBand, alphaFloor, lineW

	if t.inRange then
		cr, cg, cb = COL_CRIMSON[1], COL_CRIMSON[2], COL_CRIMSON[3]
		alphaLine = 0.72 + 0.26 * pulse
		alphaBand = 0.26 + 0.12 * pulse
		alphaFloor = 0.055 + 0.025 * pulse
		lineW = 3.2
	else
		local prox = mathMax(0, mathMin(1, (TURRET_WARN_DIST - t.dist) / (TURRET_WARN_DIST - r)))
		cr, cg, cb = COL_AMBER[1], COL_AMBER[2], COL_AMBER[3]
		alphaLine = 0.28 + 0.42 * prox
		alphaBand = 0.06 + 0.12 * prox
		alphaFloor = 0.0
		lineW = 2.0
	end

	-- Optional subtle floor wash when Commander steps inside range
	if alphaFloor > 0 then
		glBeginEnd(GL_TRIANGLE_FAN, function()
			glColor(cr, cg, cb, alphaFloor)
			glVertex(cx, groundY(cx, cz, Y_OFF_BAND), cz)
			glColor(cr, cg, cb, alphaFloor * 0.65)
			for i = 0, TURRET_RING_SEGS do
				local ang = (i / TURRET_RING_SEGS) * mathPi * 2
				local vx = cx + mathCos(ang) * r
				local vz = cz + mathSin(ang) * r
				glVertex(vx, groundY(vx, vz, Y_OFF_BAND), vz)
			end
		end)
	end

	-- Soft inner warning band
	local bandW = t.inRange and 26 or 18
	local rIn = r - bandW
	glBeginEnd(GL_TRIANGLE_STRIP, function()
		for i = 0, TURRET_RING_SEGS do
			local ang = (i / TURRET_RING_SEGS) * mathPi * 2
			local ca, sa = mathCos(ang), mathSin(ang)
			local ix, iz = cx + ca * rIn, cz + sa * rIn
			local ox, oz = cx + ca * r, cz + sa * r
			glColor(cr, cg, cb, 0.0)
			glVertex(ix, groundY(ix, iz, Y_OFF_BAND + 0.5), iz)
			glColor(cr, cg, cb, alphaBand)
			glVertex(ox, groundY(ox, oz, Y_OFF_BAND + 0.5), oz)
		end
	end)

	-- Crisp terrain-following outer ring
	glLineWidth(lineW)
	glColor(cr, cg, cb, alphaLine)
	glBeginEnd(GL_LINE_LOOP, function()
		for i = 0, TURRET_RING_SEGS - 1 do
			local ang = (i / TURRET_RING_SEGS) * mathPi * 2
			local vx = cx + mathCos(ang) * r
			local vz = cz + mathSin(ang) * r
			glVertex(vx, groundY(vx, vz, Y_OFF_TURRET), vz)
		end
	end)
end

local function drawWardRing(w, pulse)
	local cx, cz = w.x, w.z
	local r = WARD_RING_RADIUS
	local alpha = w.highlighted and (0.72 + 0.20 * pulse) or (0.34 + 0.12 * pulse)
	local lineW = w.highlighted and 2.2 or 1.4

	glBeginEnd(GL_TRIANGLE_FAN, function()
		glColor(COL_WARD[1], COL_WARD[2], COL_WARD[3], alpha * 0.18)
		glVertex(cx, groundY(cx, cz, Y_OFF_WARD - 0.5), cz)
		glColor(COL_WARD[1], COL_WARD[2], COL_WARD[3], 0.02)
		for i = 0, WARD_RING_SEGS do
			local ang = (i / WARD_RING_SEGS) * mathPi * 2
			local vx = cx + mathCos(ang) * r
			local vz = cz + mathSin(ang) * r
			glVertex(vx, groundY(vx, vz, Y_OFF_WARD - 0.5), vz)
		end
	end)

	glLineWidth(lineW)
	glColor(COL_WARD[1], COL_WARD[2], COL_WARD[3], alpha)
	glBeginEnd(GL_LINE_LOOP, function()
		for i = 0, WARD_RING_SEGS - 1 do
			local ang = (i / WARD_RING_SEGS) * mathPi * 2
			local vx = cx + mathCos(ang) * r
			local vz = cz + mathSin(ang) * r
			glVertex(vx, groundY(vx, vz, Y_OFF_WARD), vz)
		end
	end)
end

--------------------------------------------------------------------------------
-- State Polling
--------------------------------------------------------------------------------
local function getHoveredUnitID()
	if not spGetMouseState or not spTraceScreenRay then
		return nil
	end
	local mx, my = spGetMouseState()
	if not mx or not my then
		return nil
	end
	local kind, data = spTraceScreenRay(mx, my)
	if kind == "unit" then
		return data
	end
	return nil
end

local function isUnitAlive(uid)
	if spValidUnitID and not spValidUnitID(uid) then
		return false
	end
	if spGetUnitIsDead and spGetUnitIsDead(uid) then
		return false
	end
	return true
end

local function refreshDynamicEntities()
	nearbyTurretCount = 0
	activeWardCount = 0

	if not spGetUnitDefID or not spGetUnitPosition then
		return
	end

	local isSpec = spGetSpectatingState and select(1, spGetSpectatingState()) or false
	local myTeamID = spGetLocalTeamID and spGetLocalTeamID() or -1
	local myAllyTeamID = spGetLocalAllyTeamID and spGetLocalAllyTeamID() or nil
	local hoveredUID = getHoveredUnitID()

	-- 1. Locate local player's living Commander(s)
	local commanders = nil
	if not isSpec and myTeamID and myTeamID >= 0 and spGetTeamUnits and UnitDefs then
		local myUnits = spGetTeamUnits(myTeamID)
		if myUnits then
			for i = 1, #myUnits do
				local uid = myUnits[i]
				if isUnitAlive(uid) then
					local udid = spGetUnitDefID(uid)
					local ud = udid and UnitDefs[udid]
					if isCommanderDef(ud) then
						local cx, _, cz = spGetUnitPosition(uid)
						if cx and cz then
							if not commanders then
								commanders = {}
							end
							commanders[#commanders + 1] = { x = cx, z = cz }
						end
					end
				end
			end
		end
	end

	if not spGetAllUnits then
		return
	end
	local allUnits = spGetAllUnits()
	if not allUnits then
		return
	end

	-- 2. Scan enemy MOBA turrets near Commander(s) and active friendly Wards
	local warnSq = TURRET_WARN_DIST * TURRET_WARN_DIST
	for i = 1, #allUnits do
		local uid = allUnits[i]
		if isUnitAlive(uid) then
			local udid = spGetUnitDefID(uid)
			if udid then
				-- Enemy turret proximity ring
				if commanders and turretDefIDs[udid] and myAllyTeamID ~= nil and spGetUnitAllyTeam then
					local uAlly = spGetUnitAllyTeam(uid)
					if uAlly ~= nil and uAlly ~= myAllyTeamID then
						local tx, ty, tz = spGetUnitPosition(uid)
						if tx and tz then
							local bestSq = warnSq + 1
							for c = 1, #commanders do
								local cmd = commanders[c]
								local dx = tx - cmd.x
								local dz = tz - cmd.z
								local dSq = dx * dx + dz * dz
								if dSq < bestSq then
									bestSq = dSq
								end
							end
							if bestSq <= warnSq then
								local dist = mathSqrt(bestSq)
								nearbyTurretCount = nearbyTurretCount + 1
								local entry = nearbyTurrets[nearbyTurretCount]
								if not entry then
									entry = { x = 0, y = 0, z = 0, dist = 0, inRange = false }
									nearbyTurrets[nearbyTurretCount] = entry
								end
								entry.x = tx
								entry.y = ty or 0
								entry.z = tz
								entry.dist = dist
								entry.inRange = (dist <= turretRange)
							end
						end
					end
				end

				-- Subtle cyan ring around active friendly Wards
				if wardDefID and udid == wardDefID and spGetUnitAllyTeam then
					local uAlly = spGetUnitAllyTeam(uid)
					local showWard = isSpec or (myAllyTeamID ~= nil and uAlly == myAllyTeamID)
					if showWard then
						local wx, _, wz = spGetUnitPosition(uid)
						if wx and wz then
							local selected = spIsUnitSelected and spIsUnitSelected(uid) or false
							activeWardCount = activeWardCount + 1
							local entry = activeWards[activeWardCount]
							if not entry then
								entry = { x = 0, z = 0, highlighted = false }
								activeWards[activeWardCount] = entry
							end
							entry.x = wx
							entry.z = wz
							entry.highlighted = selected or (uid == hoveredUID)
						end
					end
				end
			end
		end
	end
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
local function updateGeometry()
	if spGetViewGeometry then
		vsx, vsy = spGetViewGeometry()
	end
end

function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	startTimer = spGetTimer and spGetTimer() or nil
	heightsRecached = false
	mapSizeX = (Game and Game.mapSizeX) or 8192
	mapSizeZ = (Game and Game.mapSizeZ) or 8192
	if VFS and VFS.Include then
		local ok, loaded = pcall(VFS.Include, "luarules/configs/moba_rift_layout.lua")
		if ok and type(loaded) == "table" then
			layout = loaded
		end
	end
	updateGeometry()
	cacheStaticZones()
	cacheUnitDefs()
	refreshDynamicEntities()
end

function widget:ViewResize()
	updateGeometry()
end

function widget:Update(dt)
	if not heightsRecached and spGetGameFrame then
		local curFrame = spGetGameFrame() or 0
		if curFrame >= 2 then
			heightsRecached = true
			cacheStaticZones()
		end
	end
	pollAccum = pollAccum + (dt or 0)
	if pollAccum >= POLL_INTERVAL then
		pollAccum = 0
		if not wardDefID and UnitDefNames and UnitDefNames["zzz_moba_ward"] then
			cacheUnitDefs()
		end
		refreshDynamicEntities()
	end
end

function widget:DrawWorldPreUnit()
	if not gl or not glBeginEnd or not glVertex or not glColor then
		return
	end
	if not vsx or not vsy or vsx <= 0 or vsy <= 0 then
		return
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if not heightsRecached and curFrame >= 2 then
		heightsRecached = true
		cacheStaticZones()
	end
	local nowSec = (startTimer and spDiffTimers and spGetTimer)
		and spDiffTimers(spGetTimer(), startTimer)
		or (curFrame / SIM_FPS)
	local pulse = 0.5 + 0.5 * mathSin(nowSec * 3.2)
	local fastPulse = 0.5 + 0.5 * mathSin(nowSec * 6.5)

	if glPushAttrib and GL_ALL_ATTRIB_BITS then
		glPushAttrib(GL_ALL_ATTRIB_BITS)
	end
	if glDepthTest then
		glDepthTest(true)
	end
	if glDepthMask then
		glDepthMask(false)
	end
	if glBlending and GL_SRC_ALPHA and GL_ONE_MINUS_SRC_ALPHA then
		glBlending(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA)
	end

	-- 1. Fountain Healing Zones & Summoning Circles
	for i = 1, #cachedFountains do
		drawFountain(cachedFountains[i], nowSec, pulse)
	end

	-- 2. Monumental Nexus Ground Halos
	for i = 1, #cachedNexuses do
		drawNexusHalo(cachedNexuses[i], nowSec, pulse)
	end

	-- 3. Enemy Turret Range Indicators (Amber approaching, pulsing Crimson inside)
	for i = 1, nearbyTurretCount do
		drawTurretRangeRing(nearbyTurrets[i], fastPulse)
	end

	-- 4. Subtle Friendly Ward Ground Rings
	for i = 1, activeWardCount do
		drawWardRing(activeWards[i], pulse)
	end

	glLineWidth(1)
	glColor(1, 1, 1, 1)
	if glDepthMask then
		glDepthMask(true)
	end
	if glDepthTest then
		glDepthTest(false)
	end
	if glPopAttrib and GL_ALL_ATTRIB_BITS then
		glPopAttrib()
	end
end

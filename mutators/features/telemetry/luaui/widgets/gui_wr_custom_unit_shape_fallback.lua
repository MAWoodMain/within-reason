function widget:GetInfo()
	return {
		name = "Within Reason Custom UnitShape GL4 Fallback",
		desc = "Renders translucent unit/building ghosts via gl.UnitShape for custom-textured UnitDefs not present in BAR's hardcoded DrawUnitShapeGL4 tex1 VBO buckets.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -5000,
		hidden = true,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized APIs (guarded for headless mode)
--------------------------------------------------------------------------------
local spGetMyTeamID = Spring and (Spring.GetMyTeamID or Spring.GetLocalTeamID)
local spIsSphereInView = Spring and Spring.IsSphereInView

local glPushMatrix = gl and gl.PushMatrix
local glPopMatrix = gl and gl.PopMatrix
local glTranslate = gl and gl.Translate
local glRotate = gl and gl.Rotate
local glBlending = gl and gl.Blending
local glColor = gl and gl.Color
local glDepthTest = gl and gl.DepthTest
local glUnitShape = gl and gl.UnitShape

local GL_SRC_ALPHA = GL and GL.SRC_ALPHA
local GL_ONE_MINUS_SRC_ALPHA = GL and GL.ONE_MINUS_SRC_ALPHA

local mathMax = math.max
local mathMin = math.min
local mathPi = math.pi
local RAD_TO_DEG = 180.0 / mathPi
local stringLower = string.lower

--------------------------------------------------------------------------------
-- Stock BAR DrawUnitShapeGL4 Supported tex1 Buckets
-- Matches `tex1ToVBO` in BAR's `luaui/widgets/gfx_drawunitshape_gl4.lua`.
--------------------------------------------------------------------------------
local SUPPORTED_STOCK_TEX1 = {
	["arm_color.dds"] = true,
	["cor_color.dds"] = true,
	["leg_color.dds"] = true,
	["legmech_color.dds"] = true,
}

--------------------------------------------------------------------------------
-- Wrapper & Fallback Instance State
--------------------------------------------------------------------------------
local origDrawUnitShapeGL4 = nil
local origStopDrawUnitShapeGL4 = nil
local origStopDrawAll = nil
local isWrapped = false

local nextFallbackID = -1
local fallbackShapes = {}
local fallbackCount = 0
local supportedCache = {}
local radiusCache = {}

local function isFallbackID(id)
	return type(id) == "number" and id < 0
end

local function isSupportedByStockGL4(unitDefID)
	if unitDefID == nil then
		return false
	end
	local cached = supportedCache[unitDefID]
	if cached ~= nil then
		return cached
	end
	local ud = UnitDefs and UnitDefs[unitDefID]
	local tex1 = ud and ud.model and ud.model.textures and ud.model.textures.tex1
	local ok = (type(tex1) == "string") and (SUPPORTED_STOCK_TEX1[stringLower(tex1)] == true) or false
	supportedCache[unitDefID] = ok
	return ok
end

local function getUnitCullRadius(unitDefID)
	local cached = radiusCache[unitDefID]
	if cached ~= nil then
		return cached
	end
	local ud = UnitDefs and UnitDefs[unitDefID]
	local r = tonumber(ud and ud.radius) or 64
	if r < 32 then
		r = 32
	end
	radiusCache[unitDefID] = r
	return r
end

local function normalizeTeamID(teamID)
	local tid = tonumber(teamID)
	if tid ~= nil and tid >= 0 and tid < 255 then
		return tid
	end
	if spGetMyTeamID then
		local myTid = spGetMyTeamID()
		if type(myTid) == "number" and myTid >= 0 then
			return myTid
		end
	end
	return 0
end

local function removeFallbackShape(id)
	local existing = fallbackShapes[id]
	if not existing then
		return nil
	end
	fallbackShapes[id] = nil
	fallbackCount = mathMax(0, fallbackCount - 1)
	return existing.ownerID
end

local function clearAllFallbackShapes()
	fallbackShapes = {}
	fallbackCount = 0
end

--------------------------------------------------------------------------------
-- Wrapped WG.DrawUnitShapeGL4 / StopDrawUnitShapeGL4 / StopDrawAll
--------------------------------------------------------------------------------
local function wrappedDrawUnitShapeGL4(
	unitDefID,
	px,
	py,
	pz,
	rotationY,
	alpha,
	teamID,
	teamcoloroverride,
	highlight,
	updateID,
	ownerID
)
	if isSupportedByStockGL4(unitDefID) then
		local stockUpdateID = updateID
		if isFallbackID(stockUpdateID) then
			removeFallbackShape(stockUpdateID)
			stockUpdateID = nil
		end
		if origDrawUnitShapeGL4 then
			return origDrawUnitShapeGL4(
				unitDefID,
				px,
				py,
				pz,
				rotationY,
				alpha,
				teamID,
				teamcoloroverride,
				highlight,
				stockUpdateID,
				ownerID
			)
		end
		return nil
	end

	-- Guard invalid UnitDefID cleanly without spamming stock GL4 errors
	if not (UnitDefs and UnitDefs[unitDefID]) then
		return nil
	end

	local nx = tonumber(px)
	local ny = tonumber(py)
	local nz = tonumber(pz)
	if nx == nil or ny == nil or nz == nil then
		return nil
	end

	local id
	if isFallbackID(updateID) then
		id = updateID
	else
		if updateID ~= nil and origStopDrawUnitShapeGL4 then
			pcall(origStopDrawUnitShapeGL4, updateID)
		end
		id = nextFallbackID
		nextFallbackID = nextFallbackID - 1
	end

	local prev = fallbackShapes[id]
	local resolvedOwner = ownerID
	if resolvedOwner == nil and prev then
		resolvedOwner = prev.ownerID
	end

	local a = tonumber(alpha)
	if a == nil then
		a = 0.5
	else
		a = mathMax(0.0, mathMin(1.0, a))
	end

	local rot = tonumber(rotationY) or 0
	local entry = {
		unitDefID = unitDefID,
		px = nx,
		py = ny,
		pz = nz,
		rotationY = rot,
		alpha = a,
		teamID = normalizeTeamID(teamID),
		ownerID = resolvedOwner,
		radius = getUnitCullRadius(unitDefID),
	}

	if not prev then
		fallbackCount = fallbackCount + 1
	end
	fallbackShapes[id] = entry
	return id
end

local function wrappedStopDrawUnitShapeGL4(uniqueID)
	if uniqueID == nil then
		return nil
	end
	if isFallbackID(uniqueID) then
		return removeFallbackShape(uniqueID)
	end
	if origStopDrawUnitShapeGL4 then
		return origStopDrawUnitShapeGL4(uniqueID)
	end
	return nil
end

local function wrappedStopDrawAll(ownerID)
	local removedFallback = 0
	if fallbackCount > 0 then
		if ownerID == nil then
			removedFallback = fallbackCount
			clearAllFallbackShapes()
		else
			local toDelete = {}
			for id, entry in pairs(fallbackShapes) do
				if entry.ownerID == ownerID then
					toDelete[#toDelete + 1] = id
				end
			end
			for i = 1, #toDelete do
				if fallbackShapes[toDelete[i]] then
					fallbackShapes[toDelete[i]] = nil
					fallbackCount = mathMax(0, fallbackCount - 1)
					removedFallback = removedFallback + 1
				end
			end
		end
	end

	local removedStock = 0
	if origStopDrawAll then
		local count = origStopDrawAll(ownerID)
		if type(count) == "number" then
			removedStock = count
		end
	end
	return removedStock + removedFallback
end

local function installWrappers()
	if not WG or type(WG.DrawUnitShapeGL4) ~= "function" then
		if isWrapped then
			origDrawUnitShapeGL4 = nil
			origStopDrawUnitShapeGL4 = nil
			origStopDrawAll = nil
			isWrapped = false
			clearAllFallbackShapes()
		end
		return false
	end

	if isWrapped and WG.DrawUnitShapeGL4 == wrappedDrawUnitShapeGL4 then
		return true
	end

	origDrawUnitShapeGL4 = WG.DrawUnitShapeGL4
	origStopDrawUnitShapeGL4 = WG.StopDrawUnitShapeGL4
	origStopDrawAll = WG.StopDrawAll

	WG.DrawUnitShapeGL4 = wrappedDrawUnitShapeGL4
	WG.StopDrawUnitShapeGL4 = wrappedStopDrawUnitShapeGL4
	WG.StopDrawAll = wrappedStopDrawAll
	isWrapped = true
	return true
end

local function restoreWrappers()
	if isWrapped and WG then
		if WG.DrawUnitShapeGL4 == wrappedDrawUnitShapeGL4 then
			WG.DrawUnitShapeGL4 = origDrawUnitShapeGL4
		end
		if WG.StopDrawUnitShapeGL4 == wrappedStopDrawUnitShapeGL4 then
			WG.StopDrawUnitShapeGL4 = origStopDrawUnitShapeGL4
		end
		if WG.StopDrawAll == wrappedStopDrawAll then
			WG.StopDrawAll = origStopDrawAll
		end
	end
	origDrawUnitShapeGL4 = nil
	origStopDrawUnitShapeGL4 = nil
	origStopDrawAll = nil
	isWrapped = false
	clearAllFallbackShapes()
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	installWrappers()
end

function widget:Update()
	if not WG then
		return
	end
	if isWrapped then
		if WG.DrawUnitShapeGL4 ~= wrappedDrawUnitShapeGL4 then
			installWrappers()
		end
	elseif type(WG.DrawUnitShapeGL4) == "function" then
		installWrappers()
	end
end

function widget:DrawWorld()
	if fallbackCount <= 0 or not glUnitShape or not glPushMatrix or not glPopMatrix or not glTranslate then
		return
	end

	if glDepthTest then
		glDepthTest(true)
	end
	if glBlending and GL_SRC_ALPHA and GL_ONE_MINUS_SRC_ALPHA then
		glBlending(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA)
	end

	for _, entry in pairs(fallbackShapes) do
		if not spIsSphereInView or spIsSphereInView(entry.px, entry.py, entry.pz, entry.radius) then
			glPushMatrix()
			glTranslate(entry.px, entry.py, entry.pz)
			if glRotate and entry.rotationY ~= 0 then
				glRotate(entry.rotationY * RAD_TO_DEG, 0, 1, 0)
			end
			if glColor then
				glColor(1.0, 1.0, 1.0, entry.alpha)
			end
			glUnitShape(entry.unitDefID, entry.teamID, false, true, false)
			glPopMatrix()
		end
	end

	if glColor then
		glColor(1.0, 1.0, 1.0, 1.0)
	end
	if glBlending and GL_SRC_ALPHA and GL_ONE_MINUS_SRC_ALPHA then
		glBlending(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA)
	end
	if glDepthTest then
		glDepthTest(false)
	end
end

function widget:Shutdown()
	restoreWrappers()
end

function widget:GetInfo()
    return {
        name    = "WithinReasonAIWorker",
        desc    = "Attaches assigned Skirmish AIs via /aicontrol once targetFrame is reached in Within Reason",
        author  = "within-reason",
        date    = "2026",
        license = "GPL v2",
        layer   = 0,
        enabled = true,
    }
end

--------------------------------------------------------------------------------
-- Minimal self-contained JSON decoder (no reliance on external LuaUI globals)
--------------------------------------------------------------------------------

local function decodeJSON(str)
    local pos = 1
    local len = #str

    local function skipWS()
        while pos <= len do
            local b = str:byte(pos)
            if b == 32 or b == 9 or b == 10 or b == 13 then
                pos = pos + 1
            else
                break
            end
        end
    end

    local parseValue

    local function parseString()
        pos = pos + 1 -- skip opening '"'
        local out = {}
        while pos <= len do
            local ch = str:sub(pos, pos)
            if ch == '"' then
                pos = pos + 1
                return table.concat(out)
            elseif ch == "\\" then
                pos = pos + 1
                local esc = str:sub(pos, pos)
                if esc == '"' or esc == "\\" or esc == "/" then
                    out[#out + 1] = esc
                elseif esc == "b" then
                    out[#out + 1] = "\b"
                elseif esc == "f" then
                    out[#out + 1] = "\f"
                elseif esc == "n" then
                    out[#out + 1] = "\n"
                elseif esc == "r" then
                    out[#out + 1] = "\r"
                elseif esc == "t" then
                    out[#out + 1] = "\t"
                elseif esc == "u" then
                    local hex = str:sub(pos + 1, pos + 4)
                    local code = tonumber(hex, 16)
                    if code and code < 128 then
                        out[#out + 1] = string.char(code)
                    end
                    pos = pos + 4
                else
                    out[#out + 1] = esc
                end
                pos = pos + 1
            else
                out[#out + 1] = ch
                pos = pos + 1
            end
        end
        return nil, "unterminated string"
    end

    local function parseNumber()
        local startPos = pos
        local sub = str:sub(pos)
        local numStr = sub:match("^-?%d+%.?%d*[eE]?[+-]?%d*")
        if not numStr or #numStr == 0 then
            return nil, "invalid number at pos " .. tostring(startPos)
        end
        pos = pos + #numStr
        local val = tonumber(numStr)
        if not val then
            return nil, "failed tonumber at pos " .. tostring(startPos)
        end
        return val
    end

    local function parseArray()
        pos = pos + 1 -- skip '['
        local arr = {}
        skipWS()
        if str:sub(pos, pos) == "]" then
            pos = pos + 1
            return arr
        end
        while pos <= len do
            skipWS()
            local val, err = parseValue()
            if err then
                return nil, err
            end
            arr[#arr + 1] = val
            skipWS()
            local ch = str:sub(pos, pos)
            if ch == "," then
                pos = pos + 1
            elseif ch == "]" then
                pos = pos + 1
                return arr
            else
                return nil, "expected ',' or ']' in array at pos " .. tostring(pos)
            end
        end
        return nil, "unterminated array"
    end

    local function parseObject()
        pos = pos + 1 -- skip '{'
        local obj = {}
        skipWS()
        if str:sub(pos, pos) == "}" then
            pos = pos + 1
            return obj
        end
        while pos <= len do
            skipWS()
            if str:sub(pos, pos) ~= '"' then
                return nil, "expected string key at pos " .. tostring(pos)
            end
            local key, kerr = parseString()
            if kerr then
                return nil, kerr
            end
            skipWS()
            if str:sub(pos, pos) ~= ":" then
                return nil, "expected ':' at pos " .. tostring(pos)
            end
            pos = pos + 1
            skipWS()
            local val, verr = parseValue()
            if verr then
                return nil, verr
            end
            obj[key] = val
            skipWS()
            local ch = str:sub(pos, pos)
            if ch == "," then
                pos = pos + 1
            elseif ch == "}" then
                pos = pos + 1
                return obj
            else
                return nil, "expected ',' or '}' in object at pos " .. tostring(pos)
            end
        end
        return nil, "unterminated object"
    end

    parseValue = function()
        skipWS()
        local ch = str:sub(pos, pos)
        if ch == '"' then
            return parseString()
        elseif ch == "{" then
            return parseObject()
        elseif ch == "[" then
            return parseArray()
        elseif ch == "t" and str:sub(pos, pos + 3) == "true" then
            pos = pos + 4
            return true
        elseif ch == "f" and str:sub(pos, pos + 4) == "false" then
            pos = pos + 5
            return false
        elseif ch == "n" and str:sub(pos, pos + 3) == "null" then
            pos = pos + 4
            return nil
        else
            return parseNumber()
        end
    end

    local result, err = parseValue()
    if err then
        return nil, err
    end
    return result, nil
end

--------------------------------------------------------------------------------
-- Worker state & attachment logic
--------------------------------------------------------------------------------

local CONFIG_PATHS = {
    "LuaUI/Config/within_reason_worker.json",
    "LuaUI/within_reason_worker.json",
    "within_reason_worker.json",
    "LuaUI/Config/bar_resume_worker.json",
    "LuaUI/bar_resume_worker.json",
    "bar_resume_worker.json",
}

local targetFrame = nil
local assignments = {}
local allDone = false

local function sanitizeToken(s)
    if type(s) ~= "string" then
        return ""
    end
    return (s:gsub("%s+", "_"))
end

local function tryAttachAssignments()
    if allDone or targetFrame == nil then
        return
    end

    local frame = Spring.GetGameFrame()
    if frame < targetFrame then
        return
    end

    local myPlayerID = Spring.GetMyPlayerID()
    local myAllyTeamID = Spring.GetMyAllyTeamID()
    local cheating = Spring.IsCheatingEnabled and Spring.IsCheatingEnabled() or false
    local remaining = 0

    for i = 1, #assignments do
        local entry = assignments[i]
        if entry.status == "pending" then
            local teamId = entry.teamId
            local _, leader, isDead, isAI, _, teamAllyTeam = Spring.GetTeamInfo(teamId, false)

            if isDead then
                entry.status = "skipped"
                if Spring.SendLuaUIMsg then
                    Spring.SendLuaUIMsg("BAR_RESUME_AI_SKIP:" .. tostring(teamId))
                end
                Spring.Echo(string.format(
                    "[WithinReasonAIWorker] skipped dead team=%d frame=%d",
                    teamId, frame
                ))
            elseif isAI then
                entry.status = "done"
                Spring.Echo(string.format(
                    "[WithinReasonAIWorker] team=%d already has AI frame=%d",
                    teamId, frame
                ))
            elseif (leader == myPlayerID) or (cheating and teamAllyTeam == myAllyTeamID) then
                local aiShort = sanitizeToken(entry.aiShortName)
                local aiVer = sanitizeToken(entry.aiVersion)
                local aiName = sanitizeToken(entry.name)

                local cmd = string.format("aicontrol %d %s", teamId, aiShort)
                if aiVer ~= "" then
                    cmd = cmd .. " " .. aiVer
                    if aiName ~= "" then
                        cmd = cmd .. " " .. aiName
                    end
                end

                Spring.SendCommands(cmd)
                entry.status = "attached"
                Spring.Echo(string.format(
                    "[WithinReasonAIWorker] attached team=%d ai=%s version=%s name=%s frame=%d cmd=%s",
                    teamId, aiShort, aiVer, aiName, frame, cmd
                ))
            else
                remaining = remaining + 1
            end
        end
    end

    if remaining == 0 then
        allDone = true
        Spring.Echo(string.format(
            "[WithinReasonAIWorker] all assignments processed frame=%d count=%d",
            frame, #assignments
        ))
    end
end

function widget:Initialize()
    local raw = nil
    local loadedPath = nil
    for i = 1, #CONFIG_PATHS do
        local candidate = CONFIG_PATHS[i]
        local data = VFS.LoadFile(candidate, VFS.RAW)
        if data and #data > 0 then
            raw = data
            loadedPath = candidate
            break
        end
    end

    if not raw then
        Spring.Echo("[WithinReasonAIWorker] ERROR: could not read worker config from any of: " .. table.concat(CONFIG_PATHS, ", "))
        allDone = true
        return
    end

    local cfg, err = decodeJSON(raw)
    if not cfg or type(cfg) ~= "table" then
        Spring.Echo("[WithinReasonAIWorker] ERROR: failed to parse " .. loadedPath .. ": " .. tostring(err))
        allDone = true
        return
    end

    if type(cfg.targetFrame) ~= "number" or type(cfg.assignments) ~= "table" then
        Spring.Echo("[WithinReasonAIWorker] ERROR: invalid config schema in " .. loadedPath)
        allDone = true
        return
    end

    targetFrame = math.floor(cfg.targetFrame)
    assignments = {}
    for i = 1, #cfg.assignments do
        local a = cfg.assignments[i]
        if type(a) == "table" and type(a.teamId) == "number" and type(a.aiShortName) == "string" and #a.aiShortName > 0 then
            -- Older servers may send options. Recoil's /aicontrol only takes
            -- a team, AI, version and name. Avoid logging player-supplied values.
            if type(a.options) == "table" and next(a.options) then
                Spring.Echo("[WithinReasonAIWorker] replay takeover uses default AI options")
            end
            assignments[#assignments + 1] = {
                teamId      = math.floor(a.teamId),
                aiShortName = a.aiShortName,
                aiVersion   = (type(a.aiVersion) == "string") and a.aiVersion or "",
                name        = (type(a.name) == "string") and a.name or "",
                status      = "pending",
            }
        end
    end

    allDone = (#assignments == 0)
    Spring.Echo(string.format(
        "[WithinReasonAIWorker] initialized path=%s targetFrame=%d assignments=%d",
        loadedPath, targetFrame, #assignments
    ))
end

function widget:Update()
    tryAttachAssignments()
end

function widget:GameFrame(frame)
    tryAttachAssignments()
end

function widget:PlayerChanged(playerID)
    tryAttachAssignments()
end

function widget:GamePaused(playerID, isPaused)
    tryAttachAssignments()
end

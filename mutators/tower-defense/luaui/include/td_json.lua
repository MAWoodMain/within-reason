-- Decoder for synced TD game rule payloads. Both widgets consume the same catalog.
local stringByte, stringSub, tableConcat = string.byte, string.sub, table.concat

local function decodeJson(str)
	if type(str) ~= "string" or str == "" then
		return nil
	end
	local pos = 1
	local len = #str

	local function skipWs()
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 32 or b == 9 or b == 10 or b == 13 then
				pos = pos + 1
			else
				break
			end
		end
	end

	local parseValue

	local function parseString()
		pos = pos + 1
		local out = {}
		local segStart = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 34 then
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				return tableConcat(out)
			elseif b == 92 then
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				local esc = stringByte(str, pos)
				if esc == 34 then out[#out + 1] = '"'
				elseif esc == 92 then out[#out + 1] = "\\"
				elseif esc == 47 then out[#out + 1] = "/"
				elseif esc == 110 then out[#out + 1] = "\n"
				elseif esc == 114 then out[#out + 1] = "\r"
				elseif esc == 116 then out[#out + 1] = "\t"
				elseif esc == 98 then out[#out + 1] = "\b"
				elseif esc == 102 then out[#out + 1] = "\f"
				elseif esc == 117 then
					local hex = stringSub(str, pos + 1, pos + 4)
					local code = tonumber(hex, 16)
					if code and code >= 32 and code <= 126 then
						out[#out + 1] = string.char(code)
					else
						out[#out + 1] = "?"
					end
					pos = pos + 4
				elseif esc then
					out[#out + 1] = string.char(esc)
				end
				pos = pos + 1
				segStart = pos
			else
				pos = pos + 1
			end
		end
		return tableConcat(out)
	end

	local function parseNumber()
		local startPos = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if (b >= 48 and b <= 57) or b == 45 or b == 43 or b == 46 or b == 101 or b == 69 then
				pos = pos + 1
			else
				break
			end
		end
		return tonumber(stringSub(str, startPos, pos - 1)) or 0
	end

	local function parseArray()
		pos = pos + 1
		local arr = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 93 then
			pos = pos + 1
			return arr
		end
		while pos <= len do
			skipWs()
			arr[#arr + 1] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then
				pos = pos + 1
			elseif b == 93 then
				pos = pos + 1
				return arr
			else
				return arr
			end
		end
		return arr
	end

	local function parseObject()
		pos = pos + 1
		local obj = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 125 then
			pos = pos + 1
			return obj
		end
		while pos <= len do
			skipWs()
			if stringByte(str, pos) ~= 34 then
				return obj
			end
			local key = parseString()
			skipWs()
			if stringByte(str, pos) == 58 then
				pos = pos + 1
			end
			skipWs()
			obj[key] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then
				pos = pos + 1
			elseif b == 125 then
				pos = pos + 1
				return obj
			else
				return obj
			end
		end
		return obj
	end

	parseValue = function()
		skipWs()
		if pos > len then
			return nil
		end
		local b = stringByte(str, pos)
		if b == 123 then
			return parseObject()
		elseif b == 91 then
			return parseArray()
		elseif b == 34 then
			return parseString()
		elseif b == 116 then
			pos = pos + 4
			return true
		elseif b == 102 then
			pos = pos + 5
			return false
		elseif b == 110 then
			pos = pos + 4
			return nil
		else
			return parseNumber()
		end
	end

	local ok, res = pcall(parseValue)
	if ok then
		return res
	end
	return nil
end

return decodeJson

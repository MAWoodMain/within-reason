function widget:GetInfo()
    return {
        name = "Mercy Basin foundry scenery",
        desc = "Distant industrial details around the campaign roads",
        author = "Within Reason", license = "GPL-2.0-or-later", layer = -20, enabled = true,
    }
end

-- Surveyed on the terrain.py heightfields. Stay at least 570 elmos from
-- mission sites, 335 from deposits and 320 from the painted route centerlines.
-- These are purely decorative. No features, hit boxes or salvage.
local yards = {
    {{640,400,1}, {880,3760,2}, {1456,1408,3}, {2608,1408,3}, {3808,3280,1}},
    {{4672,1600,2}, {5632,2800,1}, {1984,448,2}, {1744,1984,2}, {208,2560,3}},
    {{1840,352,1}, {1840,2368,3}, {4960,2464,2}, {3232,1792,3}, {3424,2800,1}},
    {{7984,1456,1}, {7936,4864,3}, {6640,2176,2}, {1216,4240,2}, {112,1888,3}},
    {{3376,2800,1}, {2128,1312,1}, {4912,2464,2}, {2272,2656,3}, {2944,1360,3}},
    {{5536,3088,2}, {208,1792,1}, {1744,4624,2}, {5008,736,1}, {4432,4624,3}},
    {{5248,3856,1}, {3568,1696,2}, {5392,1312,3}, {2944,3568,2}, {2656,208,2}},
    {{7456,1264,1}, {6496,592,1}, {3184,496,3}, {5728,4480,2}, {2848,3232,3}},
    {{592,3664,3}, {3808,4432,2}, {1264,880,3}, {5728,3376,1}, {3856,2464,3}},
}

local iron, zinc, rust = {0.23,0.25,0.27}, {0.5,0.51,0.48}, {0.52,0.27,0.16}
local stripe, soot = {0.82,0.55,0.26}, {0.11,0.13,0.16}

-- Pre-shade the flat faces once when compiling the lists. Square or
-- twelve-sided uprights, with the bottom buried in the mounting slab.
local function prism(color, x,y,z, width,height,depth, round)
    local sides = round and 12 or 4
    local function corner(i,level)
        local theta = (i+0.5)*2*math.pi/sides
        local scale = round and 0.5 or math.sqrt(0.5)
        gl.Vertex(x+width*scale*math.cos(theta),level,z+depth*scale*math.sin(theta))
    end
    gl.BeginEnd(GL.QUADS,function()
        for i=0,sides-1 do
            local light = 0.69 + 0.21*math.sin((i+1)*2*math.pi/sides+0.65)
            gl.Color(color[1]*light,color[2]*light,color[3]*light,1)
            corner(i,y)
            corner(i,y+height)
            corner(i+1,y+height)
            corner(i+1,y)
        end
    end)
    gl.Color(color[1],color[2],color[3],1)
    gl.BeginEnd(GL.TRIANGLE_FAN,function()
        for i=sides,1,-1 do corner(i,y+height) end
    end)
end

local function yard(kind)
    prism(soot,0,-24,0,96,26,64)
    prism(iron,0,2,0,94,3,62)
    if kind == 1 then
        -- Twin flues with ceramic collars and soot-black mouths.
        for i,x in ipairs({-22,22}) do
            local h = i == 1 and 78 or 54
            prism(iron,x,5,0,36,12,36,true)
            prism(rust,x,17,0,25,h-17,25,true)
            for _,y in ipairs({19,h-19,h-8}) do
                prism(y==19 and zinc or stripe,x,y,0,27,4,27,true)
            end
            prism(soot,x,h,0,29,5,29,true)
            prism(zinc,x,h+5,0,28,1,28,true)
            prism(soot,x,h+6,0,21,0.5,21,true)
        end
    elseif kind == 2 then
        -- A second row of split freight, bound with two steel straps per case.
        for row=1,3 do
            for _,x in ipairs({-30,0,30}) do
                if row < 3 or x < 30 then
                    local z, y = row == 1 and -14 or 14, row == 3 and 23 or 5
                    prism((x==0) == (row==1) and rust or zinc,x,y,z,28,18,24)
                    for _,dx in ipairs({-9,9}) do prism(iron,x+dx,y,z,2,19,25) end
                end
            end
        end
    else
        -- Pressure headers loop back into the hillside.
        for _,z in ipairs({-15,15}) do
            for _,x in ipairs({-34,34}) do
                prism(zinc,x,5,z,16,24,16,true)
                prism(rust,x,11,z,21,4,21,true)
            end
            prism(zinc,0,21,z,80,13,13)
            for x=-24,24,12 do prism(x==0 and stripe or iron,x,19,z,3,17,17) end
        end
    end
end

local lists, placements = {}, {}
function widget:Initialize()
    local options = Spring.GetModOptions()
    local sites = yards[tonumber(options.lt_mission)]
    if tostring(options.lt_enabled) ~= "1" or not sites or not gl.CreateList then
        widgetHandler:RemoveWidget(self)
        return
    end
    for _,site in ipairs(sites) do
        local x,z,kind = site[1],site[2],site[3]
        local lo,hi = math.huge,-math.huge
        for dx=-48,48,48 do
            for dz=-32,32,32 do
                local h = Spring.GetGroundHeight(x+dx,z+dz)
                lo,hi = math.min(lo,h), math.max(hi,h)
            end
        end
        if lo > 0 and hi-lo < 24 then
            if not lists[kind] then lists[kind] = gl.CreateList(function() yard(kind) end) end
            if lists[kind] then placements[#placements+1] = {x,hi,z,lists[kind]} end
        end
    end
end

function widget:DrawWorld()
    local cx,cy,cz = Spring.GetCameraPosition()
    local drawing = false
    for _,site in ipairs(placements) do
        local x,y,z,list = site[1],site[2],site[3],site[4]
        if (cx-x)^2 + (cy-y)^2 + (cz-z)^2 < 3100^2 and Spring.IsSphereInView(x,y+30,z,90) then
            if not drawing then
                gl.DepthTest(true)
                gl.DepthMask(true)
                drawing = true
            end
            gl.PushMatrix()
            gl.Translate(x,y,z)
            gl.CallList(list)
            gl.PopMatrix()
        end
    end
    if drawing then
        gl.Color(1,1,1,1)
        gl.DepthMask(false)
        gl.DepthTest(false)
    end
end

function widget:Shutdown()
    for _,list in pairs(lists) do gl.DeleteList(list) end
end

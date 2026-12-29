-- Unsynced. Brass diagrams on the field recorder's 240 x 128 glass.
-- A plate is a little moving illustration, never a second world camera.
local sin, cos, pi = math.sin, math.cos, math.pi
local ink = {0.045, 0.064, 0.085, 1}
local slate = {0.12, 0.19, 0.23, 1}
local steel = {0.31, 0.43, 0.45, 1}
local water = {0.20, 0.55, 0.61, 1}
local brass = {0.84, 0.54, 0.23, 1}
local fire = {1, 0.32, 0.19, 1}
local light = {1, 0.84, 0.48, 1}
local sheet = {0.96, 0.84, 0.59, 1}
local violet = {0.35, 0.19, 0.40, 1}
local x0, y0, scale

local function rect(x, y, w, h, color)
    gl.Color(color)
    gl.Rect(x0 + x*scale, y0 + y*scale, x0 + (x+w)*scale, y0 + (y+h)*scale)
end

local function vertex(x, y)
    gl.Vertex(x0 + x*scale, y0 + y*scale)
end

local function circle(x, y, r, color)
    gl.Color(color)
    gl.BeginEnd(GL.TRIANGLE_FAN, function()
        for i = 0, 31 do vertex(x+r*cos(i*pi/16), y+r*sin(i*pi/16)) end
    end)
end

local function stroke(x, y, u, v, w, color)
    local dx, dy = u-x, v-y
    local m = 0.5*w/math.sqrt(dx*dx + dy*dy + 0.001)
    local a, b = -dy*m, dx*m
    gl.Color(color)
    gl.BeginEnd(GL.QUADS, function()
        vertex(x+a, y+b)
        vertex(x-a, y-b)
        vertex(u-a, v-b)
        vertex(u+a, v+b)
    end)
end

local function label(text, x, y, size, color)
    gl.Color(color)
    gl.Text(text, x0 + x*scale, y0 + y*scale, size*scale, "c")
end

local function wheel(x, y, r, angle)
    circle(x, y, r, brass)
    circle(x, y, r-3, ink)
    for i = 1, 6 do
        local a = angle + i*pi/3
        stroke(x, y, x+r*cos(a), y+r*sin(a), 2, brass)
    end
    circle(x,y,r*0.25,light)
end

local plates = {}

local function hall(k, t)
    rect(8, 6, 224, 116, brass)
    for i = 1, 12 do rect(i*16, 6, 7, 116, {0.68, 0.30, 0.16, 1}) end
    for i = 0, 3 do
        local x = 10+i*56
        rect(x, 14, 50, 45, slate)
        rect(x+4, 28, 42, 28, ink)
        if i == 0 or i == 3 then
            circle(x+26, 70, 13, slate)
            circle(x+26, 39, 23, slate)
        end
    end
    -- Pip's yellow hairpin and the coat saved for Mara.
    local dx = (k == "home" and -6 or 0)
    circle(94+dx, 62, 13, ink)
    circle(84+dx, 72, 6, ink)
    rect(97+dx, 66, 7, 3, light)
    circle(94+dx, 34, 19, ink)
    if k ~= "home" then
        rect(128, 33, 38, 27, water)
        rect(137, 17, 26, 35, water)
        stroke(131, 52, 139, 31, 2, slate)
    end
    if k ~= "seat" then
        local x = 148 + (k == "arrival" and 26*(1-t) or 0)
        circle(x, 82, 18, ink)
        rect(x-10, 49, 20, 26, ink)
        circle(x, 42, 27, ink)
        rect(x-25, 18, 50, 27, ink)
    end
    rect(8, 20, 224, 6, steel)
    if k == "tap" then
        for i = 1, math.min(3, 1+math.floor(6*t)) do
            stroke(110+i*5, 29, 105+i*7, 40, 2, light)
        end
    end
end
plates.seat, plates.arrival, plates.tap, plates.home = hall, hall, hall, hall

local function muster(k, t)
    local count = k == "roll" and math.min(40, math.ceil(100*t)) or 40
    for i = 0, 39 do
        local x, y = 29 + (i%10)*20, 43+math.floor(i/10)*20
        circle(x, y, 7, i < count and light or steel)
        if k == "class" then rect(x-8, y-10, 16, 5, brass) end
    end
    label(k == "class" and "PUMP FITTERS    /    CLASS 17" or "MUSTER     /     40", 120, 13, 11, sheet)
    if k == "extra" then circle(177, 17, 4 + 2*sin(9*t), light) end
end
plates.class, plates.roll, plates.extra = muster, muster, muster

function plates.tool(_, t)
    local y = 71 - 9*t
    stroke(47, y-32, 187, y+31, 16, brass)
    stroke(47, y-32, 187, y+31, 6, light)
    circle(47, y-32, 16, brass)
    circle(47, y-32, 8, ink)
    circle(181, y+28, 24, brass)
    stroke(181, y+28, 211, y+37, 22, ink)
    circle(181, y+28, 12, ink)
end

function plates.glove(k, t)
    local fold = 15 * math.sin(t*pi)
    rect(80, 31, 80, 46, brass)
    for i = 0, 3 do
        local x, y = 80 + i*21, 98 + 11*sin(i) - fold
        rect(x, 65, 17, y-65, brass)
        rect(x, y-6, 17, 7, light)
        circle(x+7, 68, 4, steel)
    end
    stroke(91, 44, 56+fold, 75, 18, brass)
    rect(76, 13, 88, 23, steel)
    rect(80, 19, 80, 12, sheet)
    if k == "cuff" then label("INSTRUCTION ONLY", 120, 21, 7, ink) end
end
plates.cuff = plates.glove

function plates.route(k, t)
    local x = 36 + 155*t
    stroke(30, 20, 30, 69, 4, steel)
    stroke(30, 69, 197, 69, 4, steel)
    stroke(197, 69, 197, 104, 4, steel)
    for _, p in ipairs({{30,20}, {30,69}, {197,69}, {197,104}}) do
        circle(p[1], p[2], 9, brass)
        circle(p[1], p[2], 5, ink)
    end
    if k == "stairs" then
        for i=1,3 do
            rect(80+i*18, 30+i*8, 18, 3, light)
            rect(80+i*18, 22+i*8, 3, 8, light)
        end
    else
        circle(x, 69, 5, light)
    end
end
plates.stairs = plates.route

local function fare(k, t)
    local y = 25 + 10*t
    if k == "rollpaper" then
        rect(45, 10, 171, 105, brass)
        for i=1,8 do rect(53, 11+12*i, 154, 3, ink) end
    end
    rect(29, y, 182, 65, sheet)
    for i=0,4 do circle(165, y+7+12*i, 2, ink) end
    circle(29, y+32, 8, ink)
    circle(211, y+32, 8, ink)
    label("MERCY BASIN", 97, y+39, 15, ink)
    label(k == "half" and "HALF FARE" or "RETURN", 97, y+13, 12, violet)
    label("TODAY", 187, y+27, 8, violet)
    if k == "patch" then
        rect(77, y-9, 98, 82, {0.79,0.83,0.75,1})
        for i=1,5 do rect(77, y-8+13*i, 98, 1, steel) end
        label("7 x 8 = 56", 125, y+33, 13, violet)
    end
end
plates.ticket, plates.half, plates.rollpaper, plates.patch = fare, fare, fare, fare

function plates.rack(_, t)
    rect(9, 19, 222, 4, brass)
    for i=0,13 do rect(11+i*16, 23, 7, 5, steel) end
    local x = 25 + 38*t
    for i=0,2 do wheel(x+25+i*42, 45, 20, -t*2) end
    rect(x, 59, 145, 23, brass)
    rect(x, 82, 75, 21, brass)
    for i=0,2 do rect(x+6+i*23, 82, 17, 17, light) end
    rect(x+117, 82, 13, 17, steel)
    circle(x+140, 70, 6, light)
end

local function document(k, t)
    if k == "carbon" or k == "address" then rect(17, 11, 184, 95, violet) end
    local x = k == "carbon" and 25 + 23*t or 28
    rect(x, 19, 184, 95, sheet)
    if k == "directive" or k == "address" or k == "carbon" then
        label("SAINT VESPER", x+92, 90, 14, violet)
        rect(x+15, 80, 154, 2, brass)
        label("INDUSTRIAL AUTHORITY", x+92, 63, 10, violet)
        label("06:17", x+92, 32, 21, ink)
    elseif k == "seats" or k == "empty" then
        label("DISPATCHED    /    BOARDED", 120, 88, 11, ink)
        rect(45, 69, 68, 2, brass)
        rect(129, 69, 68, 2, brass)
        label("8000", 79, 43, 18, violet)
        if k == "empty" then rect(129, 39, 68, 3, fire) end
    else
        for i=0,4 do
            local y = 93 - 15*i
            rect(43, y-4, 154, 1, brass)
            if i<4 or k=="roster" then
                stroke(48, y, 58, y+8, 2, violet)
                stroke(58, y+8, 61, y, 2, violet)
                stroke(61, y, 106-i*2, y+5, 2, violet)
                if k=="hours" then label("8 h", 165, y, 11, violet) end
            end
        end
        if k=="hours" then rect(128, 29, 1, 78, violet) end
    end
end
plates.directive, plates.address, plates.carbon = document, document, document
plates.seats, plates.empty, plates.roster, plates.blank, plates.hours = document, document, document, document, document

function plates.locked(_, t)
    rect(17, 19, 206, 90, steel)
    rect(21, 23, 198, 82, ink)
    label("01   /   UNREAD", 120, 76, 14, light)
    label("3 ATTEMPTS LEFT", 120, 35, 13, brass)
    if math.floor(t*8)%2 == 0 then rect(49, 57, 10, 2, light) end
end

function plates.vault(_, t)
    for i=0,3 do
        for j=0,3 do
            local x, y = 16 + i*53, 10 + j*27
            rect(x, y, 49, 24, (i==1 and j==2) and brass or steel)
            rect(x+14, y+12, 20, 8, sheet)
            rect(x+12, y+6, 24, 3, ink)
        end
    end
end

local function district(k, t)
    for i=0,5 do
        local x = 7+i*38
        rect(x, 12, 36, 68+12*cos(i*3), slate)
        for j=0,2 do
            local on = k=="lights" or (k=="dark" and i~=2)
            rect(x+7, 18+j*18, 8, 11, on and light or steel)
            rect(x+22, 18+j*18, 8, 11, on and brass or steel)
        end
    end
    if k=="clock" or k=="flood" then
        rect(92, 10, 56, 96, steel)
        circle(120, 84, 32, brass)
        circle(120, 84, 27, ink)
        stroke(120, 84, 101, 80, 4, light)
        stroke(120, 84, 120+9*t, 106, 3, light)
        rect(6, 76, 228, 3, fire)
        if k=="flood" then rect(6, 7, 228, 11+48*t, water) end
    end
end
plates.clock, plates.flood, plates.lights, plates.dark = district, district, district, district

local function ship(k, t)
    local y = k=="float" and 18*t or 0
    rect(21, 22+y, 198, 40, steel)
    rect(43, 62+y, 49, 21, brass)
    rect(54, 83+y, 9, 14, brass)
    for i=0,4 do circle(45+21*i, 53+y, 4, ink) end
    if k=="mark" or k=="float" then rect(21, 42+y, 198, 3, fire) end
    if k=="lead" then
        rect(159, 60-33*t, 2, 58+33*t, ink)
        rect(152, 52-33*t, 16, 19, brass)
    end
    rect(5, 7, 230, k=="float" and (8+45*t) or 9, water)
end
plates.lead, plates.barge, plates.float, plates.mark = ship, ship, ship, ship

local function instrument(k, t)
    circle(120, 64, 56, brass)
    circle(120, 64, 50, ink)
    if k=="eye" or k=="blind" then
        if k=="eye" then circle(105+30*t, 65, 17, fire) end
        rect(64,63,112,2,steel)
        rect(119,8,2,112,steel)
        return
    end
    local n = k=="eight" and 8 or 7
    for i=1,n do
        local a = pi*(1-i/9)
        stroke(120+32*cos(a), 64+32*sin(a), 120+44*cos(a), 64+44*sin(a), 3, light)
    end
    local a = pi*(1-n/9)+(k=="dial" and math.abs(sin(t*14)) or 0)
    stroke(120, 64, 120+41*cos(a), 64+41*sin(a), 3, fire)
    circle(120, 64, 7, brass)
    label(tostring(n), 120, 28, 18, sheet)
end
plates.eye, plates.blind, plates.dial, plates.seven, plates.eight = instrument, instrument, instrument, instrument, instrument

function plates.valve(_, t)
    rect(10, 44, 220, 40, slate)
    rect(10, 63, 220, 7, steel)
    wheel(120, 64, 55, 1.5*t)
end
function plates.lamps(_, t)
    for i=1,3 do
        circle(60*i, 64, 28, steel)
        circle(60*i, 64, 24, ink)
        circle(60*i, 64, 18, 4*t>i and fire or water)
    end
end

local function works(k, t)
    rect(24, 19, 21, 90, steel)
    rect(24, 98, 176, 14, brass)
    rect(24, 17, 192, 10, steel)
    local y = k=="mill" and 58-28*math.abs(sin(10*t)) or 58
    if k=="crane" then y = 40+30*t end
    rect(127, y+12, 4, 88-y, steel)
    rect(101, y, 56, 20, brass)
    rect(64, 27, 131, 6, fire)
end
plates.crane, plates.idle, plates.mill = works, works, works

function plates.plane(_, t)
    local x=88+64*t
    rect(x-67,67,134,14,light)
    rect(x-12,29,24,73,brass)
    circle(x,96,12,light)
    rect(x-31,22,62,9,brass)
    for i=-1,1,2 do
        rect(x+i*26-4,23,8,65,brass)
        circle(x+i*26,81,10,steel)
        circle(x+i*26,81,5,ink)
    end
end
function plates.open(k, t)
    rect(53,12,134,104,steel)
    rect(60,19,120,90,light)
    local w = k=="shut" and 50+10*math.min(1,t*3) or 12
    rect(60,19,w,90,slate)
    rect(180-w,19,w,90,slate)
    if k=="open" then
        circle(114,68,12,ink)
        rect(102,19,24,40,ink)
        stroke(107,51,68,61,7,ink)
    end
end
plates.shut=plates.open

local function tread(k, t)
    rect(32, 16, 174, 54, slate)
    for i=0,3 do wheel(57+i*42, 43, 20, k=="trapped" and 0 or 2*t) end
    rect(43, 67, 127, 22, steel)
    rect(80, 89, 66, 17, brass)
    rect(91, 94, 44, 6, fire)
    stroke(167, 81, 220, 106, 15, steel)
    if k~="dredger" then
        local h = k=="trapped" and 30 or 30*t
        rect(13, 9, 214, h, fire)
        rect(13, 9+h, 214, 4, light)
    end
end
plates.trapped, plates.dredger, plates.iron = tread, tread, tread

return function(key, x, y, width, progress)
    x0, y0, scale = x, y, width/240
    rect(0, 0, 240, 128, slate)
    rect(1, 1, 238, 126, ink)
    for i=1,11 do rect(i*20, 5, 0.6, 118, slate) end
    for i=1,6 do rect(5, i*20, 230, 0.6, slate) end
    plates[key](key, progress)
end

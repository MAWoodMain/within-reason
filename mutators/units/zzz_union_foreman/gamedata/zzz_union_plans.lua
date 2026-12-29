local function menu(...)
    local options = {}
    for _, group in ipairs({...}) do
        for _, name in ipairs(group) do
            options[#options + 1] = "zzz_union_" .. name
        end
    end
    return options
end

local basic = {"mex", "solar", "win", "lab", "vp", "ap", "llt", "rl", "rad", "drag", "makr", "estor", "mstor"}
local shore = {"sy", "tide", "tl", "frt", "frad", "fmkr", "uwes", "uwms"}
local offshore = {"asy", "nanotcplat", "fhlt"}
local workshop = {"advsol", "geo", "nanotc", "hlt", "guard", "jamt"}
local advanced = {"moho", "fus", "afus", "mmkr", "shltx", "alab", "avp", "aap", "flak", "arad", "gate", "amd", "silo", "brtha"}
local maritime = {"uwmme", "uwfus", "uwmmm", "ason", "atl", "fflak"}

return {
    foreman = menu(basic, shore),
    ck = menu(basic, {"alab"}, workshop, shore),
    cv = menu(basic, {"avp"}, workshop, shore),
    ca = menu(basic, {"aap"}, workshop, shore, offshore),
    cs = menu(shore, offshore, basic),
    ack = menu(advanced, basic, workshop, shore),
    acv = menu(advanced, basic, workshop, shore),
    aca = menu(advanced, basic, workshop, shore, offshore, maritime),
    acsub = menu(maritime, shore, offshore, {"mex", "lab", "vp", "ap"}),

    lab = menu({"ck", "roomba", "pw", "rock", "ham", "jeth", "war", "rectr"}),
    vp = menu({"cv", "fav", "toaster", "spin", "art", "janus", "sam", "pincer"}),
    ap = menu({"ca", "peep", "fig", "thund", "atlas", "kam"}),
    sy = menu({"cs", "decade", "pt", "pship", "dishwasher", "sub"}),
    alab = menu({"ack", "fast", "zeus", "fido", "snipe", "aak", "spid"}),
    avp = menu({"acv", "fridge", "croc", "mart", "merl", "york", "seer"}),
    aap = menu({"aca", "fryer", "pnix", "lance", "hawk", "awac"}),
    asy = menu({"acsub", "crus", "subk", "aas", "bats", "mship"}),
    shltx = menu({"blender", "banth", "vang"}),
}

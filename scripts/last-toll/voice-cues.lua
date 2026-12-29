-- From the repository root, pipe these tab-separated cues into voices.py.
local prefix = "mutators/last-toll/luarules/configs/zzz_lt_"
local timing = dofile(prefix .. "timing.lua")
for mission, story in ipairs(dofile(prefix .. "story.lua")) do
    for _, sequence in ipairs({"intro", "inset", "close"}) do
        local cuts = story[sequence]
        local total = ({intro=timing[mission].intro, inset=story.insetSeconds, close=timing[mission].victory})[sequence]
        for i, cut in ipairs(cuts) do
            if cut[4]:sub(1,1) ~= "[" then
                local finish = cuts[i+1] and cuts[i+1][1] or total
                print(mission.."_"..sequence.."_"..i, finish-cut[1], cut[3], cut[4])
            end
        end
    end
    for group, lines in ipairs(story.radio) do
        for i, line in ipairs(lines) do
            print(mission.."_radio_"..group.."_"..i, math.min(9,2+#line[2]/15), line[1], line[2])
        end
    end
end

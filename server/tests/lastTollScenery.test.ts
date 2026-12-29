import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('keeps campaign scenery off objectives and culls distant or submerged decorations', () => {
  runLuaFixture(`
    local root = "mutators/last-toll/"
    local maps = dofile(root.."luarules/configs/zzz_lt_layouts.lua")
    local x,z,height,mission,depth,mask,calls,lists,vertices
    local visible = true
    Spring = {
      GetModOptions = function() return {lt_enabled="1", lt_mission=mission} end,
      GetGroundHeight = function() return height end,
      IsSphereInView = function() return visible end,
      GetCameraPosition = function() return x,350,z end,
    }
    GL = {QUADS=1,TRIANGLE_FAN=2}
    gl = {
      CreateList = function(fn)
        fn()
        lists = lists + 1
        return lists
      end,
      DeleteList = function() lists = lists - 1 end,
      CallList = function() assert(depth and mask) calls = calls+1 end,
      Vertex = function() vertices = vertices + 1 end,
      BeginEnd = function(mode,fn) assert(mode) fn() end,
      PushMatrix = function() end, PopMatrix = function() end, Color = function() end,
      DepthTest = function(v) depth = v end, DepthMask = function(v) mask = v end,
      Translate = function(a,b,c)
        local map = maps[mission]
        assert(a>48 and a<map.w-48 and b==height and c>32 and c<map.h-32)
        for _,point in pairs(map) do
          if type(point)=="table" then assert((a-point[1])^2+(c-point[2])^2>=570^2) end
        end
      end,
    }
    for i,map in ipairs(maps) do
      for _,h in ipairs({75,-40}) do
        mission, height, calls, lists, vertices = i,h,0,0,0
        widget = {}
        dofile(root.."luaui/widgets/gui_lt_scenery.lua")
        widget:Initialize()
        x,z = -10000,-10000
        widget:DrawWorld()
        x,z,visible = map.w/2,map.h/2,false
        widget:DrawWorld()
        assert(calls==0)
        visible = true
        for _,point in pairs(map) do
          if type(point)=="table" then x,z=point[1],point[2] widget:DrawWorld() end
        end
        if h > 0 then
          assert(calls>0 and vertices>0 and lists<=3 and not depth and not mask)
        else
          assert(calls==0 and lists==0)
        end
        widget:Shutdown()
        assert(lists==0)
      end
    end
  `);
});

import fs from 'node:fs';

// Only this load test injects a starting wave, through the observer archive.
// Production games cannot choose a starting wave through mod options.
export function versusOverlay(count, loadTest) {
  // Substitute player identity lookups only in the test overlay. The verifier
  // remains a real spectator and never gets a production command bypass.
  const config = 'luarules/configs/zzz_td_versus.lua';
  const identities = `local Spring = setmetatable({
    GetPlayerList = function(team) return {11 + team} end,
    GetPlayerInfo = function(id)
      if id >= 11 and id < 11 + ${count} then return "Player" .. id, true, false, id - 11 end
      return Spring.GetPlayerInfo(id, false)
    end,
  }, {__index=Spring})
`;
  const entries = [{
    path: 'luarules/configs/verify-td-builder.lua',
    data: fs.readFileSync(new URL('../../verify-td-builder.lua', import.meta.url)),
  }, {
    path: config,
    data: Buffer.from(identities + fs.readFileSync(new URL(`../../../mutators/tower-defense/${config}`, import.meta.url), 'utf8')),
  }];
  if (loadTest) entries.push({
    path: 'luarules/configs/verify-td-scenario.lua',
    data: Buffer.from('return { firstWave = 46 }\n'),
  });
  return entries;
}

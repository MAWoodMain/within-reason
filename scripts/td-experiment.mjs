import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Decode only TD orders. Never copy replay metadata into the observer archive.
function readDemo(file) {
  let seed = 1729;
  if (!file) return {seed, list: []};
  const d = zlib.gunzipSync(fs.readFileSync(file));
  if (d.toString('ascii', 0, 15) !== 'spring demofile' || d.readUInt32LE(16) !== 5 || d.readUInt32LE(20) !== 352)
    throw Error('Expected Recoil v5 demo');
  let pos = 352 + d.readUInt32LE(304);
  const end = pos + d.readUInt32LE(308);
  const list = [];
  let frame = 0;
  while (pos < end) {
    const length = d.readUInt32LE(pos + 4);
    pos += 8;
    if (!length || pos + length > end || end > d.length) throw Error('Broken replay chunk');
    const type = d[pos];
    if (type === 1 || type === 2) frame++;
    if (type === 8 && length === 5 && !frame) seed = d.readUInt32LE(pos + 1) || seed;
    if (type === 50 && length > 7) {
      const msg = d.toString('utf8', pos + 7, pos + length);
      if (/^td_(build|sell|levelup|ability|send_now|prep_mode)(:[a-z0-9_.-]+)*$/.test(msg))
        list.push('{' + frame + ',"' + msg + '"}');
    }
    pos += length;
  }
  if (!list.length) throw Error('No TD orders');
  return {seed, list};
}

export function experiment(root, options) {
  const { strategy, variant, replay, limit, policy } = options;
  if (!/^(entrance|late|central|spread|heavy|mixed|sale|sky)2?$/.test(strategy) ||
      !['none','fixed','ready'].includes(policy) || !/^[a-z0-9]+$/.test(variant) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw Error('Invalid TD strategy, experiment or wave limit');
  const sky = strategy.startsWith('sky');
  if (policy === 'none' && !replay && ['emp25','emp30','juno'].includes(variant))
    throw Error('Ability experiments require --policy fixed or ready');
  const source = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const entries = [];
  const gadget = (name) => 'luarules/gadgets/zzz_td_' + name + '.lua';
  const patch = (file, from, to) => {
    const index = entries.findIndex(e => e.path === file);
    const base = file.startsWith('units/') ? 'units/' + path.basename(file, '.lua') : 'tower-defense';
    const original = index < 0 ? source('mutators/' + base + '/' + file) : entries[index].data.toString();
    if (from instanceof RegExp ? !from.test(original) : !original.includes(from)) throw Error('Missing experiment anchor: ' + from);
    const data = Buffer.from(original.replace(from, to));
    if (index < 0) entries.push({ path: file, data });
    else entries[index].data = data;
  };
  patch(gadget('waves'), 'activeWaveTelemetry.recorded = true',
    'activeWaveTelemetry.recorded = true\n\tGG.TD.lastTrialWave = activeWaveTelemetry');
  patch(gadget('core'), 'local effDmg = mathMin(scaled, curHp)',
    'local effDmg = mathMin(scaled, curHp)\n\t\t\t\t\t\tGG.TrialHit(meta.defName, effDmg, scaled, projectileID)');
  const mortar = 'units/zzz_skyfair_confettimortar.lua';
  const kite = 'units/zzz_skyfair_kitereel.lua';
  if (sky) {
    // Explicit references allow comparison after a winning variant ships.
    if (!['base','flat','fast','lead','264','275','combined','current'].includes(variant))
      throw Error('Unknown Skyfair experiment');
    if (variant !== 'current') {
      const arc = ['flat','combined'].includes(variant) ? 0 : 1;
      const power = variant === '264' ? 264 : ['275','combined'].includes(variant) ? 275 : 220;
      patch(mortar, /hightrajectory = [01]/, 'hightrajectory = ' + arc);
      if (variant === 'lead') patch(mortar, 'weaponvelocity = 450', 'weaponvelocity = 450, predictboost = 1');
      if (variant === 'fast') patch(mortar, 'weaponvelocity = 450', 'weaponvelocity = 650');
      patch(kite, /default = [0-9]+/, 'default = ' + power);
      patch(kite, /vtol = [0-9]+/, 'vtol = ' + power);
    }
  } else if (!sky && ['pb15','pb20'].includes(variant)) {
    patch(gadget('core'), 'local scaled = (damage or 0) * mult', `local creep = td.creeps[unitID]
      if not paralyzer and meta.defName == "zzz_td_twr_pb" and creep and not creep.isAir and Spring.GetGameRulesParam("td_wave") > 30 then
        for _, domain in ipairs(creep.domains) do
          if domain == "armored" then mult = mult * 1.${variant.slice(2)} break end
        end
      end
      local scaled = (damage or 0) * mult`);
  } else if (!sky && ['hp14','hp15'].includes(variant)) {
    patch(gadget('waves'), '1.16 ^ (w - 30)', '1.' + variant.slice(2) + ' ^ (w - 30)');
  } else if (!sky && ['boss11','boss12'].includes(variant)) {
    patch(gadget('waves'), 'local entryHpMult = hpMult',
      'if wave == 40 and creepDef.id == "zzz_td_crp_juggernaut" then count = ' + variant.slice(4) + ' end\n local entryHpMult = hpMult');
  } else if (['emp25','emp30','juno'].includes(variant)) {
    const at = variant === 'juno' ? 'boss and JUNO_SLOW_MULT_BOSS' : 'boss and EMP_STUN_SECONDS_BOSS';
    const value = {emp25: 2.5, emp30: 3, juno: 0.75}[variant];
    patch(gadget('abilities'), at, 'boss and (Spring.GetGameRulesParam("td_wave") > 30 and ' + value + ' or ' + at.slice(9) + ')');
  } else if (variant !== 'base' && variant !== 'current') throw Error('Unknown experiment ' + variant);
  const {seed, list} = readDemo(replay);
  const header = `local strategy, limit, policy = "${strategy}", ${limit}, "${policy}"
local variant = "${variant}"
local orders = {${list.join(',')}}
`;
  return { fixedSeed: seed, extraZipEntries: entries, observerLua: header + source('scripts/verify-td-strategy.lua') };
}

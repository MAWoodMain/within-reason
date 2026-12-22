import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Decode only TD orders. Never copy replay metadata into the observer archive.
function readDemo(file) {
  let seed = 1729;
  if (!file) return { seed, list: [] };
  const d = zlib.gunzipSync(fs.readFileSync(file), { maxOutputLength: 256 * 1024 * 1024 });
  if (d.length < 352 || d.toString('ascii', 0, 15) !== 'spring demofile' || d.readUInt32LE(16) !== 5 || d.readUInt32LE(20) !== 352)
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
  return { seed, list };
}

export function experiment(root, options) {
  const { strategy, variant, replay, limit, policy } = options;
  if (!/^(entrance|late|central|spread|heavy|mixed|sale|sky)2?$/.test(strategy) ||
      !['none','fixed','ready'].includes(policy) || !/^[a-z0-9]+$/.test(variant) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw Error('Invalid TD strategy, experiment or wave limit');
  const sky = strategy.startsWith('sky');
  if ((sky || replay) && policy !== 'none') throw Error('Cast policies apply only to synthetic Classic strategies');
  if (policy === 'none' && !replay && ['emp25','emp30','juno'].includes(variant))
    throw Error('Ability experiments require --policy fixed or ready');
  const source = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const entries = [];
  const gadget = (name) => 'luarules/gadgets/zzz_td_' + name + '.lua';
  const patch = (file, from, to) => {
    const previous = entries.find(e => e.path === file);
    const base = file.startsWith('units/') ? 'units/' + path.basename(file, '.lua') : 'tower-defense';
    const original = previous?.data.toString() ?? source('mutators/' + base + '/' + file);
    if (from instanceof RegExp ? !from.test(original) : !original.includes(from)) throw Error('Missing experiment anchor: ' + from);
    const data = Buffer.from(original.replace(from, to));
    if (previous) previous.data = data;
    else entries.push({ path: file, data });
  };
  patch(gadget('waves'), 'activeWaveTelemetry.recorded = true',
    'activeWaveTelemetry.recorded = true\n\tGG.TD.lastTrialWave = activeWaveTelemetry');
  patch(gadget('core'), 'local effDmg = mathMin(scaled, mathMax(0, curHp or 0))',
    'local effDmg = mathMin(scaled, mathMax(0, curHp or 0))\n\t\t\t\t\t\tGG.TrialHit(meta.defName, effDmg, scaled, projectileID)');
  const mortar = 'units/zzz_skyfair_confettimortar.lua';
  const kite = 'units/zzz_skyfair_kitereel.lua';
  if (sky) {
    // Explicit references allow comparison after a winning variant ships.
    if (!['base','flat','fast','lead','264','275','combined','combined264','current','lance','paired','press','spinner'].includes(variant))
      throw Error('Unknown Skyfair experiment');
    if (!['current','lance','paired','press','spinner'].includes(variant)) {
      const arc = ['flat','combined','combined264'].includes(variant) ? 0 : 1;
      const power = ['264','combined264'].includes(variant) ? 264 : ['275','combined'].includes(variant) ? 275 : 220;
      patch(mortar, /hightrajectory = [01]/, 'hightrajectory = ' + arc);
      if (variant === 'lead') patch(mortar, 'weaponvelocity = 450', 'weaponvelocity = 450, predictboost = 1');
      if (variant === 'fast') patch(mortar, 'weaponvelocity = 450', 'weaponvelocity = 650');
      patch(kite, /default = [0-9]+/, 'default = ' + power);
      patch(kite, /vtol = [0-9]+/, 'vtol = ' + power);
    }
  } else if (['pb15','pb20'].includes(variant)) {
    patch(gadget('core'), 'local scaled = (damage or 0) * mult', `local creep = td.creeps[unitID]
      if not paralyzer and meta.defName == "zzz_td_twr_pb" and creep and not creep.isAir and Spring.GetGameRulesParam("td_wave") > 30 then
        for _, domain in ipairs(creep.domains) do
          if domain == "armored" then mult = mult * 1.${variant.slice(2)} break end
        end
      end
      local scaled = (damage or 0) * mult`);
  } else if (['horde12','horde13','hordexp','tempo','tempo13'].includes(variant)) {
    patch(gadget('waves'), '1.16 ^ (w - 30)', (variant.endsWith('13') ? '1.13' : '1.12') + ' ^ (w - 30)');
    patch(gadget('waves'), 'local entryHpMult = hpMult', `if wave > 30 and not isBossSpec and not hasDomain(creepDef.domains, "air") then
        local larger = mathMin(maxParentsForCap, mathFloor(count * (1 + mathMin(0.10, (wave-30)*0.01)) + 0.5))
        bountyMult = computeWaveBountyMult(wave, diff.bountyMult) * count / larger
        count = larger
      elseif wave > 30 then
        bountyMult = computeWaveBountyMult(wave, diff.bountyMult)
      end
      local entryHpMult = hpMult`);
    if (variant.startsWith('tempo')) patch(gadget('waves'), 'local speedMult = computeWaveSpeedMult(wave)', 'if wave >= 20 and wave <= 30 then bountyMult = bountyMult * 0.92 end\n local speedMult = computeWaveSpeedMult(wave)');
    if (variant === 'hordexp' || variant.startsWith('tempo')) patch(gadget('core'), 'dmgFrac * xpWeight', 'dmgFrac * xpWeight * ((meta.rank or 0) < 3 and 1.25 or 1)');
  } else if (['hp14','hp15'].includes(variant)) {
    patch(gadget('waves'), '1.16 ^ (w - 30)', '1.' + variant.slice(2) + ' ^ (w - 30)');
  } else if (['boss11','boss12'].includes(variant)) {
    patch(gadget('waves'), 'local entryHpMult = hpMult',
      'if wave == 40 and creepDef.id == "zzz_td_crp_juggernaut" then count = ' + variant.slice(4) + ' end\n local entryHpMult = hpMult');
  } else if (['emp25','emp30','juno'].includes(variant)) {
    const at = variant === 'juno' ? 'boss and JUNO_SLOW_MULT_BOSS' : 'boss and EMP_STUN_SECONDS_BOSS';
    const value = {emp25: 2.5, emp30: 3, juno: 0.75}[variant];
    patch(gadget('abilities'), at, 'boss and (Spring.GetGameRulesParam("td_wave") > 30 and ' + value + ' or ' + at.slice('boss and '.length) + ')');
  } else if (variant !== 'base' && variant !== 'current') throw Error('Unknown experiment ' + variant);
  const {seed, list} = readDemo(replay);
  const header = `local strategy, limit, policy = "${strategy}", ${limit}, "${policy}"
local variant = "${variant}"
local orders = {${list.join(',')}}
`;
  return { fixedSeed: seed, extraZipEntries: entries, observerLua: header + source('scripts/verify-td-strategy.lua') };
}

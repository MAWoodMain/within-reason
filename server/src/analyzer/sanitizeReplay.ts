import { matchesSetup, type ReplayScope } from './replayScope.js';
import {
  TD_DIFFICULTIES, TD_WAVE_PRESETS, TD_LAYOUTS, TD_DOMAINS, TD_BUILTIN_TOWERS, SKYFAIR_TOWERS,
  GLASSWAKE_DIFFICULTIES, RTD_STYLES, RTD_LENGTHS, RTD_DIFFICULTIES, SCAV_OPTIONS, normalizeScavOptions,
  SIEGE_LIMITS, SIEGE_WAVES,
} from '@within-reason/shared';
import { supportedCampaignEngine } from './campaignHeader.js';
import { CUSTOM_FACTIONS, LAST_TOLL_MAPS } from '@within-reason/shared';
import { gzip, gunzip, deflateSync, inflateSync } from 'node:zlib';
import { promisify } from 'node:util';

const decompress = promisify(gunzip);
const compress = promisify(gzip);
const LIMIT = 256 * 1024 * 1024;
const CAMPAIGN_LIMIT = 16 * 1024 * 1024;
const CAMPAIGN_SCRIPT_LIMIT = 256 * 1024;
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unsupported replay or unsafe recording');
}
function alias(id: number) {
  check(Number.isInteger(id) && id >= 0 && id < 255);
  return 'Pilot_' + id;
}

// Non-campaign modes can have multiple AIs and alliances. Only emit
// known settings. Never copy encoded options, custom labels or AI options.
function modeField(parent: string, key: string, value: string, scope: Exclude<ReplayScope, number>) {
  const slot = /^(0|[1-9]\d{0,2})$/.test(value) && +value < 255;
  if (parent === 'game') {
    if (key === 'gametype' || key === 'mapname') return value;
    if (key === 'startpostype' && /^[0-3]$/.test(value)) return value;
  }
  if (parent === 'modoptions') {
    if (scope.mode === 'td') {
      if (key === 'td_creep_pack' && /^(builtin|skyfair)$/.test(value)) return value;
      if (key === 'td_layout' && value === 'versus') return value;
      if (key === 'td_domains' || key === 'td_enabled_towers') {
        const known = new Set<string>(key === 'td_domains' ? TD_DOMAINS.map(d => d.id)
          : [...TD_BUILTIN_TOWERS.map(t => t.id), ...SKYFAIR_TOWERS]);
        const ids = value.split(',');
        if (ids.length <= known.size && ids.every(id => known.has(id))) return value;
        return;
      }
      if (key === 'td_difficulty') return TD_DIFFICULTIES.find(d => d.id === value)?.id;
      if (key === 'td_wave_preset') return TD_WAVE_PRESETS.find(d => d.id === value)?.id;
      if (key === 'td_layout') return TD_LAYOUTS.find(d => d.id === value)?.id;
      if (key === 'td_variant' && /^(coop|versus)$/.test(value)) return value;
      if (key === 'td_director' && /^(off|observe|manual|adaptive)$/.test(value)) return value;
      if (key === 'td_prep_mode' && /^(timed|ready)$/.test(value)) return value;
    }
    if (scope.mode === 'glasswake' && key === 'gw_difficulty') return GLASSWAKE_DIFFICULTIES.find(v => v === value);
    if (scope.mode === 'rtd') {
      if (key === 'rtd_style') return RTD_STYLES.find(v => v === value);
      if (key === 'rtd_length') return RTD_LENGTHS.find(v => v === value);
      if (key === 'rtd_difficulty') return RTD_DIFFICULTIES.find(v => v === value);
    }
    if (scope.mode === 'scav' && SCAV_OPTIONS.some(o => o.key === key)) {
      return normalizeScavOptions({[key]: value})[key];
    }
    if (scope.mode === 'siege') {
      if (Object.hasOwn(SIEGE_LIMITS, key) && /^\d{1,3}(\.\d{1,3})?$/.test(value)) return value;
      if (SIEGE_WAVES.some(w => key === 'siege_wave_' + w.id) && /^[01]$/.test(value)) return value;
      if (key === 'raptor_difficulty' && /^(normal|epic)$/.test(value)) return value;
      if (key === 'raptor_raptorstart' && value === 'initialbox') return value;
    }
    if (/^(td_team_lanes|moba_team_lanes)$/.test(key) && /^\d{1,3}:\d{1,3}(,\d{1,3}:\d{1,3}){0,31}$/.test(value)) return value;
    if (/^(td_(mode|lives|start_metal|prep_seconds|tower_evolutions|sabotage|creep_team|player_team)|wr_armsrace|moba_(mode|red_lane_team|blue_lane_team)|rtd_mode|rtd_enemy_team|scav_siege|gw_enabled|gw_waves|gw_enemy_team|globallos|experimentallegionfaction)$/.test(key) && /^\d{1,7}$/.test(value)) return value;
    if (key === 'deathmode' && /^(neverend|com|teamcom|killall)$/.test(value)) return value;
    if (/^(quick_start|draft_mode)$/.test(key) && /^(enabled|disabled)$/.test(value)) return value;
    return;
  }
  if (/^ai\d+$/.test(parent)) {
    if (key === 'name') return 'AI_' + parent.slice(2);
    if (key === 'shortname' && /^(NullAI|BARb|ScavengersAI|RaptorsAI)$/.test(value)) return value;
    if (key === 'version' && /^\d{1,3}(\.\d{1,3}){0,3}$/.test(value)) return value;
    if ((key === 'team' || key === 'host') && slot) return value;
    return;
  }
  if (parent.startsWith('team')) {
    if (key === 'side') return ['Armada','Cortex','Random','Legion', ...CUSTOM_FACTIONS.map(f => f.name)]
      .find(side => side.toLowerCase() === value.toLowerCase());
    if (/^startpos[xyz]$/.test(key) && /^-?\d{1,6}(\.\d{1,6})?$/.test(value)) return value;
    if (key === 'handicap' && /^\d{1,4}$/.test(value)) return value;
    if (key === 'allyteam' && slot) return value;
  }
  if (parent.startsWith('player') && key === 'team' && slot) return value;
  return campaignField(parent, key, value);
}

// A closed subset of customLaunch and lastTollRules. Never copy arbitrary
// options, encoded tweakdefs, engine metadata, or extension/plugin names.
function campaignField(parent: string, key: string, value: string, mission?: number): string | undefined {
  const slot = /^(0|[1-9]\d{0,2})$/;
  const unit = /^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/;
  if (parent === 'game') {
    if (key === 'gametype') check(mission && /^The Forty-First Answer lasttoll-v[12]$/.test(value));
    else if (key === 'mapname') check(mission && value === LAST_TOLL_MAPS[mission - 1].name);
    else if (key === 'startpostype') check(value === '3');
    else if (key === 'fixedrngseed') check(/^\d{1,10}$/.test(value) && +value <= 0xffffffff);
    else if (/^(numplayers|numteams|numallyteams|numrestrictions)$/.test(key)) check(slot.test(value) && +value <= 255);
    else return;
  } else if (parent === 'modoptions') {
    if (key === 'lt_mission') check(value === String(mission));
    else if (key === 'lt_enabled') check(value === '1');
    else if (key === 'lt_enemy_team') check(/^[12]$/.test(value));
    else if (key === 'deathmode') check(value === 'neverend');
    else if (key === 'quick_start' || key === 'draft_mode') check(value === 'disabled');
    else if (key !== 'ranked_game' || value !== '0') return;
  } else if (parent.startsWith('player')) {
    if (key === 'name') return alias(+parent.slice(6));
    if (key === 'team') check(/^[012]$/.test(value));
    else if (key === 'spectator') check(/^[01]$/.test(value));
    else return;
  } else if (parent === 'ai0') {
    if (key === 'name') return 'AI_0';
    if (key === 'shortname') check(value === 'NullAI');
    else if (key === 'version') check(value === '0.1');
    else if (key === 'team') check(/^[12]$/.test(value));
    else if (key === 'host') check(slot.test(value) && +value < 255);
    else return;
  } else if (parent.startsWith('team')) {
    if (key === 'side') check(value === 'The Order of the Last Toll' || value === 'Cortex');
    else if (key === 'teamleader') check(slot.test(value) && +value < 255);
    else if (key === 'allyteam') check(/^[01]$/.test(value));
    else if (key === 'handicap') check(slot.test(value) && +value <= 100);
    else if (key === 'startposx' || key === 'startposz') check(/^\d{1,5}$/.test(value) && +value <= 8192);
    else if (key === 'rgbcolor') {
      const colors = value.split(' ');
      check(colors.length === 3 && colors.every(c => unit.test(c)));
    } else return;
  } else if (parent.startsWith('allyteam')) {
    if (key === 'numallies') check(value === '0');
    else if (/^startrect(top|bottom|left|right)$/.test(key)) check(unit.test(value));
    else return;
  } else return;
  return value;
}

function redactScript(input: Buffer, secrets: Set<string>, local: boolean, mission?: ReplayScope,
  fields = new Map<string, string>()) {
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(input).split(/\r?\n/);
  const path: string[] = [];
  const out: string[] = [];
  const sections = new Set<string>();
  let pending = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (pending) {
      check(line === '{');
      path.push(pending);
      if (pending === 'game') out.push('[game]', '{', 'ishost=1;');
      else out.push('[' + pending + ']', '{');
      pending = '';
      continue;
    }
    if (line === '}') {
      check(path.length);
      path.pop(); out.push('}');
      continue;
    }
    const section = /^\[(\w+)\]$/.exec(line);
    if (section) {
      pending = section[1].toLowerCase();
      const sectionId = [...path, pending].join('/');
      check(!sections.has(sectionId));
      sections.add(sectionId);
      check(path.length === 0 ? pending === 'game' : (path.length === 2 && /^ai\d+$/.test(path[1]) && pending === 'options') || path.length === 1 &&
        /^(?:(?:ai|player|team|allyteam)\d+|modoptions|mapoptions|restrict|hostoptions)$/.test(pending));
      const slot = /^player(\d+)$/.exec(pending);
      if (slot) alias(Number(slot[1]));
      if (mission && /\d$/.test(pending)) {
        if (typeof mission !== 'number') {
          const index = /^(?:ai|team|allyteam|player)(0|[1-9]\d{0,2})$/.exec(pending);
          check(index && +index[1] < 255);
        } else check(/^(?:player(?:0|[1-9]\d{0,2})|ai0|team[012]|allyteam[01])$/.test(pending));
      }
      continue;
    }
    const field = /^(\w+)\s*=\s*([^;\x00-\x1f]*);$/.exec(line);
    check(field && path.length);
    const key = field[1].toLowerCase(), value = field[2].trim(), parent = path[path.length - 1];
    if (mission) {
      const safe = typeof mission === 'number' ? campaignField(parent, key, value, mission)
        : modeField(parent, key, value, mission);
      if (safe === undefined) continue;
      const id = parent + '/' + key;
      check(!fields.has(id));
      fields.set(id, safe);
      if (key === 'name' && parent.startsWith('player') && value) secrets.add(value);
      out.push(key + '=' + safe + ';');
      continue;
    }
    const slot = /^player(\d+)$/.exec(parent);
    if (slot) {
      if (key === 'name') {
        if (value) secrets.add(value);
        out.push('name=' + alias(Number(slot[1])) + ';');
      } else if (/^(team|spectator|boss)$/.test(key)) {
        check(/^\d+$/.test(value));
        out.push(key + '=' + value + ';');
      }
      continue;
    }
    if (/^ai\d+$/.test(parent)) {
      if (key === 'name') {
        out.push('name=AI_' + Number(parent.slice(2)) + ';');
        continue;
      }
      if (key === 'team' || key === 'host') check(/^\d{1,3}$/.test(value));
      else if (key === 'shortname' || key === 'version') check(/^[\w. -]{1,64}$/.test(value));
      else continue;
    } else if (parent === 'game') {
      if (key === 'gametype') check(
        /^Arms Race armsrace-v\d+$/.test(value) ||
        /^Hell Raptors siege-v\d+$/.test(value) ||
        /^Glasswake glasswake-v\d+$/.test(value) ||
        /^The Forty-First Answer lasttoll-v\d+$/.test(value) ||
        /^Reverse Tower Defense rtd-v\d+$/.test(value) ||
        /^Scavenger Siege(?: \+ Custom \([a-f0-9]{12}\))? scav-v\d+$/.test(value) ||
        /^(?:Beyond All Reason test-\d{1,8}-[a-f0-9]{7,40}|Within Reason (?:Standard|Custom Units) \([a-f0-9]+\) custom-v\d+|(?:Tower Defense|Summoners Rift MOBA)(?: \+ Custom \([a-f0-9]+\))? (?:td|moba)-v\d+|Within Reason TD Verify [\w-]+ verify-v\d+)$/.test(value),
      );
      else if (key === 'mapname') check(/^[a-zA-Z0-9][a-zA-Z0-9 ._()+-]{0,90}$/.test(value));
      else if (/^(numallyteams|numteams|numplayers|numrestrictions|startpostype)$/.test(key)) check(/^\d{1,4}$/.test(value));
      else continue;
    } else if (/^allyteam/.test(parent)) {
      if (!/^(numallies|ally\d+|startrect(?:top|bottom|left|right))$/.test(key)) continue;
      check(/^[0-9.]{1,16}$/.test(value));
    } else if (/^team/.test(parent)) {
      if (key === 'side') check(/^(Armada|Cortex|Random|Legion)$/i.test(value) ||
        CUSTOM_FACTIONS.some(f => f.name.toLowerCase() === value.toLowerCase()));
      else if (/^(allyteam|handicap|rgbcolor|teamleader|startposx|startposz)$/.test(key)) check(/^[0-9. -]{1,48}$/.test(value));
      else continue;
    } else if (local && ['modoptions','mapoptions','restrict','options'].includes(parent)) {
      // These may include player-controlled scripts or encoded metadata.
      // Only for trusted, restricted local diagnosis with original asset access.
      if (/password|accountid|token|hostip|countrycode|playername|server_match_id/i.test(key)) continue;
    } else if (parent === 'modoptions') {
      // No arbitrary metadata, embedded scripts or free-text options.
      if ((['lt_enabled', 'wr_armsrace', 'experimentallegionfaction'].includes(key) && value === '1') ||
          (key === 'lt_mission' && /^[1-9]$/.test(value)) ||
          (key === 'lt_enemy_team' && /^[12]$/.test(value))) {
        out.push(key + '=' + value + ';');
        continue;
      }
      if (!/^(draft_mode|deathmode|teamcolors_anonymous_mode|quick_start|comrespawn|nowasting|transportenemy|allowpausegameplay|coop|evocom|startmetal|startenergy)$/.test(key)) continue;
      if (!/^(?:[0-9]{1,6}|enabled|disabled|com|default|normal|notcoms|own_com|random|fair|factory_discount|scav_only)$/.test(value)) continue;
    } else continue;
    out.push(key + '=' + value + ';');
  }
  check(!pending && !path.length && sections.has('game') && secrets.size);
  if (mission && typeof mission !== 'number') {
    check(matchesSetup(mission, fields.get('game/gametype'), fields.get('game/mapname')));
  } else if (mission) {
    check(fields.has('game/gametype') && fields.has('game/mapname') &&
      fields.has('modoptions/lt_mission') && fields.has('modoptions/lt_enabled') && fields.has('modoptions/lt_enemy_team'));
    if (sections.has('game/ai0')) {
      check(fields.has('ai0/shortname') && fields.get('ai0/team') === fields.get('modoptions/lt_enemy_team'));
    }
  }
  return Buffer.from(out.join('\n') + '\n');
}

const lengths = new Map([[1,5],[2,1],[4,5],[5,2],[8,5],[10,6],[13,3],[26,12],
  [19,6],[20,5],[71,4],[27,11],[29,22],[33,10],[36,16],[39,3],[51,5],[77,5]]);
// Local inspection only. Untrusted script options and replay behaviour remain
// potentially identifying. Never expose this file via the diagnostic API.
export async function sanitizeReplay(input: Buffer): Promise<Buffer> {
  return rewrite(input, false);
}

/**
 * PRIVATE ONLY. Result still contains arbitrary mod settings and opaque Lua.
 * Keep it under the same access restrictions as the original. Never return
 * this data to diagnostic APIs, or rely on it to fulfil erasure requests.
 */
export async function maskReplayForLocalPlayback(input: Buffer): Promise<Buffer> {
  return rewrite(input, true);
}

/**
 * Censored replay for balance review. Retains detailed gameplay,
 * which can itself be identifying. Not a guarantee of anonymity or sync.
 * Fail closed instead of falling back to either less restrictive mode.
 */
export async function censorCampaignReplay(input: Buffer, mission: ReplayScope): Promise<Buffer> {
  if (typeof mission === 'number') check(Number.isInteger(mission) && mission >= 1 && mission <= LAST_TOLL_MAPS.length);
  else check(mission && matchesSetup(mission, mission.gameType, mission.mapName));
  check(Buffer.isBuffer(input) && input.length <= CAMPAIGN_LIMIT);
  const state: ReplayCheck = { phase: 'header' };
  try {
    return await rewrite(input, false, mission, state);
  } catch {
    throw new CampaignReplayError(state.phase);
  }
}

type ReplayCheck = { phase: 'empty' | 'compression' | 'version' | 'layout' | 'header' | 'script' | 'statistics' | 'stream' | 'privacy' | 'size' | `packet-${number}` };
export class CampaignReplayError extends Error {
  constructor(readonly phase: ReplayCheck['phase']) {
    super('Unsupported replay or unsafe recording');
  }
}

// See tests/phase1/inspect_fixture.py and the Recoil resume packet filter.
// A dedicated server can request team statistics at game over. Neither the
// request nor the individual responses are needed for playback. Retain the
// validated final team graphs from the demo trailer instead.
const discardCampaignPackets = new Set([
  21, 29, 33, 38, 78, // CPU, player stats, sync response, latency and ping
  31,                 // legacy map drawings and labels
  41, 42, 43, 44, 45, 46, // sync debugger and game state dump
  60, 72,             // TEAMSTAT and REQUEST_TEAMSTAT
  65, 66,             // connection handshake and rejection text
]);
const campaignFixedPackets = new Map([
  [22, 2], // DIRECT_CONTROL: player
  [23, 7], // DC_UPDATE: player, status, heading, pitch
  [53, 4], // ALLIANCE: player, ally-team, state
]);

// Recoil 2026.09.03. Reject extensions and extra bytes on variable-sized
// order packets. AICOMMANDS can encode a common ID, options or param count
// once for the whole batch, with sentinels for fields repeated per order.
function checkOrder(p: Buffer) {
  const len = p.length;
  if (p[0] === 12) {
    check((len - 4) % 2 === 0);
    return;
  }
  if (p[0] === 16) {
    // AI share: player, AI, source and target teams, metal, energy, unit IDs.
    check(len >= 15 && (len - 15) % 2 === 0 && Number.isFinite(p.readFloatLE(7)) && Number.isFinite(p.readFloatLE(11)));
    return;
  }
  if (p[0] !== 15) {
    // Tracked AI orders additionally carry a 32-bit AI command identifier.
    const start = p[0] === 11 ? 17 : p[0] === 76 ? 25 : 21;
    check(len >= start && start + 4 * p.readUInt32LE(p[0] === 11 ? 13 : 17) === len);
    return;
  }
  check(len >= 17 && p[5] <= 1);
  const perId = p.readInt32LE(6) === 0;
  const perOptions = p[10] === 0xff;
  const params = p.readUInt16LE(11);
  let cursor = 15 + 2 * p.readUInt16LE(13);
  check(cursor + 2 <= len);
  const count = p.readUInt16LE(cursor);
  cursor += 2;
  const fixed = (perId ? 4 : 0) + (perOptions ? 1 : 0);
  if (params !== 0xffff) cursor += count * (fixed + 4 * params);
  else {
    for (let i = 0; i < count; i++) {
      cursor += fixed;
      check(cursor + 2 <= len);
      cursor += 2 + 4 * p.readUInt16LE(cursor);
    }
  }
  check(cursor === len);
}

async function rewrite(input: Buffer, local: boolean, mission?: ReplayScope, state?: ReplayCheck): Promise<Buffer> {
  const maxOutputLength = mission ? 4 * CAMPAIGN_LIMIT : LIMIT;
  if (state) state.phase = 'empty';
  check(input.length > 0);
  if (state) state.phase = 'compression';
  const raw = await decompress(input, { maxOutputLength });
  if (state) state.phase = 'header';
  check(raw.length >= 352 && raw.subarray(0,16).equals(Buffer.from('spring demofile\0')) &&
    raw.readUInt32LE(16) === 5 && raw.readUInt32LE(20) === 352);
  const header = Buffer.from(raw.subarray(0,352));
  if (state) {
    state.phase = 'version';
    check(supportedCampaignEngine(header));
    // Never forward any part of a local build label to diagnostic clients.
    header.fill(0,24,304);
    header.write('2026.09.03',24,'ascii');
    state.phase = 'layout';
  } else {
    check(header.subarray(24,35).equals(Buffer.from('2026.09.03\0')));
    header.fill(0,35,304);
  }
  let pos = 352 + raw.readUInt32LE(304);
  const end = pos + raw.readUInt32LE(308);
  check(pos > 352 && end > pos && end <= raw.length);
  const names = new Set<string>();
  if (state) state.phase = 'script';
  if (mission) check(pos - 352 <= CAMPAIGN_SCRIPT_LIMIT);
  const setupFields = new Map<string, string>();
  const script = redactScript(raw.subarray(352,pos), names, local, mission, setupFields);
  // Gather future joins before processing messages that may name those slots.
  if (local) {
    for (let cursor = pos; cursor < end;) {
      check(cursor + 8 < end);
      const len = raw.readUInt32LE(cursor + 4);
      cursor += 8;
      check(len > 0 && cursor + len <= end);
      const code = raw[cursor];
      if (code === 6 || code === 75) {
        const name = raw.toString('utf8',cursor + (code === 6 ? 3 : 6),cursor + len - 1);
        if (name) names.add(name);
      }
      cursor += len;
    }
    check(names.size <= 255);
  }
  const patterns = [...names].map(name => Buffer.from(name));
  if (state) state.phase = 'statistics';
  const tail = raw.subarray(end);
  check(tail.length === header.readUInt32LE(324) + header.readUInt32LE(336) + header.readUInt32LE(348));
  const players = header.readUInt32LE(320), teams = header.readUInt32LE(332), winners = header.readUInt32LE(348);
  // A dedicated demo can have only one team in its statistics table in
  // solo play. GAMEOVER refers to the two campaign alliances, not that table.
  const alliances = typeof mission === 'object'
    ? Number(setupFields.get('game/numallyteams') ?? teams) : mission ? 2 : teams;
  check(players <= 255 && teams > 0 && teams <= 255 && winners <= alliances);
  check(header.readUInt32LE(328) === 20 && header.readUInt32LE(340) === 80 && header.readUInt32LE(324) === players * 20);
  const teamStart = winners + players * 20;
  check(teamStart + teams * 4 <= tail.length && tail.subarray(0,winners).every(id => id < alliances));
  if (mission) tail.fill(0, winners, teamStart); // Per-player mouse/key statistics
  let records = 0;
  for (let i = 0; i < teams; i++) records += tail.readUInt32LE(teamStart + i * 4);
  check(teamStart + teams * 4 + records * 80 === tail.length);
  const stream = Buffer.allocUnsafe(raw.length + 64 * 1024);
  let n = 0;
  let chunkCount = 0;
  let hasFrame = false;
  while (pos < end) {
    if (state) state.phase = 'stream';
    if (++chunkCount % 8192 === 0) await new Promise<void>(resolve => setImmediate(resolve));
    check(pos + 8 < end);
    const l = raw.readUInt32LE(pos + 4);
    check(l && pos + 8 + l <= end);
    let p = raw.subarray(pos + 8, pos + 8 + l);
    const start = pos;
    pos += 8 + l;
    const op = p[0];
    if (state) state.phase = `packet-${op}`;
    check((start === 352 + raw.readUInt32LE(304)) === (op === 52));
    if (mission) {
      check(Number.isFinite(raw.readFloatLE(start)));
      if (op === 1 || op === 2) hasFrame = true;
      if (discardCampaignPackets.has(op)) continue;
    }
    switch (op) {
      case 3: case 7: case 32: case 35: case 38: case 49: case 54: case 61:
        continue;
      case 50:
        if (typeof mission === 'object') continue;
        if (mission) {
          // Exact LuaRules actions only. Decode as Latin-1 so bytes with
          // their high bit set cannot be mistaken for ASCII characters.
          check(l >= 7 && p.readUInt16LE(1) === l);
          if (p.readUInt16LE(4) !== 100 || p[6] !== 0 || l > 24 ||
              !/^lt:(?:skip|act:[1-9]\d{0,5}:[12])$/.test(p.toString('latin1', 7))) continue;
          break;
        }
        if (!local) continue;
        check(l >= 7 && p.readUInt16LE(1) === l);
        if (p.includes('WR_REPORT') || p.includes('WR_TELEMETRY') ||
            patterns.some(name => p.includes(name))) continue;
        break;
      case 52: {
        check(n === 0 && l >= 137 && p.readUInt16LE(1) === l && p.readUInt16LE(3) === l - 137);
        if (mission) {
          const setup = inflateSync(p.subarray(5, -132), { maxOutputLength: CAMPAIGN_SCRIPT_LIMIT });
          const embedded = new Map<string, string>();
          redactScript(setup, names, false, mission, embedded);
          check(embedded.size === setupFields.size);
          for (const [key, value] of embedded) check(setupFields.get(key) === value);
        }
        const data = deflateSync(script);
        check(data.length + 137 <= 65535);
        p = Buffer.concat([p.subarray(0,5), data, p.subarray(-132)]);
        p.writeUInt16LE(p.length,1);
        p.writeUInt16LE(data.length,3);
        break;
      }
      case 9:
        check(l === 17);
        p = Buffer.alloc(17); p[0] = 9;
        break;
      case 70: // AI_CREATED, includes the AI display name
        check(mission && l >= 6 && p[1] === l && (typeof mission === 'object' || (p[3] === 0 && (p[4] === 1 || p[4] === 2))) && p[l - 1] === 0);
        p = Buffer.concat([p.subarray(0, 5), Buffer.from('AI_' + p[3] + '\0')]);
        p[1] = p.length;
        break;
      case 6: case 75: {
        const prefix = op === 6 ? 3 : 6;
        check(l > prefix && (op === 6 ? p[1] : p.readUInt16LE(1)) === l && p[l - 1] === 0);
        const old = p.subarray(prefix,l - 1).toString('utf8');
        if (old) names.add(old);
        if (mission) check(names.size <= 255 && (op !== 75 || p[4] <= 1));
        p = Buffer.concat([p.subarray(0,prefix), Buffer.from(alias(p[op === 6 ? 2 : 3]) + '\0')]);
        if (op === 6) p[1] = p.length;
        else p.writeUInt16LE(p.length,1);
        break;
      }
      case 30:
        // GAMEOVER: byte count, source slot, then one byte per winning ally-team.
        check(l >= 3 && p[1] === l && l <= alliances + 3 && p.subarray(3).every(id => id < alliances));
        break;
      case 11: case 12: case 14: case 15: case 16: case 76:
        check((mission || op < 16) && l >= 4 && p.readUInt16LE(1) === l);
        if (mission) checkOrder(p);
        break;
      default: check(lengths.get(op) === l || (mission && campaignFixedPackets.get(op) === l));
    }
    check(n + p.length + 8 <= stream.length);
    raw.copy(stream,n,start,start+4);
    stream.writeUInt32LE(p.length,n+4);
    n += 8 + p.copy(stream,n+8);
  }
  if (state) state.phase = 'stream';
  header.writeUInt32LE(script.length,304);
  header.writeUInt32LE(n,308);
  if (mission) check(hasFrame && header.length + script.length + n + tail.length <= maxOutputLength);
  const result = Buffer.concat([header,script,stream.subarray(0,n),tail]);
  if (state) state.phase = 'privacy';
  for (const name of names) if (name.length >= 4) check(!result.includes(name));
  if (state) state.phase = 'size';
  const compressed = await compress(result);
  if (mission) check(compressed.length <= CAMPAIGN_LIMIT);
  return compressed;
}

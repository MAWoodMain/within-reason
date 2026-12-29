#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MATCH_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/;
const MAX_ERROR_BODY_CHARS = 500;

export function validateMatchId(matchId) {
  if (typeof matchId !== 'string' || !matchId) {
    return false;
  }
  if (
    matchId.includes('\0') ||
    matchId.includes('/') ||
    matchId.includes('\\') ||
    matchId.includes('..')
  ) {
    return false;
  }
  return MATCH_ID_RE.test(matchId);
}

export function redactToken(text, token) {
  const str = String(text ?? '');
  if (!token) {
    return str;
  }
  return str.split(token).join('[REDACTED]');
}

function formatErrorBody(rawBody, token, maxLen = MAX_ERROR_BODY_CHARS) {
  const redacted = redactToken(rawBody, token).trim();
  if (redacted.length <= maxLen) {
    return redacted;
  }
  return `${redacted.slice(0, maxLen)}... [truncated ${redacted.length - maxLen} chars]`;
}

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function parseDotEnv(content) {
  const result = {};
  if (typeof content !== 'string') {
    return result;
  }
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    let key = trimmed.slice(0, eqIdx).trim();
    if (key.startsWith('export ')) {
      key = key.slice('export '.length).trim();
    }
    if (!key) {
      continue;
    }

    const rawVal = trimmed.slice(eqIdx + 1).trim();
    if (!rawVal) {
      result[key] = '';
      continue;
    }

    if ((rawVal.startsWith('"') || rawVal.startsWith("'")) && rawVal.length >= 2) {
      const quote = rawVal[0];
      let closeIdx = -1;
      for (let i = 1; i < rawVal.length; i++) {
        if (quote === '"' && rawVal[i] === '\\' && i + 1 < rawVal.length) {
          i++;
          continue;
        }
        if (rawVal[i] === quote) {
          closeIdx = i;
          break;
        }
      }
      if (closeIdx !== -1) {
        const trailing = rawVal.slice(closeIdx + 1).trim();
        if (trailing === '' || trailing.startsWith('#')) {
          let val = rawVal.slice(1, closeIdx);
          if (quote === '"') {
            val = val.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
          }
          result[key] = val;
          continue;
        }
      }
    }

    result[key] = rawVal.replace(/(?:^|\s)#.*$/, '').trim();
  }
  return result;
}

export function loadEnvConfig(env = process.env, cwd = process.cwd()) {
  const envLocalPath = path.join(cwd, '.env.local');
  let dotEnvConfig = {};
  if (fs.existsSync(envLocalPath)) {
    try {
      const content = fs.readFileSync(envLocalPath, 'utf8');
      dotEnvConfig = parseDotEnv(content);
    } catch {
      // Ignore read errors
    }
  }

  const rawUrl =
    (env.WITHIN_REASON_URL && env.WITHIN_REASON_URL.trim()) ||
    (dotEnvConfig.WITHIN_REASON_URL && dotEnvConfig.WITHIN_REASON_URL.trim()) ||
    'http://localhost:8453';
  const url = rawUrl.replace(/\/+$/, '');
  const token =
    (env.WITHIN_REASON_ADMIN_TOKEN && env.WITHIN_REASON_ADMIN_TOKEN.trim()) ||
    (dotEnvConfig.WITHIN_REASON_ADMIN_TOKEN && dotEnvConfig.WITHIN_REASON_ADMIN_TOKEN.trim()) ||
    '';

  return { url, token };
}

export function parseCliArgs(args) {
  let command = null;
  const options = {
    mode: undefined,
    hasReports: false,
    hasErrors: false,
    pinned: false,
    map: undefined,
    since: undefined,
    limit: undefined,
    days: undefined,
    json: false,
    out: undefined,
    replayOnly: false,
    matchId: undefined,
    help: false,
  };

  const readValue = (flag, index) => {
    const next = args[index + 1];
    if (next === undefined || next === '' || next.startsWith('-')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return next;
  };

  const setCommand = (nextCmd) => {
    if (command !== null && command !== nextCmd && nextCmd !== 'help' && command !== 'help') {
      throw new Error(`Conflicting commands: --${command} and --${nextCmd}`);
    }
    if (command !== 'help') {
      command = nextCmd;
    }
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      command = 'help';
      options.help = true;
    } else if (arg === '--players' || arg === '--td-leaderboard') {
      setCommand(arg.slice(2));
    } else if (arg === '--player') {
      setCommand('player');
      options.player = readValue(arg, i++);
    } else if (arg === '--include-modified') {
      options.includeModified = true;
    } else if (['--pack-version', '--difficulty', '--layout', '--wave-preset',
                '--creep-pack', '--sort', '--search', '--min-humans', '--max-humans', '--offset'].includes(arg)) {
      const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      options[key] = readValue(arg, i++);
    } else if (arg === '--list') {
      setCommand('list');
    } else if (arg === '--summary') {
      setCommand('summary');
    } else if (arg === '--storage') {
      setCommand('storage');
    } else if (arg === '--inspect') {
      setCommand('inspect');
      options.matchId = readValue(arg, i);
      i++;
    } else if (arg === '--download') {
      setCommand('download');
      options.matchId = readValue(arg, i);
      i++;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--has-reports') {
      options.hasReports = true;
    } else if (arg === '--has-errors') {
      options.hasErrors = true;
    } else if (arg === '--pinned') {
      options.pinned = true;
    } else if (arg === '--replay-only') {
      options.replayOnly = true;
    } else if (arg === '--mode') {
      options.mode = readValue(arg, i);
      i++;
    } else if (arg === '--map') {
      options.map = readValue(arg, i);
      i++;
    } else if (arg === '--since') {
      options.since = readValue(arg, i);
      i++;
    } else if (arg === '--limit') {
      options.limit = readValue(arg, i);
      i++;
    } else if (arg === '--days') {
      options.days = readValue(arg, i);
      i++;
    } else if (arg === '--out') {
      options.out = readValue(arg, i);
      i++;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  return { command: command ?? 'help', options };
}

export function buildApiUrl(baseUrl, endpoint, queryParams = {}) {
  const url = new URL(`${baseUrl}${endpoint}`);
  for (const [key, val] of Object.entries(queryParams)) {
    if (val !== undefined && val !== null && val !== '') {
      url.searchParams.set(key, String(val));
    }
  }
  return url.toString();
}

function printHelp() {
  console.log(`
Within Reason Operator CLI (node scripts/fetch-admin-report.mjs)

USAGE:
  node scripts/fetch-admin-report.mjs <COMMAND> [options]

COMMANDS:
  --players                   Player totals [--search name] [--sort matches|lastSeen|playtime|wins]
  --player <name>             Player stats and recent matches
  --td-leaderboard            Rank TD runs [--pack-version v] [--difficulty d] [--layout l]
                              [--wave-preset p] [--creep-pack p] [--include-modified]
                              [--min-humans n] [--max-humans n]
  --offset <N>                Skip the first N metrics results
  --list                      List archived matches
  --summary                   Show telemetry & interview summary analytics
  --inspect <matchId>         Inspect detailed match report, telemetry & interviews
  --download <matchId>        Download match .zip bundle (or --replay-only .sdfz)
  --storage                   Show archive storage metrics and cleanup status
  --help, -h                  Show this help message

OPTIONS:
  --mode <mode>               Filter by mode ('td', 'rtd', 'moba', 'standard', 'armsrace', 'scav', 'glasswake', 'siege', 'lasttoll')
  --has-reports               Filter matches with submitted player reports
  --has-errors                Filter matches with client errors or server desyncs
  --pinned                    Filter pinned matches
  --map <substr>              Filter by map name substring
  --since <iso>               Filter matches since ISO timestamp
  --limit <N>                 Max matches to return (default 50, max 200)
  --days <N>                  Analytics summary window in days (default 14)
  --out <dir>                 Output directory for downloads (default current dir)
  --replay-only               Download raw .sdfz replay instead of full .zip bundle
  --json                      Output raw JSON instead of formatted text

ENVIRONMENT:
  WITHIN_REASON_URL           Base URL of Within Reason server (default: http://localhost:8453)
  WITHIN_REASON_ADMIN_TOKEN   Admin Bearer token (required; loaded from process.env or .env.local)
`);
}

function printMatchesList(data) {
  const matches = Array.isArray(data?.matches) ? data.matches : [];
  const total = typeof data?.total === 'number' ? data.total : matches.length;
  console.log(`=== Archived Matches (${matches.length} shown, ${total} total) ===`);
  if (matches.length === 0) {
    console.log('No matches found matching criteria.');
    return;
  }
  for (const m of matches) {
    const pinStr = m.pinned ? '[PIN] ' : '      ';
    const outcomeParts = [m.outcome?.status ?? 'unknown'];
    if (m.outcome?.result && m.outcome.result !== 'unknown') {
      outcomeParts.push(m.outcome.result);
    }
    if (typeof m.outcome?.waveReached === 'number') {
      outcomeParts.push(`w${m.outcome.waveReached}`);
    }
    const metaBits = [
      `${m.durationSec ?? 0}s`,
      outcomeParts.join('/'),
      `reports=${m.reportCount ?? 0}`,
      `errors=${m.clientErrorCount ?? 0}`,
      ...(m.serverDesync ? [`desync=${m.serverDesync.firstFrame ?? 'yes'}`] : []),
      `interviews=${m.interviewCount ?? 0}`,
    ];
    console.log(
      `${pinStr}${m.matchId} | ${m.gameMode} | ${m.mapName} | ${m.startedAt} | ${metaBits.join(' | ')}`,
    );
  }
}

function printAnalyticsSummary(data) {
  console.log(`=== Analytics Summary (mode=${data.mode}, last ${data.days} days) ===`);
  const avgDur = typeof data.avgDurationSec === 'number' ? Math.round(data.avgDurationSec) : 0;
  const funStr =
    typeof data.avgFunRating === 'number' ? data.avgFunRating.toFixed(2) : 'N/A';
  console.log(
    `Matches: ${data.matchCount ?? 0} (${data.completedCount ?? 0} completed) | Avg Duration: ${avgDur}s`,
  );
  console.log(
    `Matches With Errors: ${data.matchesWithErrors ?? 0} | Interviews: ${data.interviewCount ?? 0} | Avg Fun Rating: ${funStr}`,
  );

  const diff = data.difficultyCounts || {};
  console.log(
    `Difficulty Counts: too_easy=${diff.too_easy ?? 0}, just_right=${diff.just_right ?? 0}, too_hard=${diff.too_hard ?? 0}`,
  );

  const catEntries = Object.entries(data.reportCategoryCounts || {});
  if (catEntries.length > 0) {
    console.log('Report Categories:');
    for (const [cat, count] of catEntries) {
      console.log(`  - ${cat}: ${count}`);
    }
  } else {
    console.log('Report Categories: none');
  }

  if (data.glasswake) {
    const { decidedMatches, avgWaveReached, victoryRate } = data.glasswake;
    console.log(`Glasswake · ${decidedMatches} decided · average wave ${avgWaveReached?.toFixed(1) ?? '—'} · ${Math.round(victoryRate * 100)}% victories`);
  }
  if (data.td) {
    console.log('\nTD Analytics:');
    const avgWave =
      typeof data.td.avgWaveReached === 'number'
        ? data.td.avgWaveReached.toFixed(1)
        : 'N/A';
    const vicRate =
      typeof data.td.victoryRate === 'number'
        ? `${(data.td.victoryRate * 100).toFixed(1)}%`
        : 'N/A';
    console.log(`  Avg Wave Reached: ${avgWave} | Victory Rate: ${vicRate}`);
    if (Array.isArray(data.td.topLeakedCreeps) && data.td.topLeakedCreeps.length > 0) {
      console.log('  Top Leaked Creeps:');
      for (const creep of data.td.topLeakedCreeps) {
        console.log(`    - ${creep.defName}: ${creep.count}`);
      }
    }
    if (Array.isArray(data.td.towerStats) && data.td.towerStats.length > 0) {
      console.log('  Tower Stats (all matches and lanes combined):');
      const totalDamage = data.td.towerStats.reduce((sum, t) => sum + (t.totalDamage ?? 0), 0);
      for (const t of data.td.towerStats) {
        const dmg = typeof t.totalDamage === 'number' ? Math.round(t.totalDamage) : 0;
        const share = totalDamage > 0 ? `${((100 * dmg) / totalDamage).toFixed(1)}%` : 'N/A';
        const perTower = t.damagePerTowerWave?.toFixed(0) ?? 'N/A';
        const perMetal = t.damagePerMetalWave?.toFixed(2) ?? 'N/A';
        console.log(
          `    - ${t.towerId}: built=${t.totalBuilt} (matches=${t.matchesBuilt}), kills=${t.totalKills}, dmg=${dmg}, damage share=${share}, dmg/tower/wave=${perTower}, dmg/metal/wave=${perMetal}`,
        );
      }
    }
  }
}

function printStorageStats(data) {
  console.log('=== Archive Storage Status ===');
  console.log(`Archive Directory: ${data.archiveDir || 'N/A'}`);
  console.log(`Matches: ${data.matchCount ?? 0} (${data.pinnedCount ?? 0} pinned)`);
  const ratioPct = (typeof data.usageRatio === 'number' ? data.usageRatio * 100 : 0).toFixed(1);
  console.log(
    `Usage: ${formatBytes(data.usedBytes)} / ${formatBytes(data.maxBytes)} (${ratioPct}%)`,
  );
  console.log(`Pinned Bytes: ${formatBytes(data.pinnedBytes)}`);
  if (data.pinnedWarning) {
    console.log('WARNING: Pinned matches exceed 80% of maximum archive capacity.');
  }
}

function printMatchInspection(data) {
  const m = data.meta || {};
  console.log(`=== Match Inspection: ${m.matchId || 'unknown'} ===`);
  console.log(
    `Mode: ${m.gameMode || 'N/A'} | Map: ${m.mapName || 'N/A'} | Duration: ${m.durationSec ?? 0}s`,
  );
  console.log(`Started: ${m.startedAt || 'N/A'}${m.endedAt ? ` | Ended: ${m.endedAt}` : ''}`);
  const outcomeBits = [m.outcome?.status ?? 'unknown'];
  if (m.outcome?.result && m.outcome.result !== 'unknown') {
    outcomeBits.push(m.outcome.result);
  }
  if (typeof m.outcome?.waveReached === 'number') {
    outcomeBits.push(`Wave ${m.outcome.waveReached}`);
  }
  if (typeof m.outcome?.livesRemaining === 'number') {
    outcomeBits.push(`Lives ${m.outcome.livesRemaining}`);
  }
  console.log(`Outcome: ${outcomeBits.join(' | ')}`);
  console.log(
    `Pinned: ${m.pinned ? 'Yes' : 'No'} | Reports: ${m.reportCount ?? 0} | Client Errors: ${m.clientErrorCount ?? 0} | Server desync: ${m.serverDesync ? (m.serverDesync.firstFrame ?? 'yes') : 'none recorded'} | Interviews: ${m.interviewCount ?? 0}`,
  );
  if (m.adminNotes) {
    console.log(`Admin Notes: ${m.adminNotes}`);
  }
  if (Array.isArray(m.tags) && m.tags.length > 0) {
    console.log(`Tags: ${m.tags.join(', ')}`);
  }

  const reports = Array.isArray(data.reports) ? data.reports : [];
  console.log(`\nReports (${reports.length}):`);
  for (const r of reports) {
    const frameStr = typeof r.gameFrame === 'number' ? `frame ${r.gameFrame}` : 'frame ?';
    const secStr =
      typeof r.approxGameSec === 'number' ? ` (${Math.round(r.approxGameSec)}s)` : '';
    const errCount = Array.isArray(r.context?.recentErrors)
      ? r.context.recentErrors.length
      : 0;
    const errStr = errCount > 0 ? ` [${errCount} recentErrors]` : '';
    console.log(
      `  - #${r.reportSeq} [${r.category}/${r.source}] ${r.playerName} @ ${frameStr}${secStr}${errStr}: ${r.note}`,
    );
    if (r.postGameNote) {
      console.log(`    Post-game note: ${r.postGameNote}`);
    }
  }

  console.log('\nTelemetry:');
  if (!data.telemetry) {
    console.log('  (none)');
  } else {
    const tel = data.telemetry;
    const durPart =
      typeof tel.durationSec === 'number' ? ` | Duration: ${tel.durationSec}s` : '';
    console.log(`  Mode: ${tel.gameMode}${durPart}`);
    if (tel.gameMode === 'td') {
      const waveCount = Array.isArray(tel.waves) ? tel.waves.length : 0;
      const towerTypes = tel.towers ? Object.keys(tel.towers).length : 0;
      console.log(
        `  Wave Reached: ${tel.waveReached ?? 'N/A'} | Lives Remaining: ${tel.livesRemaining ?? 'N/A'} | Waves Recorded: ${waveCount} | Tower Types: ${towerTypes}`,
      );
    } else if (tel.gameMode === 'armsrace') {
      console.log(`  Final era ${tel.armsRaceEra ?? '—'} | Teams ${tel.teamCount ?? '—'}`);
    } else if (tel.gameMode === 'glasswake') {
      console.log(
        `  Wave ${tel.waveReached ?? '—'} | Swarm kills ${tel.glasswake?.swarmKills ?? '—'} | Commanders left ${tel.glasswake?.commanders ?? '—'}`,
      );
    } else if (tel.gameMode === 'moba') {
      const champCount = Array.isArray(tel.champions) ? tel.champions.length : 0;
      console.log(
        `  Blue Kills: ${tel.blueKills ?? 0} | Red Kills: ${tel.redKills ?? 0} | Champions: ${champCount}`,
      );
    } else {
      console.log(
        `  Teams: ${tel.teamCount ?? 'N/A'} | Custom Units Built: ${tel.customUnitsBuiltCount ?? 0}`,
      );
    }
  }

  const interviews = Array.isArray(data.interviews) ? data.interviews : [];
  console.log(`\nInterviews (${interviews.length}):`);
  for (const iv of interviews) {
    const parts = [
      `fun=${iv.funRating ?? 'N/A'}`,
      `difficulty=${iv.difficulty ?? 'N/A'}`,
    ];
    if (typeof iv.unfairWave === 'number') {
      parts.push(`unfairWave=${iv.unfairWave}`);
    }
    if (Array.isArray(iv.strongPicks) && iv.strongPicks.length > 0) {
      parts.push(`strong=[${iv.strongPicks.join(', ')}]`);
    }
    if (Array.isArray(iv.weakPicks) && iv.weakPicks.length > 0) {
      parts.push(`weak=[${iv.weakPicks.join(', ')}]`);
    }
    console.log(`  - ${iv.playerName}: ${parts.join(' | ')}`);
    if (iv.freeText) {
      console.log(`    "${iv.freeText}"`);
    }
  }
}

export async function runCli(
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  fetchImpl = globalThis.fetch,
) {
  const { url, token } = loadEnvConfig(env, cwd);

  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${redactToken(msg, token)}`);
    return 1;
  }

  const { command, options } = parsed;

  if (command === 'help' || options.help) {
    printHelp();
    return 0;
  }

  if (!token) {
    console.error(
      'Error: WITHIN_REASON_ADMIN_TOKEN is required. Set it in environment or .env.local.',
    );
    return 1;
  }

  const jsonHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };

  try {
    if (['players', 'player', 'td-leaderboard'].includes(command)) {
      const { mode, days, sort, search, limit, offset, packVersion, difficulty,
        layout, wavePreset, creepPack, minHumans, maxHumans } = options;
      const leaderboard = command === 'td-leaderboard';
      const endpoint = leaderboard ? 'leaderboards/td' : command === 'player'
        ? 'players/' + encodeURIComponent(options.player) : 'players';
      const query = leaderboard
        ? { packVersion, difficulty, layout, wavePreset, creepPack, minHumans, maxHumans,
            standardRulesOnly: !options.includeModified, limit, offset }
        : { mode, days, sort, search, limit, offset };
      const endpointUrl = buildApiUrl(url, '/api/admin/metrics/' + endpoint, query);
      const res = await fetchImpl(endpointUrl, { headers: jsonHeaders });
      if (!res.ok) {
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(await res.text(), token)}`);
        return 1;
      }
      const data = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else if (leaderboard) {
        console.table(data.runs.map((r, i) => ({
          rank: Number(offset ?? 0) + i + 1, squad: r.players.join(', '), wave: r.waveReached,
          lives: r.livesRemaining, outcome: r.outcomeResult || r.outcomeStatus,
          seconds: r.durationSec, version: r.modePackVersion, difficulty: r.tdDifficulty,
          layout: r.tdLayout, preset: r.tdWavePreset, rules: r.tdRuleModifiers.join(', ') || 'standard',
          match: r.matchId,
        })));
      } else {
        console.table((data.players ?? [data.player]).map(p => ({
          player: p.displayName, played: p.matchesPlayed, watched: p.matchesSpectated,
          wins: p.wins, losses: p.losses, draws: p.draws, hours: (p.totalDurationSec / 3600).toFixed(1),
          mode: p.favoriteMode, map: p.favoriteMap, lastSeen: p.lastSeenAt,
        })));
        if (data.matches) console.table(data.matches.map(m => ({
          date: m.startedAt, mode: m.mode, map: m.mapName, result: m.result,
          seconds: m.durationSec, settings: m.settings, match: m.matchId,
        })));
      }
      return 0;
    }
    if (command === 'list') {
      const query = {
        mode: options.mode,
        hasReports: options.hasReports ? '1' : undefined,
        hasErrors: options.hasErrors ? '1' : undefined,
        pinned: options.pinned ? '1' : undefined,
        map: options.map,
        since: options.since,
        limit: options.limit,
      };
      const endpointUrl = buildApiUrl(url, '/api/admin/matches', query);
      const res = await fetchImpl(endpointUrl, { headers: jsonHeaders });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(text, token)}`);
        return 1;
      }
      const data = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        printMatchesList(data);
      }
      return 0;
    }

    if (command === 'summary') {
      const query = {
        mode: options.mode,
        days: options.days,
      };
      const endpointUrl = buildApiUrl(url, '/api/admin/analytics/summary', query);
      const res = await fetchImpl(endpointUrl, { headers: jsonHeaders });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(text, token)}`);
        return 1;
      }
      const data = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        printAnalyticsSummary(data);
      }
      return 0;
    }

    if (command === 'storage') {
      const endpointUrl = buildApiUrl(url, '/api/admin/storage');
      const res = await fetchImpl(endpointUrl, { headers: jsonHeaders });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(text, token)}`);
        return 1;
      }
      const data = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        printStorageStats(data);
      }
      return 0;
    }

    if (command === 'inspect') {
      if (!validateMatchId(options.matchId)) {
        console.error('Error: Invalid matchId. Must be 2-128 alphanumeric/._- characters with no path traversal.');
        return 1;
      }
      const endpointUrl = buildApiUrl(
        url,
        `/api/admin/matches/${encodeURIComponent(options.matchId)}`,
      );
      const res = await fetchImpl(endpointUrl, { headers: jsonHeaders });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(text, token)}`);
        return 1;
      }
      const data = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        printMatchInspection(data);
      }
      return 0;
    }

    if (command === 'download') {
      if (!validateMatchId(options.matchId)) {
        console.error('Error: Invalid matchId. Must be 2-128 alphanumeric/._- characters with no path traversal.');
        return 1;
      }

      const outDir = path.resolve(cwd, options.out || '.');
      const defaultFilename = options.replayOnly
        ? `${options.matchId}.sdfz`
        : `${options.matchId}-bundle.zip`;
      const resolvedFilePath = path.resolve(outDir, defaultFilename);
      const outDirPrefix = outDir.endsWith(path.sep) ? outDir : `${outDir}${path.sep}`;
      if (!resolvedFilePath.startsWith(outDirPrefix)) {
        console.error('Error: Resolved output path escapes target output directory.');
        return 1;
      }

      const endpoint = options.replayOnly
        ? `/api/admin/matches/${encodeURIComponent(options.matchId)}/replay`
        : `/api/admin/matches/${encodeURIComponent(options.matchId)}/bundle.zip`;
      const endpointUrl = buildApiUrl(url, endpoint);
      const res = await fetchImpl(endpointUrl, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${formatErrorBody(text, token)}`);
        return 1;
      }

      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (!fs.existsSync(outDir)) {
        fs.mkdirSync(outDir, { recursive: true });
      }
      fs.writeFileSync(resolvedFilePath, buffer);

      console.log(`Successfully downloaded ${buffer.length} bytes to ${resolvedFilePath}`);
      return 0;
    }

    console.error('Error: Unknown command. Run with --help for usage.');
    return 1;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${redactToken(msg, token)}`);
    return 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  runCli().then((code) => {
    process.exitCode = code;
  });
}

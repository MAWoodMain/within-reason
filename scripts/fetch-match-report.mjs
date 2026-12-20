import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    
    const commentIdx = val.indexOf(' #');
    if (commentIdx !== -1) {
      val = val.slice(0, commentIdx).trim();
    }
    
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

export function loadEnvConfig(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()) {
  const envLocalPath = path.join(cwd, '.env.local');
  let dotEnvConfig: Record<string, string> = {};
  if (fs.existsSync(envLocalPath)) {
    try {
      const content = fs.readFileSync(envLocalPath, 'utf8');
      dotEnvConfig = parseDotEnv(content);
    } catch {
      // Ignore read errors
    }
  }

  const url = (env.WITHIN_REASON_URL || dotEnvConfig.WITHIN_REASON_URL || 'http://localhost:8453').replace(/\/+$/, '');
  const token = env.WITHIN_REASON_ADMIN_TOKEN || dotEnvConfig.WITHIN_REASON_ADMIN_TOKEN || '';

  return { url, token };
}

export interface CliOptions {
  mode?: string;
  hasReports: boolean;
  hasErrors: boolean;
  pinned: boolean;
  map?: string;
  since?: string;
  limit?: string;
  days?: string;
  json: boolean;
  out?: string;
  replayOnly: boolean;
  matchId?: string;
  help: boolean;
}

export function parseCliArgs(args: string[]): { command: string; options: CliOptions } {
  let command = 'help';
  const options: CliOptions = {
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

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--list') {
      command = 'list';
    } else if (arg === '--summary') {
      command = 'summary';
    } else if (arg === '--inspect') {
      command = 'inspect';
      if (args[i + 1] && !args[i + 1].startsWith('-')) {
        options.matchId = args[++i];
      }
    } else if (arg === '--download') {
      command = 'download';
      if (args[i + 1] && !args[i + 1].startsWith('-')) {
        options.matchId = args[++i];
      }
    } else if (arg === '--storage') {
      command = 'storage';
    } else if (arg === '--help' || arg === '-h') {
      command = 'help';
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--mode') {
      options.mode = args[++i];
    } else if (arg === '--has-reports') {
      options.hasReports = true;
    } else if (arg === '--has-errors') {
      options.hasErrors = true;
    } else if (arg === '--pinned') {
      options.pinned = true;
    } else if (arg === '--map') {
      options.map = args[++i];
    } else if (arg === '--since') {
      options.since = args[++i];
    } else if (arg === '--limit') {
      options.limit = args[++i];
    } else if (arg === '--days') {
      options.days = args[++i];
    } else if (arg === '--out') {
      options.out = args[++i];
    } else if (arg === '--replay-only') {
      options.replayOnly = true;
    } else if (!arg.startsWith('-') && !options.matchId && (command === 'inspect' || command === 'download')) {
      options.matchId = arg;
    }
  }

  return { command, options };
}

export function buildApiUrl(baseUrl: string, endpoint: string, queryParams: Record<string, any> = {}): string {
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
Within Reason Agent CLI Fetch Helper (npm run fetch:matches)

USAGE:
  node scripts/fetch-match-report.mjs <COMMAND> [options]

COMMANDS:
  --list                      List archived matches
  --summary                   Show telemetry & interview summary analytics
  --inspect <matchId>         Inspect detailed match report, telemetry & interviews
  --download <matchId>        Download match .zip bundle (or --replay-only .sdfz)
  --storage                   Show archive storage metrics and cleanup status
  --help, -h                  Show this help message

OPTIONS:
  --mode <mode>               Filter by mode ('td', 'moba', 'standard')
  --has-reports               Filter matches with submitted player reports
  --has-errors                Filter matches with client error logs
  --pinned                    Filter pinned matches
  --map <substr>              Filter by map name substring
  --since <iso>               Filter matches since ISO timestamp
  --limit <N>                 Max matches to return (default 50, max 200)
  --days <N>                  Analytics summary window in days (default 7)
  --out <dir>                 Output directory for downloads (default current dir)
  --replay-only               Download raw .sdfz replay instead of full .zip bundle
  --json                      Output raw JSON instead of formatted text
  
ENVIRONMENT:
  WITHIN_REASON_URL           Base URL of Within Reason server (default: http://localhost:8453)
  WITHIN_REASON_ADMIN_TOKEN   Admin Bearer token (required; loaded from process.env or .env.local)
`);
}

export async function runCli(
  argv: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
  fetchImpl: typeof global.fetch = global.fetch
): Promise<number> {
  const { url, token } = loadEnvConfig(env, cwd);
  const { command, options } = parseCliArgs(argv);

  if (command === 'help' || options.help) {
    printHelp();
    return 0;
  }

  if (!token) {
    console.error('Error: WITHIN_REASON_ADMIN_TOKEN is required. Set it in environment or .env.local.');
    return 1;
  }

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/json',
  };

  try {
    if (command === 'list') {
      const query = {
        mode: options.mode,
        hasReports: options.hasReports ? 'true' : undefined,
        hasErrors: options.hasErrors ? 'true' : undefined,
        pinned: options.pinned ? 'true' : undefined,
        map: options.map,
        since: options.since,
        limit: options.limit,
      };
      const endpointUrl = buildApiUrl(url, '/api/admin/matches', query);
      const res = await fetchImpl(endpointUrl, { headers });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${text}`);
        return 1;
      }
      const data: any = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        console.log(`=== Archived Matches (${data.total || data.matches?.length || 0}) ===`);
        const matches = data.matches || [];
        if (matches.length === 0) {
          console.log('No matches found matching criteria.');
        } else {
          for (const m of matches) {
            const pinnedStr = m.pinned ? '📌 ' : '   ';
            const repCount = m.reportCount > 0 ? ` [${m.reportCount} reports]` : '';
            const errCount = m.errorCount > 0 ? ` [${m.errorCount} errors]` : '';
            console.log(`${pinnedStr}${m.matchId} | ${m.mode || 'unknown'} | ${m.mapName || 'unknown'} | duration: ${Math.round((m.durationMs || 0) / 1000)}s${repCount}${errCount}`);
          }
        }
      }
      return 0;
    }

    if (command === 'summary') {
      const query = {
        mode: options.mode,
        days: options.days,
      };
      const endpointUrl = buildApiUrl(url, '/api/admin/analytics/summary', query);
      const res = await fetchImpl(endpointUrl, { headers });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${text}`);
        return 1;
      }
      const data: any = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        console.log(`=== Analytics Summary (${data.windowDays || 7} days) ===`);
        console.log(`Total Matches: ${data.totalMatches || 0}`);
        console.log(`Total Player Reports: ${data.totalReports || 0}`);
        console.log(`Total Interviews: ${data.totalInterviews || 0}`);
        console.log(`Total Client Errors: ${data.totalErrors || 0}`);
        if (data.modeBreakdown) {
          console.log('\nMode Breakdown:');
          for (const [m, count] of Object.entries(data.modeBreakdown)) {
            console.log(`  - ${m}: ${count}`);
          }
        }
      }
      return 0;
    }

    if (command === 'storage') {
      const endpointUrl = buildApiUrl(url, '/api/admin/storage');
      const res = await fetchImpl(endpointUrl, { headers });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${text}`);
        return 1;
      }
      const data: any = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        console.log('=== Archive Storage Status ===');
        console.log(`Archive Directory: ${data.archiveDir || 'N/A'}`);
        console.log(`Total Stored Matches: ${data.matchCount || 0}`);
        console.log(`Total Size: ${((data.totalBytes || 0) / (1024 * 1024)).toFixed(2)} MB`);
        console.log(`Max Allowed Size: ${data.maxGb || 10} GB`);
        console.log(`Usage: ${data.usagePercent || 0}%`);
      }
      return 0;
    }

    if (command === 'inspect') {
      if (!options.matchId) {
        console.error('Error: --inspect requires a <matchId>');
        return 1;
      }
      const endpointUrl = buildApiUrl(url, `/api/admin/matches/${encodeURIComponent(options.matchId)}`);
      const res = await fetchImpl(endpointUrl, { headers });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${text}`);
        return 1;
      }
      const data: any = await res.json();
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        const m = data.match || data;
        console.log(`=== Match Inspection: ${m.matchId || options.matchId} ===`);
        console.log(`Mode: ${m.mode || 'N/A'} | Map: ${m.mapName || 'N/A'} | Duration: ${Math.round((m.durationMs || 0) / 1000)}s`);
        console.log(`Pinned: ${m.pinned ? 'Yes' : 'No'} | Created: ${m.createdAt || 'N/A'}`);
        if (m.adminNotes) {
          console.log(`Admin Notes: ${m.adminNotes}`);
        }
        if (m.tags && m.tags.length > 0) {
          console.log(`Tags: ${m.tags.join(', ')}`);
        }
        
        const reports = m.reports || data.reports || [];
        console.log(`\nPlayer Reports (${reports.length}):`);
        for (const r of reports) {
          console.log(`  - [Frame ${r.gameFrame}] ${r.category}: ${r.notes} (by ${r.author || 'anonymous'})`);
        }

        const interviews = m.interviews || data.interviews || [];
        console.log(`\nAI Interviews (${interviews.length}):`);
        for (const iv of interviews) {
          console.log(`  - Difficulty: ${iv.difficulty}, Rating: ${iv.rating}, Outcome: ${iv.outcome}`);
        }

        const errors = m.errors || data.errors || [];
        console.log(`\nClient Errors (${errors.length}):`);
        for (const err of errors) {
          console.log(`  - [Frame ${err.gameFrame || 0}] ${err.source}: ${err.message}`);
        }
      }
      return 0;
    }

    if (command === 'download') {
      if (!options.matchId) {
        console.error('Error: --download requires a <matchId>');
        return 1;
      }
      const endpoint = options.replayOnly ? `/api/admin/matches/${encodeURIComponent(options.matchId)}/replay` : `/api/admin/matches/${encodeURIComponent(options.matchId)}/bundle.zip`;
      const endpointUrl = buildApiUrl(url, endpoint);
      const res = await fetchImpl(endpointUrl, { headers });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Error: HTTP ${res.status} - ${text}`);
        return 1;
      }

      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const outDir = options.out ? path.resolve(cwd, options.out) : cwd;
      if (!fs.existsSync(outDir)) {
        fs.mkdirSync(outDir, { recursive: true });
      }

      const defaultFilename = options.replayOnly ? `${options.matchId}.sdfz` : `${options.matchId}-bundle.zip`;
      const outPath = path.join(outDir, defaultFilename);
      fs.writeFileSync(outPath, buffer);

      console.log(`Successfully downloaded ${buffer.length} bytes to ${outPath}`);
      return 0;
    }

    console.error(`Error: Unknown command. Run with --help for usage.`);
    return 1;
  } catch (err: any) {
    console.error(`Error: ${err.message || err}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().then((code) => {
    process.exit(code);
  });
}

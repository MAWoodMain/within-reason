import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PresetStore } from '../src/catalog/presetStore.js';
import { buildDeterministicZip, MutatorService } from '../src/mutators/index.js';
import type { MatchControllerContext } from '../src/index.js';
import {
  createMatchRunnerController,
  type CustomMatchControllerContextExtension,
  MatchRunner,
} from '../src/orchestrator/matchRunner.js';
import { type RoomState } from '@within-reason/shared';
import { cleanups, sha256Hex } from './fixtures/mutators.js';

function pickFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.once('error', reject);
    sock.bind(0, '127.0.0.1', () => {
      const addr = sock.address();
      const port = addr.port;
      sock.close(() => resolve(port));
    });
  });
}

describe('PresetStore enabledCustomUnits', () => {
  it('persists, deduplicates, and omits empty enabledCustomUnits while preserving built-in presets', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-preset-units-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const filePath = path.join(tmpDir, 'presets.json');
    const store = new PresetStore(filePath);

    const saved = store.save({
      name: 'Prism & Spire Match',
      modOptions: {
        barcu_zzz_test_prism_tank_cost_mult: '1.5',
      },
      enabledCustomUnits: [
        'zzz_test_prism_tank',
        'zzz_test_arc_spire',
        'zzz_test_prism_tank',
        '   ',
        'bad path/id',
      ],
    });

    expect(saved.enabledCustomUnits).toEqual([
      'zzz_test_prism_tank',
      'zzz_test_arc_spire',
    ]);

    const savedEmpty = store.save({
      name: 'No Custom Units',
      modOptions: {},
      enabledCustomUnits: [],
    });
    expect('enabledCustomUnits' in savedEmpty).toBe(false);

    // Reload from disk with a fresh PresetStore instance
    const reloadedStore = new PresetStore(filePath);
    const list = reloadedStore.list();
    const found = list.find((p) => p.id === saved.id);
    const foundEmpty = list.find((p) => p.id === savedEmpty.id);
    const builtin = list.find((p) => p.builtIn);

    expect(found?.enabledCustomUnits).toEqual([
      'zzz_test_prism_tank',
      'zzz_test_arc_spire',
    ]);
    expect(foundEmpty && 'enabledCustomUnits' in foundEmpty).toBe(false);
    expect(builtin && 'enabledCustomUnits' in builtin).toBe(false);
  });
});

describe('MatchRunner custom mode with customMutatorArchives', () => {
  it('mounts mutator .sdz in real server/games and worker-0/games without modifying read-only barDataDir/games, checks base gameType in ensureAssets, and writes mutator gameType into script.txt', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-runner-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');
    const mutatorsDir = path.join(root, 'mutators');

    // Note: Intentionally do NOT create cacheDir/games initially so linkIsolationAssets
    // symlinks <writeDir>/games -> <barDir>/games! mountCustomMutators must replace
    // that symlink with a real directory before mounting the mutator .sdz.
    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(mutatorsDir, { recursive: true });

    fs.writeFileSync(
      path.join(barDir, 'maps', 'All_That_Glitters_v2.2.sd7'),
      'map',
    );
    fs.writeFileSync(
      path.join(barDir, 'games', 'bar_base_existing.sdz'),
      'existing-bar-game',
    );

    const packDir = path.join(mutatorsDir, 'test-mutator');
    fs.mkdirSync(path.join(packDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify({
        id: 'test_mutator',
        name: 'Test Mutator Pack',
        shortName: 'TMP',
        version: 'v1.2',
        mutator: 'Test Mutator',
        description: 'Unit test mutator',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(packDir, 'units', 'test_unit.lua'),
      'return { test_unit = { name = "Test" } }\n',
      'utf8',
    );

    const baseGameType = 'Beyond All Reason test-28000';
    const mutatorSvc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });
    const built = mutatorSvc.buildPackForGameType(
      'test_mutator',
      baseGameType,
      'mutator-room-1',
    );

    const prLogPath = path.join(root, 'pr-downloader.log');
    const stubPrDownloader = path.join(root, 'stub-pr-downloader.sh');
    fs.writeFileSync(
      stubPrDownloader,
      [
        '#!/usr/bin/env sh',
        `echo "$*" >> ${JSON.stringify(prLogPath)}`,
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(root, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubDedicated = path.join(root, 'stub-dedicated.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        '',
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "sock.bind(0, '127.0.0.1', () => {",
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      prDownloaderBin: stubPrDownloader,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    await runner.start({
      roomId: 'mutator-room-1',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: baseGameType,
      mapName: 'All That Glitters v2.2',
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: [0],
      customMutatorArchives: [
        {
          fileName: built.spec.fileName,
          archivePath: built.archivePath,
          gameType: built.spec.gameType,
        },
      ],
      customWorkers: [
        {
          workerIndex: 0,
          playerNum: 1,
          name: 'BAR_Worker_0',
          password: 'wpw',
        },
      ],
      customScriptInput: {
        gameType: baseGameType,
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.4, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.6, top: 0, right: 1, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 1,
            rgbColor: [0.9, 0.2, 0.2],
            side: 'Cortex',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'Alice',
            password: 'pw0',
            spectator: false,
            teamId: 0,
          },
          {
            playerNum: 1,
            name: 'BAR_Worker_0',
            password: 'wpw',
            spectator: false,
            teamId: 1,
          },
        ],
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_1',
            shortName: 'BARb',
            hostPlayerNum: 1,
            teamId: 1,
          },
        ],
      },
    });

    const workDir = runner.getWorkDir()!;
    expect(workDir).toBeTruthy();

    // 1. ensureAssets ran against baseGameType (NOT the mutator gameType)
    expect(fs.existsSync(prLogPath)).toBe(true);
    const prLog = fs.readFileSync(prLogPath, 'utf8');
    expect(prLog).toContain(`--download-game ${baseGameType}`);
    expect(prLog).not.toContain(built.spec.gameType);

    // 2. server/games and worker-0/games are real directories (symlinks replaced!)
    const serverGamesDir = path.join(workDir, 'server', 'games');
    const workerGamesDir = path.join(workDir, 'worker-0', 'games');
    expect(fs.lstatSync(serverGamesDir).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(serverGamesDir).isDirectory()).toBe(true);
    expect(fs.lstatSync(workerGamesDir).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(workerGamesDir).isDirectory()).toBe(true);

    // 3. Existing games in barDataDir/games remain visible read-only
    expect(fs.existsSync(path.join(serverGamesDir, 'bar_base_existing.sdz'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(workerGamesDir, 'bar_base_existing.sdz'))).toBe(
      true,
    );

    // 4. Mutator .sdz is mounted in both server/games and worker-0/games
    const serverMutator = path.join(serverGamesDir, built.spec.fileName);
    const workerMutator = path.join(workerGamesDir, built.spec.fileName);
    expect(fs.existsSync(serverMutator)).toBe(true);
    expect(fs.existsSync(workerMutator)).toBe(true);
    expect(sha256Hex(fs.readFileSync(serverMutator))).toBe(built.spec.sha256);
    expect(sha256Hex(fs.readFileSync(workerMutator))).toBe(built.spec.sha256);

    // 5. CRITICAL: read-only barDataDir/games was NEVER modified!
    expect(fs.readdirSync(path.join(barDir, 'games'))).toEqual([
      'bar_base_existing.sdz',
    ]);

    // 6. server/script.txt uses the mutator's gameType
    const scriptTxt = fs.readFileSync(
      path.join(workDir, 'server', 'script.txt'),
      'utf8',
    );
    expect(scriptTxt).toContain(`GameType=${built.spec.gameType};`);
    expect(scriptTxt).not.toContain(`GameType=${baseGameType};`);

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
  });

  it('forwards customMutatorArchives through createMatchRunnerController', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-ctrl-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');

    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });

    fs.writeFileSync(
      path.join(barDir, 'maps', 'Red_Comet.sd7'),
      'map',
    );
    fs.writeFileSync(
      path.join(barDir, 'games', 'Beyond_All_Reason_test-28000.sdz'),
      'game',
    );

    const mutatorZipPath = path.join(root, 'ctrl_mutator_abc123.sdz');
    fs.writeFileSync(
      mutatorZipPath,
      buildDeterministicZip([
        { path: 'modinfo.lua', data: Buffer.from('return { name = "Ctrl" }') },
      ]),
    );

    const stubDedicated = path.join(root, 'stub-dedicated.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "sock.bind(0, '127.0.0.1', () => {",
        // Write script.txt copy into root before runner cleans up
        `  fs.copyFileSync(path.join(isoDir, 'script.txt'), ${JSON.stringify(path.join(root, 'captured-script.txt'))});`,
        `  fs.writeFileSync(${JSON.stringify(path.join(root, 'mutator-mounted.flag'))}, String(fs.existsSync(path.join(isoDir, 'games', 'ctrl_mutator_abc123.sdz'))));`,
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
      ].join('\n'),
      { mode: 0o755 },
    );

    const controller = createMatchRunnerController({
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopMatch('ctrl-room'));

    const roomState: RoomState = {
      roomId: 'ctrl-room',
      title: 'Ctrl Test',
      mode: 'custom',
      createdAt: new Date().toISOString(),
      hasPasscode: true,
      replay: null,
      customLobby: {
        title: 'Ctrl Test',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test-28000',
        mapName: 'Red Comet',
        startPosType: 0,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
      },
      targetFrame: 0,
      maxAIsPerWorker: 4,
      slots: [],
      members: [],
      matchStatus: 'IDLE',
    };

    const startCtx: MatchControllerContext &
      CustomMatchControllerContextExtension = {
      roomId: 'ctrl-room',
      mode: 'custom',
      hostPort: await pickFreeUdpPort(),
      roomState,
      emitStatus: () => {},
      customMutatorArchives: [
        {
          fileName: 'ctrl_mutator_abc123.sdz',
          archivePath: mutatorZipPath,
          gameType: 'Ctrl Mutator v1',
        },
      ],
      customScriptInput: {
        gameType: 'Beyond All Reason test-28000',
        mapName: 'Red Comet',
        startPosType: 0,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 1, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [1, 0, 0],
            side: 'Armada',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'Host',
            password: 'pw',
            spectator: false,
            teamId: 0,
          },
        ],
        ais: [],
      },
    };
    await controller.startMatch(startCtx);

    expect(fs.readFileSync(path.join(root, 'mutator-mounted.flag'), 'utf8')).toBe(
      'true',
    );
    expect(
      fs.readFileSync(path.join(root, 'captured-script.txt'), 'utf8'),
    ).toContain('GameType=Ctrl Mutator v1;');

    await controller.stopMatch('ctrl-room');
  });
});

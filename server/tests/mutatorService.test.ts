import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildDeterministicZip, MutatorService } from '../src/mutators/index.js';
import type { MatchControllerContext } from '../src/index.js';
import {
  createMatchRunnerController,
  type CustomMatchControllerContextExtension,
  MatchRunner,
} from '../src/orchestrator/matchRunner.js';
import type { RoomState } from '@bar-resume/shared';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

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

describe('buildDeterministicZip', () => {
  it('produces a valid ZIP readable by Python zipfile and unzip with fixed timestamps and UTF-8 flags', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-test-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const compressibleText = Buffer.from(
      'return { name = "test_unit", hp = 1000 }\n'.repeat(10),
      'utf8',
    );
    const smallBuf = Buffer.from('tiny', 'utf8');
    const forcedStoreBuf = Buffer.from('repeat-'.repeat(30), 'utf8');

    const zipBuf = buildDeterministicZip([
      { path: 'units/test_unit.lua', data: compressibleText },
      { path: 'small.txt', data: smallBuf },
      { path: 'stored.txt', data: forcedStoreBuf, compress: false },
    ]);

    const zipPath = path.join(tmpDir, 'test.sdz');
    fs.writeFileSync(zipPath, zipBuf);

    // Verify with Python zipfile.ZipFile
    const pyScript = [
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
      '    bad = zf.testzip()',
      '    assert bad is None, f"CRC mismatch: {bad}"',
      '    info = [',
      '        {',
      '            "filename": zi.filename,',
      '            "date_time": list(zi.date_time),',
      '            "compress_type": zi.compress_type,',
      '            "flag_bits": zi.flag_bits,',
      '            "data": zf.read(zi.filename).decode("utf-8"),',
      '        }',
      '        for zi in zf.infolist()',
      '    ]',
      '    print(json.dumps(info))',
    ].join('\n');

    const pyOut = execFileSync('python3', ['-c', pyScript, zipPath], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(pyOut) as Array<{
      filename: string;
      date_time: number[];
      compress_type: number;
      flag_bits: number;
      data: string;
    }>;

    // Lexicographical order: small.txt, stored.txt, units/test_unit.lua
    expect(parsed.map((p) => p.filename)).toEqual([
      'small.txt',
      'stored.txt',
      'units/test_unit.lua',
    ]);
    expect(parsed[0].compress_type).toBe(0); // <= 64 bytes -> STORE
    expect(parsed[1].compress_type).toBe(0); // compress: false -> STORE
    expect(parsed[2].compress_type).toBe(8); // > 64 bytes -> DEFLATE

    for (const item of parsed) {
      expect(item.date_time).toEqual([2022, 1, 1, 0, 0, 0]);
      expect(item.flag_bits & 0x0800).toBe(0x0800);
    }

    expect(parsed[0].data).toBe('tiny');
    expect(parsed[1].data).toBe(forcedStoreBuf.toString('utf8'));
    expect(parsed[2].data).toBe(compressibleText.toString('utf8'));

    // Also verify with standard unzip -t
    execFileSync('unzip', ['-t', zipPath], { stdio: 'pipe' });
  });

  it('produces identical SHA-256 across repeated builds, entry orderings, and path normalization', () => {
    const a = Buffer.from('alpha '.repeat(20), 'utf8');
    const b = Buffer.from('beta', 'utf8');

    const zip1 = buildDeterministicZip([
      { path: 'dir/b.lua', data: b },
      { path: 'dir/a.lua', data: a },
    ]);
    const zip2 = buildDeterministicZip([
      { path: '\\dir\\a.lua', data: a },
      { path: '/dir/b.lua', data: b },
    ]);

    expect(sha256Hex(zip1)).toBe(sha256Hex(zip2));
    expect(zip1.equals(zip2)).toBe(true);
  });

  it('falls back to STORE when deflated output is not smaller than input', () => {
    // 100 random bytes will not compress smaller with deflate
    const randomData = crypto.randomBytes(100);
    const zipBuf = buildDeterministicZip([{ path: 'rand.bin', data: randomData }]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-rand-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const zipPath = path.join(tmpDir, 'rand.zip');
    fs.writeFileSync(zipPath, zipBuf);

    const out = execFileSync(
      'python3',
      [
        '-c',
        'import sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); zi=zf.infolist()[0]; print(zi.compress_type)',
        zipPath,
      ],
      { encoding: 'utf8' },
    ).trim();
    expect(out).toBe('0');
  });

  it('rejects traversal, NUL bytes, empty paths, and duplicate paths', () => {
    const buf = Buffer.from('x');
    expect(() => buildDeterministicZip([{ path: '../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a/../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a\0b.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: '/', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'dir/', data: buf }])).toThrow();
    expect(() =>
      buildDeterministicZip([
        { path: 'units/foo.lua', data: buf },
        { path: '/units\\foo.lua', data: buf },
      ]),
    ).toThrow(/Duplicate/);
  });
});

describe('MutatorService', () => {
  function createTempMutatorEnv() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-svc-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
    const mutatorsDir = path.join(root, 'mutators');
    const overrideDir = path.join(root, 'override-mutators');
    const cacheDir = path.join(root, 'cache');
    fs.mkdirSync(mutatorsDir, { recursive: true });
    fs.mkdirSync(overrideDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    return { root, mutatorsDir, overrideDir, cacheDir };
  }

  function writePack(
    rootDir: string,
    dirName: string,
    manifest: Record<string, unknown>,
    files: Record<string, string>,
  ): string {
    const packDir = path.join(rootDir, dirName);
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify(manifest, null, 2),
      'utf8',
    );
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(packDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
    }
    return packDir;
  }

  it('discovers valid packs, ignores invalid ones, stamps modinfo.lua, and caches deterministic .sdz archives', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();

    writePack(
      mutatorsDir,
      'sample-pack',
      {
        id: 'sample_pack-1',
        name: 'Sample Custom Pack',
        shortName: 'SCP',
        version: 'v1.0',
        mutator: 'Sample Pack',
        description: 'Adds "mega" unit\nLine 2 \\ slash',
        units: [
          {
            id: 'arm_super_bot',
            name: 'Super Bot',
            kind: 'unit',
            description: 'Fast assault bot',
          },
        ],
      },
      {
        'units/arm_super_bot.lua': 'return { arm_super_bot = { name = "Super Bot" } }\n',
        'gamedata/unitdefs_post.lua': '-- hook\n',
        'modinfo.lua': '-- stale modinfo that must be ignored\n',
        '.hidden-file': 'secret',
        '.hidden-dir/ignored.lua': 'ignored',
      },
    );

    // Invalid pack (unsafe Lua quote in name) should be skipped
    writePack(
      mutatorsDir,
      'bad-pack',
      {
        id: 'bad_pack',
        name: 'Bad "Quote" Pack',
        shortName: 'BAD',
        version: 'v1',
        mutator: 'Bad',
        description: 'Bad',
        units: [],
      },
      {},
    );

    // Invalid pack id (path-like) should be skipped
    writePack(
      mutatorsDir,
      'bad-id',
      {
        id: '../evil',
        name: 'Evil',
        shortName: 'EVL',
        version: 'v1',
        mutator: 'Evil',
        description: 'Evil',
        units: [],
      },
      {},
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });

    const catalog = svc.listCatalog();
    expect(catalog).toEqual([
      {
        id: 'sample_pack-1',
        name: 'Sample Custom Pack',
        version: 'v1.0',
        description: 'Adds "mega" unit\nLine 2 \\ slash',
        units: [
          {
            id: 'arm_super_bot',
            name: 'Super Bot',
            kind: 'unit',
            description: 'Fast assault bot',
          },
        ],
      },
    ]);

    expect(svc.hasPack('sample_pack-1')).toBe(true);
    expect(svc.hasPack('bad_pack')).toBe(false);
    expect(svc.hasPack('../evil')).toBe(false);

    const baseGameType = 'Beyond All Reason test-28000';
    const built1 = svc.buildPackForGameType(
      'sample_pack-1',
      baseGameType,
      'room alpha',
    );

    const expectedSha = sha256Hex(built1.buffer);
    const shortHash = expectedSha.slice(0, 12);

    expect(built1.spec).toEqual({
      id: 'sample_pack-1',
      name: 'Sample Custom Pack',
      fileName: `sample_pack-1_${shortHash}.sdz`,
      sha256: expectedSha,
      downloadUrl: '/api/rooms/room%20alpha/mutators/sample_pack-1.sdz',
      gameType: 'Sample Custom Pack v1.0',
    });
    expect(built1.archivePath).toBe(
      path.join(cacheDir, 'mutators-built', `sample_pack-1-${shortHash}.sdz`),
    );
    expect(fs.existsSync(built1.archivePath)).toBe(true);
    expect(fs.readFileSync(built1.archivePath).equals(built1.buffer)).toBe(true);

    // Inspect archive contents via Python zipfile
    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist()}))',
        built1.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const filesInZip = JSON.parse(pyOut) as Record<string, string>;

    expect(Object.keys(filesInZip).sort()).toEqual([
      'gamedata/unitdefs_post.lua',
      'modinfo.lua',
      'units/arm_super_bot.lua',
    ]);
    expect(filesInZip['pack.json']).toBeUndefined();
    expect(filesInZip['.hidden-file']).toBeUndefined();
    expect(filesInZip['.hidden-dir/ignored.lua']).toBeUndefined();

    const modinfo = filesInZip['modinfo.lua'];
    expect(modinfo).toContain('name = "Sample Custom Pack",');
    expect(modinfo).toContain('shortName = "SCP",');
    expect(modinfo).toContain('version = "v1.0",');
    expect(modinfo).toContain('mutator = "Sample Pack",');
    expect(modinfo).toContain(
      'description = "Adds \\"mega\\" unit\\nLine 2 \\\\ slash",',
    );
    expect(modinfo).toContain('game = "Beyond All Reason",');
    expect(modinfo).toContain('shortGame = "BYAR",');
    expect(modinfo).toContain('modtype = 1,');
    expect(modinfo).toContain(`    depend = {\n        "${baseGameType}",\n    },`);

    // Second build with different roomId hits cache for archive/sha256 but updates downloadUrl
    const built2 = svc.buildPackForGameType(
      'sample_pack-1',
      baseGameType,
      'room-2',
    );
    expect(built2.spec.sha256).toBe(expectedSha);
    expect(built2.archivePath).toBe(built1.archivePath);
    expect(built2.spec.downloadUrl).toBe(
      '/api/rooms/room-2/mutators/sample_pack-1.sdz',
    );

    // getBuiltArchive works for valid packs and returns null for missing/invalid IDs
    const got = svc.getBuiltArchive('sample_pack-1', baseGameType, 'room-3');
    expect(got?.spec.sha256).toBe(expectedSha);
    expect(got?.spec.downloadUrl).toBe(
      '/api/rooms/room-3/mutators/sample_pack-1.sdz',
    );
    expect(svc.getBuiltArchive('nonexistent', baseGameType, 'room-3')).toBeNull();
    expect(svc.getBuiltArchive('../escape', baseGameType, 'room-3')).toBeNull();

    // Rejects invalid/traversal pack IDs on buildPackForGameType
    expect(() =>
      svc.buildPackForGameType('../escape', baseGameType, 'room-1'),
    ).toThrow(/Invalid mutator pack id/);
    expect(() =>
      svc.buildPackForGameType('sample_pack-1/sub', baseGameType, 'room-1'),
    ).toThrow(/Invalid mutator pack id/);
    expect(() =>
      svc.buildPackForGameType('missing_pack', baseGameType, 'room-1'),
    ).toThrow(/Mutator pack not found/);
  });

  it('respects search directory precedence when duplicate pack IDs exist', () => {
    const { mutatorsDir, overrideDir, cacheDir } = createTempMutatorEnv();
    writePack(
      overrideDir,
      'pack',
      {
        id: 'shared_pack',
        name: 'Override Pack',
        shortName: 'OVR',
        version: 'v2',
        mutator: 'Override',
        description: 'First dir wins',
        units: [],
      },
      { 'a.txt': 'override' },
    );
    writePack(
      mutatorsDir,
      'pack',
      {
        id: 'shared_pack',
        name: 'Fallback Pack',
        shortName: 'FBK',
        version: 'v1',
        mutator: 'Fallback',
        description: 'Should lose',
        units: [],
      },
      { 'a.txt': 'fallback' },
    );

    const svc = new MutatorService({
      mutatorsDirs: [overrideDir, mutatorsDir],
      cacheDir,
    });
    const catalog = svc.listCatalog();
    expect(catalog).toHaveLength(1);
    expect(catalog[0].name).toBe('Override Pack');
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
      mode: 'custom',
      createdAt: new Date().toISOString(),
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

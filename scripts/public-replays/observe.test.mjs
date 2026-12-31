import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { checkPlayback, installObserver, screen } from './observe.mjs';
import { padl } from './padl.mjs';

const metadata = {
  engine:'2026.09.03', map:'Canis River v1.4', game_version:'Beyond All Reason test-32317-cc6cdd6',
  is_public:true, is_ranked:true, has_deleted_player:false, game_duration:600, game_type:'Duel',
  date:'2026-12-22', replay_id:'01'.repeat(16),
  players:[{user_id:991002,old_skill:14,old_uncertainty:8,won:true},{user_id:991001,old_skill:7,old_uncertainty:9,won:false}],
};

function fixture(changes = {}, version = metadata.game_version, map = metadata.map, mapOptions = {}) {
  const options = { ...JSON.parse(fs.readFileSync(new URL('./standard.json',import.meta.url))), ...changes };
  if (options.ci_test_run === null) delete options.ci_test_run;
  const section = (id,data) => ['['+id+']','{',...Object.entries(data).map(([k,v]) => k+'='+v+';'),'}'].join('\n');
  const script = Buffer.from(['[game]','{','gametype='+version+';','mapname='+map+';',section('mapoptions',mapOptions),
    'numteams=2;','numallyteams=2;','numrestrictions=0;',section('modoptions',options),
    ...[0,1].flatMap(i => [section('team'+i,{handicap:0}),section('player'+i,{
      name:'private-fixture',team:i,spectator:0,accountid:991001+i,skill:'[19]',skilluncertainty:3,
    })]),'}'].join('\n'));
  const raw = Buffer.alloc(353+script.length);
  raw.write('spring demofile\0');
  raw.writeInt32LE(5,16);
  raw.writeInt32LE(352,20);
  raw.write(metadata.engine,24);
  raw.fill(1,280,296);
  raw.writeInt32LE(script.length,304);
  script.copy(raw,352);
  return raw;
}

test('trusted observer joins by seat and preserves official pregame uncertainty', () => {
  const duel = screen(fixture(),metadata,'test');
  assert.deepEqual(duel.players.map(p => p.rating),[0,6]);
  assert.doesNotMatch(JSON.stringify(duel),/private-fixture|99100[12]|010101010101/);
  const other = screen(fixture(),metadata,'other');
  assert.notEqual(duel.players[0].player_key,other.players[0].player_key);
  assert.equal(duel.match.match_key,other.match.match_key);
});

test('unknown material settings, mismatched joins and private games fail closed', () => {
  for (const changes of [{tweakdefs:'x'},{multiplier_buildpower:2},{startmetal:2000},{new_option:1}]) {
    assert.throws(() => screen(fixture(changes),metadata,'test'),/mod option/);
  }
  for (const changes of [{has_deleted_player:true},{is_public:false},{replay_id:'0'.repeat(32)},
    {players:[metadata.players[1],metadata.players[1]]},{game_version:'Beyond All Reason test-12345-abcdef0'}]) {
    assert.throws(() => screen(fixture(),{...metadata,...changes},'test'));
  }
});

test('observable evidence retains generations and groups damage, rejects censored input', () => {
  const duel = screen(fixture(),metadata,'test');
  const lines = ['0 MAP 7168 7168 30','0 ALLY 0 1','0 ALLY 1 0',
    '0 C 0 1 armcom 1 1 0 1 2700 -1','0 F 0 1 armcom 1 1 0 1 2700 -1',
    '0 C 1 2 corcom 1 1 0 1 2700 -1','0 F 1 2 corcom 1 1 0 1 2700 -1'];
  for (let f=0; f<=10800; f+=150) {
    for (const t of [0,1]) for (const r of ['metal','energy']) lines.push([f,r,t,10,20,1,2,3].join(' '));
    if (!f) lines.push('1 C 0 3 armmex 1 1 0 0 50 1','2 F 0 3 armmex 1 1 0 0 50 -1',
      '3 DAMAGE 0 3 2 1 10 0 armmex corcom 1 1','4 DAMAGE 0 3 2 1 20 0 armmex corcom 1 1',
      '5 D 0 3 armmex 1 1 0 0 50 2','6 C 0 3 armwin 1 1 0 0 50 1');
  }
  const out = padl(lines,duel);
  const hit = out.find(r => r.event_type === 'DAMAGE');
  assert.equal(hit.hits,2);
  assert.equal(hit.amount,30);
  assert.equal(hit.target_id,'3.1');
  assert.equal(out.find(r => r.unit_def === 'armwin').subject_id,'3.2');
  assert.equal(out.find(r => r.event_type === 'DESTROY').killer_id,'2.1');
  assert.throws(() => padl(lines.slice(0,-1),duel),/snapshot/);
});

test('older packages omit the CI flag while newer packages require it disabled', () => {
  const version = 'Beyond All Reason test-32279-1d0dc3b';
  const old = { ...metadata, game_version: version };
  screen(fixture({ci_test_run:null}, version), old, 'test');
  assert.throws(() => screen(fixture({}, version), old, 'test'), /mod option/);
  for (const value of [null, '1']) {
    assert.throws(() => screen(fixture({ci_test_run:value}), metadata, 'test'), /mod option/);
  }
});

test('playback failures expose fixed categories without echoing private text', () => {
  checkPlayback('ordinary playback');
  for (const [marker, code] of [['DESYNC',20], ['sync error',20], ['out of sync',20], ['LUA_ERRRUN',21], ['Fatal:',22]]) {
    assert.throws(() => checkPlayback('private-player ' + marker), err =>
      err.exitCode === code && !err.message.includes('private-player'));
  }
});

test('map overrides must match the exact reviewed map version', () => {
  const map = 'Gasbag Grabens 1.1.1';
  const run = options => screen(fixture({}, metadata.game_version, map, options), {...metadata, map}, 'test');
  run({fog:1,metal:'normal'});
  assert.throws(() => run({metal:'high'}), /override/);
  assert.throws(() => run({waterdamage:0}), /override/);
  assert.throws(() => run({fog:0}), /override/);
});

test('reviewed UI start suggestions cannot authorise other maps or overrides', () => {
  const {map, value} = JSON.parse(fs.readFileSync(new URL('./suggestions.test.json', import.meta.url)));
  const run = (name, changes = {}) => screen(
    fixture({mapmetadata_startpos:value, ...changes}, metadata.game_version, name), {...metadata, map:name}, 'test');
  run(map);
  assert.throws(() => run('Otago 1.43'), /mod option/);
  assert.throws(() => run(map, {mapmetadata_startpos:value+'x'}), /mod option/);
  assert.throws(() => run(map, {mapmetadata_startbox_override:value}), /mod option/);
  assert.throws(() => run(map, {easytax:1}), /mod option/);
});

test('headless holiday guard changes only older private visual code', {
  skip: !process.env.WR_TEST_PUBLIC_PACKAGES,
}, () => {
  const data = process.env.WR_TEST_PUBLIC_PACKAGES;
  const builds = ['32018-ad135b9','32071-e1cbffe','32235-f9206a9','32159-bd98fc0','32279-1d0dc3b','32317-cc6cdd6'];
  fs.mkdirSync('.test-sandbox',{recursive:true});
  for (const build of builds) {
    const version = 'Beyond All Reason test-'+build;
    const latest = version === metadata.game_version;
    const raw = fixture(latest ? {} : {ci_test_run:null}, version);
    const {packageName} = screen(raw, {...metadata,game_version:version}, 'test');
    const read = root => gunzipSync(fs.readFileSync(path.join(root,'packages',packageName)));
    const original = read(data);
    const name = 'luarules/gadgets/unit_xmas.lua';
    const offset = original.indexOf(name)+name.length;
    assert.ok(offset >= name.length);
    const source = (root, manifest) => {
      const id = manifest.toString('hex',offset,offset+16);
      return gunzipSync(fs.readFileSync(path.join(root,'pool',id.slice(0,2),id.slice(2)+'.gz'))).toString();
    };
    const before = source(data,original);
    const run = fs.mkdtempSync('.test-sandbox/public-package-');
    try {
      installObserver(data,run,packageName);
      const after = source(run,read(run));
      const branch = 'if not gadgetHandler:IsSyncedCode() then';
      const expected = latest ? before : before.replace(branch,branch+'\n\tif not gl.SetUnitBufferUniforms then return false end');
      assert.equal(after === expected,true,build);
      assert.equal(after.includes('if not gl.SetUnitBufferUniforms then'),true,build);
      assert.equal(read(data).equals(original),true);
    } finally {
      fs.rmSync(run,{recursive:true,force:true});
    }
  }
});

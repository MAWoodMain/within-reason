import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LAST_TOLL_MODE_PACK_ID } from '@within-reason/shared';
import { MutatorService } from '../src/mutators/index.js';
import { runLuaFixture } from './luaFixture.js';

// Vorbis stores the number of output samples in the final Ogg page's granule
// position. Follow page boundaries so an OggS sequence inside audio is harmless.
function monoVorbisSeconds(file: string): number {
  const bytes = fs.readFileSync(file);
  let rate = 0;
  for (let offset = 0; offset < bytes.length;) {
    expect(bytes.toString('ascii', offset, offset + 4), file).toBe('OggS');
    const segments = offset + 27;
    const payload = segments + bytes.readUInt8(offset + 26);
    const size = bytes.subarray(segments, payload).reduce((sum, n) => sum + n, 0);
    if (offset === 0) {
      expect(bytes.toString('ascii', payload, payload + 7), file).toBe('\x01vorbis');
      expect(bytes.readUInt8(payload + 11), file).toBe(1);
      rate = bytes.readUInt32LE(payload + 12);
      expect(rate, file).toBeGreaterThan(0);
    }
    const end = payload + size;
    if (bytes.readUInt8(offset + 5) & 4) {
      expect(end, file).toBe(bytes.length);
      expect(size, file).toBeGreaterThan(0);
      const samples = Number(bytes.readBigInt64LE(offset + 6));
      expect(samples, file).toBeGreaterThan(0);
      return samples / rate;
    }
    offset = end;
  }
  throw new Error(`No final Ogg page in ${file}`);
}

it('ships a mono Vorbis clip within each spoken Last Toll cue and leaves silent beats unvoiced', () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-last-toll-voices-'));
  try {
    const service = new MutatorService({
      cacheDir, mutatorsDirs: [path.resolve(import.meta.dirname, '../../mutators')],
    });
    const { archivePath } = service.buildModeArchiveForGameType(
      LAST_TOLL_MODE_PACK_ID, 'Beyond All Reason test-1', 'alpha', [], 'lasttoll',
    );
    const folder = 'sounds/zzz_lt_voice';
    execFileSync('unzip', [
      '-q', archivePath, `${folder}/*.ogg`, 'luarules/configs/zzz_lt_story.lua',
      'luarules/configs/zzz_lt_timing.lua', '-d', cacheDir,
    ]);
    const dir = path.join(cacheDir, folder);
    const clips = fs.readdirSync(dir).map(name =>
      `[${JSON.stringify(name)}]=${monoVorbisSeconds(path.join(dir, name))}`,
    );

    runLuaFixture(`
      local root = ${JSON.stringify(cacheDir)} .. "/luarules/configs/"
      local stories = dofile(root .. "zzz_lt_story.lua")
      local timing = dofile(root .. "zzz_lt_timing.lua")
      local clips = {${clips.join(',')}}
      local function check(id, seconds)
        local file = id .. ".ogg"
        local duration = assert(clips[file], "Missing voice: " .. file)
        assert(duration <= seconds - 0.15, file .. " runs " .. duration .. "s in a " .. seconds .. "s slot")
        clips[file] = nil
      end
      assert(#stories == 9 and #timing == #stories)
      for m, story in ipairs(stories) do
        local function scene(kind, length)
          local cuts = story[kind]
          for i, cut in ipairs(cuts) do
            -- Pip speaks over the opening knock. The final knock has no dialogue.
            if cut[4]:sub(1, 1) ~= "[" then
              local finish = cuts[i+1] and cuts[i+1][1] or length
              check(m.."_"..kind.."_"..i, finish-cut[1])
            end
          end
        end
        scene("intro", timing[m].intro)
        scene("inset", story.insetSeconds)
        scene("close", timing[m].victory)
        for group, lines in ipairs(story.radio) do
          for j, line in ipairs(lines) do
            check(m.."_radio_"..group.."_"..j, math.min(9, 2+#line[2]/15))
          end
        end
      end
      assert(not next(clips), "Unexpected voice: " .. tostring(next(clips)))
    `);
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

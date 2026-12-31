// Read local PADL event evidence offline. Never pass observer truth to a policy.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { pathToFileURL } from 'node:url';

export async function* readPadl(lines) {
  let key, frame, seq;
  const seen = new Map();
  for await (const line of lines) {
    const r = JSON.parse(line);
    if (r.schema_version !== '0.1' || typeof r.match_key !== 'string' || !r.match_key ||
        typeof r.kind !== 'string' || !Number.isSafeInteger(r.frame) || r.frame < 0 ||
        !Number.isSafeInteger(r.seq) || r.seq < 0 ||
        !(r.seat === null || (Number.isSafeInteger(r.seat) && r.seat >= 0))) {
      throw new Error('Invalid PADL envelope');
    }
    if (key !== r.match_key) {
      if ((key && key > r.match_key) || r.kind !== 'MATCH' || r.frame !== 0 || !(r.fps > 0)) {
        throw new Error('Invalid match order or missing header');
      }
      key = r.match_key;
      frame = seq = -1;
      seen.clear();
    }
    if (seen.has(r.seq)) {
      if (seen.get(r.seq) !== line) throw new Error('Conflicting PADL sequence');
      continue;
    }
    if (r.frame < frame || (r.frame === frame && r.seq <= seq)) throw new Error('Unsorted PADL evidence');
    seen.set(r.seq, line);
    frame = r.frame;
    seq = r.seq;
    yield r;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, selected] = process.argv;
  if (!file) throw new Error('Supply a PADL JSONL or JSONL.gz file and optional match key');
  const source = createReadStream(file);
  const input = file.endsWith('.gz') ? source.pipe(createGunzip()) : source;
  const counts = new Map();
  let fps;
  for await (const r of readPadl(createInterface({ input, crlfDelay: Infinity }))) {
    if (r.kind === 'MATCH') fps = r.fps;
    counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
    if (r.match_key !== selected || r.event_type !== 'FINISH_BUILD') continue;
    const time = Math.round(r.frame / fps);
    const clock = [Math.floor(time / 60), time % 60].map(n => String(n).padStart(2, '0')).join(':');
    const from = r.builder_id ? ' FROM #' + r.builder_id : '';
    console.log(`${clock} P${r.seat + 1} FINISH_BUILD ${r.role} #${r.subject_id}${from}`);
  }
  console.error(JSON.stringify(Object.fromEntries(counts)));
}

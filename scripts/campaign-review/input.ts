// Offline operator process. Never echo input, parser exceptions, or filenames.
import { extract } from './extract';

try {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) throw Error();
    chunks.push(chunk);
  }
  process.stdout.write(JSON.stringify(await extract(JSON.parse(Buffer.concat(chunks).toString('utf8')))));
} catch {
  process.exitCode = 1;
}

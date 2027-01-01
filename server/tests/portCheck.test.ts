import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { checkForward } from '../src/orchestrator/portCheck.js';
import { ServerPool } from '../src/orchestrator/serverPool.js';

it('requires an inbound challenge, skips occupied ports and releases the socket after each check', async () => {
  const sender = createSocket('udp4');
  sender.bind(0, '127.0.0.1');
  await once(sender, 'listening');
  const listener = createSocket('udp4');
  listener.bind(0);
  await once(listener, 'listening');
  const containerPort = listener.address().port;
  const pair = { publicPort: sender.address().port, containerPort };
  const pool = new ServerPool(containerPort, 1);
  try {
    expect(await checkForward(pair, async () => 'local')).toBe('unavailable');
    listener.close();
    await once(listener, 'close');
    const test = () => checkForward(pair, async (port, challenge) => {
      expect(port).toBe(pair.publicPort);
      sender.send(challenge, containerPort, '127.0.0.1');
      return 'sent';
    });
    const pending = pool.checkPort(containerPort, test);
    expect(pool.reserve('waiting')).toBeNull();
    expect(pool.getCapacity().available).toBe(0);
    expect(await pending).toBe('verified');
    expect(await checkForward(pair, async () => {
      sender.send('unrelated', containerPort, '127.0.0.1');
      return 'sent';
    }, 100)).toBe('timeout');
    expect(await checkForward(pair, async () => 'local')).toBe('local');
    expect(await checkForward(pair, async () => { throw Error(); })).toBe('offline');
    const lease = pool.reserve('active')!;
    expect(await pool.checkPort(containerPort, test)).toBe('busy');
    lease.release();
  } finally { sender.close(); }
});

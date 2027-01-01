import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import type { ForwardedPort, PortCheck } from '@within-reason/shared';

async function requestPacket(port: number, challenge: string, signal: AbortSignal) {
  const url = process.env.WR_PORT_CHECK_URL;
  const token = process.env.WR_PORT_CHECK_TOKEN;
  if (!url && !token) return 'local';
  if (!url?.startsWith('https://') || !token) return 'offline';
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ port, challenge }),
  });
  return response.ok ? 'sent' : 'offline';
}

// Only a matching inbound datagram proves delivery. The sender is configured
// by the operator and accepts no destination address from the admin session.
export function checkForward(pair: ForwardedPort, send = requestPacket, timeout = 5000): Promise<PortCheck> {
  return new Promise(resolve => {
    const socket = createSocket('udp4');
    const controller = new AbortController();
    const challenge = randomBytes(32).toString('hex');
    let sent = false;
    const timer = setTimeout(() => finish(sent ? 'timeout' : 'offline'), timeout);
    function finish(result: PortCheck) {
      if (controller.signal.aborted) return;
      controller.abort();
      clearTimeout(timer);
      socket.close();
      resolve(result);
    }
    socket.on('error', () => finish('unavailable'));
    socket.on('message', data => {
      if (data.equals(Buffer.from(challenge))) finish('verified');
    });
    socket.bind({ port: pair.containerPort, exclusive: true }, async () => {
      try {
        const status = await send(pair.publicPort, challenge, controller.signal);
        if (status === 'sent') sent = true;
        else finish(status);
      } catch { finish('offline'); }
    });
  });
}

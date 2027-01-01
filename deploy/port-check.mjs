// Run behind an HTTPS reverse proxy outside the game network.
import { createServer } from 'node:http';
import { createSocket } from 'node:dgram';
import { isIPv4 } from 'node:net';
import { timingSafeEqual } from 'node:crypto';

const { WR_PORT_CHECK_TOKEN: token, WR_GAME_IPV4: address, WR_PUBLIC_PORTS: ports } = process.env;
const allowed = new Set(ports?.split(',').map(Number));
if (!token || token.length < 32 || !isIPv4(address) || !allowed.size ||
    [...allowed].some(n => !Number.isInteger(n) || n < 1 || n > 65535)) throw Error('Check sender configuration');
const expected = Buffer.from('Bearer ' + token);
let next = 0;
createServer(async (req, res) => {
  function end(status) { res.writeHead(status).end(); }
  const auth = Buffer.from(req.headers.authorization ?? '');
  if (req.method !== 'POST' || req.url !== '/check' || auth.length !== expected.length ||
      !timingSafeEqual(auth, expected)) return end(403);
  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 256) return end(413);
    }
    const { port, challenge } = JSON.parse(body);
    if (!allowed.has(port) || typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge)) return end(400);
    if (Date.now() < next) return end(429);
    next = Date.now() + 100;
    const socket = createSocket('udp4');
    socket.send(challenge, port, address, error => {
      socket.close();
      end(error ? 502 : 204);
    });
  } catch { end(400); }
}).listen(Number(process.env.PORT ?? 8098), '127.0.0.1');

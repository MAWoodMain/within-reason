import { describe, expect, it } from 'vitest';

import {
  fetchGuardedReplay,
  isPrivateOrReservedIp,
  UrlGuardError,
  validateReplayUrl,
  type LookupFn,
} from '../src/security/urlGuard.js';

function makeLookup(
  map: Record<string, Array<{ address: string; family: 4 | 6 }>>,
): LookupFn {
  return async (hostname: string) => {
    const entries = map[hostname];
    if (!entries) {
      throw Object.assign(new Error(`ENOTFOUND ${hostname}`), {
        code: 'ENOTFOUND',
      });
    }
    return entries;
  };
}

describe('urlGuard', () => {
  describe('isPrivateOrReservedIp', () => {
    it('flags loopback, RFC1918, link-local, CGNAT, 0.0.0.0/8, IPv6 ULA/link-local, and IPv4-mapped private IPs', () => {
      const rejected = [
        '127.0.0.1',
        '127.255.0.1',
        '192.168.50.1',
        '172.16.0.1',
        '172.31.255.254',
        '192.168.1.50',
        '169.254.169.254',
        '100.64.0.1',
        '100.127.255.254',
        '0.0.0.0',
        '224.0.0.1',
        '255.255.255.255',
        '::1',
        '::',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        'ff02::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:192.168.50.1',
        '::ffff:192.168.1.1',
        '::ffff:7f00:1',
        '::ffff:a9fe:a9fe',
      ];
      for (const ip of rejected) {
        expect(isPrivateOrReservedIp(ip), `expected ${ip} to be rejected`).toBe(
          true,
        );
      }

      const allowed = [
        '51.89.123.45',
        '104.21.10.20',
        '172.32.0.1',
        '100.128.0.1',
        '8.8.8.8',
        '2001:41d0:1:2::1',
      ];
      for (const ip of allowed) {
        expect(isPrivateOrReservedIp(ip), `expected ${ip} to be allowed`).toBe(
          false,
        );
      }
    });
  });

  describe('validateReplayUrl', () => {
    const publicLookup = makeLookup({
      'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
      'storage.uk.cloud.ovh.net': [{ address: '51.89.200.10', family: 4 }],
      'beyondallreason.info': [{ address: '104.21.10.20', family: 4 }],
      'www.beyondallreason.info': [{ address: '2001:41d0:1:2::1', family: 6 }],
    });

    it('accepts HTTPS URLs on allowlisted BAR replay hosts with public IPs', async () => {
      for (const url of [
        'https://api.bar-rts.com/replays/12345.sdfz',
        'https://storage.uk.cloud.ovh.net/v1/AUTH_abc/demos/game.sdfz',
        'https://beyondallreason.info/replays/game.sdfz',
        'https://www.beyondallreason.info/replays/game.sdfz',
      ]) {
        const validated = await validateReplayUrl(url, {
          lookup: publicLookup,
        });
        expect(validated.href).toBe(url);
      }
    });

    it('rejects non-HTTPS protocols, non-allowlisted domains, IP literals, ports, and credentials', async () => {
      const badUrls = [
        'http://api.bar-rts.com/replays/123.sdfz',
        'http://127.0.0.1/demo.sdfz',
        'http://169.254.169.254/latest/meta-data/',
        'file:///etc/passwd',
        'ftp://api.bar-rts.com/demo.sdfz',
        'https://evil.example.com/demo.sdfz',
        'https://api.bar-rts.com.evil.com/demo.sdfz',
        'https://127.0.0.1/demo.sdfz',
        'https://localhost/demo.sdfz',
        'https://user:pass@api.bar-rts.com/demo.sdfz',
        'https://api.bar-rts.com:8443/demo.sdfz',
        'not-a-url',
      ];

      for (const url of badUrls) {
        await expect(
          validateReplayUrl(url, { lookup: publicLookup }),
        ).rejects.toThrow(UrlGuardError);
      }
    });

    it('rejects allowlisted domains when DNS resolves to any private or mapped-private IP', async () => {
      const sneakyLookup = makeLookup({
        'api.bar-rts.com': [
          { address: '51.89.123.45', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
        'storage.uk.cloud.ovh.net': [
          { address: '::ffff:169.254.169.254', family: 6 },
        ],
        'beyondallreason.info': [{ address: 'fc00::1', family: 6 }],
      });

      await expect(
        validateReplayUrl('https://api.bar-rts.com/demo.sdfz', {
          lookup: sneakyLookup,
        }),
      ).rejects.toMatchObject({ code: 'PRIVATE_IP_REJECTED' });

      await expect(
        validateReplayUrl('https://storage.uk.cloud.ovh.net/demo.sdfz', {
          lookup: sneakyLookup,
        }),
      ).rejects.toMatchObject({ code: 'PRIVATE_IP_REJECTED' });

      await expect(
        validateReplayUrl('https://beyondallreason.info/demo.sdfz', {
          lookup: sneakyLookup,
        }),
      ).rejects.toMatchObject({ code: 'PRIVATE_IP_REJECTED' });
    });
  });

  describe('fetchGuardedReplay', () => {
    it('follows valid allowlisted HTTPS redirects (<= 3 hops) and returns bytes', async () => {
      const lookup = makeLookup({
        'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
        'storage.uk.cloud.ovh.net': [{ address: '51.89.200.10', family: 4 }],
      });

      const payload = Buffer.from('sdfz-binary-payload');
      const seenUrls: string[] = [];

      const fetchImpl: typeof fetch = async (input, init) => {
        const url = String(input);
        seenUrls.push(url);
        expect(init?.redirect).toBe('manual');
        if (url === 'https://api.bar-rts.com/replays/abc') {
          return new Response(null, {
            status: 302,
            headers: {
              location: 'https://storage.uk.cloud.ovh.net/demos/abc.sdfz',
            },
          });
        }
        return new Response(payload, { status: 200 });
      };

      const result = await fetchGuardedReplay(
        'https://api.bar-rts.com/replays/abc',
        { lookup, fetchImpl },
      );
      expect(seenUrls).toEqual([
        'https://api.bar-rts.com/replays/abc',
        'https://storage.uk.cloud.ovh.net/demos/abc.sdfz',
      ]);
      expect(result.finalUrl).toBe(
        'https://storage.uk.cloud.ovh.net/demos/abc.sdfz',
      );
      expect(result.buffer.equals(payload)).toBe(true);
    });

    it('rejects redirects to private IPs, non-allowlisted hosts, or HTTP', async () => {
      const lookup = makeLookup({
        'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
        'storage.uk.cloud.ovh.net': [{ address: '169.254.169.254', family: 4 }],
      });

      const redirectToPrivateIp: typeof fetch = async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://storage.uk.cloud.ovh.net/secret' },
        });

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/replays/1', {
          lookup,
          fetchImpl: redirectToPrivateIp,
        }),
      ).rejects.toMatchObject({ code: 'PRIVATE_IP_REJECTED' });

      const redirectToHttp: typeof fetch = async () =>
        new Response(null, {
          status: 301,
          headers: { location: 'http://127.0.0.1/secret' },
        });

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/replays/2', {
          lookup,
          fetchImpl: redirectToHttp,
        }),
      ).rejects.toThrow(UrlGuardError);

      const redirectToEvil: typeof fetch = async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example.com/payload.sdfz' },
        });

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/replays/3', {
          lookup,
          fetchImpl: redirectToEvil,
        }),
      ).rejects.toMatchObject({ code: 'DISALLOWED_HOST' });
    });

    it('rejects redirect chains exceeding 3 hops and payloads exceeding maxBytes', async () => {
      const lookup = makeLookup({
        'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
      });

      let hop = 0;
      const infiniteRedirect: typeof fetch = async () => {
        hop += 1;
        return new Response(null, {
          status: 302,
          headers: { location: `https://api.bar-rts.com/hop/${hop}` },
        });
      };

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/hop/0', {
          lookup,
          fetchImpl: infiniteRedirect,
        }),
      ).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });

      const oversizedStream: typeof fetch = async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(600));
            controller.enqueue(new Uint8Array(600));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      };

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/big.sdfz', {
          lookup,
          fetchImpl: oversizedStream,
          maxBytes: 1024,
        }),
      ).rejects.toMatchObject({ code: 'SIZE_LIMIT_EXCEEDED' });

      const oversizedContentLength: typeof fetch = async () =>
        new Response(Buffer.from('ok'), {
          status: 200,
          headers: { 'content-length': '2048' },
        });

      await expect(
        fetchGuardedReplay('https://api.bar-rts.com/declared-big.sdfz', {
          lookup,
          fetchImpl: oversizedContentLength,
          maxBytes: 1024,
        }),
      ).rejects.toMatchObject({ code: 'SIZE_LIMIT_EXCEEDED' });
    });
  });
});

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

    it('auto-resolves bar-rts.com, www.bar-rts.com, and api.bar-rts.com replay ID URLs via validated metadata & OVH storage', async () => {
      const replayId = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
      const fileName = '2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz';
      const expectedOvhUrl =
        'https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos/' +
        encodeURIComponent(fileName);
      const demoBytes = Buffer.from('resolved-sdfz-payload');

      const lookup = makeLookup({
        'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
        'storage.uk.cloud.ovh.net': [{ address: '51.89.200.10', family: 4 }],
      });

      for (const inputUrl of [
        `https://bar-rts.com/replays/${replayId}`,
        `https://www.bar-rts.com/replays/${replayId}/`,
        `https://api.bar-rts.com/replays/${replayId}`,
      ]) {
        const seenUrls: string[] = [];
        const fetchImpl: typeof fetch = async (input, init) => {
          const url = String(input);
          seenUrls.push(url);
          expect(init?.redirect).toBe('manual');
          if (url === `https://api.bar-rts.com/replays/${replayId}`) {
            return new Response(JSON.stringify({ id: replayId, fileName }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (url === expectedOvhUrl) {
            return new Response(demoBytes, { status: 200 });
          }
          return new Response('not found', { status: 404 });
        };

        const res = await fetchGuardedReplay(inputUrl, { lookup, fetchImpl });
        expect(seenUrls).toEqual([
          `https://api.bar-rts.com/replays/${replayId}`,
          expectedOvhUrl,
        ]);
        expect(res.finalUrl).toBe(expectedOvhUrl);
        expect(res.buffer.equals(demoBytes)).toBe(true);
      }
    });

    it('rejects non-replay paths on bar-rts.com and invalid metadata fileNames or oversized JSON', async () => {
      const replayId = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
      const lookup = makeLookup({
        'api.bar-rts.com': [{ address: '51.89.123.45', family: 4 }],
        'storage.uk.cloud.ovh.net': [{ address: '51.89.200.10', family: 4 }],
      });

      for (const badPathUrl of [
        'https://bar-rts.com/anything-else',
        'https://bar-rts.com/',
        'https://bar-rts.com/replays/not-32-hex',
        `https://www.bar-rts.com/replays/${replayId}/extra`,
        'https://www.bar-rts.com/players/123',
        `http://bar-rts.com/replays/${replayId}`,
      ]) {
        await expect(
          validateReplayUrl(badPathUrl, { lookup }),
        ).rejects.toThrow(UrlGuardError);
        await expect(
          fetchGuardedReplay(badPathUrl, { lookup }),
        ).rejects.toThrow(UrlGuardError);
      }

      for (const badMeta of [
        {},
        { fileName: 123 },
        { fileName: '.sdfz' },
        { fileName: 'replay.zip' },
        { fileName: '../secret.sdfz' },
        { fileName: 'sub/dir.sdfz' },
        { fileName: 'sub\\dir.sdfz' },
      ]) {
        const fetchImpl: typeof fetch = async () =>
          new Response(JSON.stringify(badMeta), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });

        await expect(
          fetchGuardedReplay(`https://bar-rts.com/replays/${replayId}`, {
            lookup,
            fetchImpl,
          }),
        ).rejects.toThrow(UrlGuardError);
      }

      // Metadata > 1 MB rejected
      const hugeMetadataFetch: typeof fetch = async () =>
        new Response(Buffer.alloc(1024 * 1024 + 100, 0x20), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });

      await expect(
        fetchGuardedReplay(`https://bar-rts.com/replays/${replayId}`, {
          lookup,
          fetchImpl: hugeMetadataFetch,
        }),
      ).rejects.toMatchObject({ code: 'SIZE_LIMIT_EXCEEDED' });

      // Private IP on api.bar-rts.com still rejected
      const privateApiLookup = makeLookup({
        'api.bar-rts.com': [{ address: '127.0.0.1', family: 4 }],
      });
      await expect(
        fetchGuardedReplay(`https://bar-rts.com/replays/${replayId}`, {
          lookup: privateApiLookup,
        }),
      ).rejects.toMatchObject({ code: 'PRIVATE_IP_REJECTED' });
    });
  });
});

import dns from 'node:dns/promises';
import net from 'node:net';

export const DEFAULT_ALLOWED_REPLAY_HOSTS = [
  'api.bar-rts.com',
  'storage.uk.cloud.ovh.net',
  'beyondallreason.info',
  'www.beyondallreason.info',
] as const;

export const DEFAULT_MAX_REPLAY_BYTES = 50 * 1024 * 1024;
export const DEFAULT_MAX_METADATA_BYTES = 1024 * 1024;
export const DEFAULT_MAX_REDIRECTS = 3;
export const DEFAULT_FETCH_TIMEOUT_MS = 30_000;

const BAR_REPLAY_PAGE_PATH_RE = /^\/replays\/([0-9a-f]{32})\/?$/i;
const BAR_REPLAY_OVH_BASE =
  'https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos/';

export type UrlGuardErrorCode =
  | 'INVALID_URL'
  | 'DISALLOWED_PROTOCOL'
  | 'DISALLOWED_HOST'
  | 'DNS_LOOKUP_FAILED'
  | 'PRIVATE_IP_REJECTED'
  | 'INVALID_REDIRECT'
  | 'TOO_MANY_REDIRECTS'
  | 'SIZE_LIMIT_EXCEEDED'
  | 'UPSTREAM_HTTP_ERROR'
  | 'FETCH_FAILED';

export class UrlGuardError extends Error {
  readonly code: UrlGuardErrorCode;
  readonly statusCode: number;

  constructor(code: UrlGuardErrorCode, message: string, statusCode = 400) {
    super(message);
    this.name = 'UrlGuardError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface LookupAddress {
  address: string;
  family: number;
}

export type LookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<LookupAddress[]>;

export interface UrlGuardOptions {
  allowedHosts?: readonly string[];
  lookup?: LookupFn;
  fetchImpl?: typeof fetch;
  maxBytes?: number;
  maxRedirects?: number;
  timeoutMs?: number;
}

function isPrivateIpv4Octets(a: number, b: number, c: number, _d: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function parseIpv6Hextets(rawIp: string): number[] | null {
  const zoneIdx = rawIp.indexOf('%');
  const ip = zoneIdx >= 0 ? rawIp.slice(0, zoneIdx) : rawIp;
  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const parts = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.includes('.')) {
        if (i !== parts.length - 1 || net.isIPv4(part) === false) {
          return null;
        }
        const octets = part.split('.').map(Number);
        out.push((octets[0] << 8) | octets[1]);
        out.push((octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(part)) {
          return null;
        }
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };

  if (halves.length === 1) {
    const parsed = parseSide(halves[0]);
    return parsed && parsed.length === 8 ? parsed : null;
  }

  const left = parseSide(halves[0]);
  const right = parseSide(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * Returns true if the given IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, CGNAT, ULA, multicast, reserved, or IPv4-mapped private range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim();
  const family = net.isIP(trimmed);
  if (family === 4) {
    const parts = trimmed.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    return isPrivateIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
  }

  if (family === 6) {
    if (trimmed.includes('%')) {
      return true;
    }
    const h = parseIpv6Hextets(trimmed);
    if (!h) {
      return true;
    }

    const isAllZeroPrefix =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
    // ::/96 (unspecified ::, loopback ::1, IPv4-compatible)
    if (isAllZeroPrefix && h[5] === 0) {
      if (h[6] === 0 && h[7] <= 1) return true;
      return isPrivateIpv4Octets(
        (h[6] >> 8) & 0xff,
        h[6] & 0xff,
        (h[7] >> 8) & 0xff,
        h[7] & 0xff,
      );
    }
    // ::ffff:0:0/96 IPv4-mapped IPv6
    if (isAllZeroPrefix && h[5] === 0xffff) {
      return isPrivateIpv4Octets(
        (h[6] >> 8) & 0xff,
        h[6] & 0xff,
        (h[7] >> 8) & 0xff,
        h[7] & 0xff,
      );
    }
    // 64:ff9b::/96 NAT64
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return isPrivateIpv4Octets(
        (h[6] >> 8) & 0xff,
        h[6] & 0xff,
        (h[7] >> 8) & 0xff,
        h[7] & 0xff,
      );
    }
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true; // 100::/64 discard
    if ((h[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((h[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((h[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
    if ((h[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // 2001:db8::/32 docs

    return false;
  }

  return true;
}

const defaultLookup: LookupFn = async (hostname, options) => {
  return dns.lookup(hostname, options);
};

function parseHttpsBasicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UrlGuardError('INVALID_URL', 'Malformed replay URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new UrlGuardError(
      'DISALLOWED_PROTOCOL',
      `Replay URL must use HTTPS, got ${parsed.protocol}`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new UrlGuardError(
      'INVALID_URL',
      'Replay URL must not include embedded credentials',
    );
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    throw new UrlGuardError(
      'INVALID_URL',
      `Replay URL must use default HTTPS port, got :${parsed.port}`,
    );
  }

  return parsed;
}

/**
 * Validates that a replay URL uses HTTPS on an allowlisted BAR replay host and
 * that every resolved DNS address is a public routable IP.
 */
export async function validateReplayUrl(
  rawUrl: string,
  options?: UrlGuardOptions,
): Promise<URL> {
  const parsed = parseHttpsBasicUrl(rawUrl);

  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set(
    (options?.allowedHosts ?? DEFAULT_ALLOWED_REPLAY_HOSTS).map((h) =>
      h.toLowerCase(),
    ),
  );
  if (!allowedHosts.has(host)) {
    throw new UrlGuardError(
      'DISALLOWED_HOST',
      `Host '${host}' is not in the BAR replay allowlist`,
    );
  }

  if (net.isIP(host) !== 0) {
    throw new UrlGuardError(
      'DISALLOWED_HOST',
      'Direct IP literals are not permitted in replay URLs',
    );
  }

  const lookupFn = options?.lookup ?? defaultLookup;
  let records: LookupAddress[];
  try {
    records = await lookupFn(host, { all: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new UrlGuardError('DNS_LOOKUP_FAILED', `DNS lookup failed for ${host}: ${msg}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new UrlGuardError('DNS_LOOKUP_FAILED', `DNS lookup returned no addresses for ${host}`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new UrlGuardError(
        'PRIVATE_IP_REJECTED',
        `Resolved IP ${record.address} for ${host} is in a private or reserved range`,
      );
    }
  }

  return parsed;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function validateBarReplayFileName(fileName: unknown): string {
  if (typeof fileName !== 'string') {
    throw new UrlGuardError(
      'INVALID_URL',
      'BAR replay metadata is missing a valid fileName',
    );
  }
  const trimmed = fileName.trim();
  if (
    trimmed.length <= 5 ||
    !trimmed.endsWith('.sdfz') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    throw new UrlGuardError(
      'INVALID_URL',
      'BAR replay metadata contains an invalid replay fileName',
    );
  }
  return trimmed;
}

function parseOvhUrlFromMetadataBuffer(buffer: Buffer): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new UrlGuardError(
      'FETCH_FAILED',
      'BAR replay API returned invalid JSON metadata',
    );
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new UrlGuardError(
      'INVALID_URL',
      'BAR replay metadata JSON must be an object',
    );
  }
  const fileName = validateBarReplayFileName(
    (parsed as { fileName?: unknown }).fileName,
  );
  return `${BAR_REPLAY_OVH_BASE}${encodeURIComponent(fileName)}`;
}

async function fetchGuardedRaw(
  rawUrl: string,
  options?: UrlGuardOptions,
): Promise<{ buffer: Buffer; finalUrl: string; contentType: string | null }> {
  const maxRedirects = options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_REPLAY_BYTES;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;

  let currentUrl = rawUrl;
  let redirects = 0;

  while (true) {
    const validatedUrl = await validateReplayUrl(currentUrl, options);

    let response: Response;
    try {
      response = await fetchImpl(validatedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'user-agent': 'within-reason/0.3',
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new UrlGuardError('FETCH_FAILED', `Failed to fetch replay: ${msg}`);
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) {
        throw new UrlGuardError(
          'INVALID_REDIRECT',
          `Redirect response (${response.status}) missing Location header`,
        );
      }
      redirects += 1;
      if (redirects > maxRedirects) {
        throw new UrlGuardError(
          'TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect count (${maxRedirects})`,
        );
      }
      try {
        currentUrl = new URL(location, validatedUrl).toString();
      } catch {
        throw new UrlGuardError('INVALID_REDIRECT', 'Malformed redirect Location URL');
      }
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new UrlGuardError(
        'UPSTREAM_HTTP_ERROR',
        `Upstream replay server returned HTTP ${response.status}`,
      );
    }

    const contentType = response.headers.get('content-type');
    const effectiveMaxBytes =
      contentType?.toLowerCase().includes('application/json')
        ? Math.min(maxBytes, DEFAULT_MAX_METADATA_BYTES)
        : maxBytes;
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > effectiveMaxBytes) {
        await response.body?.cancel().catch(() => {});
        throw new UrlGuardError(
          'SIZE_LIMIT_EXCEEDED',
          `Replay size (${declaredBytes} bytes) exceeds ${effectiveMaxBytes} byte limit`,
          413,
        );
      }
    }

    if (!response.body) {
      return {
        buffer: Buffer.alloc(0),
        finalUrl: validatedUrl.toString(),
        contentType,
      };
    }

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        totalBytes += value.byteLength;
        if (totalBytes > effectiveMaxBytes) {
          await reader.cancel().catch(() => {});
          throw new UrlGuardError(
            'SIZE_LIMIT_EXCEEDED',
            `Replay stream exceeded ${effectiveMaxBytes} byte limit`,
            413,
          );
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    return {
      buffer: Buffer.concat(chunks, totalBytes),
      finalUrl: validatedUrl.toString(),
      contentType,
    };
  }
}

/**
 * Fetches a replay from an allowlisted HTTPS URL (or resolves a
 * `https://bar-rts.com/replays/<id>` / `api.bar-rts.com/replays/<id>` replay
 * page/metadata URL into its OVH `.sdfz` URL) with manual redirect
 * re-validation (max 3 hops) and a strict response size cap (default 50 MB).
 */
export async function fetchGuardedReplay(
  rawUrl: string,
  options?: UrlGuardOptions,
): Promise<{ buffer: Buffer; finalUrl: string }> {
  const parsed = parseHttpsBasicUrl(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const replayMatch = BAR_REPLAY_PAGE_PATH_RE.exec(parsed.pathname);

  if (host === 'bar-rts.com' || host === 'www.bar-rts.com') {
    if (!replayMatch) {
      throw new UrlGuardError(
        'DISALLOWED_HOST',
        `Host '${host}' is only allowed for /replays/<id> URLs`,
      );
    }
    const apiUrl = `https://api.bar-rts.com/replays/${replayMatch[1]}`;
    const meta = await fetchGuardedRaw(apiUrl, {
      ...options,
      maxBytes: Math.min(
        options?.maxBytes ?? DEFAULT_MAX_METADATA_BYTES,
        DEFAULT_MAX_METADATA_BYTES,
      ),
    });
    const ovhUrl = parseOvhUrlFromMetadataBuffer(meta.buffer);
    const fetched = await fetchGuardedRaw(ovhUrl, options);
    return { buffer: fetched.buffer, finalUrl: fetched.finalUrl };
  }

  if (host === 'api.bar-rts.com' && replayMatch) {
    const initial = await fetchGuardedRaw(rawUrl, options);
    const isJson =
      initial.contentType?.toLowerCase().includes('application/json') ||
      initial.buffer.toString('utf8', 0, 16).trimStart().startsWith('{');
    if (isJson) {
      if (initial.buffer.length > DEFAULT_MAX_METADATA_BYTES) {
        throw new UrlGuardError(
          'SIZE_LIMIT_EXCEEDED',
          `Replay metadata exceeds ${DEFAULT_MAX_METADATA_BYTES} byte limit`,
          413,
        );
      }
      const ovhUrl = parseOvhUrlFromMetadataBuffer(initial.buffer);
      const fetched = await fetchGuardedRaw(ovhUrl, options);
      return { buffer: fetched.buffer, finalUrl: fetched.finalUrl };
    }
    return { buffer: initial.buffer, finalUrl: initial.finalUrl };
  }

  const fetched = await fetchGuardedRaw(rawUrl, options);
  return { buffer: fetched.buffer, finalUrl: fetched.finalUrl };
}

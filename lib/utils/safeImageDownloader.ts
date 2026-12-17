import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import {
  validateProductImageBuffer,
  validateWebDownloadedImageBuffer,
} from '@/lib/utils/productImageUpload';

export const SAFE_DOWNLOAD_DEFAULT_TIMEOUT_MS = 8_000;
export const SAFE_DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024; // 8 MB pre-resize stream cap
export const SAFE_DOWNLOAD_MAX_REDIRECTS = 3;

export type DnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

export type SafeDownloadHttpResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
};

export type PinnedHttpsRequester = (params: {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: number;
  timeoutMs: number;
  maxBytes: number;
}) => Promise<SafeDownloadHttpResponse>;

export type SafeImageDownloadResult = {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'image/avif';
  ext: 'jpg' | 'png' | 'webp' | 'gif' | 'avif';
  finalUrl: string;
  redirectsFollowed: number;
  resolvedIp: string;
};

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

function isPrivateOrReservedIpv4Int(addr: number): boolean {
  const b0 = (addr >>> 24) & 0xff;
  const b1 = (addr >>> 16) & 0xff;
  const b2 = (addr >>> 8) & 0xff;

  if (b0 === 0) return true; // 0.0.0.0/8 (this host / unspecified)
  if (b0 === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (b0 === 127) return true; // 127.0.0.0/8 (loopback)
  if (b0 === 169 && b1 === 254) return true; // 169.254.0.0/16 (link-local + cloud metadata)
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (b0 === 192 && b1 === 0 && b2 === 0) return true; // 192.0.0.0/24
  if (b0 === 192 && b1 === 0 && b2 === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (b0 === 192 && b1 === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true; // 198.18.0.0/15
  if (b0 === 198 && b1 === 51 && b2 === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (b0 === 203 && b1 === 0 && b2 === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (b0 >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

/**
 * Checks whether an IPv4 or IPv6 address (including IPv4-mapped IPv6 like ::ffff:127.0.0.1)
 * belongs to a loopback, private, link-local, metadata, multicast, or reserved block.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean = (rawIp || '').trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const ipVersion = net.isIP(clean);
  if (ipVersion === 0) return true;

  if (ipVersion === 4) {
    const intVal = parseIpv4ToInt(clean);
    return intVal === null ? true : isPrivateOrReservedIpv4Int(intVal);
  }

  // IPv6 checks
  if (clean === '::' || clean === '::1') return true;

  // Handle IPv4-mapped dotted form (e.g. ::ffff:127.0.0.1) or hex form (::ffff:7f00:1)
  const v4MappedDotted = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4MappedDotted) {
    const mappedInt = parseIpv4ToInt(v4MappedDotted[1]);
    return mappedInt === null ? true : isPrivateOrReservedIpv4Int(mappedInt);
  }
  const v4MappedHex = clean.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (v4MappedHex) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    return isPrivateOrReservedIpv4Int(((hi << 16) | lo) >>> 0);
  }

  // Expand first hextet to inspect IPv6 prefixes accurately
  const firstHextetStr = clean.split(':')[0] || '0';
  const firstHextet = parseInt(firstHextetStr, 16);
  if (!Number.isFinite(firstHextet)) return true;

  // fc00::/7 (Unique local IPv6: fc00 - fdff)
  if ((firstHextet & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local IPv6: fe80 - febf)
  if ((firstHextet & 0xffc0) === 0xfe80) return true;
  // fec0::/10 (Deprecated site-local)
  if ((firstHextet & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (Multicast)
  if ((firstHextet & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (clean.startsWith('2001:db8:') || clean.startsWith('2001:0db8:')) return true;
  // NAT64 well-known prefix 64:ff9b::/96 or 64:ff9b:1::/48
  if (clean.startsWith('64:ff9b:')) return true;

  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.arpa')
  ) {
    return true;
  }
  return false;
}

export async function validateAndPinPublicHttpsUrl(
  rawUrl: string,
  dnsLookupFn: DnsLookupFn = (h, o) => dns.promises.lookup(h, o)
): Promise<{
  url: URL;
  hostname: string;
  pinnedAddress: string;
  pinnedFamily: number;
}> {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    throw new Error('Blocked unsafe URL: invalid URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Blocked unsafe URL: only HTTPS image URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Blocked unsafe URL: embedded URL credentials are not allowed.');
  }

  if (parsed.port && parsed.port !== '443') {
    throw new Error('Blocked unsafe URL: custom non-443 ports are not allowed.');
  }

  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(cleanHost)) {
    throw new Error(`Blocked unsafe host "${cleanHost}".`);
  }

  const hostIpVersion = net.isIP(cleanHost);
  if (hostIpVersion !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error(`Blocked private or reserved IP target "${cleanHost}".`);
    }
    return {
      url: parsed,
      hostname: cleanHost,
      pinnedAddress: cleanHost,
      pinnedFamily: hostIpVersion,
    };
  }

  const resolved = await dnsLookupFn(cleanHost, { all: true }).catch(() => []);
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`Unable to resolve public IP for "${cleanHost}".`);
  }

  for (const record of resolved) {
    if (!record?.address || isPrivateOrReservedIp(record.address)) {
      throw new Error(
        `Blocked target "${cleanHost}": resolved to private or reserved IP "${record?.address || 'unknown'}".`
      );
    }
  }

  return {
    url: parsed,
    hostname: cleanHost,
    pinnedAddress: resolved[0].address,
    pinnedFamily: resolved[0].family || (net.isIP(resolved[0].address) || 4),
  };
}

/**
 * Default Node HTTPS requester pinning the socket directly to the pre-validated IP
 * address via custom `lookup` hook + TLS `servername` SNI so DNS rebinding is impossible.
 */
export function createPinnedHttpsRequester(extraTlsOptions?: {
  ca?: string | Buffer | Array<string | Buffer>;
}): PinnedHttpsRequester {
  return ({
    url,
    pinnedAddress,
    pinnedFamily,
    timeoutMs,
    maxBytes,
  }) => {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const targetPort = url.port ? Number(url.port) : 443;

      const req = https.request(
        {
          protocol: 'https:',
          hostname: url.hostname,
          port: targetPort,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          servername: url.hostname,
          ...(extraTlsOptions?.ca ? { ca: extraTlsOptions.ca } : {}),
          lookup: (_host, opts, cb) => {
            if (opts && opts.all) {
              (cb as (err: NodeJS.ErrnoException | null, addresses: Array<{ address: string; family: number }>) => void)(
                null,
                [{ address: pinnedAddress, family: pinnedFamily }]
              );
            } else {
              (cb as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
                null,
                pinnedAddress,
                pinnedFamily
              );
            }
          },
          headers: {
            Host: url.host,
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5',
            'User-Agent': 'ShubhdeepMarketplaceImageFetcher/1.0',
          },
        },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        const contentLenHeader = res.headers['content-length'];
        const declaredLen =
          typeof contentLenHeader === 'string' ? Number(contentLenHeader) : NaN;
        if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
          req.destroy();
          finishErr(
            new Error(
              `Remote image exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB download limit.`
            )
          );
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            finishErr(
              new Error(
                `Remote image stream exceeded the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });

        res.on('error', (err) => finishErr(err));
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Image download timed out after ${timeoutMs}ms.`));
    });

    req.on('error', (err) => finishErr(err));
    req.end();
  });
  };
}

/**
 * Default Node HTTPS requester pinning the socket directly to the pre-validated IP
 * address via custom `lookup` hook + TLS `servername` SNI so DNS rebinding is impossible.
 */
export const defaultPinnedHttpsRequester: PinnedHttpsRequester = createPinnedHttpsRequester();

/**
 * Downloads an external product image safely:
 * - HTTPS only
 * - DNS resolved and IP pinned before connecting (defeats DNS rebinding)
 * - Manual redirect validation across up to 3 hops (re-checks HTTPS & private IPs on each hop)
 * - Time & streaming byte caps
 * - Strict real file magic-byte validation (JPEG/PNG/WebP)
 */
export async function downloadExternalImageSafely(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    dnsLookupFn?: DnsLookupFn;
    requester?: PinnedHttpsRequester;
    allowConvertibleWebFormats?: boolean;
  }
): Promise<SafeImageDownloadResult> {
  const timeoutMs = options?.timeoutMs ?? SAFE_DOWNLOAD_DEFAULT_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? SAFE_DOWNLOAD_MAX_BYTES;
  const maxRedirects = options?.maxRedirects ?? SAFE_DOWNLOAD_MAX_REDIRECTS;
  const dnsLookupFn = options?.dnsLookupFn ?? ((h, o) => dns.promises.lookup(h, o));
  const requester = options?.requester ?? defaultPinnedHttpsRequester;
  const allowConvertibleWebFormats = options?.allowConvertibleWebFormats ?? true;

  const deadline = Date.now() + timeoutMs;
  let currentUrl = rawUrl;
  let redirectsFollowed = 0;

  while (true) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 100) {
      throw new Error('Image download timed out.');
    }

    const pinned = await validateAndPinPublicHttpsUrl(currentUrl, dnsLookupFn);
    const response = await requester({
      url: pinned.url,
      pinnedAddress: pinned.pinnedAddress,
      pinnedFamily: pinned.pinnedFamily,
      timeoutMs: Math.max(500, remainingMs),
      maxBytes,
    });

    if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
      const locationHeader = response.headers.location;
      const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
      if (!location) {
        throw new Error('Redirect response missing Location header.');
      }
      if (redirectsFollowed >= maxRedirects) {
        throw new Error(`Exceeded maximum redirect limit (${maxRedirects}).`);
      }
      currentUrl = new URL(location, pinned.url).toString();
      redirectsFollowed += 1;
      continue;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw new Error(`Remote image host returned HTTP ${response.statusCode}.`);
    }

    const contentTypeHeader = response.headers['content-type'];
    const declaredMime = Array.isArray(contentTypeHeader)
      ? contentTypeHeader[0]
      : contentTypeHeader;
    const urlPathName = pinned.url.pathname.split('/').pop() || 'remote-image';

    const validation = allowConvertibleWebFormats
      ? validateWebDownloadedImageBuffer(response.body, urlPathName, declaredMime, maxBytes)
      : validateProductImageBuffer(response.body, urlPathName, declaredMime, maxBytes);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    return {
      buffer: response.body,
      mimeType: validation.normalizedMime,
      ext: validation.ext,
      finalUrl: pinned.url.toString(),
      redirectsFollowed,
      resolvedIp: pinned.pinnedAddress,
    };
  }
}

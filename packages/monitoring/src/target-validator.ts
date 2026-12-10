import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import { MonitorType } from '@watchtower/shared';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface ValidatedTarget {
  type: MonitorType;
  originalTarget: string;
  hostname: string;
  port: number | null;
  url?: URL;
  resolvedAddresses: ResolvedAddress[];
}

export interface TargetValidationOptions {
  allowPrivateNetworkTargets?: boolean;
  dnsLookup?: (hostname: string) => Promise<ResolvedAddress[]>;
}

export class TargetValidationError extends Error {
  readonly code: string;

  constructor(message: string, code = 'TARGET_VALIDATION_FAILED') {
    super(message);
    this.name = 'TargetValidationError';
    this.code = code;
  }
}

const RESERVED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    throw new TargetValidationError(`Invalid IPv4 address: ${ip}`);
  }
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      throw new TargetValidationError(`Invalid IPv4 octet in address: ${ip}`);
    }
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function inCidr4(ipInt: number, base: string, prefixLength: number): boolean {
  const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(base) & mask);
}

/**
 * Checks whether an IPv4 address falls into loopback, private, link-local,
 * CGNAT, multicast, broadcast, benchmark, or reserved address space.
 */
export function isProhibitedIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  const blockedRanges: ReadonlyArray<readonly [string, number]> = [
    ['0.0.0.0', 8], // "This" network
    ['10.0.0.0', 8], // RFC 1918 private
    ['100.64.0.0', 10], // RFC 6598 CGNAT
    ['127.0.0.0', 8], // Loopback
    ['169.254.0.0', 16], // Link-local / cloud IMDS (169.254.169.254)
    ['172.16.0.0', 12], // RFC 1918 private
    ['192.0.0.0', 24], // IETF protocol assignments
    ['192.0.2.0', 24], // TEST-NET-1
    ['192.88.99.0', 24], // Deprecated 6to4 relay
    ['192.168.0.0', 16], // RFC 1918 private
    ['198.18.0.0', 15], // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24], // TEST-NET-3
    ['224.0.0.0', 4], // Multicast
    ['240.0.0.0', 4], // Reserved & broadcast (includes 255.255.255.255)
  ];

  return blockedRanges.some(([base, prefix]) => inCidr4(ipInt, base, prefix));
}

function expandIpv6(ip: string): Uint16Array | null {
  const withoutZone = ip.split('%')[0] ?? ip;
  const normalized = withoutZone.toLowerCase();

  // Check IPv4-embedded suffix (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  const lastColon = normalized.lastIndexOf(':');
  let working = normalized;
  let embeddedIpv4Words: [number, number] | null = null;

  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Part = normalized.slice(lastColon + 1);
    if (net.isIPv4(ipv4Part)) {
      const ipInt = ipv4ToInt(ipv4Part);
      embeddedIpv4Words = [(ipInt >>> 16) & 0xffff, ipInt & 0xffff];
      working = `${normalized.slice(0, lastColon)}:0:0`;
    }
  }

  const halves = working.split('::');
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];

  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) {
    return null;
  }
  if (missing < 0) {
    return null;
  }

  const groups = [
    ...left,
    ...Array<string>(missing).fill('0'),
    ...right,
  ];
  if (groups.length !== 8) {
    return null;
  }

  const words = new Uint16Array(8);
  for (let i = 0; i < 8; i++) {
    const val = Number.parseInt(groups[i] ?? '0', 16);
    if (!Number.isInteger(val) || val < 0 || val > 0xffff) {
      return null;
    }
    words[i] = val;
  }

  if (embeddedIpv4Words) {
    words[6] = embeddedIpv4Words[0];
    words[7] = embeddedIpv4Words[1];
  }

  return words;
}

/**
 * Checks whether an IPv6 address (including IPv4-mapped/compatible forms)
 * falls into loopback, unspecified, ULA, link-local, multicast, or transition spaces.
 */
export function isProhibitedIpv6(ip: string): boolean {
  const words = expandIpv6(ip);
  if (!words) {
    return true;
  }

  const w0 = words[0] ?? 0;
  const w1 = words[1] ?? 0;
  const w2 = words[2] ?? 0;
  const w3 = words[3] ?? 0;
  const w4 = words[4] ?? 0;
  const w5 = words[5] ?? 0;
  const w6 = words[6] ?? 0;
  const w7 = words[7] ?? 0;

  // ::/128 (unspecified) or ::1/128 (loopback)
  const allZeroPrefix = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0 && w6 === 0;
  if (allZeroPrefix && (w7 === 0 || w7 === 1)) {
    return true;
  }

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::0:0/96
  const isIpv4Mapped =
    w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && (w5 === 0xffff || w5 === 0);
  if (isIpv4Mapped && (w6 !== 0 || w7 !== 0)) {
    const mappedIp = `${(w6 >>> 8) & 0xff}.${w6 & 0xff}.${(w7 >>> 8) & 0xff}.${w7 & 0xff}`;
    return isProhibitedIpv4(mappedIp);
  }

  // Unique Local Addresses fc00::/7
  if ((w0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local fe80::/10
  if ((w0 & 0xffc0) === 0xfe80) {
    return true;
  }

  // Multicast ff00::/8
  if ((w0 & 0xff00) === 0xff00) {
    return true;
  }

  // Documentation 2001:db8::/32
  if (w0 === 0x2001 && w1 === 0x0db8) {
    return true;
  }

  // Teredo 2001::/32
  if (w0 === 0x2001 && w1 === 0x0000) {
    return true;
  }

  // 6to4 2002::/16 (embeds IPv4 address in w1 and w2)
  if (w0 === 0x2002) {
    const embedded6to4 = `${(w1 >>> 8) & 0xff}.${w1 & 0xff}.${(w2 >>> 8) & 0xff}.${w2 & 0xff}`;
    return isProhibitedIpv4(embedded6to4);
  }

  return false;
}

export function isProhibitedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    return isProhibitedIpv4(ip);
  }
  if (family === 6) {
    return isProhibitedIpv6(ip);
  }
  // Treat any unparseable address conservatively as prohibited
  return true;
}

function normalizeHostname(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed.replace(/\.$/, '');
}

function parseHostnameAndPort(
  type: MonitorType,
  target: string,
  explicitPort?: number | null,
): { hostname: string; port: number | null; url?: URL } {
  const trimmed = target.trim();
  if (!trimmed) {
    throw new TargetValidationError('Monitor target cannot be empty');
  }

  if (
    type === MonitorType.HTTP ||
    type === MonitorType.HTTPS ||
    type === MonitorType.API
  ) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new TargetValidationError('Target must be a valid http:// or https:// URL');
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new TargetValidationError(`Unsupported URL scheme "${url.protocol}". Only http: and https: are allowed.`);
    }
    if (type === MonitorType.HTTPS && url.protocol !== 'https:') {
      throw new TargetValidationError('HTTPS monitors must use the https:// scheme');
    }
    if (url.username || url.password) {
      throw new TargetValidationError('Target URLs containing embedded credentials are prohibited');
    }

    const hostname = normalizeHostname(url.hostname);
    if (!hostname) {
      throw new TargetValidationError('Target URL must specify a valid hostname');
    }
    const resolvedPort = url.port
      ? Number(url.port)
      : url.protocol === 'https:'
        ? 443
        : 80;

    return { hostname, port: resolvedPort, url };
  }

  if (type === MonitorType.SSL_CERTIFICATE) {
    if (trimmed.includes('://')) {
      let url: URL;
      try {
        url = new URL(trimmed);
      } catch {
        throw new TargetValidationError('SSL target must be a valid hostname or https:// URL');
      }
      if (url.protocol !== 'https:') {
        throw new TargetValidationError('SSL monitors only accept hostnames or https:// URLs');
      }
      if (url.username || url.password) {
        throw new TargetValidationError('SSL targets must not contain embedded credentials');
      }
      const hostname = normalizeHostname(url.hostname);
      const port = explicitPort ?? (url.port ? Number(url.port) : 443);
      return { hostname, port };
    }

    const hostOnly = normalizeHostname(trimmed);
    if (!hostOnly || /[/\\?#@\s]/.test(hostOnly)) {
      throw new TargetValidationError('SSL target must be a valid hostname');
    }
    return { hostname: hostOnly, port: explicitPort ?? 443 };
  }

  if (type === MonitorType.DNS) {
    if (trimmed.includes('://') || /[/\\?#@\s]/.test(trimmed)) {
      throw new TargetValidationError('DNS target must be a valid domain or hostname without scheme or path');
    }
    const hostname = normalizeHostname(trimmed);
    if (!hostname || hostname.length > 253) {
      throw new TargetValidationError('DNS target must be a valid hostname');
    }
    return { hostname, port: null };
  }

  if (type === MonitorType.TCP_PORT) {
    if (trimmed.includes('://') || /[/\\?#@\s]/.test(trimmed)) {
      throw new TargetValidationError('TCP target must be a hostname or IP address without URL scheme');
    }
    const hostname = normalizeHostname(trimmed);
    if (!hostname) {
      throw new TargetValidationError('TCP target hostname is required');
    }
    if (!explicitPort || explicitPort < 1 || explicitPort > 65535) {
      throw new TargetValidationError('TCP monitors require an explicit port between 1 and 65535');
    }
    return { hostname, port: explicitPort };
  }

  throw new TargetValidationError(`Monitor type ${type} is not supported in Phase 3`);
}

async function defaultDnsLookup(hostname: string): Promise<ResolvedAddress[]> {
  if (net.isIP(hostname) !== 0) {
    return [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
  }

  const results: ResolvedAddress[] = [];
  const seen = new Set<string>();

  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    for (const record of records) {
      if (!seen.has(record.address) && (record.family === 4 || record.family === 6)) {
        seen.add(record.address);
        results.push({ address: record.address, family: record.family });
      }
    }
  } catch {
    // Also attempt explicit A/AAAA resolution to surface partial records or clean errors
  }

  if (results.length === 0) {
    const [v4, v6] = await Promise.allSettled([
      dns.resolve4(hostname),
      dns.resolve6(hostname),
    ]);
    if (v4.status === 'fulfilled') {
      for (const ip of v4.value) {
        if (!seen.has(ip)) {
          seen.add(ip);
          results.push({ address: ip, family: 4 });
        }
      }
    }
    if (v6.status === 'fulfilled') {
      for (const ip of v6.value) {
        if (!seen.has(ip)) {
          seen.add(ip);
          results.push({ address: ip, family: 6 });
        }
      }
    }
  }

  return results;
}

/**
 * Validates target syntax, resolves A and AAAA records (unless DNS check),
 * and rejects loopback/private/link-local/multicast/reserved IPs by default.
 */
export async function validateMonitorTarget(
  type: MonitorType,
  target: string,
  port?: number | null,
  options: TargetValidationOptions = {},
): Promise<ValidatedTarget> {
  const allowPrivate = options.allowPrivateNetworkTargets ?? false;
  const parsed = parseHostnameAndPort(type, target, port);

  if (!allowPrivate) {
    if (
      RESERVED_HOSTNAMES.has(parsed.hostname) ||
      parsed.hostname.endsWith('.local') ||
      parsed.hostname.endsWith('.internal')
    ) {
      throw new TargetValidationError(
        `Monitoring reserved or internal hostname "${parsed.hostname}" is prohibited`,
      );
    }

    if (net.isIP(parsed.hostname) !== 0 && isProhibitedIpAddress(parsed.hostname)) {
      throw new TargetValidationError(
        `Monitoring prohibited or private IP address "${parsed.hostname}" is blocked`,
      );
    }
  }

  // DNS monitors verify DNS resolution itself rather than opening an outbound socket to the host
  if (type === MonitorType.DNS) {
    return {
      type,
      originalTarget: target.trim(),
      hostname: parsed.hostname,
      port: null,
      resolvedAddresses: [],
    };
  }

  const lookupFn = options.dnsLookup ?? defaultDnsLookup;
  const resolved = await lookupFn(parsed.hostname);

  if (resolved.length === 0) {
    throw new TargetValidationError(
      `Unable to resolve hostname "${parsed.hostname}" via DNS`,
      'DNS_RESOLUTION_FAILED',
    );
  }

  if (!allowPrivate) {
    for (const entry of resolved) {
      if (isProhibitedIpAddress(entry.address)) {
        throw new TargetValidationError(
          `Target "${parsed.hostname}" resolves to prohibited IP address "${entry.address}"`,
        );
      }
    }
  }

  return {
    type,
    originalTarget: target.trim(),
    hostname: parsed.hostname,
    port: parsed.port,
    url: parsed.url,
    resolvedAddresses: resolved,
  };
}

/**
 * Node `net`/`http`/`tls` custom `lookup` function that pins outbound sockets
 * to the exact pre-validated IP address(es), preventing DNS rebinding TOCTOU attacks.
 */
export function createPinnedLookup(validated: ValidatedTarget) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number },
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void,
  ): void => {
    const normalized = normalizeHostname(hostname);
    if (normalized !== validated.hostname) {
      callback(
        new TargetValidationError(
          `Unexpected socket hostname lookup "${normalized}" (expected "${validated.hostname}")`,
        ) as NodeJS.ErrnoException,
        '',
      );
      return;
    }

    const candidates = options?.family
      ? validated.resolvedAddresses.filter((entry) => entry.family === options.family)
      : validated.resolvedAddresses;
    const selected = candidates.length > 0 ? candidates : validated.resolvedAddresses;
    const primary = selected[0];

    if (!primary) {
      callback(
        new TargetValidationError(
          `No validated IP addresses available for "${hostname}"`,
        ) as NodeJS.ErrnoException,
        '',
      );
      return;
    }

    if (options?.all) {
      callback(
        null,
        selected.map((entry) => ({ address: entry.address, family: entry.family })),
      );
      return;
    }

    callback(null, primary.address, primary.family);
  };
}

/**
 * Strips query string and hash credentials/tokens from URLs before logging.
 */
export function sanitizeTargetForLogs(rawTarget: string): string {
  try {
    const parsed = new URL(rawTarget);
    parsed.username = '';
    parsed.password = '';
    if (parsed.search) {
      parsed.search = '?[REDACTED]';
    }
    return parsed.toString();
  } catch {
    return rawTarget.replace(/\?.*$/, '?[REDACTED]');
  }
}

import * as snmp from 'net-snmp';
import {
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
} from '@watchtower/shared';
import { isProhibitedIpAddress } from './target-validator';

// Standard documented RFC 1213 / SNMPv2-MIB & IF-MIB OIDs
const OID_SYS_DESCR = '1.3.6.1.2.1.1.1.0';
const OID_SYS_OBJECT_ID = '1.3.6.1.2.1.1.2.0';
const OID_SYS_UPTIME = '1.3.6.1.2.1.1.3.0';
const OID_IF_DESCR = '1.3.6.1.2.1.2.2.1.2';
const OID_IF_SPEED = '1.3.6.1.2.1.2.2.1.5';
const OID_IF_ADMIN_STATUS = '1.3.6.1.2.1.2.2.1.7';
const OID_IF_OPER_STATUS = '1.3.6.1.2.1.2.2.1.8';
const OID_IF_IN_OCTETS = '1.3.6.1.2.1.2.2.1.10';
const OID_IF_IN_DISCARDS = '1.3.6.1.2.1.2.2.1.13';
const OID_IF_IN_ERRORS = '1.3.6.1.2.1.2.2.1.14';
const OID_IF_OUT_OCTETS = '1.3.6.1.2.1.2.2.1.16';
const OID_IF_OUT_DISCARDS = '1.3.6.1.2.1.2.2.1.19';
const OID_IF_OUT_ERRORS = '1.3.6.1.2.1.2.2.1.20';

// HOST-RESOURCES-MIB processor load (if exposed by device)
const OID_HR_PROCESSOR_LOAD = '1.3.6.1.2.1.25.3.3.1.2';

export interface SnmpPollTarget {
  ipAddress: string;
  snmpPort: number;
  snmpVersion: 'v3' | 'v2c';
  snmpSecurityLevel?: SnmpSecurityLevel | null;
  snmpUsername?: string | null;
  snmpAuthProtocol?: SnmpAuthProtocol | null;
  snmpAuthPassphrase?: string | null;
  snmpPrivProtocol?: SnmpPrivProtocol | null;
  snmpPrivPassphrase?: string | null;
  snmpCommunity?: string | null;
  timeoutMs: number;
  allowPrivateNetworkTargets?: boolean;
}

export interface PolledNetworkInterface {
  ifIndex: number;
  name: string;
  adminStatus: string;
  operStatus: string;
  speedMbps: number | null;
  inOctets: bigint;
  outOctets: bigint;
  inErrors: number;
  outErrors: number;
  inDiscards: number;
  outDiscards: number;
}

export interface SnmpPollResult {
  isAvailable: boolean;
  responseTimeMs: number;
  sysDescr: string | null;
  sysObjectId: string | null;
  uptimeSeconds: number | null;
  cpuPercent: number | null;
  memoryPercent: number | null;
  interfaces: PolledNetworkInterface[];
  errorMessage: string | null;
}

function mapSecurityLevel(level?: SnmpSecurityLevel | null): snmp.SecurityLevel {
  switch (level) {
    case SnmpSecurityLevel.NO_AUTH_NO_PRIV:
      return snmp.SecurityLevel.noAuthNoPriv;
    case SnmpSecurityLevel.AUTH_NO_PRIV:
      return snmp.SecurityLevel.authNoPriv;
    case SnmpSecurityLevel.AUTH_PRIV:
    default:
      return snmp.SecurityLevel.authPriv;
  }
}

function mapAuthProtocol(proto?: SnmpAuthProtocol | null): snmp.AuthProtocols {
  switch (proto) {
    case SnmpAuthProtocol.MD5:
      return snmp.AuthProtocols.md5;
    case SnmpAuthProtocol.SHA256:
      return snmp.AuthProtocols.sha256;
    case SnmpAuthProtocol.SHA512:
      return snmp.AuthProtocols.sha512;
    case SnmpAuthProtocol.SHA:
    default:
      return snmp.AuthProtocols.sha;
  }
}

function mapPrivProtocol(proto?: SnmpPrivProtocol | null): snmp.PrivProtocols {
  switch (proto) {
    case SnmpPrivProtocol.DES:
      return snmp.PrivProtocols.des;
    case SnmpPrivProtocol.AES:
    default:
      return snmp.PrivProtocols.aes;
  }
}

function mapIfOperStatus(val: unknown): string {
  const num = Number(val);
  switch (num) {
    case 1:
      return 'up';
    case 2:
      return 'down';
    case 3:
      return 'testing';
    default:
      return 'unknown';
  }
}

function parseVarbindString(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (Buffer.isBuffer(val)) return val.toString('utf8');
  return String(val);
}

function snmpGetAsync(
  session: snmp.Session,
  oids: string[],
): Promise<snmp.Varbind[]> {
  return new Promise((resolve, reject) => {
    session.get(oids, (err, varbinds) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(varbinds ?? []);
    });
  });
}

function snmpSubtreeAsync(
  session: snmp.Session,
  baseOid: string,
  timeoutMs = 3000,
): Promise<snmp.Varbind[]> {
  return new Promise((resolve) => {
    const collected: snmp.Varbind[] = [];
    const seenOids = new Set<string>();
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(collected);
    };

    const timer = setTimeout(finish, timeoutMs);

    session.subtree(
      baseOid,
      20,
      (varbinds) => {
        let shouldStop = false;
        for (const vb of varbinds) {
          if (
            snmp.isVarbindError(vb) ||
            !vb.oid.startsWith(baseOid) ||
            seenOids.has(vb.oid)
          ) {
            shouldStop = true;
            continue;
          }
          seenOids.add(vb.oid);
          collected.push(vb);
          if (collected.length >= 256) {
            shouldStop = true;
            break;
          }
        }
        return shouldStop;
      },
      () => {
        // Resolve gracefully even if a particular MIB subtree is unsupported on the device
        finish();
      },
    );
  });
}

export async function pollNetworkDeviceSnmp(
  target: SnmpPollTarget,
): Promise<SnmpPollResult> {
  const start = Date.now();

  if (
    !target.allowPrivateNetworkTargets &&
    /^[0-9.:a-fA-F]+$/.test(target.ipAddress) &&
    isProhibitedIpAddress(target.ipAddress)
  ) {
    return {
      isAvailable: false,
      responseTimeMs: Date.now() - start,
      sysDescr: null,
      sysObjectId: null,
      uptimeSeconds: null,
      cpuPercent: null,
      memoryPercent: null,
      interfaces: [],
      errorMessage: `Target IP "${target.ipAddress}" blocked by SSRF private-network policy`,
    };
  }

  let session: snmp.Session | null = null;
  try {
    if (target.snmpVersion === 'v2c') {
      session = snmp.createSession(
        target.ipAddress,
        target.snmpCommunity || 'public',
        {
          port: target.snmpPort,
          timeout: target.timeoutMs,
          retries: 1,
          version: snmp.Version2c,
        },
      );
    } else {
      const user: snmp.User = {
        name: target.snmpUsername || 'watchtower',
        level: mapSecurityLevel(target.snmpSecurityLevel),
        ...(target.snmpSecurityLevel !== SnmpSecurityLevel.NO_AUTH_NO_PRIV
          ? {
              authProtocol: mapAuthProtocol(target.snmpAuthProtocol),
              authKey: target.snmpAuthPassphrase || '',
            }
          : {}),
        ...(target.snmpSecurityLevel === SnmpSecurityLevel.AUTH_PRIV
          ? {
              privProtocol: mapPrivProtocol(target.snmpPrivProtocol),
              privKey: target.snmpPrivPassphrase || '',
            }
          : {}),
      };

      session = snmp.createV3Session(target.ipAddress, user, {
        port: target.snmpPort,
        timeout: target.timeoutMs,
        retries: 1,
      });
    }

    const sysVarbinds = await snmpGetAsync(session, [
      OID_SYS_DESCR,
      OID_SYS_OBJECT_ID,
      OID_SYS_UPTIME,
    ]);

    const sysMap = new Map<string, snmp.Varbind>();
    for (const vb of sysVarbinds) {
      if (!snmp.isVarbindError(vb)) {
        sysMap.set(vb.oid, vb);
      }
    }

    const sysDescr = parseVarbindString(sysMap.get(OID_SYS_DESCR)?.value);
    const sysObjectId = parseVarbindString(sysMap.get(OID_SYS_OBJECT_ID)?.value);
    const rawTicks = sysMap.get(OID_SYS_UPTIME)?.value;
    const uptimeSeconds =
      typeof rawTicks === 'number' && Number.isFinite(rawTicks)
        ? Math.floor(rawTicks / 100)
        : null;

    // Collect IF-MIB interface metrics when exposed
    const [
      descrVbs,
      adminVbs,
      operVbs,
      speedVbs,
      inOctVbs,
      outOctVbs,
      inErrVbs,
      outErrVbs,
      inDiscVbs,
      outDiscVbs,
      cpuVbs,
    ] = await Promise.all([
      snmpSubtreeAsync(session, OID_IF_DESCR, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_ADMIN_STATUS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_OPER_STATUS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_SPEED, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_IN_OCTETS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_OUT_OCTETS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_IN_ERRORS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_OUT_ERRORS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_IN_DISCARDS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_IF_OUT_DISCARDS, target.timeoutMs),
      snmpSubtreeAsync(session, OID_HR_PROCESSOR_LOAD, target.timeoutMs),
    ]);

    const ifaceMap = new Map<number, PolledNetworkInterface>();
    const extractIdx = (oid: string, prefix: string): number | null => {
      if (!oid.startsWith(`${prefix}.`)) return null;
      const idx = Number(oid.slice(prefix.length + 1));
      return Number.isInteger(idx) && idx > 0 ? idx : null;
    };
    const ensureIface = (idx: number): PolledNetworkInterface => {
      let existing = ifaceMap.get(idx);
      if (!existing) {
        existing = {
          ifIndex: idx,
          name: `if-${idx}`,
          adminStatus: 'unknown',
          operStatus: 'unknown',
          speedMbps: null,
          inOctets: BigInt(0),
          outOctets: BigInt(0),
          inErrors: 0,
          outErrors: 0,
          inDiscards: 0,
          outDiscards: 0,
        };
        ifaceMap.set(idx, existing);
      }
      return existing;
    };

    for (const vb of descrVbs) {
      const idx = extractIdx(vb.oid, OID_IF_DESCR);
      if (idx) ensureIface(idx).name = parseVarbindString(vb.value) || `if-${idx}`;
    }
    for (const vb of adminVbs) {
      const idx = extractIdx(vb.oid, OID_IF_ADMIN_STATUS);
      if (idx) ensureIface(idx).adminStatus = mapIfOperStatus(vb.value);
    }
    for (const vb of operVbs) {
      const idx = extractIdx(vb.oid, OID_IF_OPER_STATUS);
      if (idx) ensureIface(idx).operStatus = mapIfOperStatus(vb.value);
    }
    for (const vb of speedVbs) {
      const idx = extractIdx(vb.oid, OID_IF_SPEED);
      const bps = Number(vb.value);
      if (idx && Number.isFinite(bps) && bps > 0) {
        ensureIface(idx).speedMbps = Math.round(bps / 1_000_000);
      }
    }
    for (const vb of inOctVbs) {
      const idx = extractIdx(vb.oid, OID_IF_IN_OCTETS);
      if (idx && vb.value !== undefined) {
        ensureIface(idx).inOctets = BigInt(Math.max(0, Number(vb.value) || 0));
      }
    }
    for (const vb of outOctVbs) {
      const idx = extractIdx(vb.oid, OID_IF_OUT_OCTETS);
      if (idx && vb.value !== undefined) {
        ensureIface(idx).outOctets = BigInt(Math.max(0, Number(vb.value) || 0));
      }
    }
    for (const vb of inErrVbs) {
      const idx = extractIdx(vb.oid, OID_IF_IN_ERRORS);
      if (idx) ensureIface(idx).inErrors = Math.max(0, Number(vb.value) || 0);
    }
    for (const vb of outErrVbs) {
      const idx = extractIdx(vb.oid, OID_IF_OUT_ERRORS);
      if (idx) ensureIface(idx).outErrors = Math.max(0, Number(vb.value) || 0);
    }
    for (const vb of inDiscVbs) {
      const idx = extractIdx(vb.oid, OID_IF_IN_DISCARDS);
      if (idx) ensureIface(idx).inDiscards = Math.max(0, Number(vb.value) || 0);
    }
    for (const vb of outDiscVbs) {
      const idx = extractIdx(vb.oid, OID_IF_OUT_DISCARDS);
      if (idx) ensureIface(idx).outDiscards = Math.max(0, Number(vb.value) || 0);
    }

    const cpuLoads = cpuVbs
      .map((vb) => Number(vb.value))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
    const cpuPercent =
      cpuLoads.length > 0
        ? Number(
            (cpuLoads.reduce((acc, v) => acc + v, 0) / cpuLoads.length).toFixed(2),
          )
        : null;

    return {
      isAvailable: true,
      responseTimeMs: Date.now() - start,
      sysDescr,
      sysObjectId,
      uptimeSeconds,
      cpuPercent,
      // Explicitly omit fabricated memory metrics unless device MIB provides them
      memoryPercent: null,
      interfaces: Array.from(ifaceMap.values()).sort(
        (a, b) => a.ifIndex - b.ifIndex,
      ),
      errorMessage: null,
    };
  } catch (error) {
    return {
      isAvailable: false,
      responseTimeMs: Date.now() - start,
      sysDescr: null,
      sysObjectId: null,
      uptimeSeconds: null,
      cpuPercent: null,
      memoryPercent: null,
      interfaces: [],
      errorMessage: (error as Error).message || 'SNMP poll failed',
    };
  } finally {
    if (session) {
      try {
        session.close();
      } catch {
        // Ignore close errors cleanly
      }
    }
  }
}

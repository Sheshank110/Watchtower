import * as dns from 'node:dns/promises';
import { CheckOutcome, DnsRecordType, MonitorType } from '@watchtower/shared';
import { TargetValidationError, validateMonitorTarget } from '../target-validator';
import { ExecutedCheckResult, MonitorExecutionInput } from './types';

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`DNS query timed out after ${timeoutMs}ms`) as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (reason) => {
        clearTimeout(timer);
        reject(reason);
      },
    );
  });
}

function normalizeRecordValue(val: string): string {
  return val.trim().toLowerCase().replace(/\.$/, '');
}

export async function runDnsCheck(input: MonitorExecutionInput): Promise<ExecutedCheckResult> {
  const start = Date.now();
  const recordType = input.dnsRecordType ?? DnsRecordType.A;
  const resolver = input.dnsResolver ?? dns;

  try {
    const validated = await validateMonitorTarget(MonitorType.DNS, input.target, null, {
      allowPrivateNetworkTargets: input.allowPrivateNetworkTargets,
      dnsLookup: input.dnsLookup,
    });

    const hostname = validated.hostname;
    let resolvedRecords: string[] = [];

    switch (recordType) {
      case DnsRecordType.A:
        resolvedRecords = await withTimeout(resolver.resolve4(hostname), input.timeoutMs);
        break;
      case DnsRecordType.AAAA:
        resolvedRecords = await withTimeout(resolver.resolve6(hostname), input.timeoutMs);
        break;
      case DnsRecordType.CNAME:
        resolvedRecords = await withTimeout(resolver.resolveCname(hostname), input.timeoutMs);
        break;
      case DnsRecordType.MX: {
        const mx = await withTimeout(resolver.resolveMx(hostname), input.timeoutMs);
        resolvedRecords = mx
          .sort((a, b) => a.priority - b.priority)
          .map((item) => item.exchange);
        break;
      }
      case DnsRecordType.TXT: {
        const txt = await withTimeout(resolver.resolveTxt(hostname), input.timeoutMs);
        resolvedRecords = txt.map((chunks) => chunks.join(''));
        break;
      }
    }

    const elapsed = Date.now() - start;

    if (resolvedRecords.length === 0) {
      return {
        outcome: CheckOutcome.FAILURE,
        isUp: false,
        statusCode: null,
        responseTimeMs: elapsed,
        errorCode: 'DNS_NO_RECORDS',
        errorMessage: `No ${recordType} records returned for "${hostname}"`,
        dnsLookupMs: elapsed,
        tcpConnectMs: null,
        tlsHandshakeMs: null,
        metadata: { recordType, records: [] },
        checkedAt: new Date(),
      };
    }

    const expected = input.expectedDnsValues?.filter((v) => v.trim().length > 0) ?? [];
    if (expected.length > 0) {
      const normalizedActual = new Set(resolvedRecords.map(normalizeRecordValue));
      const missing = expected.filter(
        (exp) => !normalizedActual.has(normalizeRecordValue(exp)),
      );

      if (missing.length > 0) {
        return {
          outcome: CheckOutcome.FAILURE,
          isUp: false,
          statusCode: null,
          responseTimeMs: elapsed,
          errorCode: 'DNS_RECORD_MISMATCH',
          errorMessage: `Expected ${recordType} record(s) [${missing.join(', ')}] not found in [${resolvedRecords.join(', ')}]`,
          dnsLookupMs: elapsed,
          tcpConnectMs: null,
          tlsHandshakeMs: null,
          metadata: { recordType, records: resolvedRecords, expected },
          checkedAt: new Date(),
        };
      }
    }

    return {
      outcome: CheckOutcome.SUCCESS,
      isUp: true,
      statusCode: null,
      responseTimeMs: elapsed,
      errorCode: null,
      errorMessage: null,
      dnsLookupMs: elapsed,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: {
        recordType,
        records: resolvedRecords,
      },
      checkedAt: new Date(),
    };
  } catch (error) {
    const elapsed = Date.now() - start;
    if (error instanceof TargetValidationError) {
      return {
        outcome: CheckOutcome.ERROR,
        isUp: false,
        statusCode: null,
        responseTimeMs: elapsed,
        errorCode: error.code,
        errorMessage: error.message,
        dnsLookupMs: null,
        tcpConnectMs: null,
        tlsHandshakeMs: null,
        metadata: { recordType },
        checkedAt: new Date(),
      };
    }

    const err = error as NodeJS.ErrnoException;
    const isTimeout = err.code === 'ETIMEDOUT';
    return {
      outcome: isTimeout ? CheckOutcome.TIMEOUT : CheckOutcome.FAILURE,
      isUp: false,
      statusCode: null,
      responseTimeMs: elapsed,
      errorCode: err.code || 'DNS_LOOKUP_FAILED',
      errorMessage: err.message || `DNS lookup failed for ${recordType}`,
      dnsLookupMs: elapsed,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: { recordType },
      checkedAt: new Date(),
    };
  }
}

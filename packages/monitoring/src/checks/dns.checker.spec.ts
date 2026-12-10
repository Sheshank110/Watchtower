import { CheckOutcome, DnsRecordType, MonitorType } from '@watchtower/shared';
import { runDnsCheck } from './dns.checker';

describe('DNS Checker', () => {
  it('succeeds when DNS A records resolve and match expected values', async () => {
    const res = await runDnsCheck({
      type: MonitorType.DNS,
      target: 'api.example.com',
      timeoutMs: 3000,
      dnsRecordType: DnsRecordType.A,
      expectedDnsValues: ['93.184.216.34'],
      dnsResolver: {
        resolve4: async () => ['93.184.216.34'],
        resolve6: async () => [],
        resolveCname: async () => [],
        resolveMx: async () => [],
        resolveTxt: async () => [],
      },
    });

    expect(res.outcome).toBe(CheckOutcome.SUCCESS);
    expect(res.isUp).toBe(true);
    expect(res.metadata?.records).toEqual(['93.184.216.34']);
  });

  it('fails when expected DNS records are missing or mismatched', async () => {
    const missingRes = await runDnsCheck({
      type: MonitorType.DNS,
      target: 'empty.example.com',
      timeoutMs: 3000,
      dnsRecordType: DnsRecordType.TXT,
      dnsResolver: {
        resolve4: async () => [],
        resolve6: async () => [],
        resolveCname: async () => [],
        resolveMx: async () => [],
        resolveTxt: async () => [],
      },
    });
    expect(missingRes.outcome).toBe(CheckOutcome.FAILURE);
    expect(missingRes.errorCode).toBe('DNS_NO_RECORDS');

    const mismatchRes = await runDnsCheck({
      type: MonitorType.DNS,
      target: 'mx.example.com',
      timeoutMs: 3000,
      dnsRecordType: DnsRecordType.MX,
      expectedDnsValues: ['mail.expected.com'],
      dnsResolver: {
        resolve4: async () => [],
        resolve6: async () => [],
        resolveCname: async () => [],
        resolveMx: async () => [{ exchange: 'other-mx.example.com', priority: 10 }],
        resolveTxt: async () => [],
      },
    });
    expect(mismatchRes.outcome).toBe(CheckOutcome.FAILURE);
    expect(mismatchRes.errorCode).toBe('DNS_RECORD_MISMATCH');
  });

  it('handles DNS lookup failure and timeout cleanly', async () => {
    const failedRes = await runDnsCheck({
      type: MonitorType.DNS,
      target: 'missing.example.com',
      timeoutMs: 3000,
      dnsRecordType: DnsRecordType.A,
      dnsResolver: {
        resolve4: async () => {
          const err = new Error('queryA ENOTFOUND') as NodeJS.ErrnoException;
          err.code = 'ENOTFOUND';
          throw err;
        },
        resolve6: async () => [],
        resolveCname: async () => [],
        resolveMx: async () => [],
        resolveTxt: async () => [],
      },
    });
    expect(failedRes.outcome).toBe(CheckOutcome.FAILURE);
    expect(failedRes.errorCode).toBe('ENOTFOUND');

    const timeoutRes = await runDnsCheck({
      type: MonitorType.DNS,
      target: 'slow.example.com',
      timeoutMs: 50,
      dnsRecordType: DnsRecordType.AAAA,
      dnsResolver: {
        resolve4: async () => [],
        resolve6: () => new Promise(() => undefined),
        resolveCname: async () => [],
        resolveMx: async () => [],
        resolveTxt: async () => [],
      },
    });
    expect(timeoutRes.outcome).toBe(CheckOutcome.TIMEOUT);
    expect(timeoutRes.errorCode).toBe('ETIMEDOUT');
  });
});

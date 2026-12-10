import { MonitorType } from '@watchtower/shared';
import {
  createPinnedLookup,
  isProhibitedIpAddress,
  sanitizeTargetForLogs,
  TargetValidationError,
  validateMonitorTarget,
} from './target-validator';

describe('TargetValidator & SSRF Protection', () => {
  describe('IP address classification', () => {
    it.each([
      '127.0.0.1',
      '127.255.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.5',
      '::ffff:169.254.169.254',
      'ff02::1',
    ])('identifies prohibited IP "%s"', (ip) => {
      expect(isProhibitedIpAddress(ip)).toBe(true);
    });

    it.each([
      '93.184.216.34',
      '1.1.1.1',
      '8.8.8.8',
      '2606:2800:220:1:248:1893:25c8:1946',
    ])('allows public routable IP "%s"', (ip) => {
      expect(isProhibitedIpAddress(ip)).toBe(false);
    });
  });

  describe('validateMonitorTarget', () => {
    it('rejects non-HTTP(S) schemes and embedded credentials', async () => {
      await expect(
        validateMonitorTarget(MonitorType.HTTP, 'ftp://example.com/file'),
      ).rejects.toThrow(TargetValidationError);

      await expect(
        validateMonitorTarget(MonitorType.HTTPS, 'http://example.com'),
      ).rejects.toThrow(TargetValidationError);

      await expect(
        validateMonitorTarget(MonitorType.HTTP, 'https://admin:secret@example.com/health'),
      ).rejects.toThrow(TargetValidationError);
    });

    it('rejects reserved hostnames and private resolved DNS records', async () => {
      await expect(
        validateMonitorTarget(MonitorType.HTTP, 'http://localhost:4000/health'),
      ).rejects.toThrow(TargetValidationError);

      await expect(
        validateMonitorTarget(MonitorType.HTTPS, 'https://metadata.google.internal'),
      ).rejects.toThrow(TargetValidationError);

      // DNS rebinding/dual-record poisoning where one record is public and one is loopback
      await expect(
        validateMonitorTarget(MonitorType.HTTPS, 'https://sneaky.example.com', null, {
          dnsLookup: async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '127.0.0.1', family: 4 },
          ],
        }),
      ).rejects.toThrow(TargetValidationError);
    });

    it('pins resolved public IPs and strips query secrets in sanitized log helper', async () => {
      const validated = await validateMonitorTarget(
        MonitorType.API,
        'https://api.example.com/v1/health?token=topsecret',
        null,
        {
          dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        },
      );

      expect(validated.hostname).toBe('api.example.com');
      expect(validated.port).toBe(443);
      expect(validated.resolvedAddresses).toEqual([{ address: '93.184.216.34', family: 4 }]);

      const lookup = createPinnedLookup(validated);
      await new Promise<void>((resolve, reject) => {
        lookup('api.example.com', {}, (err, addr, family) => {
          if (err) return reject(err);
          expect(addr).toBe('93.184.216.34');
          expect(family).toBe(4);
          resolve();
        });
      });

      expect(sanitizeTargetForLogs('https://user:pw@api.example.com/v1?key=abc')).toBe(
        'https://api.example.com/v1?[REDACTED]',
      );
    });
  });
});

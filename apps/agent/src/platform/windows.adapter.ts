import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AgentServiceDto } from '@watchtower/shared';
import { assertValidServiceName, PlatformAdapter } from './platform-adapter';

const execFileAsync = promisify(execFile);

export function createWindowsPlatformAdapter(): PlatformAdapter {
  return {
    getCapabilities() {
      return {
        platform: 'win32',
        // Windows does not provide POSIX 1/5/15-minute load averages
        supportsLoadAverage: false,
        serviceManager: 'windows-service',
      };
    },

    async inspectService(serviceName: string): Promise<AgentServiceDto> {
      const safeName = assertValidServiceName(serviceName);
      try {
        const script =
          `$svc = Get-Service -Name '${safeName}' -ErrorAction Stop | ` +
          'Select-Object Name,DisplayName,@{N=\'Status\';E={$_.Status.ToString()}},@{N=\'StartType\';E={$_.StartType.ToString()}}; ' +
          '$svc | ConvertTo-Json -Compress';

        const { stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', script],
          { timeout: 4000, windowsHide: true },
        );

        const parsed = JSON.parse(stdout.trim()) as {
          Name?: string;
          DisplayName?: string;
          Status?: string;
          StartType?: string;
        };

        return {
          name: parsed.Name || safeName,
          displayName: parsed.DisplayName || null,
          status: (parsed.Status || 'unknown').toLowerCase(),
          activeState: parsed.StartType?.toLowerCase() ?? null,
          supported: true,
          unsupportedReason: null,
        };
      } catch (error) {
        const err = error as Error & { stderr?: string };
        const message = err.stderr || err.message || '';
        const notFound = /Cannot find any service/i.test(message);
        const accessDenied = /Access is denied|Permission/i.test(message);

        return {
          name: safeName,
          displayName: null,
          status: notFound ? 'not_found' : accessDenied ? 'permission_denied' : 'unavailable',
          activeState: null,
          supported: !accessDenied,
          unsupportedReason: accessDenied
            ? 'Insufficient Windows permissions to query service status'
            : notFound
              ? 'Service not installed'
              : null,
        };
      }
    },
  };
}

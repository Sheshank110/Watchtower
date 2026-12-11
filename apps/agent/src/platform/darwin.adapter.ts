import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AgentServiceDto } from '@watchtower/shared';
import { assertValidServiceName, PlatformAdapter } from './platform-adapter';

const execFileAsync = promisify(execFile);

export function createDarwinPlatformAdapter(): PlatformAdapter {
  return {
    getCapabilities() {
      return {
        platform: 'darwin',
        supportsLoadAverage: true,
        serviceManager: 'launchd',
      };
    },

    async inspectService(serviceName: string): Promise<AgentServiceDto> {
      const safeName = assertValidServiceName(serviceName);
      try {
        const { stdout } = await execFileAsync('launchctl', ['list'], {
          timeout: 4000,
        });

        const line = stdout
          .split('\n')
          .find((entry) => entry.trim().endsWith(safeName));

        if (!line) {
          return {
            name: safeName,
            displayName: safeName,
            status: 'not_found',
            activeState: null,
            supported: true,
            unsupportedReason:
              'Launchd job not visible in current user domain (system jobs may require launchd domain scope)',
          };
        }

        const parts = line.trim().split(/\s+/);
        const pidCol = parts[0] ?? '-';
        const isRunning = pidCol !== '-' && Number.isInteger(Number(pidCol));

        return {
          name: safeName,
          displayName: safeName,
          status: isRunning ? 'running' : 'stopped',
          activeState: isRunning ? `pid:${pidCol}` : 'loaded',
          supported: true,
          unsupportedReason: null,
        };
      } catch (error) {
        const err = error as NodeJS.ErrnoException;
        return {
          name: safeName,
          displayName: null,
          status: 'unsupported',
          activeState: null,
          supported: false,
          unsupportedReason:
            err.code === 'ENOENT'
              ? 'launchctl unavailable on this host'
              : err.message.slice(0, 200),
        };
      }
    },
  };
}

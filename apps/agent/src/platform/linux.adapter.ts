import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AgentServiceDto } from '@watchtower/shared';
import { assertValidServiceName, PlatformAdapter } from './platform-adapter';

const execFileAsync = promisify(execFile);

export function createLinuxPlatformAdapter(): PlatformAdapter {
  return {
    getCapabilities() {
      return {
        platform: 'linux',
        supportsLoadAverage: true,
        serviceManager: 'systemd',
      };
    },

    async inspectService(serviceName: string): Promise<AgentServiceDto> {
      const safeName = assertValidServiceName(serviceName);
      try {
        const { stdout } = await execFileAsync(
          'systemctl',
          ['show', safeName, '--property=Id,Description,ActiveState,SubState', '--no-pager'],
          { timeout: 4000 },
        );

        const props: Record<string, string> = {};
        for (const line of stdout.split('\n')) {
          const idx = line.indexOf('=');
          if (idx > 0) {
            props[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
          }
        }

        return {
          name: props['Id'] || safeName,
          displayName: props['Description'] || null,
          status: props['ActiveState'] || 'unknown',
          activeState: props['SubState'] || null,
          supported: true,
          unsupportedReason: null,
        };
      } catch (error) {
        const err = error as NodeJS.ErrnoException & { stderr?: string };
        if (err.code === 'ENOENT') {
          return {
            name: safeName,
            displayName: null,
            status: 'unsupported',
            activeState: null,
            supported: false,
            unsupportedReason: 'systemd (systemctl) is not installed in this Linux environment',
          };
        }

        const msg = err.stderr || err.message || '';
        const noSystemdBus = /System has not been booted with systemd|Failed to connect to bus/i.test(msg);
        return {
          name: safeName,
          displayName: null,
          status: noSystemdBus ? 'unsupported' : 'unavailable',
          activeState: null,
          supported: !noSystemdBus,
          unsupportedReason: noSystemdBus
            ? 'systemd D-Bus unavailable (container or non-systemd init)'
            : msg.slice(0, 200) || 'Unable to inspect systemd unit',
        };
      }
    },
  };
}

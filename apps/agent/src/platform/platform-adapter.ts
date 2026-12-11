import { AgentServiceDto } from '@watchtower/shared';
import { createDarwinPlatformAdapter } from './darwin.adapter';
import { createLinuxPlatformAdapter } from './linux.adapter';
import { createWindowsPlatformAdapter } from './windows.adapter';

export interface PlatformCapabilities {
  platform: 'win32' | 'linux' | 'darwin' | string;
  supportsLoadAverage: boolean;
  serviceManager: 'windows-service' | 'systemd' | 'launchd' | 'unsupported';
}

export interface PlatformAdapter {
  getCapabilities(): PlatformCapabilities;
  inspectService(serviceName: string): Promise<AgentServiceDto>;
}

const VALID_SERVICE_NAME = /^[A-Za-z0-9_.@-]+$/;

export function assertValidServiceName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || !VALID_SERVICE_NAME.test(trimmed)) {
    throw new Error(`Invalid monitored service name "${name}"`);
  }
  return trimmed;
}

export function createPlatformAdapter(
  platform: NodeJS.Platform = process.platform,
): PlatformAdapter {
  switch (platform) {
    case 'win32':
      return createWindowsPlatformAdapter();
    case 'linux':
      return createLinuxPlatformAdapter();
    case 'darwin':
      return createDarwinPlatformAdapter();
    default:
      return {
        getCapabilities: () => ({
          platform,
          supportsLoadAverage: false,
          serviceManager: 'unsupported',
        }),
        inspectService: async (name: string) => ({
          name,
          displayName: null,
          status: 'unsupported',
          activeState: null,
          supported: false,
          unsupportedReason: `Service inspection unsupported on platform ${platform}`,
        }),
      };
  }
}

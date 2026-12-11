import * as os from 'node:os';
import si from 'systeminformation';
import { AGENT_VERSION } from '../config/agent-config';

export interface HardwareProfile {
  hostname: string;
  platform: 'linux' | 'win32' | 'darwin';
  osDistro: string;
  osRelease: string;
  architecture: string;
  manufacturer: string | null;
  deviceModel: string | null;
  cpuModel: string | null;
  cpuCores: number;
  totalMemoryBytes: string;
  diskSummary: Array<{
    device?: string;
    type?: string;
    name?: string;
    sizeBytes: string;
  }>;
  agentVersion: string;
}

export async function collectHardwareInfo(
  siLib: Pick<typeof si, 'system' | 'osInfo' | 'cpu' | 'mem' | 'diskLayout'> = si,
): Promise<HardwareProfile> {
  const [sysInfo, osInfo, cpuInfo, memInfo, disks] = await Promise.all([
    siLib.system().catch(() => null),
    siLib.osInfo().catch(() => null),
    siLib.cpu().catch(() => null),
    siLib.mem().catch(() => null),
    siLib.diskLayout().catch(() => []),
  ]);

  const rawPlatform = process.platform;
  const platform: 'linux' | 'win32' | 'darwin' =
    rawPlatform === 'win32' || rawPlatform === 'darwin' ? rawPlatform : 'linux';

  return {
    hostname: os.hostname(),
    platform,
    osDistro: osInfo?.distro || os.type(),
    osRelease: osInfo?.release || os.release(),
    architecture: os.arch(),
    manufacturer: sysInfo?.manufacturer || null,
    deviceModel: sysInfo?.model || null,
    cpuModel: cpuInfo ? `${cpuInfo.manufacturer || ''} ${cpuInfo.brand || ''}`.trim() || null : null,
    cpuCores: cpuInfo?.cores || os.cpus().length || 1,
    totalMemoryBytes: String(Math.floor(memInfo?.total || os.totalmem())),
    diskSummary: (disks || []).slice(0, 16).map((d) => ({
      device: d.device || undefined,
      type: d.type || undefined,
      name: d.name || undefined,
      sizeBytes: String(Math.max(0, Math.floor(d.size || 0))),
    })),
    agentVersion: AGENT_VERSION,
  };
}

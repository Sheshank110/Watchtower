import * as os from 'node:os';
import si from 'systeminformation';
import { PlatformCapabilities } from '../platform/platform-adapter';

export interface CpuSample {
  usagePercent: number | null;
  logicalCores: number;
  physicalCores: number | null;
  loadAvg1m: number | null;
  loadAvg5m: number | null;
  loadAvg15m: number | null;
  supported: boolean;
  unsupportedReason: string | null;
}

export async function collectCpuMetrics(
  capabilities: PlatformCapabilities,
  siLib: Pick<typeof si, 'currentLoad' | 'cpu'> = si,
): Promise<CpuSample> {
  try {
    const [loadData, cpuData] = await Promise.all([
      siLib.currentLoad(),
      siLib.cpu(),
    ]);

    const rawLoad = loadData?.currentLoad;
    const validLoad =
      typeof rawLoad === 'number' && Number.isFinite(rawLoad)
        ? Math.min(100, Math.max(0, Number(rawLoad.toFixed(2))))
        : null;

    const loadAvg = capabilities.supportsLoadAverage ? os.loadavg() : null;

    return {
      usagePercent: validLoad,
      logicalCores: cpuData?.cores || os.cpus().length || 1,
      physicalCores: cpuData?.physicalCores ?? null,
      loadAvg1m: loadAvg ? Number((loadAvg[0] ?? 0).toFixed(2)) : null,
      loadAvg5m: loadAvg ? Number((loadAvg[1] ?? 0).toFixed(2)) : null,
      loadAvg15m: loadAvg ? Number((loadAvg[2] ?? 0).toFixed(2)) : null,
      supported: validLoad !== null,
      unsupportedReason:
        validLoad === null ? 'CPU load telemetry unavailable from host OS' : null,
    };
  } catch (error) {
    return {
      usagePercent: null,
      logicalCores: os.cpus().length || 1,
      physicalCores: null,
      loadAvg1m: null,
      loadAvg5m: null,
      loadAvg15m: null,
      supported: false,
      unsupportedReason: (error as Error).message.slice(0, 180),
    };
  }
}

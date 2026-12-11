import * as os from 'node:os';
import si from 'systeminformation';

export interface MemorySample {
  totalBytes: string;
  usedBytes: string;
  availableBytes: string;
  utilizationPercent: number;
  swapTotalBytes: string | null;
  swapUsedBytes: string | null;
  supported: boolean;
}

export async function collectMemoryMetrics(
  siLib: Pick<typeof si, 'mem'> = si,
): Promise<MemorySample> {
  try {
    const mem = await siLib.mem();
    const total = Math.max(0, Math.floor(mem.total || os.totalmem()));
    const available = Math.min(total, Math.max(0, Math.floor(mem.available || mem.free || 0)));
    const used = Math.min(total, Math.max(0, total - available));
    const utilizationPercent =
      total > 0 ? Number(((used / total) * 100).toFixed(2)) : 0;

    return {
      totalBytes: String(total),
      usedBytes: String(used),
      availableBytes: String(available),
      utilizationPercent,
      swapTotalBytes:
        typeof mem.swaptotal === 'number' && Number.isFinite(mem.swaptotal)
          ? String(Math.max(0, Math.floor(mem.swaptotal)))
          : null,
      swapUsedBytes:
        typeof mem.swapused === 'number' && Number.isFinite(mem.swapused)
          ? String(Math.max(0, Math.floor(mem.swapused)))
          : null,
      supported: total > 0,
    };
  } catch {
    const total = os.totalmem();
    const free = os.freemem();
    const used = Math.max(0, total - free);
    return {
      totalBytes: String(total),
      usedBytes: String(used),
      availableBytes: String(free),
      utilizationPercent: total > 0 ? Number(((used / total) * 100).toFixed(2)) : 0,
      swapTotalBytes: null,
      swapUsedBytes: null,
      supported: total > 0,
    };
  }
}

import si from 'systeminformation';
import { AgentProcessDto } from '@watchtower/shared';

/**
 * Collects read-only metadata strictly for explicitly allowed process names.
 * Never collects CLI arguments, environment variables, usernames, or file descriptors.
 */
export async function collectMonitoredProcesses(
  monitoredProcesses: readonly string[],
  siLib: Pick<typeof si, 'processes'> = si,
): Promise<AgentProcessDto[]> {
  if (monitoredProcesses.length === 0) {
    return [];
  }

  const allowlist = new Set(monitoredProcesses.map((p) => p.toLowerCase()));

  try {
    const data = await siLib.processes();
    const list = data?.list ?? [];
    const results: AgentProcessDto[] = [];

    for (const proc of list) {
      if (!proc?.name) continue;
      if (!allowlist.has(proc.name.toLowerCase())) continue;

      results.push({
        pid: proc.pid,
        name: proc.name,
        cpuPercent:
          typeof proc.cpu === 'number' && Number.isFinite(proc.cpu)
            ? Number(proc.cpu.toFixed(2))
            : null,
        memoryPercent:
          typeof proc.mem === 'number' && Number.isFinite(proc.mem)
            ? Number(proc.mem.toFixed(2))
            : null,
        memoryBytes:
          typeof proc.memRss === 'number' && Number.isFinite(proc.memRss)
            ? String(Math.max(0, Math.floor(proc.memRss * 1024)))
            : null,
        state: proc.state || 'running',
      });

      if (results.length >= 100) break;
    }

    return results;
  } catch {
    return [];
  }
}

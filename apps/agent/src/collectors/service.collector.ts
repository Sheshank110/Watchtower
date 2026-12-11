import { AgentServiceDto } from '@watchtower/shared';
import { PlatformAdapter } from '../platform/platform-adapter';

export async function collectMonitoredServices(
  monitoredServices: readonly string[],
  platformAdapter: PlatformAdapter,
): Promise<AgentServiceDto[]> {
  if (monitoredServices.length === 0) {
    return [];
  }

  const results: AgentServiceDto[] = [];
  for (const serviceName of monitoredServices.slice(0, 50)) {
    results.push(await platformAdapter.inspectService(serviceName));
  }
  return results;
}

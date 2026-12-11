import { collectCpuMetrics } from './cpu.collector';
import { collectDiskMetrics } from './disk.collector';
import { collectMemoryMetrics } from './memory.collector';
import { NetworkCollector } from './network.collector';
import { collectMonitoredProcesses } from './process.collector';
import { collectMonitoredServices } from './service.collector';
import { createPlatformAdapter } from '../platform/platform-adapter';

describe('Agent Collectors & Cross-Platform Adapters', () => {
  it('collects CPU usage and respects OS load average capabilities', async () => {
    const winCaps = createPlatformAdapter('win32').getCapabilities();
    expect(winCaps.supportsLoadAverage).toBe(false);

    const winCpu = await collectCpuMetrics(winCaps, {
      currentLoad: async () => ({ currentLoad: 37.54 } as never),
      cpu: async () => ({ cores: 8, physicalCores: 4 } as never),
    });
    expect(winCpu.usagePercent).toBe(37.54);
    expect(winCpu.logicalCores).toBe(8);
    expect(winCpu.physicalCores).toBe(4);
    expect(winCpu.loadAvg1m).toBeNull();
    expect(winCpu.supported).toBe(true);

    const linuxCaps = createPlatformAdapter('linux').getCapabilities();
    expect(linuxCaps.supportsLoadAverage).toBe(true);

    const failedCpu = await collectCpuMetrics(linuxCaps, {
      currentLoad: async () => {
        throw new Error('sensor unavailable');
      },
      cpu: async () => ({ cores: 4 } as never),
    });
    expect(failedCpu.supported).toBe(false);
    expect(failedCpu.usagePercent).toBeNull();
  });

  it('calculates exact memory and swap utilization percentages', async () => {
    const mem = await collectMemoryMetrics({
      mem: async () =>
        ({
          total: 16_000_000_000,
          available: 4_000_000_000,
          free: 2_000_000_000,
          swaptotal: 4_000_000_000,
          swapused: 1_000_000_000,
        }) as never,
    });

    expect(mem.totalBytes).toBe('16000000000');
    expect(mem.availableBytes).toBe('4000000000');
    expect(mem.usedBytes).toBe('12000000000');
    expect(mem.utilizationPercent).toBe(75);
    expect(mem.swapUsedBytes).toBe('1000000000');
    expect(mem.supported).toBe(true);
  });

  it('filters virtual filesystems and reports physical mounts cleanly', async () => {
    const disks = await collectDiskMetrics({
      fsSize: async () =>
        [
          { fs: 'tmpfs', type: 'tmpfs', mount: '/run', size: 1000, used: 10, available: 990 },
          { fs: 'overlay', type: 'overlay', mount: '/var/lib/docker', size: 1000, used: 10, available: 990 },
          { fs: '/dev/sda1', type: 'ext4', mount: '/', size: 100_000_000, used: 40_000_000, available: 60_000_000 },
        ] as never,
    });

    expect(disks).toHaveLength(1);
    expect(disks[0]?.mount).toBe('/');
    expect(disks[0]?.utilizationPercent).toBe(40);
  });

  it('computes network throughput deltas and detects interface counter resets', async () => {
    const collector = new NetworkCollector();
    const mockIfaces = async () => [{ iface: 'eth0', operstate: 'up' }] as never;

    const first = await collector.collect(
      {
        networkInterfaces: mockIfaces,
        networkStats: async () =>
          [
            { iface: 'lo', operstate: 'up', rx_bytes: 500, tx_bytes: 500 },
            { iface: 'eth0', operstate: 'up', rx_bytes: 10_000, tx_bytes: 5_000, rx_errors: 0, tx_errors: 1 },
          ] as never,
      },
      1_000,
    );
    expect(first).toHaveLength(1);
    expect(first[0]?.rxBytesPerSec).toBeNull();

    const second = await collector.collect(
      {
        networkInterfaces: mockIfaces,
        networkStats: async () =>
          [{ iface: 'eth0', operstate: 'up', rx_bytes: 30_000, tx_bytes: 15_000 }] as never,
      },
      11_000,
    );
    expect(second[0]?.rxBytesPerSec).toBe(2000);
    expect(second[0]?.txBytesPerSec).toBe(1000);
    expect(second[0]?.counterResetDetected).toBe(false);

    // Simulated counter wrap/reset after host reboot
    const resetSample = await collector.collect(
      {
        networkInterfaces: mockIfaces,
        networkStats: async () =>
          [{ iface: 'eth0', operstate: 'up', rx_bytes: 500, tx_bytes: 200 }] as never,
      },
      21_000,
    );
    expect(resetSample[0]?.counterResetDetected).toBe(true);
    expect(resetSample[0]?.rxBytesPerSec).toBeNull();
  });

  it('collects strictly allowlisted read-only processes without CLI arguments', async () => {
    const procs = await collectMonitoredProcesses(['postgres', 'node'], {
      processes: async () =>
        ({
          list: [
            { pid: 101, name: 'postgres', cpu: 2.5, mem: 4.1, memRss: 20480, state: 'running', params: '--password=secret' },
            { pid: 202, name: 'chrome', cpu: 15.0, mem: 10.0, memRss: 50000, state: 'running' },
          ],
        }) as never,
    });

    expect(procs).toHaveLength(1);
    expect(procs[0]).toEqual({
      pid: 101,
      name: 'postgres',
      cpuPercent: 2.5,
      memoryPercent: 4.1,
      memoryBytes: String(20480 * 1024),
      state: 'running',
    });
    expect(JSON.stringify(procs)).not.toContain('password=secret');
  });

  it('rejects malformed service names across platform adapters', async () => {
    const adapter = createPlatformAdapter('linux');
    await expect(
      collectMonitoredServices(['nginx; rm -rf /'], adapter),
    ).rejects.toThrow('Invalid monitored service name');
  });
});

import si from 'systeminformation';

export interface DiskSample {
  mount: string;
  filesystem: string | null;
  totalBytes: string;
  usedBytes: string;
  availableBytes: string;
  utilizationPercent: number;
  supported: boolean;
  unsupportedReason: string | null;
}

const IGNORED_FS_TYPES = new Set([
  'tmpfs',
  'devtmpfs',
  'squashfs',
  'overlay',
  'proc',
  'sysfs',
  'cgroup',
  'cgroup2',
  'devfs',
  'autofs',
  'efivarfs',
]);

export async function collectDiskMetrics(
  siLib: Pick<typeof si, 'fsSize'> = si,
): Promise<DiskSample[]> {
  try {
    const filesystems = await siLib.fsSize();
    const samples: DiskSample[] = [];

    for (const fsEntry of filesystems) {
      const fsType = (fsEntry.type || '').toLowerCase();
      if (IGNORED_FS_TYPES.has(fsType)) continue;
      if (!fsEntry.mount || typeof fsEntry.size !== 'number' || fsEntry.size <= 0) continue;

      const total = Math.max(0, Math.floor(fsEntry.size));
      const used = Math.min(total, Math.max(0, Math.floor(fsEntry.used || 0)));
      const available = Math.max(0, Math.floor(fsEntry.available ?? total - used));
      const utilizationPercent =
        total > 0 ? Number(((used / total) * 100).toFixed(2)) : 0;

      samples.push({
        mount: fsEntry.mount,
        filesystem: fsEntry.type || null,
        totalBytes: String(total),
        usedBytes: String(used),
        availableBytes: String(available),
        utilizationPercent,
        supported: true,
        unsupportedReason: null,
      });
    }

    return samples;
  } catch (error) {
    return [
      {
        mount: '/',
        filesystem: null,
        totalBytes: '0',
        usedBytes: '0',
        availableBytes: '0',
        utilizationPercent: 0,
        supported: false,
        unsupportedReason: (error as Error).message.slice(0, 180),
      },
    ];
  }
}

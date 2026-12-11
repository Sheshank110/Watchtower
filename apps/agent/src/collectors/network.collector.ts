import si from 'systeminformation';

export interface NetworkSample {
  interfaceName: string;
  operState: string;
  rxBytesTotal: string;
  txBytesTotal: string;
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
  rxPackets: string | null;
  txPackets: string | null;
  errors: number | null;
  dropped: number | null;
  counterResetDetected: boolean;
}

interface PreviousCounterState {
  rxBytes: number;
  txBytes: number;
  timestampMs: number;
}

export class NetworkCollector {
  private readonly previousCounters = new Map<string, PreviousCounterState>();

  async collect(
    siLib: Pick<typeof si, 'networkInterfaces' | 'networkStats'> = si,
    nowMs: number = Date.now(),
  ): Promise<NetworkSample[]> {
    try {
      const [interfacesRaw, statsList] = await Promise.all([
        siLib.networkInterfaces(),
        siLib.networkStats(),
      ]);

      const interfaces = Array.isArray(interfacesRaw)
        ? interfacesRaw
        : [interfacesRaw];
      const stateByIface = new Map<string, string>();
      for (const iface of interfaces) {
        if (iface?.iface) {
          stateByIface.set(iface.iface, iface.operstate || 'unknown');
        }
      }

      const samples: NetworkSample[] = [];
      for (const stat of statsList) {
        if (!stat?.iface || stat.iface === 'lo' || stat.iface === 'lo0') continue;

        const rxTotal = Math.max(0, Math.floor(stat.rx_bytes || 0));
        const txTotal = Math.max(0, Math.floor(stat.tx_bytes || 0));
        const prev = this.previousCounters.get(stat.iface);

        let rxBytesPerSec: number | null = null;
        let txBytesPerSec: number | null = null;
        let counterResetDetected = false;

        if (prev && nowMs > prev.timestampMs) {
          const elapsedSec = (nowMs - prev.timestampMs) / 1000;
          if (rxTotal < prev.rxBytes || txTotal < prev.txBytes) {
            counterResetDetected = true;
          } else if (elapsedSec > 0) {
            rxBytesPerSec = Number(((rxTotal - prev.rxBytes) / elapsedSec).toFixed(2));
            txBytesPerSec = Number(((txTotal - prev.txBytes) / elapsedSec).toFixed(2));
          }
        }

        this.previousCounters.set(stat.iface, {
          rxBytes: rxTotal,
          txBytes: txTotal,
          timestampMs: nowMs,
        });

        const errors =
          typeof stat.rx_errors === 'number' || typeof stat.tx_errors === 'number'
            ? Math.max(0, Math.floor((stat.rx_errors || 0) + (stat.tx_errors || 0)))
            : null;
        const dropped =
          typeof stat.rx_dropped === 'number' || typeof stat.tx_dropped === 'number'
            ? Math.max(0, Math.floor((stat.rx_dropped || 0) + (stat.tx_dropped || 0)))
            : null;

        samples.push({
          interfaceName: stat.iface,
          operState: stat.operstate || stateByIface.get(stat.iface) || 'unknown',
          rxBytesTotal: String(rxTotal),
          txBytesTotal: String(txTotal),
          rxBytesPerSec,
          txBytesPerSec,
          rxPackets: null,
          txPackets: null,
          errors,
          dropped,
          counterResetDetected,
        });
      }

      return samples;
    } catch {
      return [];
    }
  }
}

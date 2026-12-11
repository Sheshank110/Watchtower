import * as fs from 'node:fs';
import * as path from 'node:path';
import { AgentMetricIngestDto } from '@watchtower/validators';

export interface QueuedTelemetryItem {
  idempotencyKey: string;
  enqueuedAtMs: number;
  payload: AgentMetricIngestDto;
}

export interface OfflineQueueOptions {
  dataDir: string;
  maxItems?: number;
  maxAgeHours?: number;
  maxBytes?: number;
}

/**
 * Bounded on-disk FIFO queue for unsent agent metrics during transient internet loss.
 * Enforces item count, retention window, and byte ceilings without unbounded growth.
 */
export class OfflineTelemetryQueue {
  private readonly queueFilePath: string;
  private readonly maxItems: number;
  private readonly maxAgeMs: number;
  private readonly maxBytes: number;

  constructor(options: OfflineQueueOptions) {
    this.queueFilePath = path.join(options.dataDir, 'telemetry-queue.jsonl');
    this.maxItems = options.maxItems ?? 2880;
    this.maxAgeMs = (options.maxAgeHours ?? 24) * 3600 * 1000;
    this.maxBytes = options.maxBytes ?? 25 * 1024 * 1024;
  }

  private readValidItems(nowMs: number = Date.now()): QueuedTelemetryItem[] {
    if (!fs.existsSync(this.queueFilePath)) {
      return [];
    }

    const content = fs.readFileSync(this.queueFilePath, 'utf8');
    const cutoff = nowMs - this.maxAgeMs;
    const seenKeys = new Set<string>();
    const items: QueuedTelemetryItem[] = [];

    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as QueuedTelemetryItem;
        if (!parsed?.idempotencyKey || !parsed?.payload) continue;
        if (parsed.enqueuedAtMs < cutoff) continue;
        if (seenKeys.has(parsed.idempotencyKey)) continue;
        seenKeys.add(parsed.idempotencyKey);
        items.push(parsed);
      } catch {
        // Ignore truncated partial tail line cleanly
      }
    }

    return items;
  }

  private writeItems(items: QueuedTelemetryItem[]): void {
    fs.mkdirSync(path.dirname(this.queueFilePath), { recursive: true, mode: 0o700 });

    let trimmed = items.slice(-this.maxItems);
    let serialized = trimmed.map((item) => JSON.stringify(item)).join('\n');
    while (
      trimmed.length > 0 &&
      Buffer.byteLength(serialized, 'utf8') > this.maxBytes
    ) {
      trimmed = trimmed.slice(1);
      serialized = trimmed.map((item) => JSON.stringify(item)).join('\n');
    }

    const body = serialized ? `${serialized}\n` : '';
    fs.writeFileSync(this.queueFilePath, body, { mode: 0o600, encoding: 'utf8' });
  }

  enqueue(payload: AgentMetricIngestDto, nowMs: number = Date.now()): number {
    const existing = this.readValidItems(nowMs);
    if (!existing.some((item) => item.idempotencyKey === payload.idempotencyKey)) {
      existing.push({
        idempotencyKey: payload.idempotencyKey,
        enqueuedAtMs: nowMs,
        payload,
      });
    }
    this.writeItems(existing);
    return this.size(nowMs);
  }

  peekBatch(limit = 20, nowMs: number = Date.now()): QueuedTelemetryItem[] {
    return this.readValidItems(nowMs).slice(0, limit);
  }

  acknowledgeKeys(keys: readonly string[], nowMs: number = Date.now()): number {
    const keySet = new Set(keys);
    const remaining = this.readValidItems(nowMs).filter(
      (item) => !keySet.has(item.idempotencyKey),
    );
    this.writeItems(remaining);
    return remaining.length;
  }

  size(nowMs: number = Date.now()): number {
    return this.readValidItems(nowMs).length;
  }

  clear(): void {
    if (fs.existsSync(this.queueFilePath)) {
      fs.unlinkSync(this.queueFilePath);
    }
  }
}

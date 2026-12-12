export interface RouteLatencyMetrics {
  requestsTotal: number;
  errorsTotal: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

class RequestMetricsRegistry {
  private totalRequests = 0;
  private totalErrors4xx = 0;
  private totalErrors5xx = 0;
  private totalDurationMs = 0;
  private readonly byStatusFamily = new Map<string, number>();

  record(statusCode: number, durationMs: number): void {
    this.totalRequests += 1;
    this.totalDurationMs += Math.max(0, durationMs);
    if (statusCode >= 500) {
      this.totalErrors5xx += 1;
    } else if (statusCode >= 400) {
      this.totalErrors4xx += 1;
    }
    const family = `${Math.floor(statusCode / 100)}xx`;
    this.byStatusFamily.set(family, (this.byStatusFamily.get(family) ?? 0) + 1);
  }

  getSnapshot() {
    const avgLatencyMs =
      this.totalRequests > 0
        ? Math.round((this.totalDurationMs / this.totalRequests) * 100) / 100
        : 0;
    const errorRatePct =
      this.totalRequests > 0
        ? Math.round(((this.totalErrors5xx / this.totalRequests) * 100) * 1000) / 1000
        : 0;

    return {
      totalRequests: this.totalRequests,
      totalErrors4xx: this.totalErrors4xx,
      totalErrors5xx: this.totalErrors5xx,
      avgLatencyMs,
      errorRatePct,
      statusFamilies: Object.fromEntries(this.byStatusFamily.entries()),
    };
  }
}

export const requestMetricsRegistry = new RequestMetricsRegistry();

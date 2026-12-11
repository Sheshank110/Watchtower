import {
  CheckOutcome,
  IntegrationCategory,
  IntegrationHealthStatus,
  MonitorType,
} from '@watchtower/shared';
import { runHttpCheck } from './checks/http.checker';

export interface IntegrationExecutionResult {
  ok: boolean;
  healthStatus: IntegrationHealthStatus;
  durationMs: number;
  summary: string;
  errorMessage: string | null;
  metadata?: Record<string, unknown>;
}

export interface IntegrationAdapterContext {
  integrationId: string;
  vendor: string;
  category: IntegrationCategory;
  config: Record<string, unknown>;
  isTestFixture: boolean;
  allowPrivateNetworkTargets?: boolean;
}

export interface ExternalIntegrationAdapter {
  readonly supportsCategory: (
    category: IntegrationCategory,
    isTestFixture: boolean,
  ) => boolean;
  testConnection(
    ctx: IntegrationAdapterContext,
  ): Promise<IntegrationExecutionResult>;
  sync(ctx: IntegrationAdapterContext): Promise<IntegrationExecutionResult>;
}

/**
 * HTTP/HTTPS vendor health endpoint adapter for third-party APIs,
 * read-only IP camera health APIs (no video footage), and UPS/equipment status endpoints.
 */
export const httpVendorHealthAdapter: ExternalIntegrationAdapter = {
  supportsCategory(category, isTestFixture) {
    return !isTestFixture && category !== IntegrationCategory.WEBHOOK_FIXTURE;
  },

  async testConnection(
    ctx: IntegrationAdapterContext,
  ): Promise<IntegrationExecutionResult> {
    const start = Date.now();
    const healthUrl =
      typeof ctx.config['healthUrl'] === 'string'
        ? ctx.config['healthUrl']
        : null;

    if (!healthUrl) {
      return {
        ok: false,
        healthStatus: IntegrationHealthStatus.ERROR,
        durationMs: Date.now() - start,
        summary: 'Missing config.healthUrl for HTTP vendor endpoint',
        errorMessage: 'Integration config requires healthUrl',
      };
    }

    const probe = await runHttpCheck({
      type: healthUrl.startsWith('https://')
        ? MonitorType.HTTPS
        : MonitorType.HTTP,
      target: healthUrl,
      timeoutMs: 8000,
      expectedStatusCodes: [200, 204],
      followRedirects: false,
      allowPrivateNetworkTargets: ctx.allowPrivateNetworkTargets,
    });

    const ok = probe.outcome === CheckOutcome.SUCCESS;
    return {
      ok,
      healthStatus: ok
        ? IntegrationHealthStatus.HEALTHY
        : IntegrationHealthStatus.ERROR,
      durationMs: probe.responseTimeMs,
      summary: ok
        ? `Vendor health endpoint responded HTTP ${probe.statusCode} in ${probe.responseTimeMs}ms`
        : `Vendor probe failed: ${probe.errorMessage || probe.outcome}`,
      errorMessage: ok ? null : probe.errorMessage,
      metadata: { statusCode: probe.statusCode, outcome: probe.outcome },
    };
  },

  async sync(ctx: IntegrationAdapterContext): Promise<IntegrationExecutionResult> {
    return this.testConnection(ctx);
  },
};

/**
 * Controlled deterministic fixture adapter clearly flagged as `isTestFixture = true`
 * for automated CI & sandbox integration testing without external vendor credentials.
 */
export const fixtureIntegrationAdapter: ExternalIntegrationAdapter = {
  supportsCategory(category, isTestFixture) {
    return isTestFixture || category === IntegrationCategory.WEBHOOK_FIXTURE;
  },

  async testConnection(
    ctx: IntegrationAdapterContext,
  ): Promise<IntegrationExecutionResult> {
    const start = Date.now();
    const simulateFailure = Boolean(ctx.config['simulateFailure']);
    if (simulateFailure) {
      return {
        ok: false,
        healthStatus: IntegrationHealthStatus.ERROR,
        durationMs: Date.now() - start,
        summary: `Controlled fixture simulated failure for vendor "${ctx.vendor}"`,
        errorMessage: 'Simulated vendor connection failure',
      };
    }
    return {
      ok: true,
      healthStatus: IntegrationHealthStatus.HEALTHY,
      durationMs: Date.now() - start,
      summary: `Controlled test fixture verified connectivity for vendor "${ctx.vendor}"`,
      errorMessage: null,
    };
  },

  async sync(ctx: IntegrationAdapterContext): Promise<IntegrationExecutionResult> {
    return this.testConnection(ctx);
  },
};

export async function runExternalIntegrationAction(
  action: 'test' | 'sync',
  ctx: IntegrationAdapterContext,
): Promise<IntegrationExecutionResult> {
  const adapter = fixtureIntegrationAdapter.supportsCategory(
    ctx.category,
    ctx.isTestFixture,
  )
    ? fixtureIntegrationAdapter
    : httpVendorHealthAdapter;

  return action === 'test' ? adapter.testConnection(ctx) : adapter.sync(ctx);
}

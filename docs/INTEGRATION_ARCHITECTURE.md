# External Integration Architecture

Watchtower's integration subsystem (`IntegrationsModule` + `integrations.engine.ts`) decouples third-party vendor adapters from core synthetic and infrastructure monitoring.

## 1. Adapter Contract

Implemented in [integrations.engine.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/integrations.engine.ts):

```ts
export interface ExternalIntegrationAdapter {
  supportsCategory(category: IntegrationCategory, isTestFixture: boolean): boolean;
  testConnection(ctx: IntegrationAdapterContext): Promise<IntegrationExecutionResult>;
  sync(ctx: IntegrationAdapterContext): Promise<IntegrationExecutionResult>;
}
```

- **`httpVendorHealthAdapter`**: Uses Watchtower's SSRF-protected `runHttpCheck` against `config.healthUrl` / `config.endpointUrl` for external HTTP vendor APIs (`CLOUD`, `SECURITY`, `NETWORK`, `CAMERA`, `EQUIPMENT`, `IOT`).
- **`fixtureIntegrationAdapter`**: Controlled deterministic test fixture explicitly flagged `isTestFixture = true` (`WEBHOOK_FIXTURE`), supporting `config.simulateFailure = true` testing without claiming live third-party vendor integration.

## 2. Encrypted Credentials & Lifecycle

- Secrets supplied via `credentialSecret` are encrypted at rest with AES-256-GCM (`credentialEnc`), omitted from every API response, decrypted strictly server-side during `test`/`sync`, and permanently wiped (`credentialEnc = null`) upon integration revocation (`DELETE /api/v1/organizations/:organizationId/integrations/:integrationId`).
- Every execution persists an `IntegrationExecution` record (`action`, `status`, `durationMs`, `summary`, `errorMessage`), updates `healthStatus` and `lastSyncAt`, and manages deduplicated `Incident` records (`integrationId`).

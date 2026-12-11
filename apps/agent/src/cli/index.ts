#!/usr/bin/env node
import { OsProtectedCredentialStore } from '../authentication/credential-store';
import { AGENT_VERSION, loadAgentConfig } from '../config/agent-config';
import { AgentRunner } from '../core/agent-runner';
import { registerGracefulShutdown } from '../core/lifecycle';
import { EnrollmentService } from '../enrollment/enrollment.service';
import { createAgentLogger } from '../logging/agent-logger';
import { OfflineTelemetryQueue } from '../storage/offline-queue';
import { AgentHttpClient } from '../transport/http-client';

function parseFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] || 'status';
  const logger = createAgentLogger();

  if (command === 'version' || command === '--version') {
    console.log(`watchtower-agent v${AGENT_VERSION}`);
    return;
  }

  const apiOverride = parseFlagValue(args, '--api');
  const dataDirOverride = parseFlagValue(args, '--data-dir');

  const config = loadAgentConfig({
    ...(apiOverride ? { apiBaseUrl: apiOverride } : {}),
    ...(dataDirOverride ? { dataDir: dataDirOverride } : {}),
  });

  const credentialStore = new OsProtectedCredentialStore(config.dataDir);
  const httpClient = new AgentHttpClient(config);

  switch (command) {
    case 'enroll': {
      const token = parseFlagValue(args, '--token') || args[1];
      if (!token) {
        console.error('Usage: watchtower-agent enroll --token <ENROLLMENT_TOKEN> [--api <URL>]');
        process.exit(1);
      }
      const enrollmentService = new EnrollmentService(
        config,
        httpClient,
        credentialStore,
        logger,
      );
      const enrolled = await enrollmentService.enroll(token);
      console.log(
        JSON.stringify({
          status: 'enrolled',
          agentId: enrolled.agentId,
          organizationId: enrolled.organizationId,
          credentialPrefix: enrolled.credentialPrefix,
        }),
      );
      return;
    }

    case 'start': {
      const runner = new AgentRunner(config, credentialStore, logger);
      registerGracefulShutdown(runner, logger);
      await runner.start();
      return;
    }

    case 'status': {
      const creds = await credentialStore.load();
      const queue = new OfflineTelemetryQueue({ dataDir: config.dataDir });
      console.log(
        JSON.stringify(
          {
            version: AGENT_VERSION,
            enrolled: Boolean(creds),
            agentId: creds?.agentId ?? null,
            organizationId: creds?.organizationId ?? null,
            credentialPrefix: creds?.credentialPrefix ?? null,
            apiBaseUrl: config.apiBaseUrl,
            offlineQueueDepth: queue.size(),
          },
          null,
          2,
        ),
      );
      return;
    }

    case 'rotate-credentials': {
      const runner = new AgentRunner(config, credentialStore, logger);
      const rotated = await runner.rotateCredentials();
      console.log(
        JSON.stringify({
          status: 'rotated',
          agentId: rotated.agentId,
          credentialPrefix: rotated.credentialPrefix,
        }),
      );
      return;
    }

    case 'diagnostics': {
      const runner = new AgentRunner(config, credentialStore, logger);
      const diag = await runner.runDiagnostics();
      console.log(JSON.stringify(diag, null, 2));
      return;
    }

    case 'uninstall-cleanup': {
      await credentialStore.clear();
      const queue = new OfflineTelemetryQueue({ dataDir: config.dataDir });
      queue.clear();
      console.log(
        JSON.stringify({
          status: 'cleaned',
          dataDir: config.dataDir,
        }),
      );
      return;
    }

    default: {
      console.error(
        'Commands: enroll | start | status | rotate-credentials | diagnostics | uninstall-cleanup | version',
      );
      process.exit(1);
    }
  }
}

void main().catch((err: Error) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      service: 'watchtower-agent',
      event: 'cli_error',
      message: err.message,
    }),
  );
  process.exit(1);
});

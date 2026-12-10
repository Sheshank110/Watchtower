import * as net from 'node:net';
import { CheckOutcome, MonitorType } from '@watchtower/shared';
import {
  createPinnedLookup,
  TargetValidationError,
  validateMonitorTarget,
} from '../target-validator';
import { ExecutedCheckResult, MonitorExecutionInput } from './types';

export async function runTcpCheck(input: MonitorExecutionInput): Promise<ExecutedCheckResult> {
  const start = Date.now();

  try {
    const dnsStart = Date.now();
    const validated = await validateMonitorTarget(
      MonitorType.TCP_PORT,
      input.target,
      input.port,
      {
        allowPrivateNetworkTargets: input.allowPrivateNetworkTargets,
        dnsLookup: input.dnsLookup,
      },
    );
    const dnsLookupMs = Date.now() - dnsStart;
    const port = validated.port!;
    const pinnedLookup = createPinnedLookup(validated);

    return await new Promise<ExecutedCheckResult>((resolve) => {
      let settled = false;
      const socket = net.createConnection({
        host: validated.hostname,
        port,
        lookup: pinnedLookup as unknown as net.TcpNetConnectOpts['lookup'],
      });

      socket.setTimeout(input.timeoutMs);

      socket.on('connect', () => {
        if (settled) return;
        settled = true;
        const tcpConnectMs = Date.now() - start;
        socket.destroy();
        resolve({
          outcome: CheckOutcome.SUCCESS,
          isUp: true,
          statusCode: null,
          responseTimeMs: tcpConnectMs,
          errorCode: null,
          errorMessage: null,
          dnsLookupMs,
          tcpConnectMs,
          tlsHandshakeMs: null,
          metadata: {
            host: validated.hostname,
            port,
            connectedIp: validated.resolvedAddresses[0]?.address ?? null,
          },
          checkedAt: new Date(),
        });
      });

      socket.on('timeout', () => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({
          outcome: CheckOutcome.TIMEOUT,
          isUp: false,
          statusCode: null,
          responseTimeMs: Date.now() - start,
          errorCode: 'TIMEOUT',
          errorMessage: `TCP connection to ${validated.hostname}:${port} timed out after ${input.timeoutMs}ms`,
          dnsLookupMs,
          tcpConnectMs: null,
          tlsHandshakeMs: null,
          metadata: { host: validated.hostname, port },
          checkedAt: new Date(),
        });
      });

      socket.on('error', (err: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({
          outcome: CheckOutcome.FAILURE,
          isUp: false,
          statusCode: null,
          responseTimeMs: Date.now() - start,
          errorCode: err.code || 'TCP_CONNECTION_FAILED',
          errorMessage: err.message || `TCP connection to ${validated.hostname}:${port} failed`,
          dnsLookupMs,
          tcpConnectMs: null,
          tlsHandshakeMs: null,
          metadata: { host: validated.hostname, port },
          checkedAt: new Date(),
        });
      });
    });
  } catch (error) {
    const err = error as TargetValidationError & NodeJS.ErrnoException;
    return {
      outcome: error instanceof TargetValidationError ? CheckOutcome.ERROR : CheckOutcome.FAILURE,
      isUp: false,
      statusCode: null,
      responseTimeMs: Date.now() - start,
      errorCode: err.code || 'TCP_CHECK_ERROR',
      errorMessage: err.message,
      dnsLookupMs: null,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: { port: input.port ?? null },
      checkedAt: new Date(),
    };
  }
}

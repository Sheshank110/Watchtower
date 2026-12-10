import * as http from 'node:http';
import * as https from 'node:https';
import { CheckOutcome, DEFAULT_MAX_HTTP_RESPONSE_BYTES } from '@watchtower/shared';
import {
  createPinnedLookup,
  TargetValidationError,
  validateMonitorTarget,
} from '../target-validator';
import { ExecutedCheckResult, MonitorExecutionInput } from './types';

const MAX_REDIRECT_HOPS = 3;

interface SingleHttpAttemptResult {
  statusCode: number;
  locationHeader?: string;
  bytesRead: number;
  truncated: boolean;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
}

function mapNetworkError(err: unknown): {
  outcome: CheckOutcome;
  errorCode: string;
  errorMessage: string;
} {
  if (err instanceof TargetValidationError) {
    return {
      outcome: CheckOutcome.ERROR,
      errorCode: err.code,
      errorMessage: err.message,
    };
  }

  const nodeErr = err as NodeJS.ErrnoException & { code?: string };
  const code = nodeErr.code || 'HTTP_REQUEST_ERROR';
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || code === 'REQUEST_TIMEOUT') {
    return {
      outcome: CheckOutcome.TIMEOUT,
      errorCode: 'TIMEOUT',
      errorMessage: 'HTTP request timed out',
    };
  }
  return {
    outcome: CheckOutcome.FAILURE,
    errorCode: code,
    errorMessage: nodeErr.message || 'HTTP connection failed',
  };
}

async function performSingleHttpRequest(
  targetUrl: string,
  input: MonitorExecutionInput,
  remainingTimeoutMs: number,
): Promise<{ attempt: SingleHttpAttemptResult; dnsLookupMs: number }> {
  const dnsStart = Date.now();
  const validated = await validateMonitorTarget(input.type, targetUrl, null, {
    allowPrivateNetworkTargets: input.allowPrivateNetworkTargets,
    dnsLookup: input.dnsLookup,
  });
  const dnsLookupMs = Date.now() - dnsStart;

  const url = validated.url!;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const maxBytes = input.maxHttpResponseBytes ?? DEFAULT_MAX_HTTP_RESPONSE_BYTES;
  const pinnedLookup = createPinnedLookup(validated);

  return new Promise((resolve, reject) => {
    const start = Date.now();
    let tcpConnectMs: number | null = null;
    let tlsHandshakeMs: number | null = null;
    let settled = false;

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: validated.port ?? (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        timeout: Math.max(remainingTimeoutMs, 100),
        lookup: pinnedLookup as unknown as http.RequestOptions['lookup'],
        headers: {
          'User-Agent': 'Watchtower-Monitor/1.0',
          Accept: '*/*',
          Connection: 'close',
        },
        agent: false,
      },
      (res) => {
        let bytesRead = 0;
        let truncated = false;

        res.on('data', (chunk: Buffer) => {
          bytesRead += chunk.length;
          if (bytesRead > maxBytes) {
            truncated = true;
            res.destroy();
          }
        });

        const finalize = () => {
          if (settled) return;
          settled = true;
          const locationRaw = res.headers.location;
          const locationHeader = Array.isArray(locationRaw) ? locationRaw[0] : locationRaw;
          resolve({
            dnsLookupMs,
            attempt: {
              statusCode: res.statusCode ?? 0,
              locationHeader,
              bytesRead: Math.min(bytesRead, maxBytes),
              truncated,
              tcpConnectMs,
              tlsHandshakeMs,
            },
          });
        };

        res.on('end', finalize);
        res.on('close', finalize);
        res.on('error', (resErr) => {
          if (truncated) {
            finalize();
          } else {
            finishError(resErr);
          }
        });
      },
    );

    req.on('socket', (socket) => {
      socket.on('connect', () => {
        tcpConnectMs = Date.now() - start;
      });
      socket.on('secureConnect', () => {
        tlsHandshakeMs = Date.now() - start;
      });
    });

    req.on('timeout', () => {
      const timeoutErr = new Error('HTTP request timed out') as NodeJS.ErrnoException;
      timeoutErr.code = 'REQUEST_TIMEOUT';
      req.destroy(timeoutErr);
    });

    req.on('error', finishError);
    req.end();
  });
}

export async function runHttpCheck(input: MonitorExecutionInput): Promise<ExecutedCheckResult> {
  const overallStart = Date.now();
  const expectedCodes =
    input.expectedStatusCodes && input.expectedStatusCodes.length > 0
      ? input.expectedStatusCodes
      : [200];

  let currentUrl = input.target;
  let totalDnsMs = 0;
  let hops = 0;

  try {
    while (hops <= MAX_REDIRECT_HOPS) {
      const elapsed = Date.now() - overallStart;
      const remainingTimeout = input.timeoutMs - elapsed;
      if (remainingTimeout <= 0) {
        return {
          outcome: CheckOutcome.TIMEOUT,
          isUp: false,
          statusCode: null,
          responseTimeMs: elapsed,
          errorCode: 'TIMEOUT',
          errorMessage: `Check exceeded ${input.timeoutMs}ms timeout`,
          dnsLookupMs: totalDnsMs || null,
          tcpConnectMs: null,
          tlsHandshakeMs: null,
          metadata: { redirectCount: hops },
          checkedAt: new Date(),
        };
      }

      const { attempt, dnsLookupMs } = await performSingleHttpRequest(
        currentUrl,
        input,
        remainingTimeout,
      );
      totalDnsMs += dnsLookupMs;

      const isRedirect =
        attempt.statusCode >= 300 &&
        attempt.statusCode < 400 &&
        Boolean(attempt.locationHeader);

      if (isRedirect && input.followRedirects) {
        if (hops >= MAX_REDIRECT_HOPS) {
          const totalMs = Date.now() - overallStart;
          return {
            outcome: CheckOutcome.FAILURE,
            isUp: false,
            statusCode: attempt.statusCode,
            responseTimeMs: totalMs,
            errorCode: 'TOO_MANY_REDIRECTS',
            errorMessage: `Exceeded maximum redirect hops (${MAX_REDIRECT_HOPS})`,
            dnsLookupMs: totalDnsMs,
            tcpConnectMs: attempt.tcpConnectMs,
            tlsHandshakeMs: attempt.tlsHandshakeMs,
            metadata: { redirectCount: hops },
            checkedAt: new Date(),
          };
        }
        currentUrl = new URL(attempt.locationHeader!, currentUrl).toString();
        hops += 1;
        continue;
      }

      const responseTimeMs = Date.now() - overallStart;
      const statusMatched = expectedCodes.includes(attempt.statusCode);

      return {
        outcome: statusMatched ? CheckOutcome.SUCCESS : CheckOutcome.FAILURE,
        isUp: statusMatched,
        statusCode: attempt.statusCode,
        responseTimeMs,
        errorCode: statusMatched ? null : 'UNEXPECTED_STATUS_CODE',
        errorMessage: statusMatched
          ? null
          : `Expected status [${expectedCodes.join(', ')}], received ${attempt.statusCode}`,
        dnsLookupMs: totalDnsMs,
        tcpConnectMs: attempt.tcpConnectMs,
        tlsHandshakeMs: attempt.tlsHandshakeMs,
        metadata: {
          bytesRead: attempt.bytesRead,
          responseTruncated: attempt.truncated,
          redirectCount: hops,
        },
        checkedAt: new Date(),
      };
    }
  } catch (error) {
    const mapped = mapNetworkError(error);
    return {
      outcome: mapped.outcome,
      isUp: false,
      statusCode: null,
      responseTimeMs: Date.now() - overallStart,
      errorCode: mapped.errorCode,
      errorMessage: mapped.errorMessage,
      dnsLookupMs: totalDnsMs || null,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: { redirectCount: hops },
      checkedAt: new Date(),
    };
  }

  return {
    outcome: CheckOutcome.ERROR,
    isUp: false,
    statusCode: null,
    responseTimeMs: Date.now() - overallStart,
    errorCode: 'UNEXPECTED_STATE',
    errorMessage: 'HTTP check terminated unexpectedly',
    dnsLookupMs: totalDnsMs || null,
    tcpConnectMs: null,
    tlsHandshakeMs: null,
    metadata: null,
    checkedAt: new Date(),
  };
}

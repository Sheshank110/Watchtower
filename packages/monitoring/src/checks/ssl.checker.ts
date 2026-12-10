import * as tls from 'node:tls';
import {
  CheckOutcome,
  DEFAULT_SSL_EXPIRY_WARNING_DAYS,
  MonitorType,
} from '@watchtower/shared';
import {
  createPinnedLookup,
  TargetValidationError,
  validateMonitorTarget,
} from '../target-validator';
import { ExecutedCheckResult, MonitorExecutionInput, SslCheckMetadata } from './types';

function formatCertDistinguishedName(
  entity: tls.PeerCertificate['issuer'] | tls.PeerCertificate['subject'] | undefined,
): string {
  if (!entity) return 'Unknown';
  const parts: string[] = [];
  if (entity.CN) parts.push(`CN=${entity.CN}`);
  if (entity.O) parts.push(`O=${entity.O}`);
  if (entity.C) parts.push(`C=${entity.C}`);
  return parts.length > 0 ? parts.join(', ') : 'Unknown';
}

export async function runSslCheck(input: MonitorExecutionInput): Promise<ExecutedCheckResult> {
  const start = Date.now();
  const warningDays = input.sslExpiryWarningDays ?? DEFAULT_SSL_EXPIRY_WARNING_DAYS;

  try {
    const dnsStart = Date.now();
    const validated = await validateMonitorTarget(
      MonitorType.SSL_CERTIFICATE,
      input.target,
      input.port ?? 443,
      {
        allowPrivateNetworkTargets: input.allowPrivateNetworkTargets,
        dnsLookup: input.dnsLookup,
      },
    );
    const dnsLookupMs = Date.now() - dnsStart;
    const pinnedLookup = createPinnedLookup(validated);
    const port = validated.port ?? 443;

    return await new Promise<ExecutedCheckResult>((resolve) => {
      let settled = false;
      let tcpConnectMs: number | null = null;
      let tlsHandshakeMs: number | null = null;

      const socket = tls.connect(
        {
          host: validated.hostname,
          port,
          servername: validated.hostname,
          lookup: pinnedLookup as unknown as tls.ConnectionOptions['lookup'],
          ca: input.tlsCaCert,
          // Inspect certificate metadata even when expired/self-signed, while validating manually
          rejectUnauthorized: false,
        },
        () => {
          if (settled) return;
          tlsHandshakeMs = Date.now() - start;
          const cert = socket.getPeerCertificate(false);

          if (!cert || !cert.valid_to) {
            settled = true;
            socket.destroy();
            resolve({
              outcome: CheckOutcome.FAILURE,
              isUp: false,
              statusCode: null,
              responseTimeMs: Date.now() - start,
              errorCode: 'SSL_NO_CERTIFICATE',
              errorMessage: 'Server did not present an X.509 certificate',
              dnsLookupMs,
              tcpConnectMs,
              tlsHandshakeMs,
              metadata: null,
              checkedAt: new Date(),
            });
            return;
          }

          const validFromDate = new Date(cert.valid_from);
          const validToDate = new Date(cert.valid_to);
          const now = Date.now();
          const daysRemaining = Math.floor((validToDate.getTime() - now) / (1000 * 60 * 60 * 24));
          const isExpired = validToDate.getTime() <= now || validFromDate.getTime() > now;

          const identityError = tls.checkServerIdentity(validated.hostname, cert);
          const hostnameValid = identityError === undefined;
          const authorized = socket.authorized;
          const authError = socket.authorizationError
            ? String(socket.authorizationError)
            : identityError
              ? identityError.message
              : null;

          const sslMetadata: SslCheckMetadata = {
            issuer: formatCertDistinguishedName(cert.issuer),
            subject: formatCertDistinguishedName(cert.subject),
            validFrom: validFromDate.toISOString(),
            validTo: validToDate.toISOString(),
            daysRemaining,
            isExpired,
            hostnameValid,
            expiringSoon: daysRemaining <= warningDays,
            serialNumber: cert.serialNumber ?? null,
            fingerprintSha256: cert.fingerprint256 ?? null,
            authorizationError: authError,
          };

          const isValid = authorized && hostnameValid && !isExpired;
          let errorCode: string | null = null;
          let errorMessage: string | null = null;

          if (!hostnameValid) {
            errorCode = 'SSL_HOSTNAME_MISMATCH';
            errorMessage = identityError?.message || `Certificate does not match "${validated.hostname}"`;
          } else if (isExpired) {
            errorCode = 'SSL_CERTIFICATE_EXPIRED';
            errorMessage = `SSL certificate expired on ${validToDate.toISOString()}`;
          } else if (!authorized) {
            errorCode = 'SSL_UNTRUSTED_CERTIFICATE';
            errorMessage = `SSL certificate verification failed: ${authError || 'untrusted chain'}`;
          }

          settled = true;
          socket.end();
          resolve({
            outcome: isValid ? CheckOutcome.SUCCESS : CheckOutcome.FAILURE,
            isUp: isValid,
            statusCode: null,
            responseTimeMs: Date.now() - start,
            errorCode,
            errorMessage,
            dnsLookupMs,
            tcpConnectMs,
            tlsHandshakeMs,
            sslMetadata,
            metadata: {
              issuer: sslMetadata.issuer,
              subject: sslMetadata.subject,
              validTo: sslMetadata.validTo,
              daysRemaining,
              isExpired,
              hostnameValid,
              expiringSoon: sslMetadata.expiringSoon,
            },
            checkedAt: new Date(),
          });
        },
      );

      socket.setTimeout(input.timeoutMs);

      socket.on('connect', () => {
        tcpConnectMs = Date.now() - start;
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
          errorMessage: `TLS handshake timed out after ${input.timeoutMs}ms`,
          dnsLookupMs,
          tcpConnectMs,
          tlsHandshakeMs: null,
          metadata: null,
          checkedAt: new Date(),
        });
      });

      socket.on('error', (err: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        resolve({
          outcome: CheckOutcome.FAILURE,
          isUp: false,
          statusCode: null,
          responseTimeMs: Date.now() - start,
          errorCode: err.code || 'TLS_CONNECTION_FAILED',
          errorMessage: err.message || 'TLS connection failed',
          dnsLookupMs,
          tcpConnectMs,
          tlsHandshakeMs: null,
          metadata: null,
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
      errorCode: err.code || 'SSL_CHECK_ERROR',
      errorMessage: err.message,
      dnsLookupMs: null,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: null,
      checkedAt: new Date(),
    };
  }
}

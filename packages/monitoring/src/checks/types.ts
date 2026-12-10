import { CheckOutcome, DnsRecordType, MonitorType } from '@watchtower/shared';
import { ResolvedAddress } from '../target-validator';

export interface MonitorExecutionInput {
  monitorId?: string;
  type: MonitorType;
  target: string;
  port?: number | null;
  timeoutMs: number;
  expectedStatusCodes?: number[];
  followRedirects?: boolean;
  dnsRecordType?: DnsRecordType | null;
  expectedDnsValues?: string[];
  sslExpiryWarningDays?: number;
  tlsCaCert?: string | Buffer | Array<string | Buffer>;
  maxHttpResponseBytes?: number;
  allowPrivateNetworkTargets?: boolean;
  dnsLookup?: (hostname: string) => Promise<ResolvedAddress[]>;
  dnsResolver?: {
    resolve4: (hostname: string) => Promise<string[]>;
    resolve6: (hostname: string) => Promise<string[]>;
    resolveCname: (hostname: string) => Promise<string[]>;
    resolveMx: (hostname: string) => Promise<Array<{ exchange: string; priority: number }>>;
    resolveTxt: (hostname: string) => Promise<string[][]>;
  };
}

export interface SslCheckMetadata {
  issuer: string;
  subject: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  isExpired: boolean;
  hostnameValid: boolean;
  expiringSoon: boolean;
  serialNumber: string | null;
  fingerprintSha256: string | null;
  authorizationError: string | null;
}

export interface ExecutedCheckResult {
  outcome: CheckOutcome;
  isUp: boolean;
  statusCode: number | null;
  responseTimeMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  dnsLookupMs: number | null;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
  sslMetadata?: SslCheckMetadata | null;
  metadata: Record<string, unknown> | null;
  checkedAt: Date;
}

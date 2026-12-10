import { CheckOutcome, MonitorType } from '@watchtower/shared';
import { runDnsCheck } from './dns.checker';
import { runHttpCheck } from './http.checker';
import { runSslCheck } from './ssl.checker';
import { runTcpCheck } from './tcp.checker';
import { ExecutedCheckResult, MonitorExecutionInput } from './types';

export * from './types';
export * from './http.checker';
export * from './ssl.checker';
export * from './dns.checker';
export * from './tcp.checker';

export async function executeMonitorCheck(
  input: MonitorExecutionInput,
): Promise<ExecutedCheckResult> {
  switch (input.type) {
    case MonitorType.HTTP:
    case MonitorType.HTTPS:
    case MonitorType.API:
      return runHttpCheck(input);
    case MonitorType.SSL_CERTIFICATE:
      return runSslCheck(input);
    case MonitorType.DNS:
      return runDnsCheck(input);
    case MonitorType.TCP_PORT:
      return runTcpCheck(input);
    default:
      return {
        outcome: CheckOutcome.ERROR,
        isUp: false,
        statusCode: null,
        responseTimeMs: 0,
        errorCode: 'UNSUPPORTED_MONITOR_TYPE',
        errorMessage: `Monitor type ${input.type} is not supported`,
        dnsLookupMs: null,
        tcpConnectMs: null,
        tlsHandshakeMs: null,
        metadata: null,
        checkedAt: new Date(),
      };
  }
}

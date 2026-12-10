import * as net from 'node:net';
import { CheckOutcome, MonitorType } from '@watchtower/shared';
import { runTcpCheck } from './tcp.checker';

describe('TCP Connectivity Checker', () => {
  it('succeeds against an open authorized TCP port', async () => {
    const server = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const res = await runTcpCheck({
        type: MonitorType.TCP_PORT,
        target: '127.0.0.1',
        port,
        timeoutMs: 2000,
        allowPrivateNetworkTargets: true,
      });

      expect(res.outcome).toBe(CheckOutcome.SUCCESS);
      expect(res.isUp).toBe(true);
      expect(res.tcpConnectMs).not.toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reports FAILURE on connection refused', async () => {
    const temp = net.createServer();
    await new Promise<void>((resolve) => temp.listen(0, '127.0.0.1', () => resolve()));
    const closedPort = (temp.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => temp.close(() => resolve()));

    const res = await runTcpCheck({
      type: MonitorType.TCP_PORT,
      target: '127.0.0.1',
      port: closedPort,
      timeoutMs: 2000,
      allowPrivateNetworkTargets: true,
    });

    expect(res.outcome).toBe(CheckOutcome.FAILURE);
    expect(res.isUp).toBe(false);
    expect(res.errorCode).toBe('ECONNREFUSED');
  });

  it('rejects prohibited private destinations and invalid ports', async () => {
    const blockedIp = await runTcpCheck({
      type: MonitorType.TCP_PORT,
      target: '10.0.0.12',
      port: 5432,
      timeoutMs: 2000,
      allowPrivateNetworkTargets: false,
    });
    expect(blockedIp.outcome).toBe(CheckOutcome.ERROR);
    expect(blockedIp.errorCode).toBe('TARGET_VALIDATION_FAILED');

    const badPort = await runTcpCheck({
      type: MonitorType.TCP_PORT,
      target: '93.184.216.34',
      port: 99999,
      timeoutMs: 2000,
    });
    expect(badPort.outcome).toBe(CheckOutcome.ERROR);
    expect(badPort.errorCode).toBe('TARGET_VALIDATION_FAILED');
  });
});

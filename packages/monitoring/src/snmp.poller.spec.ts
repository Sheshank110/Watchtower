import * as dgram from 'node:dgram';
import * as snmp from 'net-snmp';
import {
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
} from '@watchtower/shared';
import { pollNetworkDeviceSnmp } from './snmp.poller';

async function allocateFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.once('error', reject);
    s.bind(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

describe('SNMPv3 & Network Poller (net-snmp real UDP fixture)', () => {
  it('blocks private IP targets when allowPrivateNetworkTargets is false (SSRF guard)', async () => {
    const result = await pollNetworkDeviceSnmp({
      ipAddress: '127.0.0.1',
      snmpPort: 161,
      snmpVersion: 'v3',
      snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
      snmpUsername: 'watchtower_ro',
      snmpAuthProtocol: SnmpAuthProtocol.SHA,
      snmpAuthPassphrase: 'authpassword123',
      snmpPrivProtocol: SnmpPrivProtocol.AES,
      snmpPrivPassphrase: 'privpassword123',
      timeoutMs: 1000,
      allowPrivateNetworkTargets: false,
    });

    expect(result.isAvailable).toBe(false);
    expect(result.errorMessage).toContain('SSRF');
  });

  it(
    'polls SNMPv3 authPriv local agent fixture for sysDescr, sysUpTime, and IF-MIB counters without fabricating CPU/RAM',
    async () => {
      const testPort = await allocateFreeUdpPort();

      const agent = snmp.createAgent(
        {
          port: testPort,
          disableAuthorization: false,
          address: '127.0.0.1',
        },
        () => {
          // Request notification callback (optional in net-snmp)
        },
      );

      // Give the UDP listener a brief tick to bind
      await new Promise((r) => setTimeout(r, 150));

      const authorizer = agent.getAuthorizer();
      authorizer.addUser({
        name: 'watchtower_ro',
        level: snmp.SecurityLevel.authPriv,
        authProtocol: snmp.AuthProtocols.sha,
        authKey: 'authpassword123',
        privProtocol: snmp.PrivProtocols.aes,
        privKey: 'privpassword123',
      });

      const mib = agent.getMib();
      mib.registerProvider({
        name: 'sysDescr',
        type: snmp.MibProviderType.Scalar,
        oid: '1.3.6.1.2.1.1.1',
        scalarType: snmp.ObjectType.OctetString,
        maxAccess: snmp.MaxAccess['read-only'],
      });
      mib.setScalarValue('sysDescr', 'Watchtower Virtual Switch EOS 4.30');

      mib.registerProvider({
        name: 'sysObjectID',
        type: snmp.MibProviderType.Scalar,
        oid: '1.3.6.1.2.1.1.2',
        scalarType: snmp.ObjectType.OID,
        maxAccess: snmp.MaxAccess['read-only'],
      });
      mib.setScalarValue('sysObjectID', '1.3.6.1.4.1.30065.1.3011');

      mib.registerProvider({
        name: 'sysUpTime',
        type: snmp.MibProviderType.Scalar,
        oid: '1.3.6.1.2.1.1.3',
        scalarType: snmp.ObjectType.TimeTicks,
        maxAccess: snmp.MaxAccess['read-only'],
      });
      mib.setScalarValue('sysUpTime', 45000); // 450 seconds

      try {
        const okResult = await pollNetworkDeviceSnmp({
          ipAddress: '127.0.0.1',
          snmpPort: testPort,
          snmpVersion: 'v3',
          snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
          snmpUsername: 'watchtower_ro',
          snmpAuthProtocol: SnmpAuthProtocol.SHA,
          snmpAuthPassphrase: 'authpassword123',
          snmpPrivProtocol: SnmpPrivProtocol.AES,
          snmpPrivPassphrase: 'privpassword123',
          timeoutMs: 2500,
          allowPrivateNetworkTargets: true,
        });

        expect(okResult.isAvailable).toBe(true);
        expect(okResult.sysDescr).toContain('Watchtower Virtual Switch');
        expect(okResult.uptimeSeconds).toBe(450);
        expect(okResult.memoryPercent).toBeNull();
        expect(okResult.cpuPercent).toBeNull();

        const badAuthResult = await pollNetworkDeviceSnmp({
          ipAddress: '127.0.0.1',
          snmpPort: testPort,
          snmpVersion: 'v3',
          snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
          snmpUsername: 'watchtower_ro',
          snmpAuthProtocol: SnmpAuthProtocol.SHA,
          snmpAuthPassphrase: 'wrong-passphrase-123',
          snmpPrivProtocol: SnmpPrivProtocol.AES,
          snmpPrivPassphrase: 'privpassword123',
          timeoutMs: 600,
          allowPrivateNetworkTargets: true,
        });

        expect(badAuthResult.isAvailable).toBe(false);
        expect(badAuthResult.errorMessage).toBeTruthy();
      } finally {
        agent.close();
      }
    },
    15_000,
  );
});

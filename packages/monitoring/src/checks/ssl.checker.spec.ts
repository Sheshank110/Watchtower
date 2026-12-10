import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tls from 'node:tls';
import { CheckOutcome, MonitorType } from '@watchtower/shared';
import { runSslCheck } from './ssl.checker';

function resolveOpenSslBinary(): string {
  const candidates = [
    'openssl',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
    '/usr/bin/openssl',
  ];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['version'], { stdio: 'ignore' });
      return bin;
    } catch {
      continue;
    }
  }
  throw new Error('OpenSSL binary not found for SSL test fixture generation');
}

describe('SSL Certificate Checker', () => {
  let tmpDir: string;
  let opensslBin: string;
  let caCertPem: string;
  let validKeyPem: string;
  let validCertPem: string;
  let expiredKeyPem: string;
  let expiredCertPem: string;

  beforeAll(() => {
    opensslBin = resolveOpenSslBinary();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-ssl-test-'));

    const caKey = path.join(tmpDir, 'ca.key');
    const caCert = path.join(tmpDir, 'ca.crt');
    const cnf = path.join(tmpDir, 'openssl.cnf');

    fs.writeFileSync(
      cnf,
      `
[ ca ]
default_ca = CA_default
[ CA_default ]
new_certs_dir = ${tmpDir.replace(/\\/g, '/')}
database = ${tmpDir.replace(/\\/g, '/')}/index.txt
serial = ${tmpDir.replace(/\\/g, '/')}/serial.txt
default_md = sha256
policy = policy_any
unique_subject = no
[ policy_any ]
commonName = supplied
[ v3_ca ]
basicConstraints = critical,CA:true
keyUsage = critical,keyCertSign,cRLSign
[ v3_valid ]
basicConstraints = CA:false
subjectAltName = DNS:ssl-valid.example.test
[ v3_wrong ]
basicConstraints = CA:false
subjectAltName = DNS:wrong-host.example.test
`,
    );
    fs.writeFileSync(path.join(tmpDir, 'index.txt'), '');
    fs.writeFileSync(path.join(tmpDir, 'serial.txt'), '01\n');

    execFileSync(opensslBin, [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      caKey,
      '-out',
      caCert,
      '-days',
      '365',
      '-subj',
      '/CN=Watchtower Test CA',
      '-extensions',
      'v3_ca',
      '-config',
      cnf,
    ]);
    caCertPem = fs.readFileSync(caCert, 'utf8');

    // Valid SAN certificate
    const validKey = path.join(tmpDir, 'valid.key');
    const validCsr = path.join(tmpDir, 'valid.csr');
    const validCert = path.join(tmpDir, 'valid.crt');
    execFileSync(opensslBin, [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      validKey,
      '-out',
      validCsr,
      '-subj',
      '/CN=ssl-valid.example.test',
    ]);
    execFileSync(opensslBin, [
      'x509',
      '-req',
      '-in',
      validCsr,
      '-CA',
      caCert,
      '-CAkey',
      caKey,
      '-CAcreateserial',
      '-out',
      validCert,
      '-days',
      '365',
      '-extensions',
      'v3_valid',
      '-extfile',
      cnf,
    ]);
    validKeyPem = fs.readFileSync(validKey, 'utf8');
    validCertPem = fs.readFileSync(validCert, 'utf8');

    // Expired certificate signed by CA with explicit past dates
    const expiredKey = path.join(tmpDir, 'expired.key');
    const expiredCsr = path.join(tmpDir, 'expired.csr');
    const expiredCert = path.join(tmpDir, 'expired.crt');
    execFileSync(opensslBin, [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      expiredKey,
      '-out',
      expiredCsr,
      '-subj',
      '/CN=ssl-valid.example.test',
    ]);
    execFileSync(opensslBin, [
      'ca',
      '-batch',
      '-config',
      cnf,
      '-cert',
      caCert,
      '-keyfile',
      caKey,
      '-in',
      expiredCsr,
      '-out',
      expiredCert,
      '-startdate',
      '20200101000000Z',
      '-enddate',
      '20210101000000Z',
      '-extensions',
      'v3_valid',
      '-extfile',
      cnf,
    ]);
    expiredKeyPem = fs.readFileSync(expiredKey, 'utf8');
    expiredCertPem = fs.readFileSync(expiredCert, 'utf8');
  });

  afterAll(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  async function withTlsServer(
    key: string,
    cert: string,
    fn: (port: number) => Promise<void>,
  ) {
    const server = tls.createServer({ key, cert }, (socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as net.AddressInfo).port;
    try {
      await fn(port);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('succeeds for valid trusted certificate matching hostname', async () => {
    await withTlsServer(validKeyPem, validCertPem, async (port) => {
      const res = await runSslCheck({
        type: MonitorType.SSL_CERTIFICATE,
        target: 'ssl-valid.example.test',
        port,
        timeoutMs: 3000,
        allowPrivateNetworkTargets: true,
        tlsCaCert: caCertPem,
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      });

      expect(res.outcome).toBe(CheckOutcome.SUCCESS);
      expect(res.isUp).toBe(true);
      expect(res.sslMetadata?.hostnameValid).toBe(true);
      expect(res.sslMetadata?.isExpired).toBe(false);
      expect(res.sslMetadata?.daysRemaining).toBeGreaterThan(300);
    });
  });

  it('fails when certificate hostname mismatches target', async () => {
    await withTlsServer(validKeyPem, validCertPem, async (port) => {
      const res = await runSslCheck({
        type: MonitorType.SSL_CERTIFICATE,
        target: 'other-domain.example.test',
        port,
        timeoutMs: 3000,
        allowPrivateNetworkTargets: true,
        tlsCaCert: caCertPem,
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      });

      expect(res.outcome).toBe(CheckOutcome.FAILURE);
      expect(res.isUp).toBe(false);
      expect(res.errorCode).toBe('SSL_HOSTNAME_MISMATCH');
      expect(res.sslMetadata?.hostnameValid).toBe(false);
    });
  });

  it('fails when certificate is expired', async () => {
    await withTlsServer(expiredKeyPem, expiredCertPem, async (port) => {
      const res = await runSslCheck({
        type: MonitorType.SSL_CERTIFICATE,
        target: 'ssl-valid.example.test',
        port,
        timeoutMs: 3000,
        allowPrivateNetworkTargets: true,
        tlsCaCert: caCertPem,
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      });

      expect(res.outcome).toBe(CheckOutcome.FAILURE);
      expect(res.isUp).toBe(false);
      expect(res.errorCode).toBe('SSL_CERTIFICATE_EXPIRED');
      expect(res.sslMetadata?.isExpired).toBe(true);
    });
  });

  it('reports TLS connection failure when port is closed', async () => {
    const temp = net.createServer();
    await new Promise<void>((resolve) => temp.listen(0, '127.0.0.1', () => resolve()));
    const closedPort = (temp.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => temp.close(() => resolve()));

    const res = await runSslCheck({
      type: MonitorType.SSL_CERTIFICATE,
      target: 'ssl-valid.example.test',
      port: closedPort,
      timeoutMs: 3000,
      allowPrivateNetworkTargets: true,
      dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
    });

    expect(res.outcome).toBe(CheckOutcome.FAILURE);
    expect(res.isUp).toBe(false);
    expect(res.errorCode).toBe('ECONNREFUSED');
  });
});

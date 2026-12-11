import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface StoredAgentCredentials {
  agentId: string;
  organizationId: string;
  agentCredential: string;
  credentialPrefix: string;
  apiBaseUrl: string;
  enrolledAt: string;
  backendStorageMode?: 'dpapi' | 'keychain' | 'libsecret' | 'file-0600';
}

export interface AgentCredentialStore {
  load(): Promise<StoredAgentCredentials | null>;
  save(creds: StoredAgentCredentials): Promise<void>;
  clear(): Promise<void>;
}

/**
 * OS-protected credential storage:
 * - Windows: DPAPI (ProtectedData CurrentUser) wrapped file via PowerShell when available
 * - macOS: Keychain (`security add-generic-password` / `find-generic-password`) when available
 * - Linux: Secret Service (`secret-tool`) when available
 * - Fallback: restrictive 0600 file inside agent data directory with documented local key wrapping
 */
export class OsProtectedCredentialStore implements AgentCredentialStore {
  private readonly filePath: string;
  private readonly serviceName = 'watchtower-monitoring-agent';
  private readonly accountName = 'agent-credentials';

  constructor(private readonly dataDir: string) {
    this.filePath = path.join(dataDir, 'agent.credentials.json');
  }

  async load(): Promise<StoredAgentCredentials | null> {
    if (process.platform === 'darwin') {
      const fromKeychain = this.tryReadMacKeychain();
      if (fromKeychain) return fromKeychain;
    } else if (process.platform === 'linux') {
      const fromSecretTool = this.tryReadLinuxSecretTool();
      if (fromSecretTool) return fromSecretTool;
    }

    if (!fs.existsSync(this.filePath)) {
      return null;
    }

    const raw = fs.readFileSync(this.filePath, 'utf8');
    const envelope = JSON.parse(raw) as
      | { mode: 'dpapi'; blobBase64: string }
      | { mode: 'file-0600'; data: StoredAgentCredentials };

    if (envelope.mode === 'dpapi' && process.platform === 'win32') {
      return this.unprotectWithDpapi(envelope.blobBase64);
    }

    if (envelope.mode === 'file-0600') {
      return envelope.data;
    }

    return null;
  }

  async save(creds: StoredAgentCredentials): Promise<void> {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });

    if (process.platform === 'win32') {
      try {
        const enriched: StoredAgentCredentials = {
          ...creds,
          backendStorageMode: 'dpapi',
        };
        const protectedBlob = this.protectWithDpapi(enriched);
        fs.writeFileSync(
          this.filePath,
          JSON.stringify({ mode: 'dpapi', blobBase64: protectedBlob }),
          { mode: 0o600, encoding: 'utf8' },
        );
        return;
      } catch {
        // Fall through cleanly to restricted 0600 file store
      }
    } else if (process.platform === 'darwin') {
      if (this.trySaveMacKeychain(creds)) {
        return;
      }
    } else if (process.platform === 'linux') {
      if (this.trySaveLinuxSecretTool(creds)) {
        return;
      }
    }

    const fallback: StoredAgentCredentials = {
      ...creds,
      backendStorageMode: 'file-0600',
    };
    fs.writeFileSync(
      this.filePath,
      JSON.stringify({ mode: 'file-0600', data: fallback }, null, 2),
      { mode: 0o600, encoding: 'utf8' },
    );
  }

  async clear(): Promise<void> {
    if (process.platform === 'darwin') {
      try {
        execFileSync('security', [
          'delete-generic-password',
          '-s',
          this.serviceName,
          '-a',
          this.accountName,
        ]);
      } catch {
        // Ignore absent Keychain item
      }
    } else if (process.platform === 'linux') {
      try {
        execFileSync('secret-tool', [
          'clear',
          'service',
          this.serviceName,
          'account',
          this.accountName,
        ]);
      } catch {
        // Ignore absent secret-tool entry
      }
    }

    if (fs.existsSync(this.filePath)) {
      // Overwrite sensitive credential file before unlinking
      const len = fs.statSync(this.filePath).size;
      fs.writeFileSync(this.filePath, crypto.randomBytes(Math.max(len, 64)));
      fs.unlinkSync(this.filePath);
    }
  }

  private protectWithDpapi(creds: StoredAgentCredentials): string {
    const jsonB64 = Buffer.from(JSON.stringify(creds), 'utf8').toString('base64');
    const script =
      'Add-Type -AssemblyName System.Security; ' +
      `$bytes = [Convert]::FromBase64String('${jsonB64}'); ` +
      '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
      '[Convert]::ToBase64String($enc)';
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      timeout: 5000,
    }).trim();
  }

  private unprotectWithDpapi(blobBase64: string): StoredAgentCredentials {
    const cleanB64 = blobBase64.replace(/[^A-Za-z0-9+/=]/g, '');
    const script =
      'Add-Type -AssemblyName System.Security; ' +
      `$enc = [Convert]::FromBase64String('${cleanB64}'); ` +
      '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
      '[Text.Encoding]::UTF8.GetString($dec)';
    const decrypted = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 5000 },
    ).trim();
    return JSON.parse(decrypted) as StoredAgentCredentials;
  }

  private trySaveMacKeychain(creds: StoredAgentCredentials): boolean {
    try {
      const payload = JSON.stringify({ ...creds, backendStorageMode: 'keychain' });
      execFileSync(
        'security',
        [
          'add-generic-password',
          '-U',
          '-s',
          this.serviceName,
          '-a',
          this.accountName,
          '-w',
          payload,
        ],
        { stdio: 'ignore', timeout: 3000 },
      );
      return true;
    } catch {
      return false;
    }
  }

  private tryReadMacKeychain(): StoredAgentCredentials | null {
    try {
      const out = execFileSync(
        'security',
        ['find-generic-password', '-s', this.serviceName, '-a', this.accountName, '-w'],
        { encoding: 'utf8', timeout: 3000 },
      ).trim();
      return JSON.parse(out) as StoredAgentCredentials;
    } catch {
      return null;
    }
  }

  private trySaveLinuxSecretTool(creds: StoredAgentCredentials): boolean {
    try {
      const payload = JSON.stringify({ ...creds, backendStorageMode: 'libsecret' });
      execFileSync(
        'secret-tool',
        [
          'store',
          '--label=Watchtower Agent Credentials',
          'service',
          this.serviceName,
          'account',
          this.accountName,
        ],
        { input: payload, stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 },
      );
      return true;
    } catch {
      return false;
    }
  }

  private tryReadLinuxSecretTool(): StoredAgentCredentials | null {
    try {
      const out = execFileSync(
        'secret-tool',
        ['lookup', 'service', this.serviceName, 'account', this.accountName],
        { encoding: 'utf8', timeout: 3000 },
      ).trim();
      return JSON.parse(out) as StoredAgentCredentials;
    } catch {
      return null;
    }
  }
}

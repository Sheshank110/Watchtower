import * as crypto from 'node:crypto';

const PREFIX = 'enc:v1:';

function deriveKeyBuffer(hexOrPassphrase: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(hexOrPassphrase)) {
    return Buffer.from(hexOrPassphrase, 'hex');
  }
  return crypto.createHash('sha256').update(hexOrPassphrase).digest();
}

export function encryptSecret(plaintext: string, encryptionKey: string): string {
  const key = deriveKeyBuffer(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string, encryptionKey: string): string {
  if (!ciphertext.startsWith(PREFIX)) {
    throw new Error('Unsupported encrypted payload format');
  }
  const rest = ciphertext.slice(PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveKeyBuffer(encryptionKey);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex!, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex!, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex!, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

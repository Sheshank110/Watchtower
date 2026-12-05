import {
  constantTimeEquals,
  generateApiKeyPair,
  generateSecureToken,
  hashPassword,
  sha256Hash,
  slugifyOrganizationName,
  verifyPassword,
} from './crypto.util';

describe('CryptoUtil', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const plain = 'S3cure!Passw0rd#2026';
    const hash = await hashPassword(plain);

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, plain)).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword123!')).toBe(false);
  });

  it('generates unique cryptographically random tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateSecureToken(32);
    const t2 = generateSecureToken(32);

    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(sha256Hash(t1)).toHaveLength(64);
    expect(sha256Hash(t1)).toBe(sha256Hash(t1));
  });

  it('compares strings in constant time', () => {
    expect(constantTimeEquals('abc123', 'abc123')).toBe(true);
    expect(constantTimeEquals('abc123', 'abc124')).toBe(false);
    expect(constantTimeEquals('abc', 'abcd')).toBe(false);
  });

  it('generates wt_live_ API keys with non-secret prefix and SHA-256 hash', () => {
    const pair = generateApiKeyPair();

    expect(pair.rawKey.startsWith('wt_live_')).toBe(true);
    expect(pair.keyPrefix).toBe(pair.rawKey.slice(0, 16));
    expect(pair.keyHash).toBe(sha256Hash(pair.rawKey));
    expect(pair.keyHash).not.toContain('wt_live_');
  });

  it('slugifies organization names safely', () => {
    expect(slugifyOrganizationName('Acme Cloud & Ops!')).toBe('acme-cloud-ops');
    expect(slugifyOrganizationName('   ---   ')).toBe('org');
  });
});

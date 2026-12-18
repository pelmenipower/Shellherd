import { createDecipheriv } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { exampleVault } from '../../shared/vault/example';
import { requiredAppVersion } from '../../shared/vault/required-version';
import { encryptVault, encryptVaultWithKey, unlockVault, unlockVaultWithKey } from './crypto';
import type { EncryptedVaultFile } from '../../shared/vault/file-format';
import type { Vault } from '../../shared/vault/types';
import { decryptVault } from '../../test/vault-helpers';

// Injected rule: a vault named NEEDS-0.47 needs 0.47.0 (B1); the real 0.32.0 rule stays below the floor.
vi.mock('../../shared/vault/required-version', async original => {
  const actual = await original<typeof import('../../shared/vault/required-version')>();
  const injected = { since: '0.47.0', uses: (d: Readonly<Record<string, unknown>>) => d.name === 'NEEDS-0.47' };
  return { ...actual, requiredAppVersion: (document: unknown) => actual.requiredAppVersion(document, [...actual.REQUIRED_VERSION_RULES, injected]) };
});

function rawPayload(file: EncryptedVaultFile, key: Buffer): Record<string, unknown> {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.cipher.nonce, 'base64'));
  decipher.setAAD(Buffer.from('terminus-encrypted-vault:v1', 'utf8'));
  decipher.setAuthTag(Buffer.from(file.cipher.authTag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(file.payload, 'base64')), decipher.final()]).toString('utf8'));
}

const TEST_OPTIONS = {
  memoryKiB: 16_384,
  iterations: 1,
  parallelism: 1,
};

describe('vault encryption', () => {
  it('encrypts and decrypts a vault', async () => {
    const encrypted = await encryptVault(
      exampleVault,
      'ein gutes testpasswort',
      TEST_OPTIONS,
    );

    const decrypted = await decryptVault(
      encrypted,
      'ein gutes testpasswort',
    );

    expect(decrypted).toEqual(exampleVault);
  });

  it('reports a structurally wrong file as damaged', async () => {
    await expect(decryptVault({ unexpected: true }, 'passwort')).rejects.toThrow(
      expect.objectContaining({ code: 'core.vaultFileCorrupt' }),
    );
  });

  it('rejects an incorrect password', async () => {
    const encrypted = await encryptVault(
      exampleVault,
      'richtiges passwort',
      TEST_OPTIONS,
    );

    await expect(
      decryptVault(encrypted, 'falsches passwort'),
    ).rejects.toThrow(expect.objectContaining({ code: 'core.wrongPassword' }));
  });

  it('detects a manipulated payload', async () => {
    const encrypted = await encryptVault(
      exampleVault,
      'testpasswort',
      TEST_OPTIONS,
    );

    encrypted.payload =
      encrypted.payload.slice(0, -4) + 'AAAA';

    await expect(
      decryptVault(encrypted, 'testpasswort'),
    ).rejects.toThrow(expect.objectContaining({ code: 'core.wrongPassword' }));
  });

  it('never stores the plaintext password', async () => {
    const password = 'mein-geheimes-passwort';

    const encrypted = await encryptVault(
      exampleVault,
      password,
      TEST_OPTIONS,
    );

    const serialized = JSON.stringify(encrypted);

    expect(serialized).not.toContain(password);
  });
});

describe('unlockVaultWithKey', () => {
  it('opens with the right key and zeroes a wrong or short one', async () => {
    const file = await encryptVault(exampleVault, 'ein gutes testpasswort', TEST_OPTIONS);
    const { key } = await unlockVault(file, 'ein gutes testpasswort');
    const opened = unlockVaultWithKey(file, key);
    expect(opened.vault).toEqual(exampleVault);
    expect(opened.key).toBe(key);
    expect(opened.kdf).toEqual(file.kdf);
    const wrong = Buffer.alloc(32, 1);
    expect(() => unlockVaultWithKey(file, wrong)).toThrow(expect.objectContaining({ code: 'core.wrongPassword' }));
    expect(wrong.equals(Buffer.alloc(32))).toBe(true);
    const short = Buffer.alloc(31, 1);
    expect(() => unlockVaultWithKey(file, short)).toThrow(expect.objectContaining({ code: 'core.vaultKeyLength' }));
    expect(short.equals(Buffer.alloc(31))).toBe(true);
  });
});
describe('minAppVersion on save (B1, K4)', () => {
  const key = Buffer.alloc(32, 7);
  const kdf = { algorithm: 'argon2id', salt: 'c2FsdA==', memoryKiB: 8, iterations: 1, parallelism: 1 } as EncryptedVaultFile['kdf'];
  const save = (vault: Vault) => rawPayload(encryptVaultWithKey(vault, key, kdf), key);

  it('writes no field when only a rule below the floor applies', () => {
    expect('minAppVersion' in save(structuredClone(exampleVault))).toBe(false);
  });

  it('writes no field for a direct inline kubeconfig although the 0.32.0 rule applies (B1)', () => {
    const vault: Vault = structuredClone(exampleVault);
    vault.nodes.push({ id: 'k8s-inline', type: 'connection', protocol: 'kubernetes', name: 'K', tags: [], accessHosts: [], kubeconfig: { source: 'inline', text: 'apiVersion: v1' }, production: false, readOnly: false } as Vault['nodes'][number]);
    expect(requiredAppVersion(vault)).toBe('0.32.0'); // the rule matches, the floor discards it
    const file = encryptVaultWithKey(vault, key, kdf);
    expect('minAppVersion' in rawPayload(file, key)).toBe(false);
    expect(unlockVaultWithKey(file, Buffer.from(key)).vault.nodes.some(node => node.id === 'k8s-inline')).toBe(true);
  });

  it('writes the computed field for an injected rule and refuses it as too new', () => {
    const vault = { ...structuredClone(exampleVault), name: 'NEEDS-0.47' };
    const file = encryptVaultWithKey(vault, key, kdf);
    expect(rawPayload(file, key).minAppVersion).toBe('0.47.0');
    expect(() => unlockVaultWithKey(file, Buffer.from(key))).toThrow(expect.objectContaining({ code: 'core.vaultNeedsNewerApp' }));
  });

  it('discards a value supplied by the renderer', () => {
    expect('minAppVersion' in save({ ...structuredClone(exampleVault), minAppVersion: '99.0.0' } as Vault)).toBe(false);
  });
});

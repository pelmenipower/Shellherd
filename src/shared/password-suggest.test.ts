import { describe, expect, it } from 'vitest';
import { PASSWORD_ALPHABET, SERVER_PASSWORD_MIN, generatePassword } from './password-suggest';

const feed = (bytes: number[]) => {
  let at = 0;
  return (n: number) => { const out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = bytes[at++ % bytes.length]; return out; };
};

describe('generatePassword', () => {
  it('has 24 characters from the alphabet by default', () => {
    const value = generatePassword(n => crypto.getRandomValues(new Uint8Array(n)));
    expect(value).toHaveLength(24);
    for (const char of value) expect(PASSWORD_ALPHABET).toContain(char);
    expect(24).toBeGreaterThanOrEqual(SERVER_PASSWORD_MIN);
  });

  it('honours a custom length', () => {
    expect(generatePassword(feed([1]), 30)).toHaveLength(30);
  });

  it('rejects bytes at or above 228 instead of folding them', () => {
    // 255 and 228 would bias the first characters; only the 0 / 1 bytes may count.
    const value = generatePassword(feed([255, 228, 0, 229, 1]), 4);
    expect(value).toBe(PASSWORD_ALPHABET[0] + PASSWORD_ALPHABET[1] + PASSWORD_ALPHABET[0] + PASSWORD_ALPHABET[1]);
    expect(generatePassword(feed([227, 228]), 2)).toBe(PASSWORD_ALPHABET[227 % 57].repeat(2));
  });

  it('is deterministic for a fixed random source', () => {
    const bytes = Array.from({ length: 64 }, (_, i) => (i * 7) % 228);
    expect(generatePassword(feed(bytes))).toBe(generatePassword(feed(bytes)));
  });

  it('has no look-alike characters', () => {
    expect(PASSWORD_ALPHABET).toHaveLength(57);
    expect(PASSWORD_ALPHABET).not.toMatch(/[01OIl]/);
  });
});

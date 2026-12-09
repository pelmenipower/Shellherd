import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_SYNC_PINS, SyncTrustStore } from './sync-trust-store';

const fp = (n: number) => Array.from({ length: 32 }, () => n.toString(16).padStart(2, '0').toUpperCase()).join(':');
let dir: string;
let file: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'sync-trust-')); file = join(dir, 'sync-trust.json'); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('SyncTrustStore', () => {
  it('has no pins without a file', () => {
    expect(new SyncTrustStore(file).get('sync.example.net')).toBeUndefined();
  });

  it('stores and reads pins per lowercase host, and persists them', () => {
    const store = new SyncTrustStore(file);
    store.set('Sync.Example.NET', fp(1), 10);
    expect(store.get('sync.example.net')).toBe(fp(1));
    expect(store.get('SYNC.example.net')).toBe(fp(1));
    expect(new SyncTrustStore(file).get('sync.example.net')).toBe(fp(1));
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, servers: [{ host: 'sync.example.net', fingerprint: fp(1), confirmedAt: 10 }] });
  });

  it('replaces the pin of a host', () => {
    const store = new SyncTrustStore(file);
    store.set('a.example', fp(1), 1); store.set('a.example', fp(2), 2);
    expect(store.get('a.example')).toBe(fp(2));
    expect(JSON.parse(readFileSync(file, 'utf8')).servers).toHaveLength(1);
  });

  it('evicts the oldest pin beyond the limit', () => {
    const store = new SyncTrustStore(file);
    for (let i = 0; i < MAX_SYNC_PINS + 1; i++) store.set(`h${i}.example`, fp(i), 100 + i);
    expect(store.get('h0.example')).toBeUndefined();
    expect(store.get('h1.example')).toBe(fp(1));
    expect(store.get(`h${MAX_SYNC_PINS}.example`)).toBe(fp(MAX_SYNC_PINS));
  });

  it.each([
    ['not json', '{nope'],
    ['wrong version', JSON.stringify({ version: 2, servers: [] })],
    ['bad fingerprint', JSON.stringify({ version: 1, servers: [{ host: 'a.example', fingerprint: 'sha256/abc', confirmedAt: 1 }] })],
    ['uppercase host', JSON.stringify({ version: 1, servers: [{ host: 'A.example', fingerprint: fp(1), confirmedAt: 1 }] })],
    ['negative time', JSON.stringify({ version: 1, servers: [{ host: 'a.example', fingerprint: fp(1), confirmedAt: -1 }] })],
    ['extra key', JSON.stringify({ version: 1, servers: [], x: 1 })],
    ['too many', JSON.stringify({ version: 1, servers: Array.from({ length: MAX_SYNC_PINS + 1 }, (_, i) => ({ host: `h${i}.example`, fingerprint: fp(i), confirmedAt: i })) })],
  ])('treats a broken file (%s) as no pins', (_name, content) => {
    writeFileSync(file, content);
    expect(new SyncTrustStore(file).get('a.example')).toBeUndefined();
  });

  it('writes atomically and leaves no temporary file', () => {
    new SyncTrustStore(file).set('a.example', fp(1), 1);
    expect(readdirSync(dir)).toEqual(['sync-trust.json']);
  });

  it('throws on a write failure and keeps the old pin in memory unchanged', () => {
    const store = new SyncTrustStore(join(dir, 'missing', 'sync-trust.json'));
    expect(() => store.set('a.example', fp(1), 1)).toThrow();
    expect(store.get('a.example')).toBeUndefined();
  });
});

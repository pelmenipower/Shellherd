import { describe, expect, it } from 'vitest';
import { changePaths, newBatchId, parseArgs, readBatch, slugify } from './new-change.mjs';

const UUID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';

describe('slugify', () => {
  it('lowercases, folds umlauts and joins words with dashes', () => {
    expect(slugify('Ordner Farben & Symbole')).toBe('ordner-farben-symbole');
    expect(slugify('Größe ändern')).toBe('groesse-aendern');
    expect(slugify('  --a  b--  ')).toBe('a-b');
  });
  it('rejects an empty result', () => {
    expect(() => slugify('!!!')).toThrow();
  });
});

describe('readBatch', () => {
  it('trims the file content', () => {
    expect(readBatch('2026-12\r\n')).toBe('2026-12');
  });
  it('rejects anything that cannot be a branch segment', () => {
    for (const bad of ['', ' ', '2026/12', 'a b', '..']) expect(() => readBatch(bad)).toThrow();
  });
});

describe('changePaths', () => {
  it('derives branch, ledger and spec names from batch, type, topic and uuid', () => {
    expect(changePaths({ batch: '2026-12', type: 'feature', topic: 'ordner-farben', uuid: UUID })).toEqual({
      id: '3f2a9c1e',
      uuid: UUID,
      branch: 'claude/2026-12/feature/3f2a9c1e-ordner-farben',
      ledger: '.superpowers/sdd/2026-12/3f2a9c1e-ordner-farben/progress.md',
      specPrefix: 'docs/superpowers/specs/2026-12/3f2a9c1e-ordner-farben',
    });
  });
  it('accepts only the documented types', () => {
    for (const type of ['feature', 'fix', 'refactor', 'docs']) expect(changePaths({ batch: 'b', type, topic: 't', uuid: UUID }).branch).toBe(`claude/b/${type}/3f2a9c1e-t`);
    expect(() => changePaths({ batch: 'b', type: 'chore', topic: 't', uuid: UUID })).toThrow();
  });
  it('rejects a malformed uuid', () => {
    expect(() => changePaths({ batch: 'b', type: 'fix', topic: 't', uuid: 'abc' })).toThrow();
  });
});

describe('special prefixes', () => {
  it('puts a hotfix outside the batch', () => {
    expect(changePaths({ batch: '2026-12', type: 'hotfix', topic: 'crash', uuid: UUID })).toMatchObject({
      branch: 'claude/hotfix/3f2a9c1e-crash',
      ledger: '.superpowers/sdd/hotfix/3f2a9c1e-crash/progress.md',
    });
  });
  it('files next-batch work under next', () => {
    expect(changePaths({ batch: '2026-12', type: 'feature', topic: 'x', uuid: UUID, next: true }).branch).toBe('claude/next/feature/3f2a9c1e-x');
  });
});

describe('parseArgs', () => {
  it('reads type, title and flags', () => {
    expect(parseArgs(['fix', 'Absturz', '--write', '--next'])).toEqual({ type: 'fix', title: 'Absturz', write: true, next: true });
    expect(parseArgs(['docs', 'Doku'])).toEqual({ type: 'docs', title: 'Doku', write: false, next: false });
  });
  it('rejects unknown or missing arguments instead of ignoring them', () => {
    expect(() => parseArgs(['fix', 'Absturz', '--wrte'])).toThrow();
    expect(() => parseArgs(['fix'])).toThrow();
  });
});

describe('newBatchId', () => {
  it('is a short UUID: the first 8 hex digits of a v4 UUID', () => {
    expect(newBatchId('7c1e2f9a-1b2c-4d3e-8f4a-5b6c7d8e9f0a')).toBe('7c1e2f9a');
    expect(readBatch(newBatchId())).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('parseArgs cut', () => {
  it('accepts cut alone and nothing else with it', () => {
    expect(parseArgs(['cut'])).toEqual({ cut: true });
    expect(() => parseArgs(['cut', 'x'])).toThrow();
  });
});

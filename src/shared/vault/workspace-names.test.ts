import { beforeEach, describe, expect, it } from 'vitest';
import { setFormatLocale } from '../format';
import type { Workspace } from './types';
import {
  WORKSPACE_NAME_MAX,
  checkWorkspaceName,
  duplicateWorkspaceGroups,
  duplicateWorkspaceIds,
  findWorkspacesByName,
  normalizeWorkspaceName,
  sortWorkspaces,
  uniqueCopyName,
  workspaceNameKey,
} from './workspace-names';

const ws = (id: string, name: string): Workspace => ({ id, name, layout: { tabs: [] } }) as unknown as Workspace;
const label = (name: string, i: number) => (i === 1 ? `${name} Kopie` : `${name} Kopie ${i}`);

beforeEach(() => setFormatLocale('de-DE'));

describe('normalize and key', () => {
  it('collapses whitespace and trims', () => {
    expect(normalizeWorkspaceName('  a \t b ')).toBe('a b');
  });
  it('normalizes to NFC', () => {
    expect(normalizeWorkspaceName('é')).toBe('é');
    expect(normalizeWorkspaceName('é')).toBe('é');
  });
  it('folds case so dev, DEV and " Dev " meet', () => {
    expect(workspaceNameKey('dev')).toBe(workspaceNameKey('DEV'));
    expect(workspaceNameKey(' Dev ')).toBe(workspaceNameKey('dev'));
  });
});

describe('findWorkspacesByName', () => {
  const list = [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')];
  it('returns all matches in order', () => {
    expect(findWorkspacesByName(list, ' Dev ').map((w) => w.id)).toEqual(['1', '2']);
  });
  it('honours exceptId', () => {
    expect(findWorkspacesByName(list, 'dev', '1').map((w) => w.id)).toEqual(['2']);
  });
});

describe('checkWorkspaceName', () => {
  const list = [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')];
  it('requires a name', () => {
    expect(checkWorkspaceName(list, '')).toEqual({ ok: false, error: 'required' });
    expect(checkWorkspaceName(list, '  ')).toEqual({ ok: false, error: 'required' });
  });
  it('counts code points', () => {
    expect(WORKSPACE_NAME_MAX).toBe(60);
    expect(checkWorkspaceName([], 'a'.repeat(60))).toEqual({ ok: true, name: 'a'.repeat(60) });
    expect(checkWorkspaceName([], 'a'.repeat(61))).toEqual({ ok: false, error: 'tooLong' });
    expect(checkWorkspaceName([], '😀'.repeat(60)).ok).toBe(true);
    expect(checkWorkspaceName([], '😀'.repeat(61))).toEqual({ ok: false, error: 'tooLong' });
  });
  it('reports all matches', () => {
    const r = checkWorkspaceName(list, 'dev');
    expect(r.ok).toBe(false);
    if (!r.ok && r.error === 'exists') expect(r.matches.map((w) => w.id)).toEqual(['1', '2']);
    else throw new Error('expected exists');
  });
  it('allows a case-only rename of itself', () => {
    expect(checkWorkspaceName([ws('1', 'dev')], 'Dev', '1')).toEqual({ ok: true, name: 'Dev' });
  });
  it('returns the normalized name', () => {
    expect(checkWorkspaceName(list, '  neu   x ')).toEqual({ ok: true, name: 'neu x' });
  });
  it('checks tooLong before exists', () => {
    expect(checkWorkspaceName([ws('1', 'x'.repeat(61))], 'x'.repeat(61))).toEqual({ ok: false, error: 'tooLong' });
  });
});

describe('duplicates', () => {
  const list = [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')];
  it('finds ids', () => {
    expect([...duplicateWorkspaceIds(list)].sort()).toEqual(['1', '2']);
  });
  it('groups them', () => {
    const groups = duplicateWorkspaceGroups(list);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((w) => w.id)).toEqual(['1', '2']);
  });
  it('is empty without duplicates', () => {
    expect(duplicateWorkspaceIds([ws('1', 'a'), ws('2', 'b')]).size).toBe(0);
    expect(duplicateWorkspaceGroups([ws('1', 'a')])).toEqual([]);
  });
});

describe('sortWorkspaces', () => {
  it('sorts naturally and case-insensitively, without mutation', () => {
    const input = [ws('1', 'ws10'), ws('2', 'ws2'), ws('3', 'C'), ws('4', 'b'), ws('5', 'dev'), ws('6', 'DEV')];
    const copy = [...input];
    const out = sortWorkspaces(input);
    expect(out.map((w) => w.id)).toEqual(['4', '3', '5', '6', '2', '1']);
    expect(input).toEqual(copy);
    expect(out).not.toBe(input);
  });
  it('keeps array order for ties', () => {
    expect(sortWorkspaces([ws('1', 'DEV'), ws('2', 'dev')]).map((w) => w.id)).toEqual(['1', '2']);
  });
});

describe('uniqueCopyName', () => {
  it('uses the first label', () => {
    expect(uniqueCopyName([ws('1', 'dev')], 'dev', label)).toBe('dev Kopie');
  });
  it('skips taken names case-insensitively', () => {
    expect(uniqueCopyName([ws('1', 'dev'), ws('2', 'DEV KOPIE')], 'dev', label)).toBe('dev Kopie 2');
  });
  it('truncates a long base to 60 code points', () => {
    const base = 'x'.repeat(70);
    const name = uniqueCopyName([ws('1', base)], base, label);
    expect([...name].length).toBeLessThanOrEqual(60);
    expect(name.endsWith(' Kopie')).toBe(true);
  });
  it('truncates emoji bases by code point', () => {
    const base = `${'a'.repeat(50)} ${'😀'.repeat(20)}`;
    const name = uniqueCopyName([], base, label);
    expect([...name].length).toBeLessThanOrEqual(60);
  });
});

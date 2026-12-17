import { describe, expect, it } from 'vitest';
import type { Workspace, WorkspaceLayout } from '../../shared/vault/types';
import {
  RECENT_WORKSPACES_MAX, forgetRecentWorkspace, isWorkspaceDirty, readRecentWorkspaces, recentWorkspaces,
  recentWorkspacesKey, rememberRecentWorkspace, sameWorkspaceViews, savableTabCount, type RecentStorage
} from './workspace-state';

const pane = (...ids: string[]): WorkspaceLayout => ({ type: 'pane', connectionIds: ids });
const split = (first: WorkspaceLayout, second: WorkspaceLayout, ratio = 0.5): WorkspaceLayout =>
  ({ type: 'split', direction: 'horizontal', ratio, first, second });
const ws = (id: string, layout: WorkspaceLayout, views?: Workspace['views']): Workspace => ({ id, name: id, layout, views });

function memStorage(initial: Record<string, string> = {}): RecentStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
}

describe('savableTabCount', () => {
  it('counts a single pane', () => expect(savableTabCount({ layout: pane('a', 'b') })).toBe(2));
  it('sums over split panes', () => expect(savableTabCount({ layout: split(pane('a'), split(pane('b'), pane('c', 'd'))) })).toBe(4));
  it('uses views instead of layout when present', () => {
    expect(savableTabCount({ layout: pane('a'), views: [{ name: 'x', layout: pane('a') }, { name: 'y', layout: pane('b', 'c') }] })).toBe(3);
  });
  it('is 0 for empty panes', () => expect(savableTabCount({ layout: pane() })).toBe(0));
});

describe('sameWorkspaceViews', () => {
  it('ignores key order', () => {
    const a = { layout: { type: 'pane', connectionIds: ['a'] } as WorkspaceLayout };
    const b = { layout: { connectionIds: ['a'], type: 'pane' } as WorkspaceLayout };
    expect(sameWorkspaceViews(a, b)).toBe(true);
  });
  it('treats undefined properties as missing', () => {
    const a = { layout: { type: 'pane', connectionIds: ['a'], activeConnectionId: undefined } as WorkspaceLayout };
    expect(sameWorkspaceViews(a, { layout: pane('a') })).toBe(true);
  });
  it('detects a different ratio', () => {
    expect(sameWorkspaceViews({ layout: split(pane('a'), pane('b'), 0.5) }, { layout: split(pane('a'), pane('b'), 0.6) })).toBe(false);
  });
  it('detects array order', () => expect(sameWorkspaceViews({ layout: pane('a', 'b') }, { layout: pane('b', 'a') })).toBe(false));
  it('distinguishes missing from present views', () => {
    expect(sameWorkspaceViews({ layout: pane('a') }, { layout: pane('a'), views: [{ name: 'x', layout: pane('a') }] })).toBe(false);
  });
  it('treats equal views as same', () => {
    const views = [{ name: 'x', layout: pane('a') }];
    expect(sameWorkspaceViews({ layout: pane('a'), views }, { layout: pane('a'), views: structuredClone(views) })).toBe(true);
  });
});

describe('isWorkspaceDirty', () => {
  it('is false without a stored workspace', () => expect(isWorkspaceDirty(undefined, { layout: pane('a') })).toBe(false));
  it('is false with 0 tabs', () => expect(isWorkspaceDirty(ws('w', pane('a')), { layout: pane() })).toBe(false));
  it('is false when equal', () => expect(isWorkspaceDirty(ws('w', pane('a')), { layout: pane('a') })).toBe(false));
  it('is true when changed', () => expect(isWorkspaceDirty(ws('w', pane('a')), { layout: pane('a', 'b') })).toBe(true));
});

describe('recent workspaces', () => {
  it('builds the key', () => expect(recentWorkspacesKey('vault_1-A')).toBe('shellherd.recentWorkspaces.vault_1-A'));
  it('rejects unsafe vault ids', () => {
    for (const id of ['', 'a b', 'a/b', 'ä', 'x'.repeat(65)]) expect(recentWorkspacesKey(id)).toBeNull();
    expect(readRecentWorkspaces(memStorage(), 'a b')).toEqual([]);
    const s = memStorage();
    expect(rememberRecentWorkspace(s, 'a b', 'w1')).toEqual([]);
    expect(s.data).toEqual({});
  });
  it('keeps MRU order, dedupes and cuts to the maximum', () => {
    const s = memStorage();
    for (const id of ['a', 'b', 'c', 'd']) rememberRecentWorkspace(s, 'v', id);
    expect(RECENT_WORKSPACES_MAX).toBe(3);
    expect(readRecentWorkspaces(s, 'v')).toEqual(['d', 'c', 'b']);
    expect(rememberRecentWorkspace(s, 'v', 'b')).toEqual(['b', 'd', 'c']);
    expect(JSON.parse(s.data['shellherd.recentWorkspaces.v'])).toEqual(['b', 'd', 'c']);
  });
  it('returns [] for broken JSON, non-arrays and null storage', () => {
    expect(readRecentWorkspaces(memStorage({ 'shellherd.recentWorkspaces.v': '{oops' }), 'v')).toEqual([]);
    expect(readRecentWorkspaces(memStorage({ 'shellherd.recentWorkspaces.v': '{"a":1}' }), 'v')).toEqual([]);
    expect(readRecentWorkspaces(null, 'v')).toEqual([]);
    expect(rememberRecentWorkspace(null, 'v', 'a')).toEqual([]);
    expect(forgetRecentWorkspace(null, 'v', 'a')).toEqual([]);
  });
  it('drops unsafe entries and limits on read', () => {
    const raw = JSON.stringify(['a', 5, 'my workspace', '', 'b', null, 'c', 'd']);
    expect(readRecentWorkspaces(memStorage({ 'shellherd.recentWorkspaces.v': raw }), 'v')).toEqual(['a', 'b', 'c']);
  });
  it('ignores unsafe workspace ids on remember', () => {
    const s = memStorage();
    expect(rememberRecentWorkspace(s, 'v', 'Mein Workspace')).toEqual([]);
    expect(s.data).toEqual({});
  });
  it('never throws when setItem throws', () => {
    const s: RecentStorage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(() => rememberRecentWorkspace(s, 'v', 'a')).not.toThrow();
    expect(() => forgetRecentWorkspace(s, 'v', 'a')).not.toThrow();
  });
  it('never throws when getItem throws', () => {
    const s: RecentStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(readRecentWorkspaces(s, 'v')).toEqual([]);
  });
  it('forgets an id', () => {
    const s = memStorage();
    for (const id of ['a', 'b']) rememberRecentWorkspace(s, 'v', id);
    expect(forgetRecentWorkspace(s, 'v', 'b')).toEqual(['a']);
    expect(readRecentWorkspaces(s, 'v')).toEqual(['a']);
  });
  it('recentWorkspaces filters deleted ids and keeps ID order', () => {
    const all = [ws('a', pane('x')), ws('b', pane('x')), ws('c', pane('x'))];
    expect(recentWorkspaces(all, ['c', 'gone', 'a']).map(item => item.id)).toEqual(['c', 'a']);
  });
});

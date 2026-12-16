import { describe, expect, it } from 'vitest';
import type { VaultSettings } from '../../shared/vault/types';
import { DEFAULT_TREE_ACTIONS, TREE_ACTION_GROUPS } from './tree-actions';
import { addQuick, doubleClickOptions, dropIndex, draftFromSettings, moveQuick, quickCandidates, removeQuick, resetGroup, settingsFromDraft } from './tree-actions-draft';

const settings = { autoLockMinutes: 5, confirmBeforeClosingSession: true } as unknown as VaultSettings;

describe('tree actions draft', () => {
  it('starts from the defaults and covers all six groups', () => {
    const draft = draftFromSettings(undefined);
    expect(Object.keys(draft).sort()).toEqual([...TREE_ACTION_GROUPS].sort());
    expect(draft.ssh).toEqual(DEFAULT_TREE_ACTIONS.ssh);
  });
  it('reads stored bindings', () => {
    const draft = draftFromSettings({ ...settings, treeActions: { ssh: { doubleClick: 'files', quick: ['docker'] } } });
    expect(draft.ssh).toEqual({ doubleClick: 'files', quick: ['docker'] });
    expect(draft.rdp).toEqual(DEFAULT_TREE_ACTIONS.rdp);
  });
  it('offers double-click options per group, none last', () => {
    const ssh = doubleClickOptions('ssh');
    expect(ssh).toEqual(expect.arrayContaining(['connect', 'files', 'toggle', 'edit', 'none']));
    expect(ssh).not.toContain('rename');
    expect(ssh[ssh.length - 1]).toBe('none');
    expect(doubleClickOptions('folder')).not.toContain('files');
  });
  it('lists quick candidates not yet chosen, never none', () => {
    const candidates = quickCandidates('ssh', ['connect', 'files']);
    expect(candidates).not.toContain('connect');
    expect(candidates).not.toContain('none');
    expect(candidates).toContain('docker');
  });
  it('adds without duplicates, removes and moves with clamping', () => {
    expect(addQuick(['connect'], 'files')).toEqual(['connect', 'files']);
    expect(addQuick(['connect'], 'connect')).toEqual(['connect']);
    expect(removeQuick(['a', 'b', 'c'] as never, 1)).toEqual(['a', 'c']);
    expect(removeQuick(['connect'], 5)).toEqual(['connect']);
    expect(moveQuick(['connect', 'files', 'edit'], 0, 2)).toEqual(['files', 'edit', 'connect']);
    expect(moveQuick(['connect', 'files', 'edit'], 2, -4)).toEqual(['edit', 'connect', 'files']);
    expect(moveQuick(['connect', 'files', 'edit'], 0, 9)).toEqual(['files', 'edit', 'connect']);
    expect(moveQuick(['connect', 'files'], 1, 1)).toEqual(['connect', 'files']);
  });
  it('resets only one group', () => {
    const draft = draftFromSettings({ ...settings, treeActions: { ssh: { doubleClick: 'files', quick: [] }, rdp: { doubleClick: 'none', quick: [] } } });
    const next = resetGroup(draft, 'ssh');
    expect(next.ssh).toEqual(DEFAULT_TREE_ACTIONS.ssh);
    expect(next.rdp).toEqual({ doubleClick: 'none', quick: [] });
    expect(draft.ssh.doubleClick).toBe('files');
  });
  it('saves an untouched draft as the input and drops default groups', () => {
    expect(settingsFromDraft(settings, draftFromSettings(settings))).toEqual(settings);
    expect('treeActions' in settingsFromDraft(settings, draftFromSettings(settings))).toBe(false);
    const draft = draftFromSettings(settings);
    const changed = settingsFromDraft(settings, { ...draft, ssh: { doubleClick: 'files', quick: ['connect', 'docker', 'edit'] } });
    expect(changed.treeActions).toEqual({ ssh: { doubleClick: 'files', quick: ['connect', 'docker', 'edit'] } });
    const back = settingsFromDraft(changed, resetGroup(draftFromSettings(changed), 'ssh'));
    expect(back.treeActions).toBeUndefined();
  });
});

describe('settingsFromDraft with an initial draft', () => {
  const stored = { ...settings, treeActions: { rdp: { doubleClick: 'connect', quick: ['connect', 'futureAction'] }, ssh: { doubleClick: 'files', quick: ['connect'] } } } as unknown as VaultSettings;
  it('keeps untouched groups verbatim, including ids unknown to this version', () => {
    const initial = draftFromSettings(stored);
    const saved = settingsFromDraft(stored, { ...initial, ssh: { doubleClick: 'connect', quick: ['connect', 'edit'] } }, initial);
    expect(saved.treeActions?.rdp).toEqual({ doubleClick: 'connect', quick: ['connect', 'futureAction'] });
    expect(saved.treeActions?.ssh).toEqual({ doubleClick: 'connect', quick: ['connect', 'edit'] });
  });
  it('writes a group that was reset to the default', () => {
    const initial = draftFromSettings(stored);
    const saved = settingsFromDraft(stored, resetGroup(initial, 'ssh'), initial);
    expect(saved.treeActions?.ssh).toBeUndefined();
    expect(saved.treeActions?.rdp).toBeDefined();
  });
});

describe('dropIndex', () => {
  it('maps a drop position to the moveQuick target', () => {
    expect(dropIndex(0, 2, 'before')).toBe(1);
    expect(dropIndex(0, 2, 'after')).toBe(2);
    expect(dropIndex(3, 1, 'before')).toBe(1);
    expect(dropIndex(3, 1, 'after')).toBe(2);
  });
  it('leaves the order unchanged when dropping on itself or its neighbour gap', () => {
    expect(dropIndex(1, 1, 'before')).toBe(1);
    expect(dropIndex(1, 1, 'after')).toBe(1);
    expect(dropIndex(1, 2, 'before')).toBe(1);
    expect(dropIndex(2, 1, 'after')).toBe(2);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { FolderNode } from '../../shared/vault/types';
import { applyFolderEdit } from './folder-edit';

const plain: FolderNode = { id: 'f1', type: 'folder', name: 'Prod', children: [] };

describe('applyFolderEdit', () => {
  it('drops default icon, empty colour and empty comment', () => {
    const styled: FolderNode = { ...plain, comment: 'x', icon: 'star', color: '#60a5fa' };
    const result = applyFolderEdit(styled, { name: 'Prod', comment: '', icon: 'folder', color: '' });
    expect(Object.keys(result)).not.toContain('icon');
    expect(Object.keys(result)).not.toContain('color');
    expect(Object.keys(result)).not.toContain('comment');
  });
  it('saves an unstyled folder byte-identically', () => {
    expect(JSON.stringify(applyFolderEdit(plain, { name: 'Prod', comment: '', icon: 'folder', color: '' }))).toBe(JSON.stringify(plain));
  });
  it('keeps icon and colour and trims name and comment', () => {
    const result = applyFolderEdit(plain, { name: '  Neu ', comment: ' c ', icon: 'star', color: '#60a5fa' });
    expect(result).toMatchObject({ name: 'Neu', comment: 'c', icon: 'star', color: '#60a5fa' });
  });
  it('keeps the children reference', () => {
    const children = [{ id: 'c', type: 'folder', name: 'c', children: [] } as FolderNode];
    expect(applyFolderEdit({ ...plain, children }, { name: 'Prod', comment: '', icon: 'folder', color: '' }).children).toBe(children);
  });
});

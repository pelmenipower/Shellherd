import { describe, expect, it } from 'vitest';
import type { VaultNode } from '../../shared/vault/types';
import { newTargetFolder } from './new-target';

const conn = (id: string): VaultNode => ({ id, type: 'connection', name: id, protocol: 'ssh', host: 'h', port: 22, username: 'u' } as unknown as VaultNode);
const nodes: VaultNode[] = [
  { id: 'f1', type: 'folder', name: 'F1', children: [conn('c1')] },
  conn('c2'),
];

describe('newTargetFolder', () => {
  it('returns the selected folder', () => expect(newTargetFolder(nodes, 'f1')).toBe('f1'));
  it('returns the parent folder of a selected connection', () => expect(newTargetFolder(nodes, 'c1')).toBe('f1'));
  it('returns the root for a connection in the root', () => expect(newTargetFolder(nodes, 'c2')).toBe(''));
  it('returns the root without selection', () => expect(newTargetFolder(nodes, null)).toBe(''));
  it('returns undefined for an unknown selection', () => expect(newTargetFolder(nodes, 'gone')).toBeUndefined());
});

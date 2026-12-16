import type { VaultNode } from '../../shared/vault/types';
import { findNode } from './vault-selection';
import { parentFolderId } from './connection-form';

/** Folder for "Neu": selected folder; parent of a selected connection ('' = root); '' without selection; undefined if the selection is gone. */
export function newTargetFolder(nodes: VaultNode[], selectedNodeId: string | null): string | undefined {
  if (selectedNodeId === null) return '';
  const node = findNode(nodes, selectedNodeId);
  if (!node) return undefined;
  return node.type === 'folder' ? node.id : parentFolderId(nodes, node.id);
}

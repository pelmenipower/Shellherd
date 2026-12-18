import { AppError } from '../../shared/errors';
import { connectionTarget } from '../../shared/vault/connection-delta';
import { removeConnectionsFromLayout } from '../../shared/vault/mutations';
import type { ConnectionNode, FolderNode, Vault, VaultNode, WorkspaceLayout, WorkspaceWindow } from '../../shared/vault/types';

/** `device` counts restored device areas at root, folders and workspaces; connections count in `nodes`. */
export interface LocalPartsMerge { vault: Vault; toolbar: number; windows: number; nodes: number; device: number; skipped: number }

type Loose = Record<string, unknown>;
const MAX_TOOLBAR_ITEMS = 64;
const PLAIN_FIELDS = ['workingDirectory', 'autoUpload', 'login', 'forwards', 'containers', 'device'] as const;

function folders(nodes: VaultNode[], into = new Map<string, FolderNode>()): Map<string, FolderNode> {
  for (const node of nodes) {
    if (node.type === 'folder') { into.set(node.id, node); folders(node.children, into); }
  }
  return into;
}

/** Copies a missing `device` area from `from` to `to`; never overwrites. */
function fillDevice(to: { device?: unknown }, from: { device?: unknown }): number {
  if (to.device !== undefined || from.device === undefined) return 0;
  to.device = structuredClone(from.device);
  return 1;
}

function connections(nodes: VaultNode[], into = new Map<string, ConnectionNode>()): Map<string, ConnectionNode> {
  for (const node of nodes) {
    if (node.type === 'folder') connections(node.children, into);
    else into.set(node.id, node);
  }
  return into;
}

function layoutIds(layout: WorkspaceLayout, into = new Set<string>()): Set<string> {
  if (layout.type === 'split') { layoutIds(layout.first, into); layoutIds(layout.second, into); }
  else for (const id of layout.connectionIds) into.add(id);
  return into;
}

function prune(layout: WorkspaceLayout, known: Map<string, ConnectionNode>): WorkspaceLayout {
  return removeConnectionsFromLayout(layout, new Set([...layoutIds(layout)].filter(id => !known.has(id))));
}

function pruneWindows(windows: WorkspaceWindow[], known: Map<string, ConnectionNode>): WorkspaceWindow[] {
  return windows.map(window => ({
    ...window,
    layout: prune(window.layout, known),
    ...(window.views ? { views: window.views.map(view => ({ ...view, layout: prune(view.layout, known) })) } : {}),
  }));
}

const empty = (value: unknown): boolean => value === undefined || value === '';

/** Fills device-local gaps of `node` from `backup`; returns the number of fields filled. Never touches the target, `disabled` or other fields. */
function fillNode(node: Loose, backup: Loose): number {
  let filled = 0;
  for (const field of PLAIN_FIELDS) {
    if (node[field] === undefined && backup[field] !== undefined) { node[field] = structuredClone(backup[field]); filled++; }
  }
  const auth = node.authentication as Loose | undefined; const backupAuth = backup.authentication as Loose | undefined;
  if (auth?.method === 'privateKey' && backupAuth?.method === 'privateKey') {
    if (empty(auth.keyPath) && !empty(backupAuth.keyPath)) {
      auth.keyPath = backupAuth.keyPath; filled++;
      if (auth.passphrase === undefined && backupAuth.passphrase !== undefined) auth.passphrase = backupAuth.passphrase;
    }
  }
  const kube = node.kubeconfig as Loose | undefined; const backupKube = backup.kubeconfig as Loose | undefined;
  if (kube?.source === 'path' && backupKube?.source === 'path' && empty(kube.path) && !empty(backupKube.path)) { kube.path = backupKube.path; filled++; }
  const rdp = node.rdp as Loose | undefined; const backupRdp = backup.rdp as Loose | undefined;
  // Sync materializes a missing clipboard flag as false, so only a true value in the backup is a recoverable gap.
  if (rdp && backupRdp && rdp.clipboard === false && backupRdp.clipboard === true) { rdp.clipboard = true; filled++; }
  return filled;
}

/**
 * Brings back device-local parts that a sync dropped, taking from `backup` only what is missing in `current` (R-KS-8, K7).
 * Never new nodes, never `disabled`, never target data; nodes whose target differs are skipped.
 */
export function mergeLocalParts(current: Vault, backup: Vault): LocalPartsMerge {
  if (current.id !== backup.id) throw new AppError('core.backupOtherKey');
  const vault = structuredClone(current);
  const known = connections(vault.nodes);
  let toolbar = 0; let windows = 0; let nodes = 0; let device = 0; let skipped = 0;

  device += fillDevice(vault, backup);
  const oldFolders = folders(backup.nodes);
  for (const [id, folder] of folders(vault.nodes)) {
    const old = oldFolders.get(id);
    if (old) device += fillDevice(folder, old);
  }

  if (backup.toolbar) {
    const items = [...(vault.toolbar?.items ?? [])];
    const have = new Set(items.map(item => item.id));
    for (const item of backup.toolbar.items) {
      if (have.has(item.id) || items.length >= MAX_TOOLBAR_ITEMS) continue;
      if (item.connectionId !== undefined && !known.has(item.connectionId)) continue;
      items.push(structuredClone(item)); have.add(item.id); toolbar++;
    }
    if (toolbar > 0) vault.toolbar = { mode: vault.toolbar?.mode ?? backup.toolbar.mode, items };
  }

  for (const workspace of vault.workspaces) {
    const old = backup.workspaces.find(w => w.id === workspace.id);
    if (old) device += fillDevice(workspace, old);
    if (workspace.windows === undefined && old?.windows && old.windows.length > 0) {
      workspace.windows = pruneWindows(structuredClone(old.windows), known); windows += workspace.windows.length;
    }
  }

  const before = connections(backup.nodes);
  for (const [id, node] of known) {
    const old = before.get(id);
    if (!old) continue;
    const draft = structuredClone(node) as unknown as Loose;
    if (fillNode(draft, old as unknown as Loose) === 0) continue;
    if (connectionTarget(node) !== connectionTarget(old)) { skipped++; continue; }
    Object.assign(node, draft); nodes++;
  }
  return { vault, toolbar, windows, nodes, device, skipped };
}

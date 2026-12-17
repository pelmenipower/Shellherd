import type { Workspace, WorkspaceLayout, WorkspaceView } from '../../shared/vault/types';

export interface SavedWorkspaceViews { layout: WorkspaceLayout; views?: WorkspaceView[] }

function paneTabs(layout: WorkspaceLayout): number {
  return layout.type === 'pane' ? layout.connectionIds.length : paneTabs(layout.first) + paneTabs(layout.second);
}

/** Sum of connectionIds over all panes of `views ?? [layout]` (saved form: welcome, local container and kube popout tabs are already gone). */
export function savableTabCount(saved: SavedWorkspaceViews): number {
  const layouts = saved.views ?? [{ layout: saved.layout }];
  return layouts.reduce((sum, view) => sum + paneTabs(view.layout), 0);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const defined = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined);
    const ea = defined(a);
    const eb = defined(b);
    if (ea.length !== eb.length) return false;
    const rb = b as Record<string, unknown>;
    return ea.every(([key, value]) => key in rb && deepEqual(value, rb[key]));
  }
  return false;
}

/** Deep equality of [layout, views ?? null]; object key order and properties whose value is undefined do not matter; array order does. */
export function sameWorkspaceViews(a: SavedWorkspaceViews, b: SavedWorkspaceViews): boolean {
  return deepEqual([a.layout, a.views ?? null], [b.layout, b.views ?? null]);
}

/** stored !== undefined && savableTabCount(current) > 0 && !sameWorkspaceViews(stored, current). */
export function isWorkspaceDirty(stored: Workspace | undefined, current: SavedWorkspaceViews): boolean {
  return stored !== undefined && savableTabCount(current) > 0 && !sameWorkspaceViews(stored, current);
}

export type WorkspaceSaveResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'invalid'; error: 'required' | 'tooLong' }
  | { ok: false; reason: 'exists'; matches: Workspace[] }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'failed' };     // the App already showed the error notice

export const RECENT_WORKSPACES_MAX = 3;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isSafeId = (value: unknown): value is string => typeof value === 'string' && SAFE_ID.test(value);

/** 'shellherd.recentWorkspaces.' + vaultId, or null when vaultId is not /^[A-Za-z0-9_-]{1,64}$/. */
export function recentWorkspacesKey(vaultId: string): string | null {
  return isSafeId(vaultId) ? `shellherd.recentWorkspaces.${vaultId}` : null;
}

export type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** IDs, newest first; [] on null storage, bad key, bad JSON, non-array; drops entries that are not safe IDs; at most RECENT_WORKSPACES_MAX. */
export function readRecentWorkspaces(storage: RecentStorage | null, vaultId: string): string[] {
  const key = recentWorkspacesKey(vaultId);
  if (!storage || !key) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter(isSafeId))].slice(0, RECENT_WORKSPACES_MAX);
  } catch {
    return [];
  }
}

function write(storage: RecentStorage | null, vaultId: string, ids: string[]): void {
  const key = recentWorkspacesKey(vaultId);
  if (!storage || !key) return;
  try { storage.setItem(key, JSON.stringify(ids)); } catch { /* convenience only */ }
}

/** Moves workspaceId to the front (dedupe), cuts to RECENT_WORKSPACES_MAX, writes, returns the list; ignores unsafe IDs; never throws. */
export function rememberRecentWorkspace(storage: RecentStorage | null, vaultId: string, workspaceId: string): string[] {
  if (!storage || !recentWorkspacesKey(vaultId) || !isSafeId(workspaceId)) return readRecentWorkspaces(storage, vaultId);
  const ids = [workspaceId, ...readRecentWorkspaces(storage, vaultId).filter(id => id !== workspaceId)].slice(0, RECENT_WORKSPACES_MAX);
  write(storage, vaultId, ids);
  return ids;
}

/** Removes workspaceId, writes, returns the list; never throws. */
export function forgetRecentWorkspace(storage: RecentStorage | null, vaultId: string, workspaceId: string): string[] {
  const ids = readRecentWorkspaces(storage, vaultId).filter(id => id !== workspaceId);
  write(storage, vaultId, ids);
  return ids;
}

/** Workspaces for the IDs that still exist, in ID order. */
export function recentWorkspaces(workspaces: readonly Workspace[], ids: readonly string[]): Workspace[] {
  return ids.flatMap(id => workspaces.find(item => item.id === id) ?? []);
}

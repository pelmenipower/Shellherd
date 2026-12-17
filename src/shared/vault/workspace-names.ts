import type { Workspace } from './types';
import { compareText, foldCase } from '../format';

export const WORKSPACE_NAME_MAX = 60;

const length = (text: string): number => [...text].length;

/** NFC, every whitespace run to one space, trimmed. */
export function normalizeWorkspaceName(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** foldCase(normalizeWorkspaceName(name)); equal keys = same name. */
export function workspaceNameKey(name: string): string {
  return foldCase(normalizeWorkspaceName(name));
}

/** All workspaces whose key equals the key of `name`, except `exceptId`; in array order. */
export function findWorkspacesByName(workspaces: readonly Workspace[], name: string, exceptId?: string): Workspace[] {
  const key = workspaceNameKey(name);
  return workspaces.filter((w) => w.id !== exceptId && workspaceNameKey(w.name) === key);
}

export type WorkspaceNameCheck =
  | { ok: true; name: string }
  | { ok: false; error: 'required' | 'tooLong' }
  | { ok: false; error: 'exists'; matches: Workspace[] };

export function checkWorkspaceName(workspaces: readonly Workspace[], raw: string, exceptId?: string): WorkspaceNameCheck {
  const name = normalizeWorkspaceName(raw);
  if (!name) return { ok: false, error: 'required' };
  if (length(name) > WORKSPACE_NAME_MAX) return { ok: false, error: 'tooLong' };
  const matches = findWorkspacesByName(workspaces, name, exceptId);
  if (matches.length > 0) return { ok: false, error: 'exists', matches };
  return { ok: true, name };
}

function groupsByKey(workspaces: readonly Workspace[]): Workspace[][] {
  const map = new Map<string, Workspace[]>();
  for (const w of workspaces) {
    const key = workspaceNameKey(w.name);
    const group = map.get(key);
    if (group) group.push(w);
    else map.set(key, [w]);
  }
  return [...map.values()].filter((g) => g.length >= 2);
}

/** IDs of every workspace that shares its key with at least one other. */
export function duplicateWorkspaceIds(workspaces: readonly Workspace[]): Set<string> {
  return new Set(groupsByKey(workspaces).flat().map((w) => w.id));
}

/** Groups of size >= 2, members sorted like sortWorkspaces, groups ordered by their first member. */
export function duplicateWorkspaceGroups(workspaces: readonly Workspace[]): Workspace[][] {
  const groups = groupsByKey(workspaces).map((g) => sortWorkspaces(g));
  return groups.sort((a, b) => compareText(a[0].name, b[0].name));
}

/** New array; compareText on name, ties keep array order (stable). Never writes back. */
export function sortWorkspaces(workspaces: readonly Workspace[]): Workspace[] {
  return [...workspaces].sort((a, b) => compareText(a.name, b.name));
}

/** First free name label(base, 1), label(base, 2), …; result <= WORKSPACE_NAME_MAX code points. */
export function uniqueCopyName(
  workspaces: readonly Workspace[],
  sourceName: string,
  label: (name: string, index: number) => string,
): string {
  const base = normalizeWorkspaceName(sourceName);
  let candidate = '';
  for (let i = 1; i <= workspaces.length + 1; i++) {
    let b = base;
    candidate = label(b, i);
    while (length(candidate) > WORKSPACE_NAME_MAX && b.length > 0) {
      b = [...b].slice(0, -1).join('').trimEnd();
      candidate = label(b, i);
    }
    if (findWorkspacesByName(workspaces, candidate).length === 0) return candidate;
  }
  return candidate;
}

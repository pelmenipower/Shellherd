import { LOCAL_CONTAINER_HOST } from '../containers';
import type { VaultNode, Workspace, WorkspaceLayout } from './types';

/** How many names a manage row shows before "+ N more". */
export const WORKSPACE_CONNECTIONS_SHOWN = 6;

/** Local welcome tab id; mirrors WELCOME_HOST in renderer/terminal-tabs.ts. */
const WELCOME_HOST = 'welcome';

export interface WorkspaceConnection {
  id: string;
  /** null = no connection with this ID in the vault (deleted). */
  name: string | null;
}

function collectNames(nodes: readonly VaultNode[], names: Map<string, string>): void {
  for (const node of nodes) {
    if (node.type === 'folder') collectNames(node.children, names);
    else names.set(node.id, node.name);
  }
}

function layoutIds(layout: WorkspaceLayout, out: string[]): void {
  if (layout.type === 'split') {
    layoutIds(layout.first, out);
    layoutIds(layout.second, out);
  } else out.push(...layout.connectionIds);
}

/**
 * Connections of a saved workspace in tab order, each ID once:
 * views (or the single layout), then every window (its views or its layout);
 * inside a layout split.first before split.second, inside a pane connectionIds in order.
 * IDs that are no vault connection become name null, except the local special tabs
 * 'welcome' and LOCAL_CONTAINER_HOST, which are skipped.
 */
export function workspaceConnections(workspace: Pick<Workspace, 'layout' | 'views' | 'windows'>, nodes: readonly VaultNode[]): WorkspaceConnection[] {
  const names = new Map<string, string>();
  collectNames(nodes, names);
  const layouts = [
    ...(workspace.views?.map(view => view.layout) ?? [workspace.layout]),
    ...(workspace.windows ?? []).flatMap(window => window.views?.map(view => view.layout) ?? [window.layout])
  ];
  const ids: string[] = [];
  for (const layout of layouts) layoutIds(layout, ids);
  const seen = new Set<string>();
  const result: WorkspaceConnection[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const name = names.get(id);
    if (name === undefined && (id === WELCOME_HOST || id === LOCAL_CONTAINER_HOST)) continue;
    result.push({ id, name: name ?? null });
  }
  return result;
}

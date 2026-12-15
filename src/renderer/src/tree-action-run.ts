import type { VaultNode } from '../../shared/vault/types';
import { firstActiveAccessHost } from './cluster-form';
import { clusterTarget, treeActionState, treeBlockedText } from './tree-actions';
import type { TreeActionContext, TreeActionId } from './tree-actions';
import { disabledNotice, disabledTitle } from './vault-notices';

export interface TreeActionRunHandlers {
  /** The tree is locked (busy); nothing runs and nothing is announced. */
  busy: boolean;
  onConnect?: (id: string) => void;
  onOpenFiles?: (id: string) => void;
  onEdit?: (id: string) => void;
  beginRename: (node: VaultNode) => void;
  /** Opens the docker or podman view of a host. */
  onOpenView?: (id: string, kind: 'docker' | 'podman') => void;
  onOpenContainerView?: (id: string) => void;
  /** Discovers runtimes of a host; expands the host when it is collapsed. */
  runtimes: (id: string) => void;
  onSetupCluster?: (id: string) => void;
  onConnectAll?: (id: string) => void;
  toggleFolder: (id: string) => void;
  toggleHost: (id: string) => void;
  /** Info notice; body is optional. */
  notify: (title: string, body?: string) => void;
}

/** The only execution path of double-click, quick actions and the menu: state is checked now, not at render. */
export function runTreeAction(node: VaultNode, id: TreeActionId, ctx: TreeActionContext, h: TreeActionRunHandlers): void {
  if (h.busy) return;
  const state = treeActionState(id, node, ctx);
  if (state.kind === 'hidden') return;
  if (state.kind === 'blocked') {
    if (state.reason === 'disabled' && node.type === 'connection') h.notify(disabledTitle(), disabledNotice(node));
    else h.notify(treeBlockedText(state.reason));
    return;
  }
  switch (id) {
    case 'connect': h.onConnect?.(node.id); break;
    case 'files': h.onOpenFiles?.(node.id); break;
    case 'edit': h.onEdit?.(node.id); break;
    case 'rename': h.beginRename(node); break;
    case 'docker': case 'podman': h.onOpenView?.(node.id, id); break;
    case 'cluster': { const target = clusterTarget(ctx.nodes, node.id); if (target) h.onConnect?.(target.id); break; }
    case 'containers': h.onOpenContainerView?.(node.id); break;
    case 'runtimes': h.runtimes(node.id); break;
    case 'setupCluster': h.onSetupCluster?.(node.id); break;
    case 'accessHost': if (node.type === 'connection' && node.protocol === 'kubernetes') { const access = firstActiveAccessHost(ctx.nodes, node); if (access) h.onConnect?.(access.id); } break;
    case 'connectAll': h.onConnectAll?.(node.id); break;
    case 'toggle': if (node.type === 'folder') h.toggleFolder(node.id); else h.toggleHost(node.id); break;
    case 'none': break;
  }
}

/** Runs `run` for single clicks only; the repeat clicks of a double-click (detail > 1) are ignored. */
export function ignoreRepeatClick(event: { detail: number }, run: () => void): void {
  if (event.detail > 1) return;
  run();
}

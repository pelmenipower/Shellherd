import { createElement } from 'react';
import type { VaultNode, VaultSettings } from '../../shared/vault/types';
import { firstActiveAccessHost } from './cluster-form';
import type { ContextMenuEntry } from './components/ContextMenu';
import { TreeActionIcon } from './components/TreeActionIcon';
import { protocolLabel } from './connection-labels';
import { t } from './i18n';
import {
  clusterTarget, clustersVia, effectiveTreeActions, treeActionGroup, treeActionLabel, treeActionState, treeBlockedText, visibleQuickActions,
  type TreeActionContext, type TreeActionGroup, type TreeActionId,
} from './tree-actions';

export interface TreeMenuContext extends TreeActionContext {
  node: VaultNode;
  settings: VaultSettings | undefined;
}
export interface TreeMenuHandlers {
  /** Runs through VaultTree.runAction (state checked at execution). */
  run: (id: TreeActionId) => void;
  /** Opens one linked cluster (VaultTree: onConnect). */
  openCluster: (clusterId: string) => void;
  toggleDisabled?: () => void;
  remove?: () => void;
  openSettings?: (group: TreeActionGroup) => void;
  /** Folders only: opens the existing "Neu" menu bound to this folder at the menu position. */
  newIn?: () => void;
}

type Item = Extract<ContextMenuEntry, { kind: 'item' }>;

const OPEN_IDS: Record<TreeActionGroup, TreeActionId[]> = {
  ssh: ['connect', 'files'],
  sftp: ['connect'],
  rdp: ['connect'],
  local: ['connect'],
  kubernetes: ['connect', 'accessHost'],
  folder: ['connectAll'],
};

/** Context menu of a tree node (pure: builds entries, never calls a handler). */
export function treeMenuFor(ctx: TreeMenuContext, handlers: TreeMenuHandlers): ContextMenuEntry[] {
  const { node, settings } = ctx;
  const group = treeActionGroup(node);
  const disabled = node.type === 'connection' && Boolean(node.disabled);
  const doubleClick = effectiveTreeActions(settings, group).doubleClick;
  const bar = visibleQuickActions(node, settings, ctx);
  const inBar = new Set(bar);

  const hintFor = (id: TreeActionId, reason: string | undefined): string | undefined => {
    if (reason) return reason;
    if (id === 'rename') return 'F2';
    if (id === 'connect') return doubleClick === 'connect' ? t('vault:tree.connectHint') : 'Enter';
    if (id === doubleClick) return t('vault:tree.doubleClickHint');
    if (id === 'connectAll') return t('vault:tree.connectAllHint');
    if (id === 'accessHost' && node.type === 'connection' && node.protocol === 'kubernetes') return firstActiveAccessHost(ctx.nodes, node)?.name;
    return undefined;
  };
  const entry = (id: TreeActionId): Item | null => {
    if (inBar.has(id)) return null;
    const state = treeActionState(id, node, ctx);
    if (state.kind === 'hidden') return null;
    const reason = state.kind === 'blocked' ? treeBlockedText(state.reason) : undefined;
    const hint = hintFor(id, reason);
    return { kind: 'item', label: treeActionLabel(id, group), onSelect: () => handlers.run(id), ...(state.kind === 'blocked' ? { disabled: true } : {}), ...(hint ? { hint } : {}) };
  };
  const entries = (ids: TreeActionId[]): ContextMenuEntry[] => ids.map(entry).filter((e): e is Item => e !== null);

  const barItems = bar.map(id => {
    const state = treeActionState(id, node, ctx);
    return { label: treeActionLabel(id, group), icon: createElement(TreeActionIcon, { id }), onSelect: () => handlers.run(id),
      ...(state.kind === 'blocked' ? { blocked: treeBlockedText(state.reason) } : {}) };
  });

  const services: ContextMenuEntry[] = [];
  if (group === 'ssh' && !disabled) {
    const discovery = ctx.discovery;
    for (const id of ['docker', 'podman'] as const) {
      if (discovery?.status === 'ready' && discovery.result.runtimes.includes(id)) services.push(...entries([id]));
    }
    const skip = inBar.has('cluster') ? clusterTarget(ctx.nodes, node.id)?.id : undefined;
    for (const cluster of clustersVia(ctx.nodes, node.id)) {
      if (cluster.id === skip) continue;
      services.push({ kind: 'item', label: t('vault:tree.openCluster', { name: cluster.name }), onSelect: () => handlers.openCluster(cluster.id),
        ...(cluster.disabled ? { disabled: true, hint: t('vault:disabled') } : {}) });
    }
  }

  const manage: ContextMenuEntry[] = [...entries(['edit', 'rename'])];
  if (node.type === 'connection') {
    manage.push({ kind: 'item', label: disabled ? t('vault:tree.enable') : t('vault:tree.disable'), ...(disabled ? {} : { hint: t('vault:tree.disableHint') }),
      disabled: !handlers.toggleDisabled, onSelect: () => handlers.toggleDisabled?.() });
  }

  const groups: ContextMenuEntry[][] = [
    entries(OPEN_IDS[group]),
    services.length > 0 ? [{ kind: 'heading', label: t('vault:tree.groupServices') }, ...services] : [],
    group === 'ssh' ? entries(['runtimes', 'containers', 'setupCluster']) : [],
    node.type === 'folder' && handlers.newIn ? [{ kind: 'item', label: t('vault:tree.newIn', { name: node.name }), onSelect: () => handlers.newIn?.() }] : [],
    manage,
    handlers.openSettings ? [{ kind: 'item', label: t('vault:tree.treeSettings'), onSelect: () => handlers.openSettings?.(group) }] : [],
    [{ kind: 'item', label: t('vault:tree.deleteItem'), hint: t('common:keys.del'), disabled: !handlers.remove, onSelect: () => handlers.remove?.() }],
  ];

  const out: ContextMenuEntry[] = [{ kind: 'title', label: node.name, hint: node.type === 'folder' ? t('vault:tree.typeFolder') : protocolLabel(node.protocol) }];
  if (barItems.length > 0) out.push({ kind: 'bar', items: barItems });
  for (const list of groups) if (list.length > 0) out.push({ kind: 'separator' }, ...list);
  return out;
}

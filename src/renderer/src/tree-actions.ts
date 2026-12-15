import { isDirectKubeconfig } from '../../shared/vault/connections';
import type { KubernetesConnectionNode, TreeActionGroup, VaultNode, VaultSettings } from '../../shared/vault/types';
import { firstActiveAccessHost, flattenConnections } from './cluster-form';
import type { HostDiscovery } from './container-tree';
import { t } from './i18n';

export type { TreeActionGroup } from '../../shared/vault/types';

/** Ids are a contract (stored in the vault): only add, never rename or remove. */
export const TREE_ACTION_IDS = ['connect', 'files', 'edit', 'rename', 'docker', 'podman', 'cluster', 'containers',
  'runtimes', 'setupCluster', 'accessHost', 'connectAll', 'toggle', 'none'] as const;
export type TreeActionId = (typeof TREE_ACTION_IDS)[number];
export const TREE_ACTION_GROUPS = ['ssh', 'sftp', 'rdp', 'local', 'kubernetes', 'folder'] as const satisfies readonly TreeActionGroup[];

export interface TreeActionDef { id: TreeActionId; groups: readonly TreeActionGroup[]; quick: boolean; doubleClick: boolean }

const ALL_GROUPS = TREE_ACTION_GROUPS;
const def = (id: TreeActionId, groups: readonly TreeActionGroup[], quick = true, doubleClick = true): TreeActionDef => ({ id, groups, quick, doubleClick });

export const TREE_ACTIONS: Readonly<Record<TreeActionId, TreeActionDef>> = {
  connect: def('connect', ['ssh', 'sftp', 'rdp', 'local', 'kubernetes']),
  files: def('files', ['ssh']),
  edit: def('edit', ALL_GROUPS),
  rename: def('rename', ALL_GROUPS, true, false),
  docker: def('docker', ['ssh']),
  podman: def('podman', ['ssh']),
  cluster: def('cluster', ['ssh']),
  containers: def('containers', ['ssh']),
  runtimes: def('runtimes', ['ssh']),
  setupCluster: def('setupCluster', ['ssh']),
  accessHost: def('accessHost', ['kubernetes']),
  connectAll: def('connectAll', ['folder']),
  toggle: def('toggle', ['ssh', 'folder']),
  none: def('none', ALL_GROUPS, false, true),
};

export interface TreeActionBindingValue { doubleClick: TreeActionId; quick: TreeActionId[] }

export const DEFAULT_TREE_ACTIONS: Readonly<Record<TreeActionGroup, TreeActionBindingValue>> = {
  ssh: { doubleClick: 'connect', quick: ['connect', 'files', 'edit'] },
  sftp: { doubleClick: 'connect', quick: ['connect', 'edit'] },
  rdp: { doubleClick: 'connect', quick: ['connect', 'edit'] },
  local: { doubleClick: 'connect', quick: ['connect', 'edit'] },
  kubernetes: { doubleClick: 'connect', quick: ['connect', 'edit'] },
  folder: { doubleClick: 'toggle', quick: ['edit', 'rename'] },
};

export type TreeBlockedReason = 'disabled' | 'noDocker' | 'noPodman' | 'discoveryFailed' | 'noCluster' | 'noAccessHost';
export type TreeActionState = { kind: 'ready' } | { kind: 'blocked'; reason: TreeBlockedReason } | { kind: 'hidden' };

export interface TreeActionContext {
  nodes: VaultNode[];
  /** containers.state[node.id]; undefined = never checked (or no container support). */
  discovery: HostDiscovery | undefined;
  /** VaultTree got the containers prop (runtime entries and discovery offered). */
  containers: boolean;
  /** Tree search active: folders and hosts cannot expand. */
  searching: boolean;
  /** Ids whose handler prop is wired; others are 'hidden'. 'none' needs no entry. */
  wired: ReadonlySet<TreeActionId>;
}

export function treeActionGroup(node: VaultNode): TreeActionGroup {
  if (node.type === 'folder') return 'folder';
  switch (node.protocol) {
    case 'ssh': case 'sftp': case 'rdp': case 'kubernetes': return node.protocol;
    default: return 'local';
  }
}

/** Ids allowed in the group, in TREE_ACTION_IDS order. */
export function treeActionsFor(group: TreeActionGroup): TreeActionId[] {
  return TREE_ACTION_IDS.filter(id => TREE_ACTIONS[id].groups.includes(group));
}

const isId = (value: unknown): value is TreeActionId => typeof value === 'string' && (TREE_ACTION_IDS as readonly string[]).includes(value);

export function effectiveTreeActions(settings: VaultSettings | undefined, group: TreeActionGroup): TreeActionBindingValue {
  const fallback = DEFAULT_TREE_ACTIONS[group];
  const binding = settings?.treeActions?.[group];
  const stored = binding?.doubleClick;
  const doubleClick = isId(stored) && TREE_ACTIONS[stored].groups.includes(group) && TREE_ACTIONS[stored].doubleClick ? stored : fallback.doubleClick;
  if (!Array.isArray(binding?.quick)) return { doubleClick, quick: [...fallback.quick] };
  const quick: TreeActionId[] = [];
  for (const id of binding.quick) {
    if (isId(id) && TREE_ACTIONS[id].groups.includes(group) && TREE_ACTIONS[id].quick && !quick.includes(id)) quick.push(id);
  }
  return { doubleClick, quick };
}

/** Clusters (not direct kubeconfig) whose accessHosts contain sshId, in tree order. */
export function clustersVia(nodes: VaultNode[], sshId: string): KubernetesConnectionNode[] {
  return flattenConnections(nodes).filter((node): node is KubernetesConnectionNode =>
    node.protocol === 'kubernetes' && !isDirectKubeconfig(node.kubeconfig) && node.accessHosts.includes(sshId));
}

/** Target of the 'cluster' action: first enabled of clustersVia, else the first, else null. */
export function clusterTarget(nodes: VaultNode[], sshId: string): KubernetesConnectionNode | null {
  const clusters = clustersVia(nodes, sshId);
  return clusters.find(cluster => !cluster.disabled) ?? clusters[0] ?? null;
}

const READY: TreeActionState = { kind: 'ready' };
const HIDDEN: TreeActionState = { kind: 'hidden' };
const blocked = (reason: TreeBlockedReason): TreeActionState => ({ kind: 'blocked', reason });

export function treeActionState(id: TreeActionId, node: VaultNode, ctx: TreeActionContext): TreeActionState {
  if (!TREE_ACTIONS[id].groups.includes(treeActionGroup(node))) return HIDDEN;
  if (id !== 'none' && !ctx.wired.has(id)) return HIDDEN;
  const disabled = node.type === 'connection' && Boolean(node.disabled);
  switch (id) {
    case 'connect': case 'files': case 'setupCluster':
      return disabled ? blocked('disabled') : READY;
    case 'containers': case 'runtimes':
      if (!ctx.containers) return HIDDEN;
      return disabled ? blocked('disabled') : READY;
    case 'edit': case 'rename': case 'connectAll': case 'none':
      return READY;
    case 'docker': case 'podman': {
      if (!ctx.containers) return HIDDEN;
      if (disabled) return blocked('disabled');
      const discovery = ctx.discovery;
      if (!discovery || discovery.status === 'loading') return READY;
      if (discovery.status === 'error') return blocked('discoveryFailed');
      if (discovery.result.runtimes.includes(id)) return READY;
      return blocked(id === 'docker' ? 'noDocker' : 'noPodman');
    }
    case 'cluster':
      if (disabled) return blocked('disabled');
      return clustersVia(ctx.nodes, node.id).length === 0 ? blocked('noCluster') : READY;
    case 'accessHost':
      if (node.type !== 'connection' || node.protocol !== 'kubernetes' || isDirectKubeconfig(node.kubeconfig)) return HIDDEN;
      return firstActiveAccessHost(ctx.nodes, node) ? READY : blocked('noAccessHost');
    case 'toggle':
      if (ctx.searching) return HIDDEN;
      if (node.type === 'folder') return READY;
      return !ctx.containers || disabled ? HIDDEN : READY;
  }
}

/** Effective quick ids of the node's group without 'hidden' ones, in order; limit 2 for the row, undefined for the menu bar. */
export function visibleQuickActions(node: VaultNode, settings: VaultSettings | undefined, ctx: TreeActionContext, limit?: number): TreeActionId[] {
  const visible = effectiveTreeActions(settings, treeActionGroup(node)).quick.filter(id => treeActionState(id, node, ctx).kind !== 'hidden');
  return limit === undefined ? visible : visible.slice(0, limit);
}

/** New object; deletes the group when value equals the default, deletes treeActions when it becomes empty. Never mutates. */
export function withTreeActions(settings: VaultSettings, group: TreeActionGroup, value: TreeActionBindingValue): VaultSettings {
  const { treeActions, ...rest } = settings;
  const fallback = DEFAULT_TREE_ACTIONS[group];
  const isDefault = value.doubleClick === fallback.doubleClick && value.quick.length === fallback.quick.length
    && value.quick.every((id, index) => id === fallback.quick[index]);
  const { [group]: _removed, ...others } = treeActions ?? {};
  const next = isDefault ? others : { ...others, [group]: { doubleClick: value.doubleClick, quick: [...value.quick] } };
  return Object.keys(next).length === 0 ? rest : { ...rest, treeActions: next };
}

export function treeActionLabel(id: TreeActionId, group: TreeActionGroup): string {
  switch (id) {
    case 'connect': return group === 'ssh' ? t('vault:treeActions.connectSsh') : t('common:actions.connect');
    case 'files': return t('vault:tree.openFiles');
    case 'edit': return t('vault:treeActions.edit');
    case 'rename': return t('common:actions.rename');
    case 'docker': return t('vault:treeActions.docker');
    case 'podman': return t('vault:treeActions.podman');
    case 'cluster': return t('vault:treeActions.cluster');
    case 'containers': return t('vault:tree.openContainerView');
    case 'runtimes': return t('vault:tree.showRuntimes');
    case 'setupCluster': return t('vault:tree.setupCluster');
    case 'accessHost': return t('vault:tree.openAccessHost');
    case 'connectAll': return t('vault:tree.connectAll');
    case 'toggle': return t('vault:treeActions.toggle');
    case 'none': return t('vault:treeActions.none');
  }
}

export function treeBlockedText(reason: TreeBlockedReason): string {
  switch (reason) {
    case 'disabled': return t('vault:disabled');
    case 'noAccessHost': return t('vault:tree.noAccessHost');
    case 'noDocker': return t('vault:tree.blocked.noDocker');
    case 'noPodman': return t('vault:tree.blocked.noPodman');
    case 'discoveryFailed': return t('vault:tree.blocked.discoveryFailed');
    case 'noCluster': return t('vault:tree.blocked.noCluster');
  }
}

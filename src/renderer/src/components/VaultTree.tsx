import { protocolAvailable } from '../platform';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { NodeDropTarget } from '../../../shared/vault/mutations';
import type { ConnectionProtocol, TreeActionGroup, VaultNode, VaultSettings } from '../../../shared/vault/types';
import { searchVaultNodes } from '../vault-search';
import './navigation-ui.css';
import { ConnectionIcon } from './ConnectionIcon';
import { NEW_CONNECTION_KINDS } from '../../../shared/vault/connections';
import { connectionAddress, protocolLabel } from '../connection-labels';
import { useT } from '../i18n';
import { ContextMenu } from './ContextMenu';
import type { ContextMenuEntry } from './ContextMenu';
import { notify } from '../notice-store';
import { isKeyboardContextMenu, isMenuKey, markKeyMenu } from '../kube-menu-trigger';
import { effectiveTreeActions, treeActionGroup, treeActionLabel, treeActionState, treeBlockedText, visibleQuickActions } from '../tree-actions';
import { ignoreRepeatClick, runTreeAction } from '../tree-action-run';
import type { TreeActionContext, TreeActionId } from '../tree-actions';
import { treeMenuFor } from '../vault-tree-menu';
import { TreeActionIcon, TreeMoreIcon } from './TreeActionIcon';
import type { ContainerTreeProps } from '../container-tree';
import { ContainerChildren } from './ContainerChildren';
import { LOCAL_CONTAINER_HOST } from '../../../shared/containers';
import type { ViewKind } from '../../../shared/view-kind';
import type { ViewColor } from '../../../shared/vault/view-colors';

interface VaultTreeProps {
  nodes: VaultNode[];
  selectedNodeId: string | null;
  disabled: boolean;
  onSelect: (nodeId: string) => void;
  onConnect?: (nodeId: string) => void;
  onEdit?: (nodeId: string) => void;
  onRename?: (nodeId: string, name: string) => Promise<boolean>;
  /** parentId '' means the vault root. */
  onNewConnection?: (protocol: ConnectionProtocol, parentId: string) => void;
  /** Opens an SSH connection as file browser. */
  /** Opens an SSH connection as file browser; reuse focuses an open one. undefined/false = new tab. */
  onOpenFiles?: (id: string, reuse?: boolean) => void;
  /** Opens every connection in a folder. */
  onConnectAll?: (folderId: string) => void;
  /** Starts the Kubernetes cluster setup from an SSH connection that can reach the API server. */
  onSetupCluster?: (sshId: string) => void;
  /** Opens the container view of an SSH connection or of this computer (LOCAL_CONTAINER_HOST). */
  onOpenContainerView?: (hostId: string) => void;
  /** Flips the connection's disabled flag; disabled connections are greyed out and never opened. */
  onToggleDisabled?: (id: string) => void;
  onNewFolder?: (parentId: string) => void;
  /** Asks to delete a connection or folder (context menu and Del key); the caller confirms. */
  onDelete?: (nodeId: string) => void;
  /** Drag and drop: moves a connection or folder. */
  onMove?: (nodeId: string, target: NodeDropTarget) => void;
  /** Runtime entries and Proxmox guests below SSH connections; omitted hides them. */
  containers?: ContainerTreeProps;
  /** Edge colour per view kind for sub-entries; omitted shows no edge. */
  viewColors?: Record<ViewKind, ViewColor>;
  /** Vault settings; treeActions decides quick actions and double-click. Omitted = defaults. */
  settings?: VaultSettings;
  /** Context menu "Einstellungen…": opens the tree controls dialog for this group. */
  onOpenSettings?: (group: TreeActionGroup, nodeId?: string) => void;
  /** Folder menu "Neu in „X“…": opens the existing "Neu" menu bound to folderId at (x, y). */
  onNewIn?: (folderId: string, x: number, y: number) => void;
}

const NODE_MIME = 'application/x-shellherd-node';
type DropHint = { id: string | null; kind: 'before' | 'after' | 'into' };

function findTreeNode(nodes: VaultNode[], id: string): VaultNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.type === 'folder') { const found = findTreeNode(node.children, id); if (found) return found; }
  }
  return undefined;
}
const within = (node: VaultNode, id: string): boolean => node.id === id || (node.type === 'folder' && node.children.some(child => within(child, id)));
function Icon({ kind }: { kind: 'folder' | 'chevron' }) {
  const paths = { folder: 'M3 7V5h7l2 2h9v13H3V7Z', chevron: 'm9 5 7 7-7 7' };
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]} /></svg>;
}
export function VaultTree({ nodes, selectedNodeId, disabled, onSelect, onConnect, onEdit, onRename, onNewConnection, onNewFolder, onOpenFiles, onConnectAll, onToggleDisabled, onDelete, onMove, containers, onSetupCluster, onOpenContainerView, viewColors, settings, onOpenSettings, onNewIn }: VaultTreeProps) {
  const { t } = useT();
  const [menu, setMenu] = useState<{ x: number; y: number; node: VaultNode | null } | null>(null);
  // The element that opened the menu; focus returns to it when the menu closes and nothing else took the focus.
  const menuTrigger = useRef<HTMLElement | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
    const trigger = menuTrigger.current;
    menuTrigger.current = null;
    if (trigger) requestAnimationFrame(() => {
      const active = document.activeElement;
      if (trigger.isConnected && (!active || active === document.body)) trigger.focus();
    });
  }, []);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const searching = query.trim().length > 0;
  const [expandedHosts, setExpandedHosts] = useState<Set<string>>(new Set());
  const isHost = (node: VaultNode): boolean => Boolean(containers) && node.type === 'connection' && node.protocol === 'ssh' && !node.disabled && !searching;
  // Discovery starts outside the state updater: updaters may run during render or twice.
  const toggleHost = (id: string) => {
    const expanding = !expandedHosts.has(id);
    setExpandedHosts(current => {
      const next = new Set(current);
      if (expanding) next.add(id); else next.delete(id);
      return next;
    });
    // Every expand reloads; a cached list stays visible while it refreshes.
    if (expanding) containers?.onExpand(id);
  };
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const endDrag = (): void => { setDragging(null); setDropHint(null); };
  /** Folders take drops in their middle; the upper and lower edge of any row places before or after it. */
  const hintFor = (event: DragEvent, node: VaultNode): DropHint | null => {
    const moving = dragging ? findTreeNode(nodes, dragging) : undefined;
    if (!moving || within(moving, node.id)) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const position = (event.clientY - rect.top) / rect.height;
    if (node.type === 'folder' && position > 0.25 && position < 0.75) return { id: node.id, kind: 'into' };
    return { id: node.id, kind: position < 0.5 ? 'before' : 'after' };
  };
  const dropOn = (hint: DropHint | null): void => {
    const moving = dragging;
    endDrag();
    if (!moving || !hint || !onMove) return;
    onMove(moving, hint.kind === 'into' ? { kind: 'into', folderId: hint.id } : { kind: hint.kind, nodeId: hint.id! });
  };
  const rowDrag = (node: VaultNode) => onMove && !disabled && renaming !== node.id ? {
    draggable: true,
    onDragStart: (event: DragEvent) => { event.dataTransfer.setData(NODE_MIME, node.id); event.dataTransfer.effectAllowed = 'move'; setDragging(node.id); setMenu(null); },
    onDragEnd: endDrag,
    onDragOver: (event: DragEvent) => {
      if (!dragging) return;
      event.stopPropagation();
      const hint = hintFor(event, node);
      setDropHint(hint);
      if (hint) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }
    },
    onDrop: (event: DragEvent) => { event.preventDefault(); event.stopPropagation(); dropOn(hintFor(event, node)); },
  } : {};
  const hintClass = (node: VaultNode): string => dropHint?.id === node.id ? ` is-drop-${dropHint.kind}` : dragging === node.id ? ' is-dragging' : '';
  const toggle = (id: string) => setCollapsed(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const beginRename = (node: VaultNode) => {
    if (!onRename || disabled) return;
    setRenaming(node.id); setName(node.name); setError('');
  };
  const submitRename = async () => {
    if (!renaming || !onRename || saving || disabled) return;
    if (!name.trim()) { setError(t('vault:tree.nameRequired')); return; }
    setSaving(true); setError('');
    try {
      if (await onRename(renaming, name.trim())) setRenaming(null);
      else setError(t('vault:tree.renameFailed'));
    } catch { setError(t('vault:tree.renameFailed')); }
    finally { setSaving(false); }
  };
  const createEntries = (parentId: string, heading: string): ContextMenuEntry[] => [
    { kind: 'heading', label: heading },
    ...NEW_CONNECTION_KINDS.filter(item => item.planned || protocolAvailable(item.protocol)).map((item): ContextMenuEntry => item.planned
      ? { kind: 'item', label: protocolLabel(item.protocol), hint: t('common:planned'), disabled: true, onSelect: () => {} }
      : { kind: 'item', label: protocolLabel(item.protocol), disabled: !onNewConnection, onSelect: () => onNewConnection?.(item.protocol as ConnectionProtocol, parentId) }),
    { kind: 'separator' },
    { kind: 'item', label: t('vault:tree.newFolder'), disabled: !onNewFolder, onSelect: () => onNewFolder?.(parentId) },
  ];
  const rootEntries = (): ContextMenuEntry[] => [...createEntries('', t('vault:tree.newConnection')), ...(containers ? [{ kind: 'separator' as const },
    { kind: 'item' as const, label: t('vault:tree.findRuntimes'), onSelect: () => containers.onExpand(LOCAL_CONTAINER_HOST) },
    { kind: 'item' as const, label: t('vault:tree.openLocalView'), disabled: !onOpenContainerView, onSelect: () => onOpenContainerView?.(LOCAL_CONTAINER_HOST) }] : [])];
  /** Tree-action context of one node; evaluated when a row renders and again when an action runs. */
  const ctxFor = (node: VaultNode): TreeActionContext => {
    const wired = new Set<TreeActionId>(['toggle']);
    if (onConnect) for (const id of ['connect', 'cluster', 'accessHost'] as const) wired.add(id);
    if (onOpenFiles) wired.add('files');
    if (onEdit) wired.add('edit');
    if (onRename) wired.add('rename');
    if (containers?.onOpenView) { wired.add('docker'); wired.add('podman'); }
    if (onOpenContainerView) wired.add('containers');
    if (containers) wired.add('runtimes');
    if (onSetupCluster) wired.add('setupCluster');
    if (onConnectAll) wired.add('connectAll');
    return { nodes, discovery: containers?.state[node.id], containers: Boolean(containers), searching, wired };
  };
  /** The only execution path of double-click, quick actions and the menu: state is checked now, not at render. */
  const runAction = (node: VaultNode, id: TreeActionId): void => runTreeAction(node, id, ctxFor(node), {
    busy: disabled, onConnect, onOpenFiles: id => onOpenFiles?.(id), onEdit, beginRename, onOpenView: containers?.onOpenView, onOpenContainerView,
    runtimes: hostId => { if (expandedHosts.has(hostId)) containers?.onExpand(hostId); else toggleHost(hostId); },
    onSetupCluster, onConnectAll, toggleFolder: toggle, toggleHost,
    notify: (title, body) => notify.info(title, body === undefined ? undefined : { body }),
  });
  const menuFor = (node: VaultNode): ContextMenuEntry[] => treeMenuFor({ ...ctxFor(node), node, settings }, {
    run: id => runAction(node, id),
    openCluster: id => onConnect?.(id),
    toggleDisabled: onToggleDisabled ? () => onToggleDisabled(node.id) : undefined,
    remove: onDelete ? () => onDelete(node.id) : undefined,
    openSettings: onOpenSettings ? group => onOpenSettings(group, node.id) : undefined,
    newIn: onNewIn && menu ? () => onNewIn(node.id, menu.x, menu.y) : undefined,
  });
  const quickActionsOf = (node: VaultNode) => {
    const ctx = ctxFor(node);
    return visibleQuickActions(node, settings, ctx, 2).map(id => {
      const state = treeActionState(id, node, ctx);
      return { id, blocked: state.kind === 'blocked' ? state.reason : undefined };
    });
  };
  const openMenu = (x: number, y: number, node: VaultNode | null, trigger?: HTMLElement) => {
    if (disabled) return;
    menuTrigger.current = trigger ?? null;
    setMenu({ x, y, node });
  };
  // Live node of the open menu: a sync may have changed or removed it meanwhile.
  const menuNode = menu?.node ? findTreeNode(nodes, menu.node.id) : undefined;
  const menuGone = Boolean(menu?.node) && !menuNode;
  useEffect(() => { if (menuGone) setMenu(null); }, [menuGone]);
  const renderNode = (node: VaultNode, depth: number, path?: string): React.ReactNode => <li key={node.id}>
    <div className={`vault-tree-row${selectedNodeId === node.id ? ' is-selected' : ''}${node.type === 'connection' && node.disabled ? ' is-disabled' : ''}${node.type === 'connection' && node.protocol === 'kubernetes' && node.production ? ' vault-node-production' : ''}${hintClass(node)}`} style={{ paddingLeft: `${depth * 14}px` }} {...rowDrag(node)}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); if (isKeyboardContextMenu(event)) return; openMenu(event.clientX, event.clientY, node); }}>
      {node.type === 'folder' && !searching ? <button className={`tree-toggle${collapsed.has(node.id) ? '' : ' is-expanded'}`} type="button"
        aria-label={collapsed.has(node.id) ? t('vault:tree.expand', { name: node.name }) : t('vault:tree.collapse', { name: node.name })} aria-expanded={!collapsed.has(node.id)} disabled={disabled}
        onClick={() => toggle(node.id)}><Icon kind="chevron" /></button>
        : isHost(node) ? <button className={`tree-toggle${expandedHosts.has(node.id) ? ' is-expanded' : ''}`} type="button"
          aria-label={expandedHosts.has(node.id) ? t('vault:tree.runtimesCollapse', { name: node.name }) : t('vault:tree.runtimesShow', { name: node.name })} aria-expanded={expandedHosts.has(node.id)} disabled={disabled}
          onClick={() => toggleHost(node.id)}><Icon kind="chevron" /></button> : <span className="tree-toggle-spacer" />}
      {renaming === node.id ? <form className="tree-rename" onSubmit={event => { event.preventDefault(); void submitRename(); }}>
        <input aria-label={node.type === 'folder' ? t('vault:tree.renameFolder') : t('vault:tree.renameConnection')} autoFocus value={name} disabled={disabled || saving} aria-invalid={Boolean(error)}
          onFocus={event => event.target.select()} onChange={event => setName(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); setError(''); } }} />
        <button type="submit" disabled={disabled || saving}>{t('vault:tree.ok')}</button>
        <button type="button" disabled={disabled || saving} onClick={() => { setRenaming(null); setError(''); }}>{t('common:actions.cancel')}</button>
      </form> : <>
        <button className="tree-node-button" type="button" data-node-id={node.id} aria-pressed={selectedNodeId === node.id} disabled={disabled}
          title={node.type === 'connection' ? `${node.name} — ${connectionAddress(node)}${node.disabled ? ` — ${t('vault:disabled')}` : ''}` : node.name}
          onClick={() => onSelect(node.id)} onDoubleClick={() => runAction(node, effectiveTreeActions(settings, treeActionGroup(node)).doubleClick)}
          onKeyDown={event => {
            if (event.key === 'Enter' && node.type === 'connection' && onConnect) { event.preventDefault(); onConnect(node.id); }
            if (event.key === 'F2' && onRename) { event.preventDefault(); beginRename(node); }
            if (event.key === 'Delete' && onDelete) { event.preventDefault(); onDelete(node.id); }
            if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
              event.preventDefault();
              markKeyMenu();
              const rect = event.currentTarget.getBoundingClientRect();
              openMenu(rect.left + 24, rect.bottom, node, event.currentTarget);
            }
            if (node.type === 'folder' && !searching && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
              event.preventDefault();
              if ((event.key === 'ArrowLeft') !== collapsed.has(node.id)) toggle(node.id);
            }
            if (isHost(node) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
              event.preventDefault();
              if ((event.key === 'ArrowRight') !== expandedHosts.has(node.id)) toggleHost(node.id);
            }
          }}>
          <span className="tree-node-icon">{node.type === 'folder' ? <Icon kind="folder" /> : <ConnectionIcon icon={node.icon} color={node.color} />}</span>
          <span className="tree-node-text"><span>{node.name}{node.type === 'connection' && node.disabled && <em className="tree-node-badge">{t('vault:disabled')}</em>}</span>{path && <small>{path}</small>}</span>
        </button>
        <span className="tree-row-actions" onKeyDown={event => {
          // Menu key on a focused row button: the row handler swallows the native contextmenu event, so open the menu here.
          if (!isMenuKey(event) || !(event.target instanceof HTMLElement)) return;
          event.preventDefault();
          markKeyMenu();
          const rect = event.target.getBoundingClientRect();
          openMenu(rect.left + 24, rect.bottom, node, event.target);
        }}>
          {quickActionsOf(node).map(({ id, blocked }) => {
            const label = treeActionLabel(id, treeActionGroup(node));
            return <button key={id} type="button" disabled={disabled} aria-disabled={blocked ? true : undefined}
              aria-label={t('vault:tree.actionFor', { action: label, name: node.name })} title={blocked ? `${label} — ${treeBlockedText(blocked)}` : label}
              onClick={event => ignoreRepeatClick(event, () => runAction(node, id))}><TreeActionIcon id={id} /></button>;
          })}
          <button type="button" disabled={disabled} aria-haspopup="menu" aria-expanded={menu?.node?.id === node.id}
            aria-label={t('vault:tree.moreActions', { name: node.name })} title={t('vault:tree.moreActions', { name: node.name })}
            onClick={event => { const button = event.currentTarget; ignoreRepeatClick(event, () => { const rect = button.getBoundingClientRect(); openMenu(rect.left, rect.bottom, node, button); }); }}><TreeMoreIcon /></button>
        </span>
      </>}
    </div>
    {node.type === 'folder' && !searching && !collapsed.has(node.id) && node.children.length > 0 && <ul>{node.children.map(child => renderNode(child, depth + 1))}</ul>}
    {isHost(node) && expandedHosts.has(node.id) && containers && <ContainerChildren hostId={node.id} discovery={containers.state[node.id]} depth={depth + 1} hostName={node.name} viewColors={viewColors}
      files={onOpenFiles ? { onOpen: reuse => onOpenFiles(node.id, reuse) } : undefined} disabled={disabled} onOpen={containers.onOpen} onOpenView={containers.onOpenView} onAction={containers.onAction} onRefresh={() => containers.onExpand(node.id)} />}
  </li>;
  const results = searching ? searchVaultNodes(nodes, query) : [];
  return <nav className={`vault-tree${dropHint?.id === null ? ' is-drop-root' : ''}`} aria-label={t('vault:tree.aria')}
    onDragOver={event => { if (!dragging || !onMove) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropHint({ id: null, kind: 'into' }); }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropHint(null); }}
    onDrop={event => { event.preventDefault(); dropOn({ id: null, kind: 'into' }); }}
    onContextMenu={event => { if ((event.target as HTMLElement).closest('input')) return; event.preventDefault(); openMenu(event.clientX, event.clientY, null); }}>
    {menu && !menuGone && <ContextMenu x={menu.x} y={menu.y} label={menuNode ? t('vault:tree.menuLabel', { name: menuNode.name }) : t('vault:tree.menuCreate')}
      entries={menuNode ? menuFor(menuNode) : rootEntries()} onClose={closeMenu} />}
    <input className="tree-search" type="search" aria-label={t('vault:tree.searchAria')} placeholder={t('vault:tree.searchPlaceholder')} value={query}
      onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setQuery(''); }} />
    {error && <p className="area-error" role="alert">{error}</p>}
    {searching && results.length === 0 ? <p className="tree-empty" role="status">{t('vault:tree.empty')}</p>
      : <ul className="vault-tree-list">{searching ? results.map(({ node, path }) => renderNode(node, 0, path)) : nodes.map(node => renderNode(node, 0))}</ul>}
  </nav>;
}

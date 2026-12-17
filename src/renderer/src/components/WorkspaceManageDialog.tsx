import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { VaultNode, Workspace } from '../../../shared/vault/types';
import { WORKSPACE_CONNECTIONS_SHOWN, workspaceConnections } from '../../../shared/vault/workspace-connections';
import { checkWorkspaceName, duplicateWorkspaceGroups, duplicateWorkspaceIds, normalizeWorkspaceName, sortWorkspaces, uniqueCopyName, WORKSPACE_NAME_MAX } from '../../../shared/vault/workspace-names';
import { ColorField } from './ColorField';
import { ConfirmDialog } from './ConfirmDialog';
import { workspaceSummary } from '../terminal-views';
import { useNativeSurfaceBlock } from '../native-surface';
import { useT } from '../i18n';
import './navigation-ui.css';

export interface WorkspaceManageDialogProps {
  workspaces: Workspace[];
  activeId: string | null;
  busy: boolean;
  /** Vault nodes, to resolve connection names. */
  nodes: readonly VaultNode[];
  onOpen: (id: string) => void;
  /** Name already checked and normalized. */
  onRename: (id: string, name: string) => Promise<boolean>;
  /** Name from uniqueCopyName. */
  onDuplicate: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  /** '' removes the colour; otherwise #rrggbb. */
  onSetColor: (id: string, color: string) => Promise<boolean>;
  onClose: () => void;
}

/** Lists every saved workspace with open, rename, duplicate and delete; duplicates are marked for clean-up. */
export function WorkspaceManageDialog({ workspaces, activeId, busy, nodes, onOpen, onRename, onDuplicate, onDelete, onSetColor, onClose }: WorkspaceManageDialogProps) {
  const { t } = useT();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState('');
  const [pending, setPending] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const locked = busy || pending;
  const sorted = sortWorkspaces(workspaces);
  const duplicates = duplicateWorkspaceIds(workspaces);
  useNativeSurfaceBlock(true);
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  useEffect(() => { if (renamingId) { renameRef.current?.focus(); renameRef.current?.select(); } }, [renamingId]);

  const beginRename = (workspace: Workspace) => { setRenamingId(workspace.id); setValue(workspace.name); setRenameError(''); setRowError(''); };
  const submitRename = async (workspace: Workspace) => {
    if (locked) return;
    if (normalizeWorkspaceName(value) === workspace.name) { setRenamingId(null); return; }
    const check = checkWorkspaceName(workspaces, value, workspace.id);
    if (!check.ok) {
      setRenameError(check.error === 'exists' ? t('vault:workspaces.exists', { name: check.matches[0].name })
        : check.error === 'tooLong' ? t('vault:workspaces.tooLong', { max: WORKSPACE_NAME_MAX })
          : t('vault:workspaces.nameRequired'));
      renameRef.current?.focus();
      return;
    }
    setPending(true); setRenameError('');
    try {
      if (await onRename(workspace.id, check.name)) setRenamingId(null); else setRenameError(t('vault:workspaces.saveFailed'));
    } catch { setRenameError(t('vault:workspaces.saveFailed')); }
    finally { setPending(false); }
  };
  const onRenameKey = (event: KeyboardEvent<HTMLInputElement>, workspace: Workspace) => {
    if (event.key === 'Enter') { event.preventDefault(); void submitRename(workspace); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenamingId(null); setRenameError(''); }
  };
  const duplicate = async (workspace: Workspace) => {
    if (locked) return;
    setPending(true); setRowError('');
    try {
      const name = uniqueCopyName(workspaces, workspace.name, (base, index) => index === 1 ? t('vault:workspaces.copyName', { name: base }) : t('vault:workspaces.copyNameNumbered', { name: base, index }));
      if (!await onDuplicate(workspace.id, name)) setRowError(t('vault:workspaces.saveFailed'));
    } catch { setRowError(t('vault:workspaces.saveFailed')); }
    finally { setPending(false); }
  };
  const remove = async (workspaceId: string) => {
    setPending(true); setRowError('');
    try {
      if (!await onDelete(workspaceId)) setRowError(t('vault:workspaces.deleteFailed'));
    } catch { setRowError(t('vault:workspaces.deleteFailed')); }
    finally { setPending(false); setDeletingId(null); }
  };
  const commitColor = async (workspace: Workspace, value: string) => {
    const clear = () => setDrafts(({ [workspace.id]: _drop, ...rest }) => rest);
    if (locked || value.toLowerCase() === (workspace.color ?? '').toLowerCase()) { clear(); return; }
    setPending(true); setRowError('');
    try { if (!await onSetColor(workspace.id, value)) setRowError(t('vault:workspaces.saveFailed')); }
    catch { setRowError(t('vault:workspaces.saveFailed')); }
    finally { setPending(false); clear(); }
  };
  const toggleExpanded = (workspaceId: string) => setExpanded(current => {
    const next = new Set(current);
    if (!next.delete(workspaceId)) next.add(workspaceId);
    return next;
  });
  const deleting = workspaces.find(workspace => workspace.id === deletingId);

  return <>
    <dialog ref={dialogRef} className="confirm-dialog workspace-manage-dialog" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); if (!locked && !renamingId && !deletingId) onClose(); }}>
      <h2 id={`${id}-title`}>{t('vault:workspaces.manageTitle')}</h2>
      {duplicateWorkspaceGroups(workspaces).map(group => <p key={group[0].id} className="workspace-duplicate-hint">{t('vault:workspaces.duplicateHint', { total: group.length, name: group[0].name })}</p>)}
      {sorted.length === 0 ? <p className="workspace-manage-empty">{t('vault:workspaces.manageEmpty')}</p>
        : <ul className="workspace-manage-list" aria-label={t('vault:workspaces.savedLabel')}>
          {sorted.map((workspace, index) => {
            const entries = workspaceConnections(workspace, nodes);
            const open = expanded.has(workspace.id);
            const long = entries.length > WORKSPACE_CONNECTIONS_SHOWN;
            const connId = `${id}-conn-${index}`;
            return <li key={workspace.id}>
            <div className="workspace-manage-main">
              {renamingId === workspace.id
                ? <>
                  <input ref={renameRef} value={value} disabled={locked} aria-label={t('vault:workspaces.renameLabel')} aria-invalid={Boolean(renameError)}
                    aria-describedby={renameError ? `${id}-rename-error` : undefined}
                    onChange={event => { setValue(event.target.value); setRenameError(''); }} onKeyDown={event => onRenameKey(event, workspace)} />
                  {renameError && <p className="field-error" role="alert" id={`${id}-rename-error`}>{renameError}</p>}
                </>
                : <span className="workspace-manage-name">{workspace.name}</span>}
              <small>{workspaceSummary(workspace)}</small>
              {entries.length > 0 && <ul className="workspace-manage-connections" id={connId} aria-label={t('vault:workspaces.connectionsLabel', { name: workspace.name })}>
                {(open ? entries : entries.slice(0, WORKSPACE_CONNECTIONS_SHOWN)).map(entry => entry.name === null
                  ? <li key={entry.id} className="is-missing">{t('vault:workspaces.deletedConnection')}</li>
                  : <li key={entry.id}>{entry.name}</li>)}
              </ul>}
              {long && <button type="button" className="link-button workspace-manage-more" aria-expanded={open} aria-controls={connId} onClick={() => toggleExpanded(workspace.id)}>
                {open ? t('vault:workspaces.showFewer') : t('vault:workspaces.moreConnections', { count: entries.length - WORKSPACE_CONNECTIONS_SHOWN })}
              </button>}
            </div>
            <div className="workspace-manage-badges">
              {workspace.id === activeId && <span className="workspace-badge-active">{t('vault:workspaces.activeBadge')}</span>}
              {duplicates.has(workspace.id) && <span className="workspace-badge-duplicate">{t('vault:workspaces.duplicateBadge')}</span>}
            </div>
            <div className="workspace-manage-color">
              <ColorField idPrefix={`${id}-c${index}`} color={drafts[workspace.id] ?? workspace.color ?? ''} busy={locked}
                label={t('vault:workspaces.colorLabel', { name: workspace.name })} title={t('vault:workspaces.colorTitle')}
                onColor={value => setDrafts(current => ({ ...current, [workspace.id]: value }))}
                onCommit={value => { void commitColor(workspace, value); }} />
            </div>
            <div className="workspace-manage-actions">
              <button type="button" disabled={locked} onClick={() => { onClose(); onOpen(workspace.id); }}>{t('common:actions.open')}</button>
              <button type="button" disabled={locked} onClick={() => beginRename(workspace)}>{t('common:actions.rename')}</button>
              <button type="button" disabled={locked} onClick={() => { void duplicate(workspace); }}>{t('vault:workspaces.duplicate')}</button>
              <button type="button" disabled={locked} onClick={() => setDeletingId(workspace.id)}>{t('vault:workspaces.deleteEllipsis')}</button>
            </div>
          </li>;
          })}
        </ul>}
      {rowError && <p className="field-error" role="alert">{rowError}</p>}
      <div className="workspace-manage-footer"><button type="button" className="primary-button" onClick={onClose}>{t('common:actions.close')}</button></div>
    </dialog>
    {deletingId && <ConfirmDialog title={t('vault:workspaces.confirmTitle')} description={t('vault:workspaces.confirmDescription', { name: deleting?.name ?? t('vault:workspaces.fallbackName') })}
      busy={locked} onCancel={() => setDeletingId(null)} onConfirm={() => { void remove(deletingId); }} />}
  </>;
}

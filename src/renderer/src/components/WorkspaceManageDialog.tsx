import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Workspace } from '../../../shared/vault/types';
import { checkWorkspaceName, duplicateWorkspaceGroups, duplicateWorkspaceIds, normalizeWorkspaceName, sortWorkspaces, uniqueCopyName, WORKSPACE_NAME_MAX } from '../../../shared/vault/workspace-names';
import { ConfirmDialog } from './ConfirmDialog';
import { workspaceSummary } from '../terminal-views';
import { useNativeSurfaceBlock } from '../native-surface';
import { useT } from '../i18n';
import './navigation-ui.css';

export interface WorkspaceManageDialogProps {
  workspaces: Workspace[];
  activeId: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  /** Name already checked and normalized. */
  onRename: (id: string, name: string) => Promise<boolean>;
  /** Name from uniqueCopyName. */
  onDuplicate: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onClose: () => void;
}

/** Lists every saved workspace with open, rename, duplicate and delete; duplicates are marked for clean-up. */
export function WorkspaceManageDialog({ workspaces, activeId, busy, onOpen, onRename, onDuplicate, onDelete, onClose }: WorkspaceManageDialogProps) {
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
  const deleting = workspaces.find(workspace => workspace.id === deletingId);

  return <>
    <dialog ref={dialogRef} className="confirm-dialog workspace-manage-dialog" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); if (!locked && !renamingId && !deletingId) onClose(); }}>
      <h2 id={`${id}-title`}>{t('vault:workspaces.manageTitle')}</h2>
      {duplicateWorkspaceGroups(workspaces).map(group => <p key={group[0].id} className="workspace-duplicate-hint">{t('vault:workspaces.duplicateHint', { total: group.length, name: group[0].name })}</p>)}
      {sorted.length === 0 ? <p className="workspace-manage-empty">{t('vault:workspaces.manageEmpty')}</p>
        : <ul className="workspace-manage-list" aria-label={t('vault:workspaces.savedLabel')}>
          {sorted.map(workspace => <li key={workspace.id}>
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
            </div>
            <div className="workspace-manage-badges">
              {workspace.id === activeId && <span className="workspace-badge-active">{t('vault:workspaces.activeBadge')}</span>}
              {duplicates.has(workspace.id) && <span className="workspace-badge-duplicate">{t('vault:workspaces.duplicateBadge')}</span>}
            </div>
            <div className="workspace-manage-actions">
              <button type="button" disabled={locked} onClick={() => { onClose(); onOpen(workspace.id); }}>{t('common:actions.open')}</button>
              <button type="button" disabled={locked} onClick={() => beginRename(workspace)}>{t('common:actions.rename')}</button>
              <button type="button" disabled={locked} onClick={() => { void duplicate(workspace); }}>{t('vault:workspaces.duplicate')}</button>
              <button type="button" disabled={locked} onClick={() => setDeletingId(workspace.id)}>{t('vault:workspaces.deleteEllipsis')}</button>
            </div>
          </li>)}
        </ul>}
      {rowError && <p className="field-error" role="alert">{rowError}</p>}
      <div className="workspace-manage-footer"><button type="button" className="primary-button" onClick={onClose}>{t('common:actions.close')}</button></div>
    </dialog>
    {deletingId && <ConfirmDialog title={t('vault:workspaces.confirmTitle')} description={t('vault:workspaces.confirmDescription', { name: deleting?.name ?? t('vault:workspaces.fallbackName') })}
      busy={locked} onCancel={() => setDeletingId(null)} onConfirm={() => { void remove(deletingId); }} />}
  </>;
}

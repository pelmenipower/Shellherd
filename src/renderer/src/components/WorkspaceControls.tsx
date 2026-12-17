import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Workspace } from '../../../shared/vault/types';
import { checkWorkspaceName, duplicateWorkspaceIds, normalizeWorkspaceName, sortWorkspaces, uniqueCopyName, WORKSPACE_NAME_MAX } from '../../../shared/vault/workspace-names';
import type { WorkspaceSaveResult } from '../workspace-state';
import { WorkspaceDot } from './WorkspaceDot';
import { BusyButton } from './BusyButton';
import { workspaceSummary } from '../terminal-views';
import { useT } from '../i18n';
import './navigation-ui.css';

export interface WorkspaceControlsProps {
  workspaces: Workspace[];
  activeId: string | null;
  dirty: boolean;
  hasTabs: boolean;
  canSave: boolean;
  busy: boolean;
  /** Each increment opens the menu with the "save as new" form (Ctrl+Shift+S without an active workspace); 0 = never. */
  nameRequest: number;
  onSave: () => Promise<boolean>;
  onSaveNew: (name: string, overwriteId?: string) => Promise<WorkspaceSaveResult>;
  onOpen: (id: string) => void;
  onClose: () => void;
  onManage: () => void;
}

type FormError =
  | { kind: 'required' | 'tooLong' | 'empty' | 'failed' }
  | { kind: 'exists'; id: string; name: string }
  | { kind: 'ambiguous'; name: string };

const ITEMS = '[role="menuitem"]:not(:disabled)';

/** Title-bar switcher: one button with the active workspace, a menu to save, switch, close and manage. */
export function WorkspaceControls({ workspaces, activeId, dirty, hasTabs, canSave, busy, nameRequest, onSave, onSaveNew, onOpen, onClose, onManage }: WorkspaceControlsProps) {
  const { t } = useT();
  const groupId = useId();
  const formId = useId();
  const menuRef = useRef<HTMLDetailsElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const modeRef = useRef<'list' | 'form'>('list');
  const lastRequest = useRef(nameRequest);
  const [mode, setModeState] = useState<'list' | 'form'>('list');
  const [name, setName] = useState('');
  const [formError, setFormError] = useState<FormError | null>(null);
  const [listError, setListError] = useState(false);
  const [pending, setPending] = useState(false);
  const active = workspaces.find(workspace => workspace.id === activeId);
  const unavailable = busy || pending;
  const saveEnabled = !unavailable && canSave;
  const duplicates = duplicateWorkspaceIds(workspaces);
  const others = sortWorkspaces(workspaces.filter(workspace => workspace.id !== active?.id));
  const shortcut = t('common:shortcuts.saveWorkspace');
  const summaryTitle = active
    ? dirty ? t('vault:workspaces.titleDirty', { name: active.name, shortcut }) : t('vault:workspaces.titleClean', { name: active.name, summary: workspaceSummary(active) })
    : t('vault:workspaces.titleNone');
  const setMode = (next: 'list' | 'form') => { modeRef.current = next; setModeState(next); };
  const focusSummary = () => menuRef.current?.querySelector('summary')?.focus();
  const closeMenu = (refocus = true) => {
    if (menuRef.current) menuRef.current.open = false;
    setMode('list'); setFormError(null); setListError(false);
    if (refocus) focusSummary();
  };
  const copyName = () => active
    ? uniqueCopyName(workspaces, active.name, (base, index) => index === 1 ? t('vault:workspaces.copyName', { name: base }) : t('vault:workspaces.copyNameNumbered', { name: base, index }))
    : '';
  const beginForm = () => { setName(copyName()); setFormError(null); setListError(false); setMode('form'); if (menuRef.current) menuRef.current.open = true; };

  useEffect(() => {
    if (mode === 'form') { nameRef.current?.focus(); nameRef.current?.select(); }
    else if (menuRef.current?.open) items()[0]?.focus();
  }, [mode]);
  useEffect(() => {
    if (nameRequest === lastRequest.current) return;
    lastRequest.current = nameRequest;
    if (nameRequest > 0 && canSave && !busy) beginForm();
  }, [nameRequest]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menuRef.current?.open && !menuRef.current.contains(event.target as Node) && !unavailable) closeMenu(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [unavailable]);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
  const onKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    if (!menuRef.current?.open) return;
    if (event.key === 'Escape') {
      if (unavailable) return;
      event.preventDefault(); event.stopPropagation(); closeMenu(); return;
    }
    if (modeRef.current !== 'list') return;
    if (event.key === 'Tab') { if (!unavailable) { event.preventDefault(); closeMenu(); } return; }
    const list = items();
    if (!list.length) return;
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = (index + 1) % list.length;
    else if (event.key === 'ArrowUp') next = (index <= 0 ? list.length : index) - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    if (next === null) return;
    event.preventDefault();
    list[next].focus();
  };

  const saveActive = async () => {
    if (!saveEnabled) return;
    setPending(true); setListError(false);
    try {
      if (await onSave()) closeMenu(); else setListError(true);
    } catch { setListError(true); }
    finally { setPending(false); }
  };
  const fail = (error: FormError) => { setFormError(error); if (error.kind === 'required' || error.kind === 'tooLong') nameRef.current?.focus(); };
  const existsError = (matches: Workspace[]): FormError => matches.length === 1
    ? { kind: 'exists', id: matches[0].id, name: matches[0].name }
    : { kind: 'ambiguous', name: normalizeWorkspaceName(name) };
  const submit = async (overwriteId?: string) => {
    if (unavailable) return;
    const check = checkWorkspaceName(workspaces, name);
    if (!overwriteId && !check.ok) {
      fail(check.error === 'exists' ? existsError(check.matches) : { kind: check.error });
      return;
    }
    setPending(true); setFormError(null);
    try {
      const result = await onSaveNew(check.ok ? check.name : normalizeWorkspaceName(name), overwriteId);
      if (result.ok) { closeMenu(); return; }
      if (result.reason === 'invalid') fail({ kind: result.error });
      else if (result.reason === 'exists') fail(existsError(result.matches));
      else fail({ kind: result.reason });
    } catch { fail({ kind: 'failed' }); }
    finally { setPending(false); }
  };
  const errorText = (error: FormError): string => {
    switch (error.kind) {
      case 'required': return t('vault:workspaces.nameRequired');
      case 'tooLong': return t('vault:workspaces.tooLong', { max: WORKSPACE_NAME_MAX });
      case 'exists': return t('vault:workspaces.exists', { name: error.name });
      case 'ambiguous': return t('vault:workspaces.ambiguous', { name: error.name });
      case 'empty': return t('vault:workspaces.noTabs');
      case 'failed': return t('vault:workspaces.saveFailed');
    }
  };
  const run = (action: () => void) => () => { closeMenu(); action(); };
  const item = (label: string, onClick: () => void, enabled: boolean, small?: string) =>
    <button type="button" role="menuitem" disabled={!enabled} onClick={onClick}><span>{label}</span>{small && <small>{small}</small>}</button>;

  return <div className="workspace-switcher">
    <details ref={menuRef} className="workspace-menu" onKeyDown={onKeyDown} onToggle={event => {
      if (!event.currentTarget.open) { if (modeRef.current !== 'list') setMode('list'); return; }
      if (modeRef.current === 'list') items()[0]?.focus();
    }}>
      <summary className="workspace-save" aria-haspopup="menu" title={summaryTitle} onClick={event => {
        if (unavailable) { event.preventDefault(); return; }
        if (!menuRef.current?.open) { setMode('list'); setFormError(null); setListError(false); }
      }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M12 4v16M12 12h9" /></svg>
        {active && <WorkspaceDot color={active.color} reserve={false} />}
        <span className={active ? 'workspace-current-name' : 'workspace-current-name is-none'}>{active?.name ?? t('vault:workspaces.none')}</span>
        {active && dirty && <span className="workspace-dirty">{t('vault:workspaces.dirtyBadge')}</span>}
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m5 9 7 7 7-7" /></svg>
      </summary>
      <div className="workspace-menu-content">
        {mode === 'form' ? <form className="workspace-name-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <label>{t('vault:workspaces.saveNewLabel')}
            <input ref={nameRef} value={name} disabled={unavailable} aria-invalid={Boolean(formError)} aria-describedby={formError ? `${formId}-error` : undefined}
              onChange={event => { setName(event.target.value); setFormError(null); }} /></label>
          {formError && <div className="area-error" role="alert" id={`${formId}-error`}>{errorText(formError)}
            {formError.kind === 'exists' && <button type="button" className="secondary-button" disabled={unavailable} onClick={() => { void submit(formError.id); }}>{t('vault:workspaces.overwrite', { name: formError.name })}</button>}
          </div>}
          <div className="workspace-menu-actions">
            <button type="button" disabled={unavailable} onClick={() => { setMode('list'); setFormError(null); }}>{t('common:actions.cancel')}</button>
            <BusyButton type="submit" busy={pending} disabled={unavailable} idleLabel={t('common:actions.save')} busyLabel={t('common:status.saving')} />
          </div>
        </form> : <div className="workspace-menu-list" role="menu" aria-label={t('vault:workspaces.menu')}>
          <div className="workspace-menu-head" role="presentation">
            <strong>{active ? t('vault:workspaces.headActive', { name: active.name }) : t('vault:workspaces.none')}</strong>
            <small>{active ? workspaceSummary(active) + (dirty ? ' · ' + t('vault:workspaces.dirtyBadge') : '') : t('vault:workspaces.headNoneHint')}</small>
          </div>
          {active && item(t('common:actions.save'), () => { void saveActive(); }, saveEnabled, canSave ? shortcut : t('vault:workspaces.noTabs'))}
          {item(t('vault:workspaces.saveNew'), beginForm, saveEnabled, canSave ? undefined : t('vault:workspaces.noTabs'))}
          {item(t('vault:workspaces.closeWorkspace'), run(onClose), !unavailable && (Boolean(active) || hasTabs))}
          <div role="separator" className="workspace-menu-separator" />
          {others.length > 0 && <div role="group" aria-labelledby={groupId}>
            <div id={groupId} className="workspace-menu-heading" role="presentation">{t('vault:workspaces.switchTo')}</div>
            {others.map(workspace => <button key={workspace.id} type="button" role="menuitem" className="workspace-menu-entry" title={workspace.name} disabled={unavailable} onClick={run(() => onOpen(workspace.id))}>
              <span className="workspace-menu-entry-name"><WorkspaceDot color={workspace.color} />{workspace.name}</span>
              {duplicates.has(workspace.id) && <span className="workspace-badge-duplicate">{t('vault:workspaces.duplicateBadge')}</span>}
              <small>{workspaceSummary(workspace)}</small>
            </button>)}
          </div>}
          {workspaces.length === 0 && <p className="workspace-menu-hint" role="presentation">{t('vault:workspaces.emptyList')}</p>}
          <div role="separator" className="workspace-menu-separator" />
          {item(t('vault:workspaces.manage'), run(onManage), !unavailable && workspaces.length > 0)}
          {listError && <p className="area-error" role="alert">{t('vault:workspaces.saveFailed')}</p>}
        </div>}
      </div>
    </details>
  </div>;
}

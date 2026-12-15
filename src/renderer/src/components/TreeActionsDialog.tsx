import { useEffect, useId, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import type { VaultSettings } from '../../../shared/vault/types';
import { useNativeSurfaceBlock } from '../native-surface';
import { t, useT } from '../i18n';
import { TREE_ACTION_GROUPS, treeActionLabel } from '../tree-actions';
import type { TreeActionBindingValue, TreeActionGroup, TreeActionId } from '../tree-actions';
import { addQuick, doubleClickOptions, draftFromSettings, dropIndex, moveQuick, quickCandidates, removeQuick, resetGroup, settingsFromDraft } from '../tree-actions-draft';
import type { TreeActionsDraft } from '../tree-actions-draft';
import { TreeActionIcon, TreeMoreIcon } from './TreeActionIcon';
import '../settings-ui.css';

export interface TreeActionsDialogProps {
  settings: VaultSettings;
  /** Preselected in "Gilt für". */
  initialGroup: TreeActionGroup;
  busy: boolean;
  onSave: (settings: VaultSettings) => Promise<boolean>;
  onClose: () => void;
}

/** Full literals, so unused keys can be found by search. */
const groupLabel = (group: TreeActionGroup): string => ({
  ssh: t('app:treeActionsDialog.group.ssh'),
  sftp: t('app:treeActionsDialog.group.sftp'),
  rdp: t('app:treeActionsDialog.group.rdp'),
  local: t('app:treeActionsDialog.group.local'),
  kubernetes: t('app:treeActionsDialog.group.kubernetes'),
  folder: t('app:treeActionsDialog.group.folder'),
} as const satisfies Record<TreeActionGroup, string>)[group];

const ACTION_MIME = 'application/x-shellherd-tree-action';

type FocusTarget = 'item' | 'up' | 'down';

/** Double-click and quick actions per connection type, edited as a draft and saved at once. */
export function TreeActionsDialog({ settings, initialGroup, busy, onSave, onClose }: TreeActionsDialogProps) {
  const { t } = useT();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [initial] = useState<TreeActionsDraft>(() => draftFromSettings(settings));
  const [draft, setDraft] = useState<TreeActionsDraft>(initial);
  const [group, setGroup] = useState<TreeActionGroup>(initialGroup);
  const [candidate, setCandidate] = useState<TreeActionId | ''>('');
  const [failed, setFailed] = useState(false);
  const [focusAfter, setFocusAfter] = useState<{ index: number; target: FocusTarget } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<{ index: number; position: 'before' | 'after' } | null>(null);
  useNativeSurfaceBlock(true);
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  useEffect(() => {
    if (!focusAfter) return;
    const item = listRef.current?.children[focusAfter.index] as HTMLElement | undefined;
    const button = item?.querySelector<HTMLButtonElement>(`[data-move="${focusAfter.target}"]`);
    (button && !button.disabled ? button : item)?.focus();
    setFocusAfter(null);
  }, [focusAfter]);

  const value = draft[group];
  const candidates = quickCandidates(group, value.quick);
  const chosen: TreeActionId | '' = candidate && candidates.includes(candidate) ? candidate : (candidates[0] ?? '');
  const change = (next: Partial<TreeActionBindingValue>): void => { setDraft({ ...draft, [group]: { ...value, ...next } }); setFailed(false); };
  const move = (from: number, to: number, target: FocusTarget): void => {
    if (busy || to < 0 || to >= value.quick.length) return;
    change({ quick: moveQuick(value.quick, from, to) });
    setFocusAfter({ index: to, target });
  };
  const onItemKeyDown = (event: KeyboardEvent<HTMLLIElement>, index: number): void => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const onButton = event.target instanceof HTMLElement ? event.target.dataset.move : undefined;
    move(index, index + (event.key === 'ArrowUp' ? -1 : 1), onButton === 'up' || onButton === 'down' ? onButton : 'item');
  };
  const endDrag = (): void => { setDragging(null); setDropHint(null); };
  const hintFor = (event: DragEvent<HTMLLIElement>, index: number): { index: number; position: 'before' | 'after' } => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { index, position: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after' };
  };
  const dropOn = (hint: { index: number; position: 'before' | 'after' }): void => {
    const from = dragging;
    endDrag();
    if (from === null) return;
    const to = dropIndex(from, hint.index, hint.position);
    if (to !== from) { change({ quick: moveQuick(value.quick, from, to) }); setFocusAfter({ index: to, target: 'item' }); }
  };
  const save = async (): Promise<void> => {
    try {
      if (await onSave(settingsFromDraft(settings, draft, initial))) onClose();
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  };
  const previewName = group === 'folder' ? t('app:treeActionsDialog.sampleFolder') : t('app:treeActionsDialog.sampleName');

  return (
    <dialog ref={dialogRef} className="confirm-dialog tree-actions-dialog" data-instant="" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id={`${id}-title`}>{t('app:treeActionsDialog.title')}</h2>
      <div className="settings-field">
        <label htmlFor={`${id}-group`}>{t('app:treeActionsDialog.appliesTo')}</label>
        <select id={`${id}-group`} value={group} disabled={busy} aria-describedby={`${id}-scope`}
          onChange={event => { setGroup(event.target.value as TreeActionGroup); setCandidate(''); }}>
          {TREE_ACTION_GROUPS.map(g => <option key={g} value={g}>{groupLabel(g)}</option>)}
        </select>
      </div>
      <p className="settings-hint" id={`${id}-scope`}>{t('app:treeActionsDialog.scopeHint')}</p>
      <div className="settings-field">
        <label htmlFor={`${id}-dblclick`}>{t('app:treeActionsDialog.doubleClick')}</label>
        <select id={`${id}-dblclick`} value={value.doubleClick} disabled={busy}
          onChange={event => change({ doubleClick: event.target.value as TreeActionId })}>
          {doubleClickOptions(group).map(action => <option key={action} value={action}>{treeActionLabel(action, group)}</option>)}
        </select>
      </div>
      <h3 className="tree-actions-heading" id={`${id}-quick`}>{t('app:treeActionsDialog.quick')}</h3>
      {value.quick.length === 0 && <p className="settings-hint">{t('app:treeActionsDialog.quickEmpty')}</p>}
      <ol className="tree-actions-list" ref={listRef} aria-labelledby={`${id}-quick`}>
        {value.quick.map((action, index) => {
          const label = treeActionLabel(action, group);
          const hint = dropHint && dragging !== null && dropHint.index === index ? ` is-drop-${dropHint.position}` : '';
          return <li key={action} tabIndex={0} onKeyDown={event => onItemKeyDown(event, index)}
            className={`${dragging === index ? 'is-dragging' : ''}${hint}`.trim() || undefined}
            draggable={busy ? undefined : true}
            onDragStart={busy ? undefined : event => { event.dataTransfer.setData(ACTION_MIME, action); event.dataTransfer.effectAllowed = 'move'; setDragging(index); }}
            onDragEnd={endDrag}
            onDragOver={event => {
              if (dragging === null) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setDropHint(hintFor(event, index));
            }}
            onDrop={event => { event.preventDefault(); if (dragging !== null) dropOn(hintFor(event, index)); }}>
            <TreeActionIcon id={action} />
            <span className="tree-actions-label">{label}</span>
            <button type="button" className="secondary-button tree-actions-button" data-move="up" disabled={busy || index === 0}
              aria-label={t('app:treeActionsDialog.moveUpNamed', { action: label })} title={t('app:treeActionsDialog.moveUp')}
              onClick={() => move(index, index - 1, 'up')}>↑</button>
            <button type="button" className="secondary-button tree-actions-button" data-move="down" disabled={busy || index === value.quick.length - 1}
              aria-label={t('app:treeActionsDialog.moveDownNamed', { action: label })} title={t('app:treeActionsDialog.moveDown')}
              onClick={() => move(index, index + 1, 'down')}>↓</button>
            <button type="button" className="secondary-button tree-actions-button" disabled={busy}
              aria-label={t('app:treeActionsDialog.removeNamed', { action: label })} title={t('common:actions.remove')}
              onClick={() => change({ quick: removeQuick(value.quick, index) })}>×</button>
          </li>;
        })}
      </ol>
      <div className="tree-actions-add">
        <select aria-label={t('app:treeActionsDialog.addLabel')} value={chosen} disabled={busy || candidates.length === 0}
          onChange={event => setCandidate(event.target.value as TreeActionId)}>
          {candidates.map(action => <option key={action} value={action}>{treeActionLabel(action, group)}</option>)}
        </select>
        <button type="button" className="secondary-button" disabled={busy || !chosen}
          onClick={() => { if (chosen) { change({ quick: addQuick(value.quick, chosen) }); setCandidate(''); } }}>{t('app:treeActionsDialog.add')}</button>
      </div>
      <p className="settings-hint">{t('app:treeActionsDialog.quickHint')}</p>
      <p className="settings-hint">{t('app:treeActionsDialog.keyboardHint')}</p>
      <section className="tree-actions-preview" aria-hidden="true">
        <span className="tree-actions-preview-title">{t('app:treeActionsDialog.preview')}</span>
        <span className="tree-actions-preview-row">
          <span className="tree-actions-preview-name">{previewName}</span>
          <span className="tree-actions-preview-icons">
            {value.quick.slice(0, 2).map(action => <span key={action} className="tree-actions-preview-icon"><TreeActionIcon id={action} /></span>)}
            <span className="tree-actions-preview-icon"><TreeMoreIcon /></span>
          </span>
        </span>
        {value.quick.length > 0 && <span className="context-menu-bar">
          {value.quick.map(action => <span key={action} className="context-menu-bar-item"><TreeActionIcon id={action} />{treeActionLabel(action, group)}</span>)}
        </span>}
      </section>
      {failed && <p className="field-error" role="alert">{t('app:treeActionsDialog.saveFailed')}</p>}
      <div className="form-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { setDraft(resetGroup(draft, group)); setFailed(false); }}>{t('app:treeActionsDialog.reset')}</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>{t('common:actions.cancel')}</button>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>{t('common:actions.save')}</button>
      </div>
    </dialog>
  );
}

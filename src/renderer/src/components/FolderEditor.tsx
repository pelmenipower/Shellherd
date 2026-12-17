import { useEffect, useId, useRef, useState } from 'react';
import type { FolderNode } from '../../../shared/vault/types';
import { DEFAULT_FOLDER_ICON, FOLDER_ICONS, isHexColor, type FolderIconName } from '../../../shared/vault/appearance';
import { AppearanceFields } from './AppearanceFields';
import { FolderIcon, folderIconLabel } from './FolderIcon';
import { BusyButton } from './BusyButton';
import { DeleteNodeDialog } from './DeleteNodeDialog';
import { useT } from '../i18n';
import './editor-ui.css';

export interface FolderEditorValues { name: string; comment: string; icon: FolderIconName; color: string }

interface FolderEditorProps {
  folder: FolderNode;
  busy: boolean;
  onSave: (values: FolderEditorValues) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onDirtyChange?: (dirty: boolean) => void;
  onCancel?: () => void;
}

export function FolderEditor({ folder, busy, onSave, onDelete, onDirtyChange, onCancel }: FolderEditorProps) {
  const { t } = useT();
  const [name, setName] = useState(folder.name);
  const [comment, setComment] = useState(folder.comment ?? '');
  const [icon, setIcon] = useState<FolderIconName>(folder.icon ?? DEFAULT_FOLDER_ICON);
  const [color, setColor] = useState(folder.color ?? '');
  const [saved, setSaved] = useState({ name: folder.name, comment: folder.comment ?? '', icon: folder.icon ?? DEFAULT_FOLDER_ICON, color: folder.color ?? '' });
  const [appearanceError, setAppearanceError] = useState<{ field: 'icon' | 'color'; message: string } | null>(null);
  const prefix = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const dirty = name.trim() !== saved.name || comment.trim() !== saved.comment || icon !== saved.icon || color !== saved.color;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  async function save(): Promise<void> {
    if (busy) return;
    if (!name.trim()) { setError(t('vault:folderEditor.nameRequired')); nameRef.current?.focus(); return; }
    if (!dirty) return;
    if (color && !isHexColor(color)) {
      setAppearanceError({ field: 'color', message: t('connection:validation.colorInvalid') });
      document.getElementById(`${prefix}-color`)?.focus();
      return;
    }
    if (!FOLDER_ICONS.includes(icon)) {
      setAppearanceError({ field: 'icon', message: t('connection:validation.iconInvalid') });
      document.getElementById(`${prefix}-icon`)?.focus();
      return;
    }
    if (await onSave({ name, comment, icon, color })) {
      setSaved({ name: name.trim(), comment: comment.trim(), icon, color });
      setSavedCount(count => count + 1);
      onDirtyChange?.(false);
    }
  }

  return (
    <section className="node-editor compact-editor" aria-label={t('vault:folderEditor.title')}>
      <h2>{t('vault:folderEditor.title')}</h2>
      <form noValidate data-editor-form onSubmit={event => { event.preventDefault(); void save(); }}>
        <label>{t('vault:folderEditor.nameLabel')}
          <input ref={nameRef} value={name} onChange={event => { setName(event.target.value); setError(null); }} disabled={busy}
            aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined} />
        </label>
        {error && <p className="field-error" id={errorId} role="alert">{error}</p>}
        <AppearanceFields idPrefix={prefix} icons={FOLDER_ICONS} selected={icon} color={color} busy={busy}
          labels={{ icons: t('vault:folderEditor.iconsLabel'), color: t('vault:folderEditor.colorLabel'), colorTitle: t('vault:folderEditor.colorTitle') }}
          iconLabel={folderIconLabel} renderIcon={(name, value) => <FolderIcon icon={name} color={value} />} error={appearanceError}
          onIcon={value => { setIcon(value); setAppearanceError(current => current?.field === 'icon' ? null : current); }}
          onColor={value => { setColor(value); setAppearanceError(current => current?.field === 'color' ? null : current); }} />
        <label>{t('vault:folderEditor.commentLabel')}
          <textarea value={comment} onChange={event => setComment(event.target.value)} disabled={busy} rows={3} />
        </label>
        <div className="form-actions editor-action-bar">
          <button className="danger-button" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('vault:folderEditor.deleteFolder')}</button>
          {onCancel && <button className="secondary-button" type="button" disabled={busy} onClick={onCancel}>{t('common:actions.cancel')}</button>}
          <button className="secondary-button" type="button" disabled={busy || !dirty} onClick={() => {
            setName(saved.name); setComment(saved.comment); setIcon(saved.icon); setColor(saved.color); setError(null); setAppearanceError(null);
          }}>{t('vault:folderEditor.discard')}</button>
          <BusyButton className="primary-button" type="submit" busy={busy} disabled={!dirty} idleLabel={t('vault:folderEditor.saveChanges')} busyLabel={t('common:status.saving')} doneKey={savedCount} />
        </div>
      </form>
      {confirmDelete && <DeleteNodeDialog node={folder} nodes={[folder]} busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => {
          void onDelete().then(success => { if (success) setConfirmDelete(false); });
        }} />}
    </section>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { decodeError } from '../../../shared/errors';
import { buildImportNodes, importDuplicates, importFolder, importPasswordMap, type ImportCandidate, type ImportNoteCode, type ImportPreview, type ImportReadResult, type ImportSkipCode, type ImportSource } from '../../../shared/import';
import type { VaultNode } from '../../../shared/vault/types';
import { folderOptions } from '../connection-form';
import { errorText } from '../error-text';
import { useNativeSurfaceBlock } from '../native-surface';
import { notify } from '../notice-store';
import { t, useT } from '../i18n';

export interface ImportSaveOutcome { passwordsImported: number; passwordsFailed: number }
export interface ImportDialogProps { source: ImportSource; nodes: VaultNode[]; busy: boolean; onClose: () => void;
  /** Adds the nodes under parentId and saves; passwords (nodeId → candidate key) only with the tick set. null when saving failed. */
  onImport: (nodes: VaultNode[], parentId: string | undefined, passwords: Record<string, string> | undefined) => Promise<ImportSaveOutcome | null> }

// Target select values; folder ids are UUIDs, so they never collide with these.
const NEW_FOLDER = '__new__';
const ROOT = '';

/** Full literals, so unused keys can be found by search. */
const titleText = (source: ImportSource): string => ({
  openssh: t('vault:import.title.openssh'),
  putty: t('vault:import.title.putty'),
  winscp: t('vault:import.title.winscp'),
  mremoteng: t('vault:import.title.mremoteng'),
})[source];

const folderName = (source: ImportSource): string => ({
  openssh: t('vault:import.folder.openssh'),
  putty: t('vault:import.folder.putty'),
  winscp: t('vault:import.folder.winscp'),
  mremoteng: t('vault:import.folder.mremoteng'),
})[source];

/** File sources name the file; the registry sources name their registry. */
const sourceLine = (source: ImportSource, file: string | undefined): string => {
  if (file) return t('vault:import.sourceFile', { file });
  return source === 'winscp' ? t('vault:import.sourceRegistryWinscp') : t('vault:import.sourceRegistry');
};

const kindText = (protocol: 'sftp' | 'rdp'): string => ({
  sftp: t('vault:import.kind.sftp'),
  rdp: t('vault:import.kind.rdp'),
})[protocol];

const noteText = (code: ImportNoteCode): string => {
  const texts: Record<ImportNoteCode, string> = {
    ppkKey: t('vault:import.notes.ppkKey'),
    jumpUnsupported: t('vault:import.notes.jumpUnsupported'),
    proxyDropped: t('vault:import.notes.proxyDropped'),
    forwardsDropped: t('vault:import.notes.forwardsDropped'),
    keyUnresolved: t('vault:import.notes.keyUnresolved'),
    scpAsSftp: t('vault:import.notes.scpAsSftp'),
  };
  return texts[code];
};

const skipText = (code: ImportSkipCode, count: number): string => {
  const texts: Record<ImportSkipCode, string> = {
    match: t('vault:import.skipped.match', { count }),
    include: t('vault:import.skipped.include', { count }),
    notSsh: t('vault:import.skipped.notSsh', { count }),
    unsupported: t('vault:import.skipped.unsupported', { count }),
    invalid: t('vault:import.skipped.invalid', { count }),
    tooMany: t('vault:import.skipped.tooMany', { count }),
  };
  return texts[code];
};

/** Preview with duplicates unticked; they stay visible and can be ticked again. */
const preselected = (candidates: ImportCandidate[], duplicates: Set<string>): Set<string> =>
  new Set(candidates.filter(candidate => !duplicates.has(candidate.key)).map(candidate => candidate.key));

/** Reads the source once on open, then lets the user pick connections and a target folder. */
export function ImportDialog({ source, nodes, busy, onClose, onImport }: ImportDialogProps) {
  const { t } = useT();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const allRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState(NEW_FOLDER);
  const [saving, setSaving] = useState(false);
  const [withPasswords, setWithPasswords] = useState(false);
  // File waiting for a master password; null outside that step.
  const [masterFile, setMasterFile] = useState<string | null>(null);
  const [master, setMaster] = useState('');
  const [masterError, setMasterError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const masterRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useNativeSurfaceBlock(true);

  useEffect(() => { dialogRef.current?.showModal(); }, []);
  // Main holds blobs and the master password while the dialog lives; every way out ends here.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void window.desktopApi.importDiscard(); };
  }, []);

  /** Applies a read or unlock result; a result arriving after unmount is discarded in main. */
  function accept(result: ImportReadResult): void {
    if (!mounted.current) { void window.desktopApi.importDiscard(); return; }
    if (result.canceled) { onClose(); return; }
    if ('passwordRequired' in result) { setMasterFile(result.file); return; }
    setMaster('');
    setMasterFile(null);
    setPreview(result.preview);
    setSelected(preselected(result.preview.candidates, importDuplicates(result.preview.candidates, nodes)));
  }

  // StrictMode mounts twice in development; only the surviving mount opens the file dialog.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      window.desktopApi.importRead(source).then(result => {
        // A StrictMode remount keeps the dialog mounted; only a real unmount discards.
        if (!current && mounted.current) return;
        accept(result);
      }).catch(failure => { if (current) setError(errorText(failure)); });
    });
    return () => { current = false; clearTimeout(timer); };
  }, [source]);

  const candidates = preview?.candidates ?? [];
  const byKey = useMemo(() => new Map(candidates.map(candidate => [candidate.key, candidate])), [candidates]);
  const duplicates = useMemo(() => importDuplicates(candidates, nodes), [candidates, nodes]);
  const plan = useMemo(() => (preview ? buildImportNodes(preview.candidates, selected) : null), [preview, selected]);
  const imported = plan ? selected.size - plan.invalid : 0;
  const allChecked = candidates.length > 0 && selected.size === candidates.length;
  const someChecked = selected.size > 0 && !allChecked;
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = someChecked; }, [someChecked]);
  const locked = busy || saving;
  const hasPasswords = source === 'mremoteng' && candidates.some(candidate => candidate.hasPassword);

  async function unlock(): Promise<void> {
    if (!master || unlocking) return;
    setUnlocking(true);
    setMasterError(null);
    try {
      accept(await window.desktopApi.importUnlock(master));
    } catch (failure) {
      if (!mounted.current) return;
      const coded = decodeError(failure instanceof Error ? failure.message : '');
      if (coded?.code === 'core.importMasterPassword') {
        setMasterError(errorText(failure));
        masterRef.current?.focus();
        masterRef.current?.select();
      } else {
        setMaster('');
        setMasterFile(null);
        setError(errorText(failure));
      }
    } finally {
      if (mounted.current) setUnlocking(false);
    }
  }

  function toggle(key: string): void {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function submit(): Promise<void> {
    if (!preview || !plan || imported === 0) return;
    const parentId = target === NEW_FOLDER || target === ROOT ? undefined : target;
    const list = target === NEW_FOLDER ? [importFolder(folderName(source), plan.nodes)] : plan.nodes;
    setSaving(true);
    const passwords = withPasswords ? importPasswordMap(plan.keys, candidates) : undefined;
    let saved: ImportSaveOutcome | null;
    try { saved = await onImport(list, parentId, passwords); } finally { setSaving(false); }
    if (!saved) return;
    const skipped = candidates.length - imported + preview.skipped.reduce((sum, entry) => sum + entry.count, 0);
    const body = [
      skipped > 0 ? t('vault:import.resultSkipped', { count: skipped }) : '',
      plan.jumpsDropped > 0 ? t('vault:import.resultJumps', { count: plan.jumpsDropped }) : '',
      saved.passwordsImported > 0 ? t('vault:import.resultPasswords', { count: saved.passwordsImported }) : '',
      saved.passwordsFailed > 0 ? t('vault:import.resultPasswordsFailed', { count: saved.passwordsFailed }) : '',
    ].filter(Boolean).join(' ');
    notify.ok(t('vault:import.done', { count: imported }), { body: body || undefined });
    onClose();
  }

  return (
    <dialog ref={dialogRef} className="confirm-dialog import-dialog" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); if (!locked) onClose(); }}>
      <h2 id={`${id}-title`}>{titleText(source)}</h2>
      {!preview && !error && masterFile === null && <p>{t('vault:import.reading')}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      {!preview && !error && masterFile !== null && <form onSubmit={event => { event.preventDefault(); void unlock(); }}>
        <p>{t('vault:import.master.intro')}</p>
        <p className="field-hint">{sourceLine('mremoteng', masterFile)}</p>
        <label className="import-master">
          <span>{t('vault:import.master.label')}</span>
          <input ref={masterRef} type="password" autoComplete="off" autoFocus value={master} readOnly={unlocking}
            aria-invalid={masterError ? true : undefined} aria-describedby={masterError ? `${id}-master-error` : undefined}
            onChange={event => setMaster(event.target.value)} />
        </label>
        {masterError && <p id={`${id}-master-error`} className="field-error" role="alert">{masterError}</p>}
        <div className="form-actions">
          <button className="secondary-button" type="button" onClick={onClose}>{t('common:actions.cancel')}</button>
          <button className="primary-button" type="submit" disabled={!master || unlocking}>{t('vault:import.master.submit')}</button>
        </div>
      </form>}
      {preview && <>
        <p className="field-hint">{sourceLine(source, preview.file)}</p>
        {candidates.length === 0 ? <p>{t('vault:import.empty')}</p> : <>
          <label className="import-all">
            <input ref={allRef} type="checkbox" checked={allChecked} disabled={locked}
              onChange={() => setSelected(allChecked ? new Set() : new Set(candidates.map(candidate => candidate.key)))} />
            {t('vault:import.selectAll')}
          </label>
          <ul className="import-list">
            {candidates.map(candidate => {
              const via = candidate.jumpKey ? byKey.get(candidate.jumpKey) : undefined;
              const address = `${candidate.username ? `${candidate.username}@` : ''}${candidate.host}:${candidate.port}`;
              return <li key={candidate.key} className="import-row">
                <label className="import-main">
                  <input type="checkbox" checked={selected.has(candidate.key)} disabled={locked} onChange={() => toggle(candidate.key)} />
                  <span className="import-text">
                    <span className="import-name">{candidate.name}</span>
                    <small className="import-address">{address}</small>
                  </span>
                </label>
                <div className="import-meta">
                  {candidate.protocol !== 'ssh' && <span>{kindText(candidate.protocol)}</span>}
                  {candidate.folder.length > 0 && <span>{t('vault:import.inFolder', { path: candidate.folder.join(' / ') })}</span>}
                  {via && <span>{t('vault:import.via', { name: via.name })}</span>}
                  {candidate.forwards.length > 0 && <span>{t('vault:import.forwards', { count: candidate.forwards.length })}</span>}
                  {candidate.keyPath && <span title={candidate.keyPath}>{t('vault:import.keyFile')}</span>}
                  {candidate.hasPassword && <span className="import-badge">{t('vault:import.passwords.badge')}</span>}
                  {duplicates.has(candidate.key) && <span className="import-badge">{t('vault:import.duplicate')}</span>}
                </div>
                {candidate.notes.map(code => <small key={code} className="field-hint">{noteText(code)}</small>)}
              </li>;
            })}
          </ul>
        </>}
        {preview.skipped.map(entry => <p key={entry.code} className="field-hint import-skip">{skipText(entry.code, entry.count)}</p>)}
        {hasPasswords && <>
          <label className="import-secrets">
            <input type="checkbox" checked={withPasswords} disabled={locked} onChange={event => setWithPasswords(event.target.checked)} />
            {t('vault:import.passwords.toggle')}
          </label>
          <p className="field-hint">{t('vault:import.passwords.hint')}</p>
        </>}
        <p className="field-hint">{t('vault:import.hint')}</p>
        {(source === 'openssh' || source === 'putty' || source === 'winscp') && <p className="field-hint">{t('vault:import.hintNoPasswords')}</p>}
        <label className="import-target">
          <span>{t('vault:import.target')}</span>
          <select value={target} disabled={locked} onChange={event => setTarget(event.target.value)}>
            <option value={NEW_FOLDER}>{t('vault:import.targetNew', { name: folderName(source) })}</option>
            <option value={ROOT}>{t('vault:import.targetRoot')}</option>
            {folderOptions(nodes).map(folder => <option key={folder.id} value={folder.id}>{folder.label}</option>)}
          </select>
        </label>
      </>}
      {(preview || error || masterFile === null) && <div className="form-actions">
        {error
          ? <button className="secondary-button" type="button" onClick={onClose}>{t('common:actions.close')}</button>
          : <>
            <button className="secondary-button" type="button" disabled={locked} onClick={onClose}>{t('common:actions.cancel')}</button>
            <button className="primary-button" type="button" disabled={!plan || imported === 0 || locked} onClick={() => void submit()}>
              {t('vault:import.submit', { count: imported })}
            </button>
          </>}
      </div>}
    </dialog>
  );
}

import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { TerminalCursorStyle, Vault, VaultSettings } from '../../../shared/vault/types';
import { AUTO_LOCK_LIMITS, TIMEOUT_LIMITS, effectiveTimeouts } from '../../../shared/vault/timeouts';
import { TERMINAL_LIMITS, effectiveTerminalSettings } from '../../../shared/vault/terminal-settings';
import { formatNumber } from '../../../shared/format';
import { VIEW_KINDS, type ViewKind } from '../../../shared/view-kind';
import { VIEW_COLORS, effectiveViewColors, type ViewColor } from '../../../shared/vault/view-colors';
import { SYNC_INTERVALS, type SyncIntervalMinutes, type SyncStatus } from '../../../shared/sync-status';
import { SYNC_SETTINGS_KEYS } from '../sync-keep-keys';
import { errorText } from '../error-text';
import { syncBadgeView } from '../sync-badge';
import { useNativeSurfaceBlock } from '../native-surface';
import { t, useT } from '../i18n';
import { aiProviderSummary, initialSettingsSection, parseFontFamily, parseGroupedNumber, rememberSettingsSection, settingsSections, withAutoLockMinutes, withConfirmBeforeClosing, withTerminal, withTimeouts, withViewColors, type SettingsSection } from '../settings-sections';
import { LanguageSetting } from './LanguageSetting';
import { ThemeSetting } from './ThemeSetting';
import { FileTypeSetting } from './FileTypeSetting';
import { TeamSettings } from './TeamSettings';
import { UpdateSetting } from './UpdateSetting';
import { HelloSetting } from './HelloSetting';
import { ConfirmDialog } from './ConfirmDialog';
import { nextTabIndex } from '../tab-keys';
import '../settings-ui.css';

export interface SettingsDialogProps {
  /** null before unlocking (start card): only "Allgemein" and the locked hint. */
  vault: Vault | null;
  /** File of the unlocked vault (null without one); Windows Hello applies to it. */
  vaultPath: string | null;
  busy: boolean;
  /** Skip the open animation (Ctrl+, and the return from the AI providers). */
  instant?: boolean;
  /** Element focused after showModal(); 'manageAi' falls back to 'close' without a vault. Default 'close'. */
  initialFocus?: 'close' | 'manageAi' | 'manageHostKeys' | 'manageTreeActions';
  onClose: () => void;
  onManageAi: () => void;
  onManageHostKeys: () => void;
  /** Opens the connection tree controls dialog; the button is hidden without it. */
  onManageTreeActions?: () => void;
  /** Vault sync (beta): the shared status, its updates and the entry into the sync dialog (autoSync = connect and sync at once). */
  sync?: { status: SyncStatus | null; onStatus: (status: SyncStatus) => void; onOpen: (autoSync: boolean) => void;
    /** Restores device-local parts from a sync backup; resolves when done (the caller reports the result). */
    onRestoreLocalParts?: () => Promise<void> };
  onRemoteLab?: () => void;
  onSaveSettings: (settings: VaultSettings) => Promise<boolean>;
}

/** Full literals, so unused keys can be found by search. */
const sectionTitle = (section: SettingsSection): string => ({
  general: t('app:settings.sections.general'),
  vault: t('app:settings.sections.vault'),
  connections: t('app:settings.sections.connections'),
  terminal: t('app:settings.sections.terminal'),
  views: t('app:settings.sections.views'),
  assistant: t('app:settings.sections.assistant'),
  team: t('app:settings.sections.team'),
})[section];

const kindLabel = (kind: ViewKind): string => ({
  terminal: t('app:settings.views.kind.terminal'),
  files: t('app:settings.views.kind.files'),
  containers: t('app:settings.views.kind.containers'),
  kubernetes: t('app:settings.views.kind.kubernetes'),
  rdp: t('app:settings.views.kind.rdp'),
} as const satisfies Record<ViewKind, string>)[kind];

const colorLabel = (color: ViewColor): string => ({
  none: t('app:settings.views.color.none'),
  red: t('app:settings.views.color.red'),
  orange: t('app:settings.views.color.orange'),
  yellow: t('app:settings.views.color.yellow'),
  green: t('app:settings.views.color.green'),
  blue: t('app:settings.views.color.blue'),
  violet: t('app:settings.views.color.violet'),
} as const satisfies Record<ViewColor, string>)[color];

interface NumberSettingProps {
  id: string;
  label: string;
  unit: string;
  value: number;
  limits: readonly [number, number];
  /** Shown text of the value; default plain digits. */
  format?: (value: number) => string;
  busy: boolean;
  /** Section hint, referenced by aria-describedby. */
  hintId: string;
  onCommit: (value: number) => void;
}

/** Whole-number field: commits on blur or Enter only, so focus survives Tab between fields. */
function NumberSetting({ id, label, unit, value, limits, format = String, busy, hintId, onCommit }: NumberSettingProps) {
  const { t } = useT();
  const [draft, setDraft] = useState(format(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setDraft(format(value)); setInvalid(false); }, [value]);
  function commit(): void {
    const parsed = parseGroupedNumber(draft, limits);
    setInvalid(parsed === null);
    if (parsed !== null && parsed !== value) onCommit(parsed);
  }
  return (
    <div className="settings-number">
      <label htmlFor={id}>{label}</label>
      {/* readOnly, not disabled: a disabled field would drop the focus while the blur commit saves. */}
      <input id={id} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} value={draft} readOnly={busy}
        aria-invalid={invalid || undefined} aria-describedby={`${id}-unit ${hintId}${invalid ? ` ${id}-error` : ''}`}
        onChange={event => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      <span id={`${id}-unit`}>{unit}</span>
      {invalid && <p className="field-error" id={`${id}-error`} role="alert">{t('app:settings.rangeError', { min: format(limits[0]), max: format(limits[1]) })}</p>}
    </div>
  );
}

interface FontSettingProps {
  id: string;
  /** Saved font name; '' = default. */
  value: string;
  busy: boolean;
  hintId: string;
  onCommit: (value: string) => void;
}

/** Font name: commits on blur or Enter; an invalid name keeps the saved one. */
function FontSetting({ id, value, busy, hintId, onCommit }: FontSettingProps) {
  const { t } = useT();
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setDraft(value); setInvalid(false); }, [value]);
  function commit(): void {
    const parsed = parseFontFamily(draft);
    setInvalid(parsed === null);
    if (parsed !== null && parsed !== value) onCommit(parsed);
  }
  return (
    <div className="settings-field">
      <label htmlFor={id}>{t('app:settings.terminal.font.label')}</label>
      {/* readOnly, not disabled: see NumberSetting. */}
      <input id={id} type="text" placeholder={t('app:settings.terminal.font.placeholder')} autoComplete="off" spellCheck={false} value={draft} readOnly={busy}
        aria-invalid={invalid || undefined} aria-describedby={`${hintId}${invalid ? ` ${id}-error` : ''}`}
        onChange={event => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      {invalid && <p className="field-error" id={`${id}-error`} role="alert">{t('app:settings.terminal.font.error')}</p>}
    </div>
  );
}

/** Language, colour scheme, file association, vault, terminal and AI provider entry points; every value applies immediately. */
export function SettingsDialog({ vault, vaultPath, busy, instant, initialFocus = 'close', onClose, onManageAi, onManageHostKeys, onManageTreeActions, onSaveSettings, sync, onRemoteLab }: SettingsDialogProps) {
  const { t } = useT();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const manageRef = useRef<HTMLButtonElement>(null);
  const hostKeysRef = useRef<HTMLButtonElement>(null);
  const treeActionsRef = useRef<HTMLButtonElement>(null);
  const terminal = effectiveTerminalSettings(vault?.settings);
  const [selected, setSelected] = useState<SettingsSection>(() => initialSettingsSection(vault, initialFocus, sync?.status ?? null));
  const sections = settingsSections(vault, sync?.status ?? null);
  const active = sections.includes(selected) ? selected : 'general';
  const viewColors = effectiveViewColors(vault?.settings);
  function select(section: SettingsSection): void { setSelected(section); rememberSettingsSection(section); }
  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'tab') return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const next = nextTabIndex(event.key, buttons.indexOf(event.target as HTMLButtonElement), buttons.length);
    if (next === null) return;
    event.preventDefault();
    select(sections[next]!);
    buttons[next]!.focus();
  }
  const [syncFailure, setSyncFailure] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const syncStatus = sync?.status ?? null;
  const syncView = syncStatus?.vault ? syncBadgeView(syncStatus.vault) : undefined;
  useNativeSurfaceBlock(true);
  useEffect(() => {
    dialogRef.current?.showModal();
    // Not the language select: an arrow key there would switch the language of every window.
    const first = initialFocus === 'manageAi' ? manageRef.current : initialFocus === 'manageHostKeys' ? hostKeysRef.current : initialFocus === 'manageTreeActions' ? treeActionsRef.current : null;
    (first ?? closeRef.current)?.focus();
  }, []);

  return (
    <dialog ref={dialogRef} className="confirm-dialog settings-dialog" data-instant={instant ? '' : undefined}
      aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id={`${id}-title`}>{t('app:settings.title')}</h2>
      {vault && <div role="tablist" className="settings-tabs" aria-label={t('app:settings.tabsLabel')} onKeyDown={onTabKeyDown}>
        {sections.map(s => <button key={s} type="button" className="settings-tab" role="tab" id={`${id}-tab-${s}`} aria-selected={s === active}
          aria-controls={`${id}-panel`} tabIndex={s === active ? 0 : -1} onClick={() => select(s)}>{sectionTitle(s)}</button>)}
      </div>}
      {[active].map(section => <section key={section} className="settings-section"
        {...(vault ? { role: 'tabpanel', id: `${id}-panel`, 'aria-labelledby': `${id}-tab-${active}` } : {})}>
        {section === 'general' && <>
          <div className="settings-stack"><LanguageSetting /><ThemeSetting /><FileTypeSetting /></div>
          <UpdateSetting />
          {sync && syncStatus && <section className="settings-beta-sync" aria-labelledby={`${id}-beta`}>
            <h4 id={`${id}-beta`}>{t('app:settings.beta.title')}</h4>
            <label className="settings-check">
              <input type="checkbox" checked={syncStatus.beta} disabled={busy || !syncStatus.available} aria-describedby={`${id}-beta-hint`}
                onChange={event => { setSyncFailure(null); window.desktopApi.syncSetBeta(event.target.checked).then(sync.onStatus).catch((error: unknown) => setSyncFailure(errorText(error))); }} />
              {t('app:settings.beta.serverSync')}</label>
            <p className="settings-hint" id={`${id}-beta-hint`}>{t('app:settings.beta.hint')}</p>
            {!syncStatus.available && <p className="settings-hint">{t('app:settings.beta.unavailable')}</p>}
            {syncStatus.beta && syncStatus.available && syncStatus.vault === undefined && <>
              <p className="settings-hint">{t('app:settings.beta.loadVaultHint')}</p>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => sync.onOpen(false)}>{t('app:settings.beta.loadVault')}</button>
            </>}
            {syncFailure && <p className="field-error" role="alert">{syncFailure}</p>}
          </section>}
          {onRemoteLab && <button type="button" className="secondary-button" onClick={onRemoteLab} disabled={busy}>{t('remoteLab:entry')}</button>}
          {!vault && <p className="settings-hint">{t('app:settings.locked')}</p>}
        </>}
        {section === 'vault' && vault && <>
          <div className="settings-numbers">
          <NumberSetting id={`${id}-autolock`} label={t('app:settings.autoLock.label')} unit={t('app:settings.autoLock.unit')}
            value={vault.settings.autoLockMinutes} limits={AUTO_LOCK_LIMITS} busy={busy} hintId={`${id}-autolock-hint`}
            onCommit={minutes => void onSaveSettings(withAutoLockMinutes(vault.settings, minutes))} />
          </div>
          <p className="settings-hint" id={`${id}-autolock-hint`}>{t('app:settings.autoLock.hint')}</p>
          {vaultPath && <HelloSetting filePath={vaultPath} busy={busy} />}
          {sync && syncStatus?.beta && syncStatus.available && syncStatus.vault !== undefined && <section className="settings-vault-sync" aria-labelledby={`${id}-vault-sync`}>
            <h4 id={`${id}-vault-sync`}>{t('app:settings.vaultSync.title')}</h4>
            {syncStatus.vault?.mode === 'server' ? <>
              <p className="settings-summary">{t('app:settings.vaultSync.server', { url: syncStatus.vault.serverUrl })}</p>
              {syncView && <p className="settings-hint">{t(syncView.textKey)}</p>}
              <div className="settings-field">
              <label htmlFor={`${id}-sync-interval`}>{t(SYNC_SETTINGS_KEYS.intervalLabel)}</label>
              <select id={`${id}-sync-interval`} value={syncStatus.intervalMinutes} disabled={busy} aria-describedby={`${id}-sync-interval-hint`}
                onChange={event => { setSyncFailure(null); window.desktopApi.syncSetInterval(Number(event.target.value) as SyncIntervalMinutes).then(sync.onStatus).catch((error: unknown) => setSyncFailure(errorText(error))); }}>
                {SYNC_INTERVALS.map(minutes => <option key={minutes} value={minutes}>{minutes === 0 ? t(SYNC_SETTINGS_KEYS.intervalOff) : t(SYNC_SETTINGS_KEYS.intervalMinutes, { count: minutes })}</option>)}
              </select>
              </div>
              <p className="settings-hint" id={`${id}-sync-interval-hint`}>{t(SYNC_SETTINGS_KEYS.intervalHint)}</p>
              <div className="settings-vault-sync-actions">
                <button type="button" className="secondary-button" disabled={busy} onClick={() => sync.onOpen(true)}>{t('app:settings.vaultSync.syncNow')}</button>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => setConfirmUnlink(true)}>{t('app:settings.vaultSync.unlink')}</button>
              </div>
            </> : <>
              <p className="settings-summary">{t('app:settings.vaultSync.local')}</p>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => sync.onOpen(false)}>{t('app:settings.vaultSync.link')}</button>
            </>}
            {sync.onRestoreLocalParts && <>
              <button type="button" className="secondary-button" disabled={busy || restoring} aria-describedby={`${id}-restore-hint`}
                onClick={() => { setRestoring(true); void sync.onRestoreLocalParts?.().finally(() => setRestoring(false)); }}>{t(SYNC_SETTINGS_KEYS.restoreButton)}</button>
              <p className="settings-hint" id={`${id}-restore-hint`}>{t(SYNC_SETTINGS_KEYS.restoreHint)}</p>
            </>}
            {syncFailure && <p className="field-error" role="alert">{syncFailure}</p>}
          </section>}
          {confirmUnlink && sync && <ConfirmDialog title={t('app:settings.vaultSync.unlinkTitle')} description={t('app:settings.vaultSync.unlinkBody')} confirmLabel={t('app:settings.vaultSync.unlink')}
            destructive={false} busy={false} onCancel={() => setConfirmUnlink(false)}
            onConfirm={() => { setConfirmUnlink(false); setSyncFailure(null); window.desktopApi.syncUnlink().then(sync.onStatus).catch((error: unknown) => setSyncFailure(errorText(error))); }} />}
        </>}
        {section === 'connections' && vault && <>
          <label className="settings-check">
            <input type="checkbox" checked={vault.settings.confirmBeforeClosingSession} disabled={busy} aria-describedby={`${id}-confirm-hint`}
              onChange={event => void onSaveSettings(withConfirmBeforeClosing(vault.settings, event.target.checked))} />
            {t('app:settings.confirmClose.label')}</label>
          <p className="settings-hint" id={`${id}-confirm-hint`}>{t('app:settings.confirmClose.hint')}</p>
          <div className="settings-numbers">
          <NumberSetting id={`${id}-idle`} label={t('app:settings.timeouts.idle.label')} unit={t('app:settings.timeouts.idle.unit')}
            value={effectiveTimeouts(vault.settings).idleMinutes} limits={TIMEOUT_LIMITS.idleMinutes} busy={busy} hintId={`${id}-timeouts-hint`}
            onCommit={idleMinutes => void onSaveSettings(withTimeouts(vault.settings, { idleMinutes }))} />
          <NumberSetting id={`${id}-keepalive`} label={t('app:settings.timeouts.keepalive.label')} unit={t('app:settings.timeouts.keepalive.unit')}
            value={effectiveTimeouts(vault.settings).keepaliveSeconds} limits={TIMEOUT_LIMITS.keepaliveSeconds} busy={busy} hintId={`${id}-timeouts-hint`}
            onCommit={keepaliveSeconds => void onSaveSettings(withTimeouts(vault.settings, { keepaliveSeconds }))} />
          <NumberSetting id={`${id}-keepalive-count`} label={t('app:settings.timeouts.keepaliveCount.label')} unit={t('app:settings.timeouts.keepaliveCount.unit')}
            value={effectiveTimeouts(vault.settings).keepaliveCount} limits={TIMEOUT_LIMITS.keepaliveCount} busy={busy} hintId={`${id}-timeouts-hint`}
            onCommit={keepaliveCount => void onSaveSettings(withTimeouts(vault.settings, { keepaliveCount }))} />
          <NumberSetting id={`${id}-connect`} label={t('app:settings.timeouts.connect.label')} unit={t('app:settings.timeouts.connect.unit')}
            value={effectiveTimeouts(vault.settings).connectSeconds} limits={TIMEOUT_LIMITS.connectSeconds} busy={busy} hintId={`${id}-timeouts-hint`}
            onCommit={connectSeconds => void onSaveSettings(withTimeouts(vault.settings, { connectSeconds }))} />
          </div>
          <p className="settings-hint" id={`${id}-timeouts-hint`}>{t('app:settings.timeouts.hint')}</p>
          <button ref={hostKeysRef} type="button" className="secondary-button settings-host-keys" disabled={busy}
            aria-describedby={`${id}-hostkeys-hint`} onClick={onManageHostKeys}>{t('app:settings.hostKeys.manage')}</button>
          <p className="settings-hint" id={`${id}-hostkeys-hint`}>{t('app:settings.hostKeys.hint')}</p>
          {onManageTreeActions && <>
            <button ref={treeActionsRef} type="button" className="secondary-button settings-tree-actions" disabled={busy}
              aria-describedby={`${id}-treeactions-hint`} onClick={onManageTreeActions}>{t('app:settings.treeActions.manage')}</button>
            <p className="settings-hint" id={`${id}-treeactions-hint`}>{t('app:settings.treeActions.hint')}</p>
          </>}
        </>}
        {section === 'terminal' && vault && <>
          <FontSetting id={`${id}-font`} value={terminal.fontFamily} busy={busy} hintId={`${id}-terminal-hint`}
            onCommit={fontFamily => void onSaveSettings(withTerminal(vault.settings, { fontFamily }))} />
          <div className="settings-numbers">
          <NumberSetting id={`${id}-font-size`} label={t('app:settings.terminal.fontSize.label')} unit={t('app:settings.terminal.fontSize.unit')}
            value={terminal.fontSize} limits={TERMINAL_LIMITS.fontSize} busy={busy} hintId={`${id}-terminal-hint`}
            onCommit={fontSize => void onSaveSettings(withTerminal(vault.settings, { fontSize }))} />
          <NumberSetting id={`${id}-scrollback`} label={t('app:settings.terminal.scrollback.label')} unit={t('app:settings.terminal.scrollback.unit')}
            value={terminal.scrollback} limits={TERMINAL_LIMITS.scrollback} format={formatNumber} busy={busy} hintId={`${id}-terminal-hint`}
            onCommit={scrollback => void onSaveSettings(withTerminal(vault.settings, { scrollback }))} />
          </div>
          <div className="settings-field">
            <label htmlFor={`${id}-cursor`}>{t('app:settings.terminal.cursor.label')}</label>
            <select id={`${id}-cursor`} value={terminal.cursorStyle} disabled={busy} aria-describedby={`${id}-terminal-hint`}
              onChange={event => void onSaveSettings(withTerminal(vault.settings, { cursorStyle: event.target.value as TerminalCursorStyle }))}>
              <option value="block">{t('app:settings.terminal.cursor.block')}</option>
              <option value="bar">{t('app:settings.terminal.cursor.bar')}</option>
              <option value="underline">{t('app:settings.terminal.cursor.underline')}</option>
            </select>
          </div>
          <label className="settings-check">
            <input type="checkbox" checked={terminal.cursorBlink} disabled={busy} aria-describedby={`${id}-terminal-hint`}
              onChange={event => void onSaveSettings(withTerminal(vault.settings, { cursorBlink: event.target.checked }))} />
            {t('app:settings.terminal.blink')}</label>
          <p className="settings-hint" id={`${id}-terminal-hint`}>{t('app:settings.terminal.hint')}</p>
        </>}
        {section === 'views' && vault && <>
          <div className="settings-views">
            {VIEW_KINDS.map(kind => <Fragment key={kind}>
              <span id={`${id}-view-${kind}`}>{kindLabel(kind)}</span>
              <div role="group" className="view-swatches" aria-labelledby={`${id}-view-${kind}`}>
                {VIEW_COLORS.map(c => <button key={c} type="button" className="view-swatch" data-view-color={c === 'none' ? undefined : c}
                  data-none={c === 'none' || undefined} aria-pressed={viewColors[kind] === c} aria-disabled={busy || undefined}
                  aria-label={t('app:settings.views.swatchAria', { kind: kindLabel(kind), color: colorLabel(c) })} title={colorLabel(c)}
                  onClick={() => { if (!busy && viewColors[kind] !== c) void onSaveSettings(withViewColors(vault.settings, kind, c)); }} />)}
              </div>
            </Fragment>)}
          </div>
          <p className="settings-hint">{t('app:settings.views.hint')}</p>
        </>}
        {section === 'assistant' && vault && <>
          <p className="settings-summary">{aiProviderSummary(vault.ai)}</p>
          <button ref={manageRef} type="button" className="secondary-button" disabled={busy} onClick={onManageAi}>{t('app:settings.assistant.manage')}</button>
        </>}
        {section === 'team' && vault && sync && syncStatus?.vault?.mode === 'server' && <TeamSettings serverUrl={syncStatus.vault.serverUrl} busy={busy} onOpenDialog={() => sync.onOpen(false)} />}
      </section>)}
      <div className="form-actions"><button ref={closeRef} type="button" className="primary-button" disabled={busy} onClick={onClose}>{t('common:actions.close')}</button></div>
    </dialog>
  );
}

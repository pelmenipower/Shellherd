import type { AiSettings, ConnectionTimeouts, TerminalSettings, Vault, VaultSettings } from '../../shared/vault/types';
import { effectiveTimeouts, parseBounded } from '../../shared/vault/timeouts';
import { FONT_FAMILY_MAX, FONT_FAMILY_PATTERN, effectiveTerminalSettings } from '../../shared/vault/terminal-settings';
import { effectiveViewColors } from '../../shared/vault/view-colors';
import type { ViewColor } from '../../shared/vault/view-colors';
import type { SyncStatus } from '../../shared/sync-status';
import type { ViewKind } from '../../shared/view-kind';
import { t } from './i18n';

export const SETTINGS_SECTIONS = ['general', 'vault', 'connections', 'terminal', 'views', 'assistant', 'team'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** ['general'] without a vault; with one all but 'team', which only admins of a multi-user server (beta on) get. */
export function settingsSections(vault: Vault | null, sync: SyncStatus | null = null): readonly SettingsSection[] {
  if (!vault) return ['general'];
  const team = Boolean(sync?.beta && sync.available && sync.vault?.mode === 'server' && sync.vault.admin === true);
  return team ? SETTINGS_SECTIONS : SETTINGS_SECTIONS.filter(section => section !== 'team');
}

/** Section last shown; the dialog reopens there (module state, not saved). */
let remembered: SettingsSection = 'general';

export function rememberSettingsSection(section: SettingsSection): void {
  remembered = section;
}

/** manageAi -> 'assistant', manageHostKeys and manageTreeActions -> 'connections' (only with a vault); else the remembered section if offered; else 'general'. */
export function initialSettingsSection(vault: Vault | null, initialFocus?: 'close' | 'manageAi' | 'manageHostKeys' | 'manageTreeActions', sync: SyncStatus | null = null): SettingsSection {
  const offered = settingsSections(vault, sync);
  const wanted: SettingsSection | null = initialFocus === 'manageAi' ? 'assistant' : initialFocus === 'manageHostKeys' || initialFocus === 'manageTreeActions' ? 'connections' : null;
  if (wanted && offered.includes(wanted)) return wanted;
  return offered.includes(remembered) ? remembered : 'general';
}

/** "Noch kein Anbieter eingerichtet." or "2 Anbieter, Standard: Azure"; the default falls back to the first provider. */
export function aiProviderSummary(ai: AiSettings | undefined): string {
  const providers = ai?.providers ?? [];
  if (providers.length === 0) return t('app:settings.assistant.none');
  const standard = providers.find(item => item.id === ai?.defaultProviderId) ?? providers[0]!;
  return t('app:settings.assistant.summary', { count: providers.length, name: standard.name });
}

/** New object; only confirmBeforeClosingSession changes. */
export function withConfirmBeforeClosing(settings: VaultSettings, value: boolean): VaultSettings {
  return { ...settings, confirmBeforeClosingSession: value };
}

/** New object; only autoLockMinutes changes. */
export function withAutoLockMinutes(settings: VaultSettings, minutes: number): VaultSettings {
  return { ...settings, autoLockMinutes: minutes };
}

/** Stores the full object, based on effectiveTimeouts(settings). */
export function withTimeouts(settings: VaultSettings, patch: Partial<ConnectionTimeouts>): VaultSettings {
  return { ...settings, timeouts: { ...effectiveTimeouts(settings), ...patch } };
}

/** Stores the full object, based on effectiveTerminalSettings(settings). */
export function withTerminal(settings: VaultSettings, patch: Partial<TerminalSettings>): VaultSettings {
  return { ...settings, terminal: { ...effectiveTerminalSettings(settings), ...patch } };
}

/** Trimmed name ('' = default), or null when it has a forbidden character or is longer than FONT_FAMILY_MAX. */
export function parseFontFamily(draft: string): string | null {
  const value = draft.trim();
  return value.length <= FONT_FAMILY_MAX && FONT_FAMILY_PATTERN.test(value) ? value : null;
}

/** Whole number with optional thousands grouping ("5.000", "5,000", "5 000"), then parseBounded; the display of scrollback uses grouping. */
export function parseGroupedNumber(draft: string, limits: readonly [number, number]): number | null {
  const text = draft.trim();
  const plain = /^\d{1,3}(?:[.,\s]\d{3})+$/.test(text) ? text.replace(/\D/g, '') : text;
  return parseBounded(plain, limits);
}

/** New object; stores all five kinds (based on effectiveViewColors), only `kind` changes. */
export function withViewColors(settings: VaultSettings, kind: ViewKind, color: ViewColor): VaultSettings {
  return { ...settings, viewColors: { ...effectiveViewColors(settings), [kind]: color } };
}

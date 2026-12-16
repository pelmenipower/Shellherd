import { afterEach, describe, expect, it } from 'vitest';
import type { AiSettings, Vault } from '../../shared/vault/types';
import { exampleVault } from '../../shared/vault/example';
import { i18n } from './i18n';
import { DEFAULT_TIMEOUTS } from '../../shared/vault/timeouts';
import { DEFAULT_TERMINAL_SETTINGS, TERMINAL_LIMITS } from '../../shared/vault/terminal-settings';
import { DEFAULT_VIEW_COLORS } from '../../shared/vault/view-colors';
import type { SyncStatus } from '../../shared/sync-status';
import { aiProviderSummary, initialSettingsSection, parseFontFamily, parseGroupedNumber, rememberSettingsSection, settingsSections, withAutoLockMinutes, withConfirmBeforeClosing, withTerminal, withTimeouts, withViewColors } from './settings-sections';

afterEach(async () => { await i18n.changeLanguage('de-DE'); rememberSettingsSection('general'); });

const openai = { id: 'p1', name: 'OpenAI', kind: 'openai', model: 'gpt' } as const;
const azure = { id: 'p2', name: 'Azure', kind: 'azure', model: 'gpt' } as const;

describe('settingsSections', () => {
  it('offers only "general" without a vault', () => {
    expect(settingsSections(null)).toEqual(['general']);
  });

  it('offers all sections with a vault', () => {
    const vault = { ...exampleVault } satisfies Vault;
    expect(settingsSections(vault)).toEqual(['general', 'vault', 'connections', 'terminal', 'views', 'assistant']);
  });
});

describe('team section', () => {
  const vault = { ...exampleVault } satisfies Vault;
  const status = (over: Partial<SyncStatus> = {}, admin: boolean | undefined = true, mode: 'server' | 'local' = 'server'): SyncStatus => ({ beta: true, available: true, intervalMinutes: 5,
    vault: mode === 'server' ? { mode: 'server', serverUrl: 'https://s/', phase: 'synced', ...(admin ? { admin: true as const } : {}) } : { mode: 'local' }, ...over });
  it('is offered last, only to admins of a server vault with beta on', () => {
    expect(settingsSections(vault, status())).toEqual(['general', 'vault', 'connections', 'terminal', 'views', 'assistant', 'team']);
    expect(settingsSections(vault, null)).not.toContain('team');
    expect(settingsSections(vault, status({}, false))).not.toContain('team');
    expect(settingsSections(vault, status({ beta: false }))).not.toContain('team');
    expect(settingsSections(vault, status({ available: false }))).not.toContain('team');
    expect(settingsSections(vault, status({}, true, 'local'))).not.toContain('team');
    expect(settingsSections(vault, status({ vault: undefined }))).not.toContain('team');
    expect(settingsSections(null, status())).toEqual(['general']);
  });
  it('falls back to general for a remembered team tab without admin rights', () => {
    rememberSettingsSection('team');
    expect(initialSettingsSection(vault, undefined, status())).toBe('team');
    expect(initialSettingsSection(vault, undefined, status({}, false))).toBe('general');
    expect(initialSettingsSection(vault)).toBe('general');
  });
});

describe('aiProviderSummary', () => {
  it('says that nothing is set up', () => {
    expect(aiProviderSummary(undefined)).toBe('Noch kein Anbieter eingerichtet.');
    expect(aiProviderSummary({ providers: [] })).toBe('Noch kein Anbieter eingerichtet.');
  });

  it('falls back to the first provider as default', () => {
    expect(aiProviderSummary({ providers: [openai] })).toBe('1 Anbieter, Standard: OpenAI');
    expect(aiProviderSummary({ providers: [openai, azure], defaultProviderId: 'gone' })).toBe('2 Anbieter, Standard: OpenAI');
  });

  it('names the configured default', () => {
    const ai: AiSettings = { providers: [openai, azure], defaultProviderId: 'p2' };
    expect(aiProviderSummary(ai)).toBe('2 Anbieter, Standard: Azure');
  });

  it('follows the UI language', async () => {
    await i18n.changeLanguage('en-US');
    expect(aiProviderSummary({ providers: [openai, azure], defaultProviderId: 'p2' })).toBe('2 providers, default: Azure');
    expect(aiProviderSummary({ providers: [openai] })).toBe('1 provider, default: OpenAI');
  });
});

describe('withConfirmBeforeClosing', () => {
  it('returns a new object and changes only the flag', () => {
    const settings = { theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: true } as const;
    const next = withConfirmBeforeClosing(settings, false);
    expect(next).not.toBe(settings);
    expect(next).toEqual({ theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: false });
    expect(settings.confirmBeforeClosingSession).toBe(true);
  });
});

describe('withAutoLockMinutes', () => {
  it('returns a new object and changes only the minutes', () => {
    const settings = { theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: true } as const;
    const next = withAutoLockMinutes(settings, 20);
    expect(next).not.toBe(settings);
    expect(next).toEqual({ theme: 'dark', autoLockMinutes: 20, confirmBeforeClosingSession: true });
  });
});

describe('withTimeouts', () => {
  const base = { theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: true } as const;

  it('stores the full object with defaults plus the patch when the vault has none', () => {
    expect(withTimeouts(base, { idleMinutes: 30 }).timeouts).toEqual({ ...DEFAULT_TIMEOUTS, idleMinutes: 30 });
  });

  it('changes only the patched key of an existing object', () => {
    const settings = { ...base, timeouts: { idleMinutes: 5, keepaliveSeconds: 20, keepaliveCount: 4, connectSeconds: 60 } };
    const next = withTimeouts(settings, { keepaliveCount: 6 });
    expect(next.timeouts).toEqual({ idleMinutes: 5, keepaliveSeconds: 20, keepaliveCount: 6, connectSeconds: 60 });
    expect(settings.timeouts.keepaliveCount).toBe(4);
    expect(next.autoLockMinutes).toBe(7);
  });
});

describe('withTerminal', () => {
  const base = { theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: true } as const;

  it('stores the full object with defaults plus the patch when the vault has none', () => {
    expect(withTerminal(base, { cursorStyle: 'bar' }).terminal).toEqual({ ...DEFAULT_TERMINAL_SETTINGS, cursorStyle: 'bar' });
  });

  it('changes only the patched key of an existing object', () => {
    const settings = { ...base, terminal: { fontFamily: 'Fira', fontSize: 12, scrollback: 9000, cursorStyle: 'block', cursorBlink: true } as const };
    const next = withTerminal(settings, { cursorBlink: false });
    expect(next.terminal).toEqual({ fontFamily: 'Fira', fontSize: 12, scrollback: 9000, cursorStyle: 'block', cursorBlink: false });
    expect(settings.terminal.cursorBlink).toBe(true);
    expect(next.timeouts).toBeUndefined();
  });
});

describe('parseFontFamily', () => {
  it('accepts blank as the default and trims names', () => {
    expect(parseFontFamily('')).toBe('');
    expect(parseFontFamily('   ')).toBe('');
    expect(parseFontFamily('  Fira Code ')).toBe('Fira Code');
    expect(parseFontFamily('Source_Code-Pro.2')).toBe('Source_Code-Pro.2');
    expect(parseFontFamily('Schrift Köln')).toBe('Schrift Köln');
  });

  it('rejects quotes, commas and other characters', () => {
    expect(parseFontFamily('"Fira"')).toBeNull();
    expect(parseFontFamily('Fira, serif')).toBeNull();
    expect(parseFontFamily('Fira;')).toBeNull();
  });

  it('allows up to 64 characters', () => {
    expect(parseFontFamily('a'.repeat(64))).toBe('a'.repeat(64));
    expect(parseFontFamily('a'.repeat(65))).toBeNull();
  });
});

describe('parseGroupedNumber', () => {
  const scrollback = TERMINAL_LIMITS.scrollback;

  it('reads plain and grouped whole numbers within the limits', () => {
    expect(parseGroupedNumber('5000', scrollback)).toBe(5000);
    expect(parseGroupedNumber('5.000', scrollback)).toBe(5000);
    expect(parseGroupedNumber('5,000', scrollback)).toBe(5000);
    expect(parseGroupedNumber('50 000', scrollback)).toBe(50000);
    expect(parseGroupedNumber(' 14 ', TERMINAL_LIMITS.fontSize)).toBe(14);
  });

  it('rejects values outside the limits', () => {
    expect(parseGroupedNumber('50.001', scrollback)).toBeNull();
    expect(parseGroupedNumber('999', scrollback)).toBeNull();
    expect(parseGroupedNumber('33', TERMINAL_LIMITS.fontSize)).toBeNull();
  });

  it('rejects decimals, malformed groups and blanks', () => {
    expect(parseGroupedNumber('1.5', scrollback)).toBeNull();
    expect(parseGroupedNumber('5.00', scrollback)).toBeNull();
    expect(parseGroupedNumber('1.000.0', scrollback)).toBeNull();
    expect(parseGroupedNumber('', scrollback)).toBeNull();
    expect(parseGroupedNumber('abc', scrollback)).toBeNull();
  });
});

describe('initialSettingsSection', () => {
  const vault = { ...exampleVault } satisfies Vault;

  it('starts on general by default', () => {
    expect(initialSettingsSection(vault)).toBe('general');
    expect(initialSettingsSection(null)).toBe('general');
  });

  it('maps the initial focus to its section, only with a vault', () => {
    expect(initialSettingsSection(vault, 'manageAi')).toBe('assistant');
    expect(initialSettingsSection(vault, 'manageHostKeys')).toBe('connections');
    expect(initialSettingsSection(null, 'manageAi')).toBe('general');
    expect(initialSettingsSection(null, 'manageHostKeys')).toBe('general');
    expect(initialSettingsSection(vault, 'manageTreeActions')).toBe('connections');
    expect(initialSettingsSection(null, 'manageTreeActions')).toBe('general');
    expect(initialSettingsSection(vault, 'close')).toBe('general');
  });

  it('restores the remembered section if offered', () => {
    rememberSettingsSection('views');
    expect(initialSettingsSection(vault)).toBe('views');
    expect(initialSettingsSection(null)).toBe('general');
    expect(initialSettingsSection(vault, 'manageAi')).toBe('assistant');
  });
});

describe('withViewColors', () => {
  const base = { theme: 'dark', autoLockMinutes: 7, confirmBeforeClosingSession: true } as const;

  it('stores all five kinds with defaults plus the change', () => {
    const next = withViewColors(base, 'files', 'green');
    expect(next).not.toBe(base);
    expect(next.viewColors).toEqual({ ...DEFAULT_VIEW_COLORS, files: 'green' });
    expect(next.autoLockMinutes).toBe(7);
  });

  it('keeps the other kinds of an existing object', () => {
    const next = withViewColors({ ...base, viewColors: { rdp: 'violet' } }, 'terminal', 'none');
    expect(next.viewColors).toEqual({ ...DEFAULT_VIEW_COLORS, rdp: 'violet', terminal: 'none' });
  });
});

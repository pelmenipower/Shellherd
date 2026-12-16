import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const screen = vi.hoisted(() => ({ getAllDisplays: vi.fn(), getPrimaryDisplay: vi.fn() }));
vi.mock('electron', () => ({ screen }));

import { DEFAULT_APP_SETTINGS, MAX_RECENT_VAULTS, readAppSettings, writeAppSettings } from './app-settings';
import type { MainWindowState, RecentVaultEntry } from './app-settings';
import { visibleBounds } from './windows';

const mainWindow: MainWindowState = { bounds: { x: 10, y: 20, width: 1200, height: 900 }, maximized: true };

describe('app settings', () => {
  let dir: string;
  let file: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shellherd-settings-')); file = join(dir, 'settings.json'); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('returns defaults for a missing file', () => {
    expect(readAppSettings(file)).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_APP_SETTINGS).toEqual({ language: 'system', theme: 'dark', update: { enabled: true } });
  });

  it('returns defaults for a broken or non-object file', () => {
    writeFileSync(file, '{nope');
    expect(readAppSettings(file)).toEqual(DEFAULT_APP_SETTINGS);
    writeFileSync(file, '[1,2]');
    expect(readAppSettings(file)).toEqual(DEFAULT_APP_SETTINGS);
    writeFileSync(file, 'null');
    expect(readAppSettings(file)).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('falls back to system for an invalid language', () => {
    writeFileSync(file, JSON.stringify({ language: 'fr-FR' }));
    expect(readAppSettings(file).language).toBe('system');
  });

  it('reads a valid language', () => {
    writeFileSync(file, JSON.stringify({ language: 'en-US' }));
    expect(readAppSettings(file).language).toBe('en-US');
  });

  it('reads a valid theme and falls back to dark for an invalid one', () => {
    writeFileSync(file, JSON.stringify({ theme: 'light' }));
    expect(readAppSettings(file).theme).toBe('light');
    writeFileSync(file, JSON.stringify({ theme: 'system' }));
    expect(readAppSettings(file).theme).toBe('system');
    writeFileSync(file, JSON.stringify({ theme: 'blue' }));
    expect(readAppSettings(file).theme).toBe('dark');
    writeFileSync(file, JSON.stringify({ theme: 42 }));
    expect(readAppSettings(file).theme).toBe('dark');
  });

  it('reads a valid main window state', () => {
    writeFileSync(file, JSON.stringify({ language: 'en-US', mainWindow }));
    expect(readAppSettings(file)).toEqual({ language: 'en-US', theme: 'dark', mainWindow, update: { enabled: true } });
  });

  it('ignores a broken main window state and keeps the language', () => {
    writeFileSync(file, JSON.stringify({ language: 'de-DE', mainWindow: { ...mainWindow, bounds: { ...mainWindow.bounds, width: 100 } } }));
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'dark', update: { enabled: true } });
    writeFileSync(file, JSON.stringify({ language: 'de-DE', mainWindow: { bounds: mainWindow.bounds } }));
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'dark', update: { enabled: true } });
    writeFileSync(file, JSON.stringify({ language: 'de-DE', mainWindow: { ...mainWindow, bounds: { ...mainWindow.bounds, x: 1.5 } } }));
    expect(readAppSettings(file).mainWindow).toBeUndefined();
  });

  it('reads the update settings', () => {
    writeFileSync(file, JSON.stringify({ update: { enabled: false, checkedAt: 1_700_000_000_000, latest: '0.22.0', skipped: '0.21.1' } }));
    expect(readAppSettings(file).update).toEqual({ enabled: false, checkedAt: 1_700_000_000_000, latest: '0.22.0', skipped: '0.21.1' });
  });

  it('keeps an opt-out when another update field is broken', () => {
    writeFileSync(file, JSON.stringify({ update: { enabled: false, checkedAt: -1, latest: 'v0.22.0', skipped: '1.2' } }));
    expect(readAppSettings(file).update).toEqual({ enabled: false });
  });

  it('treats a non-boolean enabled as on', () => {
    writeFileSync(file, JSON.stringify({ update: { enabled: 'no' } }));
    expect(readAppSettings(file).update).toEqual({ enabled: true });
  });

  it('reports recentVaults as undefined when the key was never written', () => {
    writeFileSync(file, JSON.stringify({ language: 'de-DE' }));
    expect(readAppSettings(file).recentVaults).toBeUndefined();
    writeFileSync(file, JSON.stringify({ recentVaults: 'C:\\a.term' }));
    expect(readAppSettings(file).recentVaults).toBeUndefined();
  });

  it('keeps an empty recentVaults list as an empty list', () => {
    writeFileSync(file, JSON.stringify({ recentVaults: [] }));
    expect(readAppSettings(file).recentVaults).toEqual([]);
  });

  it('drops invalid recent entries: relative paths, negative or fractional times, empty paths', () => {
    const good: RecentVaultEntry = { filePath: join(dir, 'a.term'), openedAt: 1_700_000_000_000 };
    writeFileSync(file, JSON.stringify({ recentVaults: [
      { filePath: 'relative.term', openedAt: 1 },
      { filePath: join(dir, 'b.term'), openedAt: -1 },
      { filePath: join(dir, 'c.term'), openedAt: 1.5 },
      { filePath: '', openedAt: 1 },
      'not an object',
      good,
    ] }));
    expect(readAppSettings(file).recentVaults).toEqual([good]);
  });

  it('keeps at most MAX_RECENT_VAULTS entries, newest first', () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({ filePath: join(dir, `v${i}.term`), openedAt: 1000 - i }));
    writeFileSync(file, JSON.stringify({ recentVaults: entries }));
    const list = readAppSettings(file).recentVaults ?? [];
    expect(MAX_RECENT_VAULTS).toBe(8);
    expect(list).toHaveLength(8);
    expect(list).toEqual(entries.slice(0, 8));
  });

  it('writes, keeps unknown keys and leaves no tmp file', () => {
    writeFileSync(file, JSON.stringify({ other: 1, language: 'de-DE' }));
    writeAppSettings(file, { language: 'en-US' });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ other: 1, language: 'en-US' });
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('writes the theme and keeps language, main window and recent vaults', () => {
    const recent: RecentVaultEntry[] = [{ filePath: join(dir, 'a.term'), openedAt: 5 }];
    writeFileSync(file, JSON.stringify({ language: 'de-DE', mainWindow, recentVaults: recent }));
    writeAppSettings(file, { theme: 'light' });
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'light', mainWindow, update: { enabled: true }, recentVaults: recent });
  });

  it('writes the recent vaults and keeps the other keys', () => {
    writeFileSync(file, JSON.stringify({ language: 'de-DE', theme: 'light' }));
    const recent: RecentVaultEntry[] = [{ filePath: join(dir, 'a.term'), openedAt: 5 }];
    writeAppSettings(file, { recentVaults: recent });
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'light', update: { enabled: true }, recentVaults: recent });
  });

  it('writes the main window state and keeps the language', () => {
    writeFileSync(file, JSON.stringify({ language: 'de-DE' }));
    writeAppSettings(file, { mainWindow });
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'dark', mainWindow, update: { enabled: true } });
    writeAppSettings(file, { language: 'en-US' });
    expect(readAppSettings(file)).toEqual({ language: 'en-US', theme: 'dark', mainWindow, update: { enabled: true } });
  });

  it('writes the update block and keeps language and main window', () => {
    writeFileSync(file, JSON.stringify({ language: 'de-DE', mainWindow }));
    writeAppSettings(file, { update: { enabled: false, skipped: '0.22.0' } });
    expect(readAppSettings(file)).toEqual({ language: 'de-DE', theme: 'dark', mainWindow, update: { enabled: false, skipped: '0.22.0' } });
  });

  it('writes into a missing file and never throws', () => {
    expect(writeAppSettings(file, { language: 'de-DE' })).toBe(true);
    expect(readAppSettings(file).language).toBe('de-DE');
    expect(writeAppSettings(join(dir, 'missing', 'x', 'settings.json'), { language: 'de-DE' })).toBe(false);
  });
});

describe('visibleBounds for a saved main window', () => {
  const display = (x: number, y: number, width: number, height: number) => ({ workArea: { x, y, width, height } });
  beforeEach(() => {
    screen.getAllDisplays.mockReturnValue([display(0, 0, 1920, 1040)]);
    screen.getPrimaryDisplay.mockReturnValue(display(0, 0, 1920, 1040));
  });

  it('keeps a window that is on screen', () => {
    const bounds = { x: 100, y: 100, width: 1280, height: 800 };
    expect(visibleBounds(bounds)).toEqual(bounds);
  });

  it('moves a window from a removed display onto the primary display', () => {
    expect(visibleBounds({ x: 5000, y: 100, width: 1280, height: 800 })).toEqual({ x: 40, y: 40, width: 1280, height: 800 });
  });

  it('shrinks a window that is larger than the primary display', () => {
    expect(visibleBounds({ x: 5000, y: 100, width: 3000, height: 1200 })).toEqual({ x: 40, y: 40, width: 1840, height: 960 });
  });
});

describe('app settings: beta and vaultSync', () => {
  let dir: string;
  let file: string;
  const abs = process.platform === 'win32' ? 'C:/vaults/a.term' : '/vaults/a.term';
  const link = { filePath: abs, vaultId: 'v1', serverUrl: 'https://sync.example.org/' };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shellherd-settings-')); file = join(dir, 'settings.json'); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads beta.serverSync only when explicitly true', () => {
    expect(readAppSettings(file).beta).toBeUndefined();
    for (const value of ['true', 1, null, 'yes', undefined]) {
      writeFileSync(file, JSON.stringify({ beta: { serverSync: value } }));
      expect(readAppSettings(file).beta).toEqual({ serverSync: false });
    }
    writeFileSync(file, JSON.stringify({ beta: 'x' }));
    expect(readAppSettings(file).beta).toBeUndefined();
    writeFileSync(file, JSON.stringify({ beta: { serverSync: true } }));
    expect(readAppSettings(file).beta).toEqual({ serverSync: true });
  });

  it('keeps valid links and drops broken ones', () => {
    writeFileSync(file, JSON.stringify({ vaultSync: [
      link,
      { ...link, filePath: 'rel/a.term' },
      { ...link, serverUrl: 'http://example.org/' },
      { ...link, serverUrl: 'https://sync.example.org/path' },
      { ...link, serverUrl: 'https://sync.example.org' },
      { filePath: abs, serverUrl: link.serverUrl },
      { ...link, vaultId: '' },
      { ...link, vaultId: 'x'.repeat(201) },
      'junk',
      { ...link, vaultId: 'v2', serverUrl: 'http://127.0.0.1:8787/' },
      { ...link, vaultId: 'v3', serverUrl: 'http://10.0.0.5:8787/' },
    ] }));
    expect(readAppSettings(file).vaultSync).toEqual([link, { ...link, vaultId: 'v2', serverUrl: 'http://127.0.0.1:8787/' }, { ...link, vaultId: 'v3', serverUrl: 'http://10.0.0.5:8787/' }]);
  });

  it('treats a non-array vaultSync as absent and caps at 8', () => {
    writeFileSync(file, JSON.stringify({ vaultSync: { a: 1 } }));
    expect(readAppSettings(file).vaultSync).toBeUndefined();
    writeFileSync(file, JSON.stringify({ vaultSync: Array.from({ length: 12 }, (_, i) => ({ ...link, vaultId: `v${i}` })) }));
    expect(readAppSettings(file).vaultSync).toHaveLength(8);
  });

  it('reads and writes the sync interval, an invalid value is dropped', () => {
    expect(readAppSettings(file).sync).toBeUndefined();
    for (const intervalMinutes of [0, 1, 5, 15, 60]) {
      writeFileSync(file, JSON.stringify({ sync: { intervalMinutes } }));
      expect(readAppSettings(file).sync).toEqual({ intervalMinutes });
    }
    for (const sync of [{ intervalMinutes: 7 }, { intervalMinutes: '5' }, { intervalMinutes: null }, {}, null, 5, [5]]) {
      writeFileSync(file, JSON.stringify({ sync }));
      expect(readAppSettings(file).sync, JSON.stringify(sync)).toBeUndefined();
    }
    expect(writeAppSettings(file, { sync: { intervalMinutes: 15 } })).toBe(true);
    expect(readAppSettings(file).sync).toEqual({ intervalMinutes: 15 });
  });

  it('keeps unknown keys and the new fields on write, defaults stay unchanged', () => {
    writeFileSync(file, JSON.stringify({ future: { a: 1 } }));
    expect(writeAppSettings(file, { beta: { serverSync: true }, vaultSync: [link] })).toBe(true);
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    expect(raw.future).toEqual({ a: 1 });
    expect(readAppSettings(file)).toMatchObject({ beta: { serverSync: true }, vaultSync: [link] });
    expect(DEFAULT_APP_SETTINGS).toEqual({ language: 'system', theme: 'dark', update: { enabled: true } });
  });
});

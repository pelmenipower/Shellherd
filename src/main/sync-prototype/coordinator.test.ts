import { describe, expect, it, vi } from 'vitest';

import type { SyncLabReply, SyncLabState } from '../../shared/sync-lab';
import type { SyncIntervalMinutes, SyncStatus } from '../../shared/sync-status';
import type { AppSettings, SyncVaultLink } from '../app-settings';
import { OWNER_MAIN, SAVE_DEBOUNCE_MS, SyncCoordinator } from './coordinator';
import type { SyncCoordinatorHost } from './coordinator';

const FILE = process.platform === 'win32' ? 'C:\\vaults\\a.term' : '/vaults/a.term';
const URL_ = 'https://sync.example.org/';
const LINK: SyncVaultLink = { filePath: FILE, vaultId: 'v1', serverUrl: URL_ };

const ok = (state: Partial<SyncLabState> = {}): SyncLabReply => ({ ok: true, state: { phase: 'serverReady', ...state } });
const fail = (code: Extract<SyncLabReply, { ok: false }>['code']): SyncLabReply => ({ ok: false, code });
const enrolled = { username: 'u', name: 'd' };
const synced = (extra: Partial<NonNullable<SyncLabState['sync']>> = {}, state: Partial<SyncLabState> = {}): SyncLabReply =>
  ok({ enrolled, sync: { status: 'synced', versions: 1, conflicts: 0, canKeepLocal: false, approvals: 0, ...extra }, ...state });

interface Timer { fn: () => void; ms: number; id: number }

/** `interval` defaults to 0 (no poll) so run tests count only debounce timers; 'default' leaves the setting unset. */
function setup(options: { interval?: SyncIntervalMinutes | 'default'; beta?: boolean; available?: boolean; links?: SyncVaultLink[]; vault?: { filePath: string; vaultId: string } | undefined } = {}) {
  const calls: { op: string; owner: number; raw?: unknown; internal?: unknown }[] = [];
  const replies = { connect: ok({ enrolled }), openSession: ok({ enrolled }), performSync: synced() } as Record<'connect' | 'openSession' | 'performSync', SyncLabReply>;
  const gates: { performSync?: Promise<void> } = {};
  const host = {
    active: false,
    connect: vi.fn(async (owner: number, raw: unknown) => { calls.push({ op: 'connect', owner, raw }); return replies.connect; }),
    openSession: vi.fn(async (owner: number, raw: unknown) => { calls.push({ op: 'openSession', owner, raw }); return replies.openSession; }),
    performSync: vi.fn(async (owner: number, raw: unknown, internal?: { automatic: true }) => {
      calls.push({ op: 'performSync', owner, raw, internal });
      if (gates.performSync) await gates.performSync;
      return replies.performSync;
    }),
    request: vi.fn((owner: number, raw: unknown): SyncLabReply => { calls.push({ op: 'request', owner, raw }); return ok(); }),
    closeOwner: vi.fn((owner: number) => { calls.push({ op: 'closeOwner', owner }); }),
  };
  const store: Pick<AppSettings, 'beta' | 'vaultSync' | 'sync'> = {
    ...(options.interval === 'default' ? {} : { sync: { intervalMinutes: options.interval ?? 0 } }),
    ...(options.beta === false ? {} : { beta: { serverSync: true } }),
    vaultSync: options.links ?? [LINK],
  };
  const writes: unknown[] = [];
  let writeOk = true;
  const settings = {
    read: () => store,
    write: (patch: Partial<Pick<AppSettings, 'beta' | 'vaultSync' | 'sync'>>) => { if (!writeOk) return false; writes.push(patch); Object.assign(store, patch); return true; },
  };
  const state = { vault: 'vault' in options ? options.vault : { filePath: FILE, vaultId: 'v1' }, available: options.available ?? true, time: 1000 };
  const timers: Timer[] = [];
  let timerId = 0;
  const sent: SyncStatus[] = [];
  const coordinator = new SyncCoordinator({
    host: host as unknown as SyncCoordinatorHost, settings, available: () => state.available, vault: () => state.vault,
    send: s => sent.push(s), now: () => state.time, uuid: () => `id-${++uuidN}`,
    setTimer: (fn, ms) => { const t: Timer = { fn: () => { timers.splice(timers.indexOf(t), 1); fn(); }, ms, id: ++timerId }; timers.push(t); return t; },
    clearTimer: handle => { const i = timers.indexOf(handle as Timer); if (i >= 0) timers.splice(i, 1); },
  });
  let uuidN = 0;
  return { coordinator, host, calls, replies, gates, store, writes, state, timers, sent, failWrites: () => { writeOk = false; } };
}

const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const last = (sent: SyncStatus[]): SyncStatus => sent[sent.length - 1]!;

describe('SyncCoordinator status', () => {
  it('reports beta off / locked / local / linked', () => {
    expect(setup({ beta: false, interval: 'default' }).coordinator.status()).toEqual({ beta: false, available: true, intervalMinutes: 5 });
    expect(setup({ vault: undefined, interval: 'default' }).coordinator.status()).toEqual({ beta: true, available: true, intervalMinutes: 5 });
    expect(setup({ links: [], interval: 'default' }).coordinator.status()).toEqual({ beta: true, available: true, intervalMinutes: 5, vault: { mode: 'local' } });
    expect(setup({ interval: 15 }).coordinator.status()).toEqual({ beta: true, available: true, intervalMinutes: 15, vault: { mode: 'server', serverUrl: URL_, phase: 'idle' } });
  });

  it('is local when the vault id differs (K6)', () => {
    const t = setup({ vault: { filePath: FILE, vaultId: 'other' } });
    expect(t.coordinator.status().vault).toEqual({ mode: 'local' });
  });

  it('matches the link by recentKey', () => {
    if (process.platform !== 'win32') return;
    const t = setup({ vault: { filePath: FILE.toUpperCase(), vaultId: 'v1' } });
    expect(t.coordinator.status().vault).toMatchObject({ mode: 'server' });
  });

  it('is unavailable without secure storage', () => {
    expect(setup({ available: false }).coordinator.status()).toMatchObject({ beta: true, available: false });
  });
});

describe('SyncCoordinator run', () => {
  it('unlock starts one run: connect, openSession, automatic performSync, close', async () => {
    const t = setup();
    t.coordinator.unlocked();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'syncing' });
    await flush();
    expect(t.calls.map(c => c.op)).toEqual(['connect', 'openSession', 'performSync', 'request']);
    expect(t.calls.every(c => c.owner === OWNER_MAIN)).toBe(true);
    expect(t.calls[0]!.raw).toEqual({ kind: 'connect', clientId: 'id-1', serverUrl: URL_ });
    expect(t.calls[1]!.raw).toEqual({ kind: 'openSession', clientId: 'id-1' });
    expect(t.calls[2]!.raw).toEqual({ kind: 'synchronize', clientId: 'id-1' });
    expect(t.calls[2]!.internal).toEqual({ automatic: true });
    expect(t.calls[3]!.raw).toEqual({ kind: 'close', clientId: 'id-1' });
    expect(last(t.sent).vault).toEqual({ mode: 'server', serverUrl: URL_, phase: 'synced', syncedAt: 1000 });
  });

  it('adds privateNetwork for a private http url', async () => {
    const url = 'http://10.0.0.5:8787/';
    const t = setup({ links: [{ ...LINK, serverUrl: url }] });
    t.coordinator.unlocked();
    await flush();
    expect(t.calls[0]!.raw).toEqual({ kind: 'connect', clientId: 'id-1', serverUrl: url, privateNetwork: true });
  });

  it.each([
    ['beta off', { beta: false }],
    ['locked', { vault: undefined }],
    ['no link', { links: [] }],
    ['other vault id', { vault: { filePath: FILE, vaultId: 'x' } }],
    ['unavailable', { available: false }],
  ])('does not run: %s', async (_name, options) => {
    const t = setup(options);
    t.coordinator.unlocked();
    t.coordinator.saved();
    expect(t.timers).toHaveLength(1);
    t.timers[0]!.fn();
    await flush();
    expect(t.host.connect).not.toHaveBeenCalled();
  });

  it('debounces uploads by 5 s', () => { expect(SAVE_DEBOUNCE_MS).toBe(5000); });

  it('save runs once after 5 s, debounced', async () => {
    const t = setup();
    t.coordinator.saved();
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]!.ms).toBe(SAVE_DEBOUNCE_MS);
    t.coordinator.saved();
    expect(t.timers).toHaveLength(1);
    await flush();
    expect(t.host.connect).not.toHaveBeenCalled();
    t.timers[0]!.fn();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(1);
  });

  it('a trigger during a run causes exactly one follow-up run after the debounce', async () => {
    const t = setup();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    t.coordinator.unlocked();
    await flush();
    t.coordinator.saved();
    t.coordinator.unlocked();
    expect(t.host.connect).toHaveBeenCalledTimes(1);
    release();
    await flush();
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]!.ms).toBe(SAVE_DEBOUNCE_MS);
    t.gates.performSync = undefined;
    t.timers[0]!.fn();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(2);
    expect(t.timers).toHaveLength(0);
  });

  it('skips silently while the dialog is connected', async () => {
    const t = setup();
    (t.host as { active: boolean }).active = true;
    t.coordinator.unlocked();
    await flush();
    expect(t.host.connect).not.toHaveBeenCalled();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'idle' });
  });

  it('syncChanged is retried once after the debounce, a second one ends idle', async () => {
    const t = setup();
    t.replies.performSync = fail('syncChanged');
    t.coordinator.unlocked();
    await flush();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'idle' });
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]!.ms).toBe(SAVE_DEBOUNCE_MS);
    t.timers[0]!.fn();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(2);
    expect(t.timers).toHaveLength(0);
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'idle' });
    // the next real trigger starts over
    t.coordinator.unlocked();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(3);
    expect(t.timers).toHaveLength(1);
  });

  it('never calls anything but connect/openSession/performSync/request/closeOwner', async () => {
    const t = setup();
    t.coordinator.unlocked();
    await flush();
    expect(Object.keys(t.host).sort()).toEqual(['active', 'closeOwner', 'connect', 'openSession', 'performSync', 'request']);
    expect(t.calls.filter(c => c.op === 'request').every(c => (c.raw as { kind: string }).kind === 'close')).toBe(true);
  });

  it('closes the connection even when the host throws', async () => {
    const t = setup();
    t.host.performSync.mockRejectedValueOnce(new Error('boom'));
    t.coordinator.unlocked();
    await flush();
    expect(t.calls.at(-1)).toMatchObject({ op: 'request', raw: { kind: 'close' } });
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'attention', reason: 'unavailable' });
  });
});

describe('SyncCoordinator mapping (4.6)', () => {
  async function runWith(configure: (t: ReturnType<typeof setup>) => void): Promise<SyncStatus['vault']> {
    const t = setup();
    configure(t);
    t.coordinator.unlocked();
    await flush();
    return t.coordinator.status().vault;
  }
  const phase = (vault: SyncStatus['vault']) => vault && vault.mode === 'server' ? { phase: vault.phase, reason: vault.reason } : undefined;

  it('connect: enrolledElsewhere / not enrolled', async () => {
    expect(phase(await runWith(t => { t.replies.connect = ok({ enrolledElsewhere: 'https://old/' }); }))).toEqual({ phase: 'attention', reason: 'enrolledElsewhere' });
    expect(phase(await runWith(t => { t.replies.connect = ok(); }))).toEqual({ phase: 'attention', reason: 'notEnrolled' });
  });

  it('does not sync when connect needs attention', async () => {
    const t = setup();
    t.replies.connect = ok();
    t.coordinator.unlocked();
    await flush();
    expect(t.host.performSync).not.toHaveBeenCalled();
    expect(t.host.openSession).not.toHaveBeenCalled();
  });

  it('sync results', async () => {
    expect(phase(await runWith(t => { t.replies.performSync = synced({ status: 'conflict' }); }))).toEqual({ phase: 'conflict', reason: undefined });
    expect(phase(await runWith(t => { t.replies.performSync = synced({ status: 'bindings' }); }))).toEqual({ phase: 'attention', reason: 'syncBindings' });
    expect(phase(await runWith(() => undefined))).toEqual({ phase: 'synced', reason: undefined });
  });

  it('review hints', async () => {
    const hints: Partial<SyncLabState>[] = [
      { newDevices: [{ id: 'a', name: 'n', enrolledVia: 'password' }] },
      { revived: [{ id: 'a', name: 'n' }] },
      { rotationAdvised: true },
    ];
    for (const hint of hints) expect(phase(await runWith(t => { t.replies.performSync = synced({}, hint); }))).toEqual({ phase: 'attention', reason: 'review' });
    expect(phase(await runWith(t => { t.replies.performSync = synced({ quarantined: 1 }); }))).toEqual({ phase: 'attention', reason: 'review' });
    expect(phase(await runWith(t => { t.replies.performSync = synced({ unknownAuthors: 2 }); }))).toEqual({ phase: 'attention', reason: 'review' });
    // approvals and skipped are permanent states, not a reason
    expect(phase(await runWith(t => { t.replies.performSync = synced({ approvals: 3, skipped: 2, quarantined: 0, unknownAuthors: 0 }); }))).toEqual({ phase: 'synced', reason: undefined });
  });

  it('error codes', async () => {
    for (const code of ['connection', 'limit', 'syncLimit'] as const)
      expect(phase(await runWith(t => { t.replies.connect = fail(code); }))).toEqual({ phase: 'offline', reason: undefined });
    expect(phase(await runWith(t => { t.replies.performSync = fail('syncConflict'); }))).toEqual({ phase: 'conflict', reason: undefined });
    for (const code of ['syncLocked', 'stale'] as const)
      expect(phase(await runWith(t => { t.replies.performSync = fail(code); }))).toEqual({ phase: 'idle', reason: undefined });
    for (const code of ['certificate', 'certificateChanged', 'authentication', 'syncInteractive', 'syncRotated', 'syncKey', 'syncOtherServer', 'syncRoster', 'unavailable', 'identity'] as const)
      expect(phase(await runWith(t => { t.replies.connect = fail(code); }))).toEqual({ phase: 'attention', reason: code });
  });

  it('certificate failures never lead to a trust call', async () => {
    const t = setup();
    t.replies.connect = fail('certificate');
    t.coordinator.unlocked();
    await flush();
    expect(t.calls.some(c => JSON.stringify(c.raw ?? '').includes('trustCertificate'))).toBe(false);
  });
});

describe('SyncCoordinator certificate throttle (R-SB-13)', () => {
  it.each(['certificate', 'certificateChanged'] as const)('saved() plans no run while %s stands; unlocked() runs again', async code => {
    const t = setup();
    t.replies.connect = fail(code);
    t.coordinator.unlocked();
    await flush();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'attention', reason: code });
    t.coordinator.saved();
    expect(t.timers).toHaveLength(0);
    t.coordinator.unlocked();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(2);
  });
  it('saved() still plans a run for other attention reasons', async () => {
    const t = setup();
    t.replies.connect = fail('authentication');
    t.coordinator.unlocked();
    await flush();
    t.coordinator.saved();
    expect(t.timers).toHaveLength(1);
  });
});

describe('SyncCoordinator lifecycle', () => {
  it('preempt aborts a running run and waits for it', async () => {
    const t = setup();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    t.coordinator.unlocked();
    await flush();
    let done = false;
    const p = t.coordinator.preempt().then(() => { done = true; });
    expect(t.host.closeOwner).toHaveBeenCalledWith(OWNER_MAIN);
    await flush();
    expect(done).toBe(false);
    release();
    await p;
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'idle' });
    expect(t.calls.at(-1)).toMatchObject({ op: 'request', raw: { kind: 'close' } });
    expect(t.timers).toHaveLength(0);
  });

  it('preempt without a run resolves and keeps the state', async () => {
    const t = setup();
    await t.coordinator.preempt();
    expect(t.host.closeOwner).not.toHaveBeenCalled();
  });

  it('locked() goes idle without an error status, even if the run then fails', async () => {
    const t = setup();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    t.replies.performSync = fail('syncLocked');
    t.coordinator.unlocked();
    await flush();
    t.coordinator.saved();
    t.state.vault = undefined;
    t.coordinator.locked();
    expect(t.timers).toHaveLength(0);
    expect(t.host.closeOwner).toHaveBeenCalledWith(OWNER_MAIN);
    const before = t.sent.length;
    release();
    await flush();
    expect(t.sent.slice(before).every(s => s.vault === undefined)).toBe(true);
    expect(t.coordinator.status()).toEqual({ beta: true, available: true, intervalMinutes: 0 });
  });

  it('a run cancelled by lock does not queue a follow-up', async () => {
    const t = setup();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    t.coordinator.unlocked();
    await flush();
    t.coordinator.unlocked();
    t.coordinator.locked();
    release();
    await flush();
    expect(t.timers).toHaveLength(0);
  });

  it('vaultSwitched resets the phase and stops a run', async () => {
    const t = setup();
    t.coordinator.unlocked();
    await flush();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'synced' });
    t.coordinator.vaultSwitched();
    expect(t.coordinator.status().vault).toMatchObject({ phase: 'idle' });
    expect(t.coordinator.status().vault).not.toHaveProperty('syncedAt');
  });
});

describe('SyncCoordinator settings', () => {
  it('setBeta writes and sends', () => {
    const t = setup({ beta: false });
    expect(t.coordinator.setBeta(true)).toMatchObject({ beta: true });
    expect(t.writes).toContainEqual({ beta: { serverSync: true } });
    expect(last(t.sent).beta).toBe(true);
  });

  it('setBeta(false) stops timers and a run and hides the vault status', async () => {
    const t = setup();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    t.coordinator.unlocked();
    await flush();
    t.coordinator.saved();
    const status = t.coordinator.setBeta(false);
    expect(status).toEqual({ beta: false, available: true, intervalMinutes: 0 });
    expect(t.timers).toHaveLength(0);
    expect(t.host.closeOwner).toHaveBeenCalledWith(OWNER_MAIN);
    expect(last(t.sent)).toEqual({ beta: false, available: true, intervalMinutes: 0 });
    release();
    await flush();
    expect(last(t.sent)).toEqual({ beta: false, available: true, intervalMinutes: 0 });
    expect(t.store.vaultSync).toEqual([LINK]);
  });

  it('setBeta throws core.settingsWriteFailed and keeps the state', () => {
    const t = setup({ beta: false });
    t.failWrites();
    expect(() => t.coordinator.setBeta(true)).toThrowError(expect.objectContaining({ code: 'core.settingsWriteFailed' }));
    expect(t.coordinator.status().beta).toBe(false);
  });

  it('manualSynced creates the link and sets synced', () => {
    const t = setup({ links: [] });
    t.state.time = 5000;
    t.coordinator.manualSynced(URL_);
    expect(t.store.vaultSync).toEqual([LINK]);
    expect(last(t.sent).vault).toEqual({ mode: 'server', serverUrl: URL_, phase: 'synced', syncedAt: 5000 });
  });

  it('manualSynced updates by recentKey, newest first, capped', () => {
    const others = Array.from({ length: 8 }, (_, i): SyncVaultLink => ({ filePath: `${FILE}.${i}`, vaultId: `o${i}`, serverUrl: URL_ }));
    const t = setup({ links: [...others.slice(0, 3), { ...LINK, serverUrl: 'https://old.example.org/' }, ...others.slice(3, 7)] });
    t.coordinator.manualSynced(URL_);
    expect(t.store.vaultSync).toHaveLength(8);
    expect(t.store.vaultSync![0]).toEqual(LINK);
    expect(t.store.vaultSync!.filter(l => l.filePath === FILE)).toHaveLength(1);
    t.coordinator.manualSynced(URL_);
    expect(t.store.vaultSync!.filter(l => l.filePath === FILE)).toHaveLength(1);
  });

  it('manualSynced is ignored while locked', () => {
    const t = setup({ links: [], vault: undefined });
    t.coordinator.manualSynced(URL_);
    expect(t.writes).toEqual([]);
  });

  it('unlink removes the link, stops the run and returns the local status', async () => {
    const t = setup();
    t.coordinator.saved();
    const status = t.coordinator.unlink();
    expect(status.vault).toEqual({ mode: 'local' });
    expect(t.store.vaultSync).toEqual([]);
    expect(t.timers).toHaveLength(0);
  });

  it('unlink throws core.vaultLocked when locked and settingsWriteFailed on write errors', () => {
    expect(() => setup({ vault: undefined }).coordinator.unlink()).toThrowError(expect.objectContaining({ code: 'core.vaultLocked' }));
    const t = setup();
    t.failWrites();
    expect(() => t.coordinator.unlink()).toThrowError(expect.objectContaining({ code: 'core.settingsWriteFailed' }));
    expect(t.coordinator.status().vault).toMatchObject({ mode: 'server' });
  });
});

describe('SyncCoordinator poll (R-V-9, K2, R-V-8)', () => {
  const MIN = 60_000;
  type T = ReturnType<typeof setup>;
  const polls = (t: T) => t.timers.filter(x => x.ms !== SAVE_DEBOUNCE_MS);

  it('plans a pull after a finished run, interval * 60 s', async () => {
    const a = setup({ interval: 5 });
    a.coordinator.unlocked();
    await flush();
    expect(polls(a).map(x => x.ms)).toEqual([5 * MIN]);
    const b = setup({ interval: 1 });
    b.replies.connect = fail('connection');
    b.coordinator.unlocked();
    await flush();
    expect(b.coordinator.status().vault).toMatchObject({ phase: 'offline' });
    expect(polls(b).map(x => x.ms)).toEqual([MIN]);
  });

  it('plans no pull with interval 0', async () => {
    const t = setup({ interval: 0 });
    t.coordinator.unlocked();
    await flush();
    expect(t.timers).toHaveLength(0);
  });

  it('plans no pull while a certificate problem stands, but for other attention reasons', async () => {
    for (const code of ['certificate', 'certificateChanged'] as const) {
      const t = setup({ interval: 5 });
      t.replies.connect = fail(code);
      t.coordinator.unlocked();
      await flush();
      expect(polls(t)).toHaveLength(0);
    }
    const t = setup({ interval: 5 });
    t.replies.connect = fail('authentication');
    t.coordinator.unlocked();
    await flush();
    expect(polls(t)).toHaveLength(1);
  });

  it('manualSynced replans the pull after a certificate problem was repaired (M-1)', async () => {
    for (const code of ['certificate', 'certificateChanged'] as const) {
      const t = setup({ interval: 5 });
      t.replies.connect = fail(code);
      t.coordinator.unlocked();
      await flush();
      expect(polls(t)).toHaveLength(0);
      t.coordinator.manualSynced(URL_);
      expect(polls(t).map(x => x.ms)).toEqual([5 * MIN]);
    }
  });

  it('the poll fires a run and plans the next one first (K2)', async () => {
    const t = setup({ interval: 5 });
    t.coordinator.unlocked();
    await flush();
    polls(t)[0]!.fn();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(2);
    expect(polls(t)).toHaveLength(1);
  });

  it('a poll that meets the open dialog stays planned (K2)', async () => {
    const t = setup({ interval: 5 });
    t.coordinator.unlocked();
    await flush();
    (t.host as { active: boolean }).active = true;
    polls(t)[0]!.fn();
    await flush();
    expect(t.host.connect).toHaveBeenCalledTimes(1);
    expect(polls(t)).toHaveLength(1);
  });

  it('preempt keeps the poll', async () => {
    const t = setup({ interval: 5 });
    t.coordinator.unlocked();
    await flush();
    let release!: () => void;
    t.gates.performSync = new Promise<void>(r => { release = r; });
    polls(t)[0]!.fn();
    await flush();
    const p = t.coordinator.preempt();
    release();
    await p;
    expect(polls(t)).toHaveLength(1);
  });

  it.each([
    ['locked', (t: T) => t.coordinator.locked()],
    ['vaultSwitched', (t: T) => t.coordinator.vaultSwitched()],
    ['unlink', (t: T) => { t.coordinator.unlink(); }],
    ['setBeta(false)', (t: T) => { t.coordinator.setBeta(false); }],
  ])('%s clears the poll', async (_name, act) => {
    const t = setup({ interval: 5 });
    t.coordinator.unlocked();
    await flush();
    expect(polls(t)).toHaveLength(1);
    act(t);
    expect(t.timers).toHaveLength(0);
  });

  it('setPollInterval writes, replans and sends', async () => {
    const t = setup({ interval: 5 });
    t.coordinator.unlocked();
    await flush();
    const status = t.coordinator.setPollInterval(15);
    expect(t.writes).toContainEqual({ sync: { intervalMinutes: 15 } });
    expect(polls(t).map(x => x.ms)).toEqual([15 * MIN]);
    expect(status.intervalMinutes).toBe(15);
    expect(last(t.sent).intervalMinutes).toBe(15);
    t.coordinator.setPollInterval(0);
    expect(t.timers).toHaveLength(0);
  });

  it('setPollInterval throws core.settingsWriteFailed', () => {
    const t = setup();
    t.failWrites();
    expect(() => t.coordinator.setPollInterval(1)).toThrowError(expect.objectContaining({ code: 'core.settingsWriteFailed' }));
  });

  it('a poll run only synchronizes: no import, keep-local, trust or rotation request (B2)', async () => {
    const t = setup({ interval: 1 });
    t.coordinator.unlocked();
    await flush();
    polls(t)[0]!.fn();
    await flush();
    const kinds = t.calls.map(c => (c.raw as { kind?: string } | undefined)?.kind);
    expect(kinds.every(k => k === undefined || ['connect', 'openSession', 'synchronize', 'close'].includes(k))).toBe(true);
  });
});

describe('SyncCoordinator admin status (K12)', () => {
  const adminSession = { account: { signedIn: true as const, username: 'u', role: 'admin' as const, device: { fingerprint: 'f', name: 'd', persistent: true } } };
  const admin = (t: ReturnType<typeof setup>) => (t.coordinator.status().vault as { admin?: true } | undefined)?.admin;

  it('takes admin from the automatic openSession and clears it for a member', async () => {
    const t = setup(); t.replies.openSession = ok({ enrolled, ...adminSession });
    t.coordinator.unlocked(); await flush();
    expect(admin(t)).toBe(true);
    expect(last(t.sent).vault).toMatchObject({ mode: 'server', admin: true });
    t.replies.openSession = ok({ enrolled, account: { ...adminSession.account, role: 'member' } });
    t.coordinator.saved(); t.timers.at(-1)!.fn(); await flush();
    expect(admin(t)).toBeUndefined();
  });
  it('clears admin when the session ends with accountDisabled or authentication (M-4)', async () => {
    for (const code of ['accountDisabled', 'authentication'] as const) {
      const t = setup(); t.replies.openSession = ok({ enrolled, ...adminSession });
      t.coordinator.unlocked(); await flush();
      expect(admin(t)).toBe(true);
      t.replies.openSession = { ok: false, code } as SyncLabReply;
      t.coordinator.saved(); t.timers.at(-1)!.fn(); await flush();
      expect(admin(t)).toBeUndefined();
    }
  });
  it('takes admin from manualSynced and ignores a missing or member role', () => {
    const t = setup();
    t.coordinator.manualSynced(URL_, 'admin');
    expect(admin(t)).toBe(true);
    t.coordinator.manualSynced(URL_, 'member'); expect(admin(t)).toBeUndefined();
    t.coordinator.manualSynced(URL_, 'admin'); t.coordinator.manualSynced(URL_); expect(admin(t)).toBeUndefined();
  });
  it('clears admin on lock, vault switch, unlink and beta off, but keeps it across preempt', async () => {
    const t = setup();
    for (const clear of [() => t.coordinator.locked(), () => t.coordinator.vaultSwitched(), () => t.coordinator.unlink(), () => t.coordinator.setBeta(false)]) {
      t.coordinator.manualSynced(URL_, 'admin'); expect(admin(t)).toBe(true);
      clear();
      t.coordinator.setBeta(true); t.state.vault = { filePath: FILE, vaultId: 'v1' };
      t.store.vaultSync = [LINK];
      expect(admin(t)).toBeUndefined();
    }
    t.coordinator.manualSynced(URL_, 'admin');
    await t.coordinator.preempt();
    expect(admin(t)).toBe(true);
  });
});

describe('SyncCoordinator minimum versions', () => {
  const failParams = (code: Extract<SyncLabReply, { ok: false }>['code'], version: string): SyncLabReply => ({ ok: false, code, params: { version } });
  const statusOf = async (configure: (t: ReturnType<typeof setup>) => void) => {
    const t = setup(); configure(t); t.coordinator.unlocked(); await flush();
    return { t, vault: t.coordinator.status().vault };
  };
  it('passes the params of a failed step as reasonParams, from connect, openSession and performSync', async () => {
    for (const [step, code] of [['connect', 'syncClientTooOld'], ['connect', 'syncServerTooOld'], ['openSession', 'syncClientTooOld'], ['performSync', 'syncAppTooOld']] as const) {
      const { vault } = await statusOf(t => { t.replies[step] = failParams(code, '0.47.0'); });
      expect(vault).toMatchObject({ phase: 'attention', reason: code, reasonParams: { version: '0.47.0' } });
    }
  });
  it('maps sync.tooNew to attention syncAppTooOld with the version', async () => {
    const { vault } = await statusOf(t => { t.replies.performSync = synced({ tooNew: '0.47.0' }); });
    expect(vault).toMatchObject({ phase: 'attention', reason: 'syncAppTooOld', reasonParams: { version: '0.47.0' } });
  });
  it('ranks conflict, bindings and review above tooNew', async () => {
    expect((await statusOf(t => { t.replies.performSync = synced({ tooNew: '0.47.0', status: 'conflict' }); })).vault).toMatchObject({ phase: 'conflict' });
    expect((await statusOf(t => { t.replies.performSync = synced({ tooNew: '0.47.0', status: 'bindings' }); })).vault).toMatchObject({ reason: 'syncBindings' });
    const review = (await statusOf(t => { t.replies.performSync = synced({ tooNew: '0.47.0', quarantined: 1 }); })).vault;
    expect(review).toMatchObject({ reason: 'review' }); expect(review).not.toHaveProperty('reasonParams');
  });
  it('has no reasonParams without a reason and clears them with the state', async () => {
    const { t, vault } = await statusOf(t => { t.replies.performSync = synced(); });
    expect(vault).toMatchObject({ phase: 'synced' }); expect(vault).not.toHaveProperty('reasonParams');
    t.replies.performSync = synced({ tooNew: '0.47.0' }); t.coordinator.unlocked(); await flush();
    expect(t.coordinator.status().vault).toHaveProperty('reasonParams');
    t.coordinator.locked(); t.coordinator.status();
    t.replies.performSync = synced(); t.coordinator.unlocked(); await flush();
    expect(t.coordinator.status().vault).not.toHaveProperty('reasonParams');
  });
  it('drops params without a valid version', async () => {
    const { vault } = await statusOf(t => { t.replies.connect = { ok: false, code: 'syncClientTooOld', params: { version: 'x' } } as SyncLabReply; });
    expect(vault).toMatchObject({ reason: 'syncClientTooOld' }); expect(vault).not.toHaveProperty('reasonParams');
  });
});

import { randomUUID } from 'node:crypto';

import { AppError } from '../../shared/errors';
import { needsPrivateNetwork } from '../../shared/sync-server-url.mjs';
import type { SyncLabErrorCode, SyncLabReply } from '../../shared/sync-lab';
import type { SyncAttentionReason, SyncPhase, SyncStatus, SyncVaultStatus } from '../../shared/sync-status';
import { MAX_SYNC_LINKS } from '../app-settings';
import type { AppSettings, SyncVaultLink } from '../app-settings';
import { recentKey } from '../vault/recent-vaults';

/** Owner id of coordinator runs; never a webContents id. */
export const OWNER_MAIN = -1;
export const SAVE_DEBOUNCE_MS = 20_000;

/** The part of SyncLabHost the coordinator uses. Never trustCertificate, sign-in or key/invite actions. */
export interface SyncCoordinatorHost {
  readonly active: boolean;
  connect(owner: number, raw: unknown): Promise<SyncLabReply>;
  openSession(owner: number, raw: unknown): Promise<SyncLabReply>;
  performSync(owner: number, raw: unknown, internal?: { automatic: true }): Promise<SyncLabReply>;
  request(owner: number, raw: unknown): SyncLabReply;
  closeOwner(owner: number): void;
}
export interface SyncSettingsPort { read(): Pick<AppSettings, 'beta' | 'vaultSync'>; write(patch: Partial<Pick<AppSettings, 'beta' | 'vaultSync'>>): boolean }
export interface SyncCoordinatorOptions {
  host: SyncCoordinatorHost; settings: SyncSettingsPort; available: () => boolean;
  /** undefined while locked */
  vault: () => { filePath: string; vaultId: string } | undefined;
  send: (status: SyncStatus) => void;
  now?: () => number; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (handle: unknown) => void; uuid?: () => string;
}

/** Outcome of a run: a phase, or a retry request for `syncChanged`. */
type Outcome = { phase: SyncPhase; reason?: SyncAttentionReason; syncedAt?: true } | 'retry';

function failureOutcome(code: SyncLabErrorCode): Outcome {
  switch (code) {
    case 'connection': case 'limit': case 'syncLimit': return { phase: 'offline' };
    case 'syncChanged': return 'retry';
    case 'syncLocked': case 'stale': return { phase: 'idle' };
    case 'syncConflict': return { phase: 'conflict' };
    // Includes certificate and certificateChanged: possibly a MITM, never "offline". Only the dialog may pin.
    default: return { phase: 'attention', reason: code };
  }
}

function syncOutcome(reply: Extract<SyncLabReply, { ok: true }>): Outcome {
  const { state } = reply;
  const sync = state.sync;
  if (!sync) return { phase: 'idle' };
  if (sync.status === 'conflict') return { phase: 'conflict' };
  if (sync.status === 'bindings') return { phase: 'attention', reason: 'syncBindings' };
  if (sync.incoming) return { phase: 'incoming' };
  // approvals and skipped are permanent states and no reason for red.
  if ((state.newDevices?.length ?? 0) > 0 || (state.revived?.length ?? 0) > 0 || state.rotationAdvised
    || (sync.quarantined ?? 0) > 0 || (sync.unknownAuthors ?? 0) > 0) return { phase: 'attention', reason: 'review' };
  return { phase: 'synced', syncedAt: true };
}

interface Run { clientId: string; cancelled: boolean; promise: Promise<void> }

/**
 * Automatic server sync for the open vault (R-SB-11): uploads and checks, but never applies incoming changes,
 * never commits the local vault and never calls onSynced. Applying is a click in the sync dialog.
 */
export class SyncCoordinator {
  readonly #o: SyncCoordinatorOptions;
  readonly #now: () => number;
  readonly #setTimer: (fn: () => void, ms: number) => unknown;
  readonly #clearTimer: (handle: unknown) => void;
  readonly #uuid: () => string;
  #phase: SyncPhase = 'idle';
  #reason: SyncAttentionReason | undefined;
  #syncedAt: number | undefined;
  #timer: unknown;
  #run: Run | undefined;
  #again = false;
  #changedStreak = 0;

  constructor(options: SyncCoordinatorOptions) {
    this.#o = options;
    this.#now = options.now ?? Date.now;
    this.#setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.#clearTimer = options.clearTimer ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.#uuid = options.uuid ?? randomUUID;
  }

  #beta(): boolean { return this.#o.settings.read().beta?.serverSync === true; }

  /** Link of the open vault: same path (recentKey) and same vault id (K6). */
  #link(): SyncVaultLink | undefined {
    const vault = this.#o.vault();
    if (!vault) return undefined;
    const key = recentKey(vault.filePath);
    return (this.#o.settings.read().vaultSync ?? []).find(l => recentKey(l.filePath) === key && l.vaultId === vault.vaultId);
  }

  status(): SyncStatus {
    const base = { beta: this.#beta(), available: this.#o.available() };
    if (!base.beta || !this.#o.vault()) return base;
    const link = this.#link();
    const vault: SyncVaultStatus = link
      ? { mode: 'server', serverUrl: link.serverUrl, phase: this.#phase, ...(this.#syncedAt !== undefined ? { syncedAt: this.#syncedAt } : {}), ...(this.#phase === 'attention' && this.#reason ? { reason: this.#reason } : {}) }
      : { mode: 'local' };
    return { ...base, vault };
  }

  #emit(): SyncStatus { const status = this.status(); this.#o.send(status); return status; }

  #setPhase(phase: SyncPhase, reason?: SyncAttentionReason): void {
    this.#phase = phase;
    this.#reason = reason;
    this.#emit();
  }

  #clearTimerHandle(): void {
    if (this.#timer !== undefined) this.#clearTimer(this.#timer);
    this.#timer = undefined;
  }

  #schedule(fn: () => void): void {
    this.#clearTimerHandle();
    this.#timer = this.#setTimer(() => { this.#timer = undefined; fn(); }, SAVE_DEBOUNCE_MS);
  }

  /** Aborts a running run and drops queued work; the result of the aborted run is discarded. */
  #cancel(): void {
    this.#clearTimerHandle();
    this.#again = false;
    this.#changedStreak = 0;
    if (this.#run && !this.#run.cancelled) {
      this.#run.cancelled = true;
      this.#o.host.closeOwner(OWNER_MAIN);
    }
  }

  #reset(): void {
    this.#phase = 'idle';
    this.#reason = undefined;
    this.#syncedAt = undefined;
  }

  /** Unlock: immediate run. */
  unlocked(): void { this.#changedStreak = 0; this.#start(); }
  /** After a user save: one run, 20 s after the last save. Not while a certificate problem stands (each rejected run costs a partition, R-SB-13). */
  saved(): void {
    if (this.#phase === 'attention' && (this.#reason === 'certificate' || this.#reason === 'certificateChanged')) return;
    this.#changedStreak = 0; this.#schedule(() => this.#start());
  }
  locked(): void { this.#cancel(); this.#reset(); this.#emit(); }
  /** Another vault is open (or none): state belongs to the old one. The unlock hook starts the next run. */
  vaultSwitched(): void { this.#cancel(); this.#reset(); this.#emit(); }

  setBeta(on: boolean): SyncStatus {
    if (!this.#o.settings.write({ beta: { serverSync: on } })) throw new AppError('core.settingsWriteFailed');
    if (!on) { this.#cancel(); this.#reset(); }
    const status = this.#emit();
    if (on) this.#start();
    return status;
  }

  manualSynced(serverUrl: string): void {
    const vault = this.#o.vault();
    if (!vault) return;
    const key = recentKey(vault.filePath);
    const rest = (this.#o.settings.read().vaultSync ?? []).filter(l => recentKey(l.filePath) !== key);
    const link: SyncVaultLink = { filePath: vault.filePath, vaultId: vault.vaultId, serverUrl };
    // A failed write only loses the link; the manual sync itself succeeded.
    this.#o.settings.write({ vaultSync: [link, ...rest].slice(0, MAX_SYNC_LINKS) });
    this.#phase = 'synced';
    this.#reason = undefined;
    this.#syncedAt = this.#now();
    this.#emit();
  }

  unlink(): SyncStatus {
    const vault = this.#o.vault();
    if (!vault) throw new AppError('core.vaultLocked');
    const key = recentKey(vault.filePath);
    const rest = (this.#o.settings.read().vaultSync ?? []).filter(l => recentKey(l.filePath) !== key);
    if (!this.#o.settings.write({ vaultSync: rest })) throw new AppError('core.settingsWriteFailed');
    this.#cancel();
    this.#reset();
    return this.#emit();
  }

  /** The dialog takes over: abort a running automatic run and wait until it has finished. */
  async preempt(): Promise<void> {
    const run = this.#run;
    this.#clearTimerHandle();
    this.#again = false;
    if (!run) return;
    if (!run.cancelled) { run.cancelled = true; this.#o.host.closeOwner(OWNER_MAIN); }
    await run.promise;
    this.#setPhase('idle');
  }

  #eligible(): SyncVaultLink | undefined {
    if (!this.#beta() || !this.#o.available()) return undefined;
    return this.#link();
  }

  #start(): void {
    if (this.#run) { this.#again = true; return; }
    const link = this.#eligible();
    if (!link || this.#o.host.active) return;
    const run: Run = { clientId: this.#uuid(), cancelled: false, promise: Promise.resolve() };
    this.#run = run;
    this.#setPhase('syncing');
    run.promise = this.#execute(run, link).finally(() => {
      this.#run = undefined;
      if (this.#again) { this.#again = false; this.#schedule(() => this.#start()); }
    });
  }

  async #execute(run: Run, link: SyncVaultLink): Promise<void> {
    const { host } = this.#o;
    const { clientId } = run;
    let outcome: Outcome;
    try {
      outcome = await this.#steps(run, link);
    } catch {
      outcome = { phase: 'attention', reason: 'unavailable' };
    } finally {
      try { host.request(OWNER_MAIN, { kind: 'close', clientId }); } catch { /* closing is best effort */ }
    }
    if (run.cancelled) return;
    this.#finish(outcome);
  }

  async #steps(run: Run, link: SyncVaultLink): Promise<Outcome> {
    const { host } = this.#o;
    const { clientId } = run;
    const connected = await host.connect(OWNER_MAIN, { kind: 'connect', clientId, serverUrl: link.serverUrl, ...(needsPrivateNetwork(link.serverUrl) ? { privateNetwork: true } : {}) });
    if (run.cancelled) return { phase: 'idle' };
    if (!connected.ok) return failureOutcome(connected.code);
    if (connected.state.enrolledElsewhere) return { phase: 'attention', reason: 'enrolledElsewhere' };
    if (!connected.state.enrolled) return { phase: 'attention', reason: 'notEnrolled' };
    const opened = await host.openSession(OWNER_MAIN, { kind: 'openSession', clientId });
    if (run.cancelled) return { phase: 'idle' };
    if (!opened.ok) return failureOutcome(opened.code);
    const result = await host.performSync(OWNER_MAIN, { kind: 'synchronize', clientId }, { automatic: true });
    if (run.cancelled) return { phase: 'idle' };
    return result.ok ? syncOutcome(result) : failureOutcome(result.code);
  }

  #finish(outcome: Outcome): void {
    if (outcome === 'retry') {
      // syncChanged: the vault moved under the run. Retry once, a second one in a row waits for the next trigger.
      this.#changedStreak += 1;
      this.#setPhase('idle');
      if (this.#changedStreak === 1) this.#schedule(() => this.#start());
      return;
    }
    this.#changedStreak = 0;
    if (outcome.syncedAt) this.#syncedAt = this.#now();
    this.#setPhase(outcome.phase, outcome.reason);
  }
}

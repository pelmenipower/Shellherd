import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Vault } from '../../../shared/vault/types';
import type { VaultSessionResult } from '../../../shared/ipc';
import { notify } from '../notice-store';
import { t } from '../i18n';
import { errorText } from '../error-text';
import { AppError } from '../../../shared/errors';
import { persistVaultWith, type PersistDeps } from './usePersistVault';

afterEach(() => vi.restoreAllMocks());

const vaultOf = (name: string) => ({ id: name, nodes: [], workspaces: [] }) as unknown as Vault;

function setup(save: PersistDeps['save'], current: Vault | null = vaultOf('old'), startRevision = 1) {
  const calls: string[] = [];
  let live = current;
  const revision = { current: startRevision };
  const epoch = { current: 0 };
  const deps: PersistDeps = {
    vault: () => live,
    setVault: vault => { live = vault; calls.push(`vault:${vault.id}`); },
    setVaultPath: path => calls.push(`path:${path}`),
    setBusy: busy => calls.push(`busy:${busy}`),
    setSaved: saved => calls.push(`saved:${saved}`),
    epoch: () => epoch.current,
    revision: () => revision.current,
    setRevision: r => { revision.current = r; calls.push(`revision:${r}`); },
    save,
  };
  return { deps, calls, epoch, revision, setLive: (vault: Vault) => { live = vault; } };
}

describe('persistVaultWith', () => {
  it('saves optimistically and applies the result', async () => {
    const result = { vault: vaultOf('saved'), filePath: 'a.vault', revision: 2 } as unknown as VaultSessionResult;
    const { deps, calls } = setup(async () => result);
    expect(await persistVaultWith(deps, { current: false }, vaultOf('new'))).toBe(true);
    expect(calls).toEqual(['saved:false', 'busy:true', 'vault:new', 'vault:saved', 'path:a.vault', 'revision:2', 'saved:true', 'busy:false']);
  });

  it('rolls back and offers a retry on failure', async () => {
    const error = vi.spyOn(notify, 'error').mockImplementation(() => undefined as never);
    const { deps, calls } = setup(async () => { throw new Error('x'); });
    const inProgress = { current: false };
    expect(await persistVaultWith(deps, inProgress, vaultOf('new'))).toBe(false);
    expect(calls).toEqual(['saved:false', 'busy:true', 'vault:new', 'vault:old', 'busy:false']);
    expect(inProgress.current).toBe(false);
    expect(error).toHaveBeenCalledWith(t('app:notices.vaultNotSaved'), expect.objectContaining({ action: expect.objectContaining({ label: t('common:actions.retry') }) }));
  });

  it('does not retry on a changed vault', async () => {
    const error = vi.spyOn(notify, 'error').mockImplementation(() => undefined as never);
    const info = vi.spyOn(notify, 'info').mockImplementation(() => undefined as never);
    const save = vi.fn(async () => { throw new Error('x'); });
    const { deps, setLive } = setup(save);
    await persistVaultWith(deps, { current: false }, vaultOf('new'));
    setLive(vaultOf('other'));
    const action = (error.mock.calls[0][1] as { action: { run: () => void } }).action;
    action.run();
    expect(info).toHaveBeenCalledWith(t('app:notices.notRetried'), { body: t('app:notices.retryChanged') });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the vault was locked while saving', async () => {
    const error = vi.spyOn(notify, 'error').mockImplementation(() => undefined as never);
    const result = { vault: vaultOf('saved'), filePath: 'a.vault' } as unknown as VaultSessionResult;
    for (const outcome of [async () => result, async () => { throw new Error('x'); }]) {
      const inProgress = { current: false };
      const { deps, calls, epoch } = setup(async () => { epoch.current += 1; return outcome(); });
      expect(await persistVaultWith(deps, inProgress, vaultOf('new'))).toBe(false);
      expect(calls).toEqual(['saved:false', 'busy:true', 'vault:new', 'busy:false']);
      expect(inProgress.current).toBe(false);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it('returns false while a save is in progress or without a vault', async () => {
    const save = vi.fn();
    expect(await persistVaultWith(setup(save).deps, { current: true }, vaultOf('new'))).toBe(false);
    expect(await persistVaultWith(setup(save, null).deps, { current: false }, vaultOf('new'))).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('applies the vault and path of a custom save result', async () => {
    const extra = { filePath: 'b.vault', vault: vaultOf('committed'), revision: 5, passwordsImported: 2, passwordsFailed: 0 };
    const { deps, calls } = setup(async () => extra);
    expect(await persistVaultWith(deps, { current: false }, vaultOf('new'))).toBe(true);
    expect(calls).toContain('vault:committed');
    expect(calls).toContain('path:b.vault');
  });

  it('sends the revision it started from as base', async () => {
    const save = vi.fn(async () => ({ vault: vaultOf('saved'), filePath: 'a.vault', revision: 4 }) as unknown as VaultSessionResult);
    const { deps } = setup(save, vaultOf('old'), 3);
    await persistVaultWith(deps, { current: false }, vaultOf('new'));
    expect(save).toHaveBeenCalledWith(vaultOf('new'), 3);
  });

  it('keeps a newer adopted state when a late save result carries a lower revision (K15)', async () => {
    const { deps, calls, revision } = setup(async () => {
      revision.current = 3; // vault:synced adopted r3 while the save ran
      return { vault: vaultOf('stale'), filePath: 'a.vault', revision: 2 } as unknown as VaultSessionResult;
    }, vaultOf('old'), 1);
    expect(await persistVaultWith(deps, { current: false }, vaultOf('new'))).toBe(true);
    expect(calls).toEqual(['saved:false', 'busy:true', 'vault:new', 'saved:true', 'busy:false']);
    expect(revision.current).toBe(3);
  });

  it('rolls back only while the revision is still the one the save started from', async () => {
    vi.spyOn(notify, 'error').mockImplementation(() => undefined as never);
    const adopted = setup(async () => { adopted.revision.current = 2; throw new Error('x'); });
    await persistVaultWith(adopted.deps, { current: false }, vaultOf('new'));
    expect(adopted.calls).toEqual(['saved:false', 'busy:true', 'vault:new', 'busy:false']);
    const plain = setup(async () => { throw new Error('x'); });
    await persistVaultWith(plain.deps, { current: false }, vaultOf('new'));
    expect(plain.calls).toContain('vault:old');
  });

  it('reports core.vaultOutdated without a retry action', async () => {
    const error = vi.spyOn(notify, 'error').mockImplementation(() => undefined as never);
    const { deps } = setup(async () => { throw new AppError('core.vaultOutdated'); });
    await persistVaultWith(deps, { current: false }, vaultOf('new'));
    const options = error.mock.calls[0][1] as { body: string; action?: unknown };
    expect(options.action).toBeUndefined();
    expect(options.body).toBe(errorText(new AppError('core.vaultOutdated')));
  });
});

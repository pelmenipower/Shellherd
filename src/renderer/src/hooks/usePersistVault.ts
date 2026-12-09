import { useCallback, useRef } from 'react';
import type { Vault } from '../../../shared/vault/types';
import type { VaultSessionResult } from '../../../shared/ipc';
import { errorText } from '../error-text';
import { t } from '../i18n';
import { notify } from '../notice-store';
import { decodeError, isCodedError } from '../../../shared/errors';
import { VAULT_OUTDATED } from '../sync-keep-keys';

export interface PersistDeps {
  vault: () => Vault | null;
  setVault: (vault: Vault) => void;
  setVaultPath: (path: string) => void;
  setBusy: (busy: boolean) => void;
  setSaved: (saved: boolean) => void;
  /** Increases when the vault is locked; a save that settles under another epoch changes nothing. */
  epoch: () => number;
  /** Revision of the state the renderer currently shows; a save is only accepted by main on top of it. */
  revision: () => number;
  setRevision: (revision: number) => void;
  save: (vault: Vault, baseRevision: number) => Promise<VaultSessionResult>;
}

function isOutdated(error: unknown): boolean {
  const coded = isCodedError(error) ? error : error instanceof Error ? decodeError(error.message) : null;
  return coded?.code === VAULT_OUTDATED;
}

/** Optimistic save with rollback; a failed save offers a retry that only runs on the unchanged vault. */
export async function persistVaultWith(deps: PersistDeps, inProgress: { current: boolean }, updatedVault: Vault, failureTitle?: string): Promise<boolean> {
  const previousVault = deps.vault();
  if (!previousVault || inProgress.current) return false;
  inProgress.current = true;
  deps.setSaved(false);
  deps.setBusy(true);
  deps.setVault(updatedVault);
  const epoch = deps.epoch();
  const baseRevision = deps.revision();
  try {
    const result = await deps.save(updatedVault, baseRevision);
    if (deps.epoch() !== epoch) return false;
    // A result older than an adopted sync state must not overwrite it (K15).
    if (result.revision === undefined || result.revision > deps.revision()) {
      deps.setVault(result.vault);
      deps.setVaultPath(result.filePath);
      if (result.revision !== undefined) deps.setRevision(result.revision);
    }
    deps.setSaved(true);
    return true;
  } catch (caughtError) {
    if (deps.epoch() !== epoch) return false;
    // After an adopted sync state the rollback would bring back stale data.
    if (deps.revision() === baseRevision) deps.setVault(previousVault);
    const body = errorText(caughtError, t('app:errors.vaultFailed'));
    // The sync changed the vault under this change; repeating from the old state would be refused again.
    if (isOutdated(caughtError)) notify.error(failureTitle ?? t('app:notices.vaultNotSaved'), { body });
    else notify.error(failureTitle ?? t('app:notices.vaultNotSaved'), {
      body,
      action: {
        label: t('common:actions.retry'),
        // Only retry on the state the failed save started from; a newer save must not be overwritten.
        run: () => {
          if (inProgress.current) notify.info(t('app:notices.notRetried'), { body: t('app:notices.retryBusy') });
          else if (deps.vault() === previousVault) void persistVaultWith(deps, inProgress, updatedVault, failureTitle);
          else notify.info(t('app:notices.notRetried'), { body: t('app:notices.retryChanged') });
        },
      },
    });
    return false;
  } finally {
    inProgress.current = false;
    deps.setBusy(false);
  }
}

export function usePersistVault(vault: Vault | null, setters: Pick<PersistDeps, 'setVault' | 'setVaultPath' | 'setBusy' | 'setSaved' | 'epoch' | 'revision' | 'setRevision'>):
  (updatedVault: Vault, failureTitle?: string, save?: (vault: Vault, baseRevision: number) => Promise<VaultSessionResult>) => Promise<boolean> {
  const vaultRef = useRef(vault);
  vaultRef.current = vault;
  const inProgress = useRef(false);
  const { setVault, setVaultPath, setBusy, setSaved, epoch, revision, setRevision } = setters;
  return useCallback((updatedVault, failureTitle, save) => persistVaultWith(
    { vault: () => vaultRef.current, setVault, setVaultPath, setBusy, setSaved, epoch, revision, setRevision, save: save ?? ((next, baseRevision) => window.desktopApi.saveCurrentVault({ vault: next, baseRevision })) },
    inProgress, updatedVault, failureTitle), [setVault, setVaultPath, setBusy, setSaved, epoch, revision, setRevision]);
}

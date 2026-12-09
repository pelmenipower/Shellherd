import { registerRemoteLabIpc } from './remote/lab-ipc';
import type { RemoteLabHost } from './remote/lab-host';
import type { MediaWindows } from './remote/media-window';
import type { RemoteIdentityStore } from './remote/identity';
import type { VaultSessionManager } from './vault/session';

/** Remote and media lab wiring, imported dynamically so release builds (__SHELLHERD_LABS__ = false) leave it out. The sync is not a lab any more. */
export async function registerLabs(options: { sessions: VaultSessionManager; identity: RemoteIdentityStore; background: () => string }): Promise<{ remote: RemoteLabHost; media?: MediaWindows }> {
  const { host: remote, media } = await registerRemoteLabIpc({ isUnlocked: () => options.sessions.isUnlocked(), matchesVaultPassword: p => options.sessions.matchesPassword(p), identity: options.identity, background: options.background });
  return { remote, media };
}

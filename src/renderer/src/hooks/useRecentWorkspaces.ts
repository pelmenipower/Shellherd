import { useCallback, useEffect, useState } from 'react';
import { forgetRecentWorkspace, readRecentWorkspaces, rememberRecentWorkspace, type RecentStorage } from '../workspace-state';

function getStorage(): RecentStorage | null {
  try { return localStorage; } catch { return null; }
}

/** Most recently used workspace IDs of the open vault (IDs only, in localStorage); re-reads when the vault changes. */
export function useRecentWorkspaces(vaultId: string | undefined): { ids: readonly string[]; remember: (id: string) => void; forget: (id: string) => void } {
  const [state, setState] = useState<{ vaultId: string | undefined; ids: string[] }>(
    () => ({ vaultId, ids: vaultId ? readRecentWorkspaces(getStorage(), vaultId) : [] })
  );
  useEffect(() => {
    setState({ vaultId, ids: vaultId ? readRecentWorkspaces(getStorage(), vaultId) : [] });
  }, [vaultId]);
  const remember = useCallback((id: string) => {
    if (!vaultId) return;
    setState({ vaultId, ids: rememberRecentWorkspace(getStorage(), vaultId, id) });
  }, [vaultId]);
  const forget = useCallback((id: string) => {
    if (!vaultId) return;
    setState({ vaultId, ids: forgetRecentWorkspace(getStorage(), vaultId, id) });
  }, [vaultId]);
  // Never expose IDs read for another vault during the render before the effect runs.
  return { ids: vaultId && state.vaultId === vaultId ? state.ids : [], remember, forget };
}

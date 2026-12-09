import type { TabConnection } from './windows';

export type ViewKind = 'terminal' | 'files' | 'containers' | 'kubernetes' | 'rdp';
export const VIEW_KINDS: readonly ViewKind[] = ['terminal', 'files', 'containers', 'kubernetes', 'rdp'];

/** welcome → null; view 'files' or protocol 'sftp' → files; view 'containers' or target → containers;
 *  kube or protocol 'kubernetes' → kubernetes; protocol 'rdp' → rdp; else terminal (SSH, local shells, aicli). */
export function viewKindOf(connection: Pick<TabConnection, 'protocol' | 'view' | 'target' | 'kube'>): ViewKind | null {
  if (connection.view === 'welcome') return null;
  if (connection.view === 'files' || (connection.protocol === 'sftp' && !connection.view)) return 'files';
  if (connection.view === 'containers' || connection.target) return 'containers';
  if (connection.kube || connection.protocol === 'kubernetes') return 'kubernetes';
  if (connection.protocol === 'rdp') return 'rdp';
  return 'terminal';
}

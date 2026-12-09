import { AppError } from '../../shared/errors';
import type { ConnectionNode } from '../../shared/vault/types';
import type { RdpTarget } from './host';

/** Resolves a saved connection to an RDP target; a disabled one never connects. */
export function rdpTarget(connection: ConnectionNode | undefined): RdpTarget {
  if (connection?.protocol !== 'rdp') throw new AppError('core.rdpNotFound');
  if (connection.disabled) throw new AppError('core.connectionDisabled');
  if (!connection.host.trim()) throw new AppError('core.rdpHostMissing');
  return { host: connection.host, port: connection.port, username: connection.username, domain: connection.rdp.domain,
    password: connection.password || undefined, clipboard: connection.rdp.clipboard };
}

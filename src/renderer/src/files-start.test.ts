import { describe, expect, it } from 'vitest';
import { LOCAL_CONTAINER_HOST } from '../../shared/containers';
import type { TerminalConnection, TerminalTab } from './terminal-tabs';
import { cwdSourceFor } from './files-start';

const ssh: TerminalConnection = { id: 'web', name: 'Web', protocol: 'ssh', address: 'u@h:22' };
const tab = (id: string, connection: TerminalConnection, status: TerminalTab['status'] = 'connected'): TerminalTab => ({ id, connection, ordinal: 1, status });
const live = (id: string): string | undefined => `session-${id}`;

describe('cwdSourceFor', () => {
  it('returns the live session of a connected plain SSH terminal of the connection', () => {
    expect(cwdSourceFor([tab('a', ssh)], 'a', 'web', live)).toBe('session-a');
  });
  it('uses the explicitly given tab, not the first or active one', () => {
    expect(cwdSourceFor([tab('a', ssh), tab('b', ssh)], 'b', 'web', live)).toBe('session-b');
  });
  it('ignores a missing source or unknown tab', () => {
    expect(cwdSourceFor([tab('a', ssh)], null, 'web', live)).toBeUndefined();
    expect(cwdSourceFor([tab('a', ssh)], undefined, 'web', live)).toBeUndefined();
    expect(cwdSourceFor([tab('a', ssh)], 'zz', 'web', live)).toBeUndefined();
  });
  it('ignores container, pod, files, container view and other-connection tabs', () => {
    const target = { item: { kind: 'container', id: 'c', name: 'c' } } as unknown as TerminalConnection['target'];
    const kube = { mode: 'shell' } as unknown as TerminalConnection['kube'];
    for (const connection of [{ ...ssh, target }, { ...ssh, kube }, { ...ssh, protocol: 'sftp' as const, view: 'files' as const }, { ...ssh, view: 'containers' as const }, { ...ssh, id: 'other' }])
      expect(cwdSourceFor([tab('a', connection)], 'a', 'web', live)).toBeUndefined();
  });
  it('ignores tabs that are not connected', () => {
    expect(cwdSourceFor([tab('a', ssh, 'connecting')], 'a', 'web', live)).toBeUndefined();
    expect(cwdSourceFor([tab('a', ssh, 'closed')], 'a', 'web', live)).toBeUndefined();
  });
  it('ignores a tab without a live session', () => {
    expect(cwdSourceFor([tab('a', ssh)], 'a', 'web', () => undefined)).toBeUndefined();
  });
  it('ignores the local container host', () => {
    expect(cwdSourceFor([tab('a', { ...ssh, id: LOCAL_CONTAINER_HOST })], 'a', LOCAL_CONTAINER_HOST, live)).toBeUndefined();
  });
});

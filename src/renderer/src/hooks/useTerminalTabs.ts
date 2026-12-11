import { useCallback, useReducer } from 'react';
import type { SshStatus } from '../../../shared/ssh';
import type { AdoptedSession, TerminalTab, TerminalConnection } from '../terminal-tabs';
import type { ConnectionDelta } from '../../../shared/vault/connection-delta';
import { emptyTerminalTabs, isRunning, terminalTabsReducer } from '../terminal-tabs';

export function useTerminalTabs() {
  const [state, dispatch] = useReducer(terminalTabsReducer, emptyTerminalTabs);
  const open = useCallback((connection: TerminalConnection, extra?: { cwdFrom?: string }) => dispatch({ type: 'open', id: crypto.randomUUID(), connection, ...(extra?.cwdFrom ? { cwdFrom: extra.cwdFrom } : {}) }), []);
  const adopt = useCallback((connection: TerminalConnection, status: SshStatus, session: AdoptedSession) => {
    const id = crypto.randomUUID();
    dispatch({ type: 'adopt', id, connection, status, adopt: session });
    return id;
  }, []);
  const select = useCallback((id: string | null) => dispatch({ type: 'select', id }), []);
  const close = useCallback((id: string) => dispatch({ type: 'close', id }), []);
  const updateStatus = useCallback((id: string, status: SshStatus) => dispatch({ type: 'status', id, status }), []);
  const restore = useCallback((tabs: TerminalTab[], activeTabId: string | null) => dispatch({ type: 'restore', tabs, activeTabId }), []);
  const reset = useCallback(() => dispatch({ type: 'reset' }), []);
  const retainConnections = useCallback((connectionIds: string[]) => dispatch({ type: 'retainConnections', connectionIds }), []);
  const markConnections = useCallback((delta: ConnectionDelta) => dispatch({ type: 'markConnections', ...delta }), []);
  const rename = useCallback((id: string, title: string) => dispatch({ type: 'rename', id, title }), []);
  return { ...state, hasRunning: state.tabs.some(isRunning), open, adopt, select, close, updateStatus, reset, restore, retainConnections, rename, markConnections };
}

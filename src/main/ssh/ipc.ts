import { z } from 'zod';
import { app, BrowserWindow, dialog, ipcMain, webContents } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import type { SpawnShell } from './session';
const spawnShell: SpawnShell = (file, args, options) => require('node-pty').spawn(file, args, options);
import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import { mainT } from '../i18n';
import { windowRegistry } from '../windows';
import { vaultSessionManager } from '../vault/ipc';
import { KnownHosts } from './known-hosts';
import { openRemoteHost } from '../containers/runner';
import { openJump } from './jump';
import { ForwardRegistry } from './forwards';
import type { AuthPrompts } from './auth-prompts';
import { effectiveTimeouts } from '../../shared/vault/timeouts';
import { findConnection, SshSessionManager } from './session';
import type { SshDependencies } from './session';
import { SudoRejections } from '../containers/sudo-rejections';
import { AckSchema, AuthPromptAnswerSchema, ForwardSchema, InputSchema, PrepareSchema, ResizeSchema, SessionSchema, parseRequest } from './validation';

export function requireSshSender(event: IpcMainInvokeEvent): number {
  const window = BrowserWindow.fromWebContents(event.sender);
  // Allow-list: a BrowserWindow outside the registry (e.g. the media window) must not reach vault-backed IPC.
  if (!window || event.sender.isDestroyed() || event.senderFrame !== event.sender.mainFrame
    || windowRegistry.roleOf(event.sender.id) === undefined) {
    throw new AppError('ssh.senderNotAllowed');
  }
  return event.sender.id;
}

/** One instance for terminals and file transfers: it serializes confirmations and writes. */
export function createKnownHosts(): KnownHosts {
  return new KnownHosts(join(app.getPath('userData'), 'known-hosts.json'), async prompt => {
    // Only a registered window may parent the dialog; an unregistered focused window falls back to the main window.
    const focused = BrowserWindow.getFocusedWindow();
    const parent = focused && windowRegistry.roleOf(focused.webContents.id) !== undefined ? focused : windowRegistry.main();
    const options = {
      type: 'warning' as const,
      title: mainT('dialogs.hostKey.title'),
      message: mainT('dialogs.hostKey.message', { host: prompt.host, port: prompt.port }),
      detail: mainT('dialogs.hostKey.detail', { fingerprint: prompt.fingerprint }),
      buttons: [mainT('dialogs.cancel'), mainT('dialogs.hostKey.confirm')], defaultId: 0, cancelId: 0, noLink: true,
    };
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    return result.response === 1;
  });
}

export function registerSshIpcHandlers(knownHosts: KnownHosts, prompts: AuthPrompts, sudoRejections = new SudoRejections(),
  openKubeTerminal?: SshDependencies['openKubeTerminal']): SshSessionManager {
  const manager = new SshSessionManager({
    getToolbar: () => vaultSessionManager.getSnapshot().vault.toolbar,
    toolbarAllowed: () => vaultSessionManager.isUnlocked(),
    sudoRejections,
    openKubeTerminal,
    ask: prompts.ask,
    forwardRegistry: new ForwardRegistry(),
    openJump: (connection, ownerId, isActive) => openJump(connection, {
      getConnection: id => findConnection(vaultSessionManager.getSnapshot().vault.nodes, id),
      openRemote: (jump, owner, active) => openRemoteHost(jump, (host, port, key, isActive) => knownHosts.verify(host, port, key, isActive),
        undefined, effectiveTimeouts(vaultSessionManager.getSnapshot().vault.settings, jump), { ask: prompts.ask, ownerId: owner, isActive: active }),
    }, ownerId, isActive),
    getConnection: id => {
      const connection = findConnection(vaultSessionManager.getSnapshot().vault.nodes, id);
      if (!connection) throw new AppError('ssh.connectionNotFound');
      return connection;
    },
    spawnShell,
    getTimeouts: connection => effectiveTimeouts(vaultSessionManager.getSnapshot().vault.settings, connection),
    verifyHost: (host, port, key, isActive) => knownHosts.verify(host, port, key, isActive),
    emit: (ownerId, event) => {
      const owner = webContents.fromId(ownerId);
      if (owner && !owner.isDestroyed()) owner.send(IPC_CHANNELS.sshEvent, event);
    },
  });
  ipcMain.handle(IPC_CHANNELS.sshRemotePath, (event, request: unknown) => {
    const parsed = parseRequest(z.object({ sessionId: z.string().uuid(), action: z.enum(['list', 'complete', 'validate']), path: z.string().max(4000).refine(value => !/[\x00-\x1f\x7f]/.test(value)) }).strict(), request);
    return manager.remotePath(requireSshSender(event), parsed.sessionId, parsed.action, parsed.path);
  });
  ipcMain.handle(IPC_CHANNELS.sshToolbar, (event, request: unknown) => {
    const parsed = parseRequest(z.object({ sessionId: z.string().uuid(), action: z.enum(['start', 'stop', 'check']), itemId: z.string().uuid().optional() }).strict(), request);
    return manager.toolbar(requireSshSender(event), parsed.sessionId, parsed.action, parsed.itemId);
  });
  ipcMain.handle(IPC_CHANNELS.sshCwd, (event, request: unknown) => manager.cwd(requireSshSender(event), parseRequest(SessionSchema, request).sessionId));
  ipcMain.handle(IPC_CHANNELS.sshPrepare, (event, request: unknown) => manager.prepare(requireSshSender(event), parseRequest(PrepareSchema, request)));
  ipcMain.handle(IPC_CHANNELS.sshConnect, (event, request: unknown) => manager.connect(requireSshSender(event), parseRequest(SessionSchema, request).sessionId));
  ipcMain.handle(IPC_CHANNELS.sshInput, (event, request: unknown) => {
    const ownerId = requireSshSender(event);
    const parsed = parseRequest(InputSchema, request);
    return manager.input(ownerId, parsed.sessionId, parsed.data);
  });
  ipcMain.handle(IPC_CHANNELS.sshResize, (event, request: unknown) => {
    const ownerId = requireSshSender(event);
    const parsed = parseRequest(ResizeSchema, request);
    manager.resize(ownerId, parsed.sessionId, parsed);
  });
  ipcMain.handle(IPC_CHANNELS.sshAck, (event, request: unknown) => {
    const ownerId = requireSshSender(event);
    const parsed = parseRequest(AckSchema, request);
    // A final output acknowledgment may arrive after a remote close.
    manager.acknowledge(ownerId, parsed.sessionId, parsed.sequence);
  });
  ipcMain.handle(IPC_CHANNELS.sshAttach, (event, request: unknown) => manager.attach(requireSshSender(event), parseRequest(SessionSchema, request).sessionId));
  ipcMain.handle(IPC_CHANNELS.sshClose, (event, request: unknown) => manager.close(requireSshSender(event), parseRequest(SessionSchema, request).sessionId));
  ipcMain.handle(IPC_CHANNELS.sshForward, (event, request: unknown) => {
    const ownerId = requireSshSender(event);
    const parsed = parseRequest(ForwardSchema, request);
    return manager.forward(ownerId, parsed.sessionId, parsed.forwardId, parsed.run);
  });
  ipcMain.handle(IPC_CHANNELS.sshAuthPromptAnswer, (event, request: unknown) => prompts.answer(requireSshSender(event), parseRequest(AuthPromptAnswerSchema, request)));
  return manager;
}

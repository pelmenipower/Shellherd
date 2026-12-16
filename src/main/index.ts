import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, powerMonitor, session, shell, webContents } from 'electron';
import type { Rectangle, WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { accessSync, chmodSync, constants as fsConstants, copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

import { createKnownHosts, registerSshIpcHandlers, requireSshSender } from './ssh/ipc';
import { registerKnownHostsIpc } from './ssh/known-hosts-ipc';
import { AuthPrompts } from './ssh/auth-prompts';
import type { PromptTarget } from './ssh/auth-prompts';
import { openJump } from './ssh/jump';
import { openRemoteHost } from './containers/runner';
import { registerFileIpcHandlers } from './files/ipc';
import { registerContainerIpcHandlers } from './containers/ipc';
import { SudoRejections } from './containers/sudo-rejections';
import type { ContainerDiscovery } from './containers/discovery';
import { registerKubernetesIpcHandlers } from './kubernetes/ipc';
import type { KubeSessions } from './kubernetes/session';
import type { SftpSessionManager } from './files/sftp-session';
import { findConnection } from './ssh/session';
import type { SshSessionManager } from './ssh/session';
import { rdpSurfaceMode, registerRdpIpcHandlers } from './rdp/ipc';
import type { RdpSessionManager } from './rdp/host';
import { visibleBounds, windowRegistry } from './windows';
import type { WindowRole } from './windows';
import { registerWindowIpcHandlers } from './window-ipc';
import { FileAssociation, vaultFileFromArgs } from './file-association';
import { brandIconPath } from './brand';
import { migrateUserData } from './user-data';
import { testConnection } from './connection-test';
import { registerAiIpcHandlers } from './ai/ipc';
import type { AssistantService } from './ai/assistant';
import { ConnectionNodeSchema } from '../shared/vault/schema';
import { effectiveTimeouts } from '../shared/vault/timeouts';
import { webLinkHref } from '../shared/links';
import { readAppSettings, writeAppSettings } from './app-settings';
import { z } from 'zod';
import { AppError } from '../shared/errors';
import { capabilities, executableOnPath } from './platform';
import { LANGUAGE_SETTINGS, LOCALE_ARG } from '../shared/locale';
import { THEME_SETTINGS } from '../shared/theme';
import { localeStore } from './locale';
import { mainT, setMainLocale } from './i18n';
import { localTestUrl, readImport, unlockImport } from './import-source';
import { ImportSession } from './import-session';
import { commitImport } from './import-commit';
import { toVaultAppError } from './vault/ipc-error';
import { UPDATE_URL, UpdateChecker } from './update-check';
import { UPDATE_VERSION, detectInstallKind, planUpdateLaunch } from './update-launch';
import { RecentVaults } from './vault/recent-vaults';
import type { SyncLabHost } from './sync-prototype/lab-host';
import { registerSyncLabIpc } from './sync-prototype/lab-ipc';
import { createVaultPush, registerLocalPartsIpc } from './vault/local-parts-ipc';
import { EMPTY_DELTA } from '../shared/vault/connection-delta';
import { createSyncTransport } from './sync-prototype/transport';
import { SyncCoordinator } from './sync-prototype/coordinator';
import { registerSyncStatusIpc } from './sync-prototype/status-ipc';
import { RemoteIdentityStore, safeStorageCipher } from './remote/identity';
import { registerGlobalDeviceGuards, registerPermissionHandlers } from './permissions';
import { SharingProtection } from './remote/sharing-protection';
import type { MediaWindows } from './remote/media-window';
import type { RemoteLabHost } from './remote/lab-host';

import { IPC_CHANNELS } from '../shared/ipc';
import { REMOTE_LAB_LIMITS } from '../shared/remote-lab';
import type { UpdateInstallKind, VaultLockedInfo } from '../shared/ipc';
import { AutoLock } from './vault/auto-lock';
import { vaultPathGrants } from './vault/path-grants';
import {
  registerVaultIpcHandlers,
  vaultSessionManager,
} from './vault/ipc';


/** Set once the in-app updater is about to quit the app: close guards skip their dialogs. */
let updateQuitting = false;
let updateStarted = false;
let sshSessionManager: SshSessionManager;
let containerDiscovery: ContainerDiscovery | undefined;
let kubeSessions: KubeSessions | undefined;
let rdpSessionManager: RdpSessionManager;
let sftpSessionManager: SftpSessionManager;
let assistant: AssistantService | undefined;
let autoLock: AutoLock | undefined;
let authPrompts: AuthPrompts | undefined;
let syncLabHost: SyncLabHost | undefined;
let remoteLabHost: RemoteLabHost | undefined;
let lastFocusedId: number | undefined;
/** Remote media windows (labs only); never part of the window registry. */
let labs: { remote: RemoteLabHost; media?: MediaWindows } | undefined;
/** Server sync (beta): always in the bundle, switched by beta.serverSync; never decided by env or packaging. */
let syncCoordinator: SyncCoordinator | undefined;
let remoteSharing = false;
const mainWindowTitle = (): string => mainT(remoteSharing ? 'window.mainSharing' : 'window.main');
const protection = new SharingProtection({
  apply: () => applyProtection(),
  agentsAlive: () => labs?.media?.agentsAlive() ?? 0,
  destroyAgents: () => labs?.media?.destroyAll(),
  timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
  capMs: REMOTE_LAB_LIMITS.byeMs + 1000,
});
function applyProtection(): void {
  for (const target of [windowRegistry.main(), ...windowRegistry.secondaries()]) if (target && !target.isDestroyed()) target.setContentProtection(protection.protect);
  rdpSessionManager?.protect(protection.protect);
}

/** Target of an auth prompt: the owner's window, else the last focused one, else the main window. */
function resolvePromptTarget(ownerId?: number): PromptTarget | undefined {
  const live = (contents: WebContents | undefined): WebContents | undefined =>
    contents && !contents.isDestroyed() ? contents : undefined;
  const focused = lastFocusedId !== undefined && windowRegistry.roleOf(lastFocusedId) ? webContents.fromId(lastFocusedId) : undefined;
  const main = windowRegistry.main();
  const contents = live(ownerId === undefined ? undefined : webContents.fromId(ownerId))
    ?? live(focused)
    ?? live(main && !main.isDestroyed() ? main.webContents : undefined);
  if (!contents) return undefined;
  return { id: contents.id, send: (channel, payload) => contents.send(channel, payload) };
}

// SSH, local shells, RDP and SFTP share every lifecycle path: crash, navigation, close, lock and quit.
const closeOwnerSessions = (ownerId: number): void => {
  syncLabHost?.closeOwner(ownerId);
  remoteLabHost?.closeOwner(ownerId);
  authPrompts?.cancelOwner(ownerId);
  sshSessionManager.closeOwner(ownerId); rdpSessionManager.closeOwner(ownerId); sftpSessionManager.closeOwner(ownerId);
  kubeSessions?.closeOwner(ownerId);
  assistant?.cancelOwner(ownerId);
};
const closeAllSessions = (): void => { syncLabHost?.reset(); remoteLabHost?.reset('locked'); authPrompts?.cancelAll(); sshSessionManager?.closeAll(); rdpSessionManager?.closeAll(); sftpSessionManager?.closeAll(); assistant?.cancelAll(); containerDiscovery?.closeAll(); kubeSessions?.closeAll(); };
const hasOwnerSessions = (ownerId: number): boolean =>
  sshSessionManager.hasOwner(ownerId) || rdpSessionManager.hasOwner(ownerId) || sftpSessionManager.hasOwner(ownerId) || (kubeSessions?.hasOwner(ownerId) ?? false);
const hasAnySessions = (): boolean => BrowserWindow.getAllWindows().some(window => !window.isDestroyed() && hasOwnerSessions(window.webContents.id));

/** Detached windows close without moving their tabs (vault lock, workspace replacement, app exit). */
function closeSecondaryWindows(): void {
  for (const window of windowRegistry.secondaries()) {
    closeOwnerSessions(window.webContents.id);
    windowRegistry.allowClose(window.webContents.id);
    window.close();
  }
}

// Shown before the first paint; matches --color-bg-app of the active scheme.
const windowBackground = (): string => nativeTheme.shouldUseDarkColors ? '#0e141e' : '#f1eee9';

function createWindow(role: WindowRole, bounds?: Rectangle, maximized = false): BrowserWindow {
  const icon = brandIconPath();
  const window = new BrowserWindow({
    ...(bounds ?? { width: 1280, height: 800 }),
    minWidth: role === 'main' ? 900 : 480,
    minHeight: role === 'main' ? 600 : 320,
    title: role === 'main' ? mainWindowTitle() : mainT('window.secondary'),
    ...(icon ? { icon } : {}),
    backgroundColor: windowBackground(),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
      additionalArguments: [`${LOCALE_ARG}${localeStore.get().effective}`, `--shellherd-capabilities=${JSON.stringify(capabilities)}`, `--shellherd-sync-lab=${syncLabHost?.enabled ? '1' : '0'}`,
        `--shellherd-remote-lab=${remoteLabHost?.enabled ? '1' : '0'}`],
    },
  });
  windowRegistry.register(window, role);
  if (protection.protect) window.setContentProtection(true);
  window.on('focus', () => { lastFocusedId = window.webContents.id; });
  // index.html has its own <title>; keep the localized window title.
  window.on('page-title-updated', event => event.preventDefault());

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('render-process-gone', () => closeOwnerSessions(window.webContents.id));
  const ownerId = window.webContents.id;
  window.webContents.on('destroyed', () => closeOwnerSessions(ownerId));
  window.webContents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) closeOwnerSessions(ownerId);
  });
  if (role === 'main') guardMainWindowClose(window, ownerId);
  else guardSecondaryWindowClose(window, ownerId);

  window.once('ready-to-show', () => { if (maximized) window.maximize(); window.show(); });

  const query = role === 'secondary' ? { role: 'secondary' } : undefined;
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(`${process.env.ELECTRON_RENDERER_URL}${query ? '?role=secondary' : ''}`);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), query ? { query } : undefined);
  }
  return window;
}

/** Restores the saved main window placement; only the close of the main window writes it, never while minimized. */
function createMainWindow(settingsFile: string): BrowserWindow {
  const saved = readAppSettings(settingsFile).mainWindow;
  const window = createWindow('main', saved ? visibleBounds(saved.bounds) : undefined, saved?.maximized ?? false);
  window.on('close', () => {
    if (window.isDestroyed() || window.isMinimized()) return;
    const { x, y, width, height } = window.getNormalBounds();
    writeAppSettings(settingsFile, { mainWindow: { bounds: { x, y, width, height }, maximized: window.isMaximized() } });
  });
  return window;
}

/** Closing the main window ends the app; sessions in all windows are confirmed together. */
function guardMainWindowClose(window: BrowserWindow, ownerId: number): void {
  let closing = false;
  let confirmingClose = false;
  window.on('close', event => {
    if (updateQuitting) { closeOwnerSessions(ownerId); return; }
    if (closing || !hasAnySessions()) { closeSecondaryWindows(); return; }
    let confirm = true;
    try { confirm = vaultSessionManager.getSnapshot().vault.settings.confirmBeforeClosingSession; } catch { /* locked */ }
    if (!confirm) { closeAllSessions(); closeSecondaryWindows(); return; }
    event.preventDefault();
    if (confirmingClose) return;
    confirmingClose = true;
    void dialog.showMessageBox(window, {
      type: 'question', title: mainT('dialogs.closeApp.title'), message: mainT('dialogs.closeApp.message'),
      buttons: [mainT('dialogs.cancel'), mainT('dialogs.closeApp.confirm')], defaultId: 0, cancelId: 0, noLink: true,
    }).then(result => {
      if (result.response === 1 && !window.isDestroyed()) {
        closing = true;
        closeOwnerSessions(ownerId);
        closeAllSessions();
        window.close();
      }
    }).catch(() => {}).finally(() => { confirmingClose = false; });
  });
}

/** Closing a detached window ends its connections; with the vault setting on, after a confirmation. */
function guardSecondaryWindowClose(window: BrowserWindow, ownerId: number): void {
  let confirming = false;
  const closeNow = (): void => {
    closeOwnerSessions(ownerId);
    windowRegistry.allowClose(ownerId);
    if (!window.isDestroyed()) window.close();
  };
  window.on('close', event => {
    if (updateQuitting) { closeOwnerSessions(ownerId); return; }
    if (windowRegistry.closeAllowed(ownerId) || !hasOwnerSessions(ownerId)) { closeOwnerSessions(ownerId); return; }
    let confirm = true;
    try { confirm = vaultSessionManager.getSnapshot().vault.settings.confirmBeforeClosingSession; } catch { /* locked */ }
    if (!confirm) { closeOwnerSessions(ownerId); return; }
    event.preventDefault();
    if (confirming) return;
    confirming = true;
    void dialog.showMessageBox(window, {
      type: 'question', title: mainT('dialogs.closeWindow.title'), message: mainT('dialogs.closeWindow.message'),
      detail: mainT('dialogs.closeWindow.detail'),
      buttons: [mainT('dialogs.cancel'), mainT('dialogs.closeWindow.confirm')], defaultId: 0, cancelId: 0, noLink: true,
    }).then(result => { if (result.response === 1) closeNow(); }).catch(() => {}).finally(() => { confirming = false; });
  });
}

// Taskbar grouping and toast identity on Windows.
if (process.platform === 'win32') app.setAppUserModelId('com.pelmenipower.shellherd');

// One Shellherd per user: a vault opened from Explorer goes to the running window.
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
let launchFile = vaultFileFromArgs(process.argv);
// Explorer passed it: the user's click, so main may open it.
if (launchFile) vaultPathGrants.grant(launchFile);
app.on('second-instance', (_event, argv) => {
  const main = windowRegistry.main();
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.focus();
  const file = vaultFileFromArgs(argv);
  if (file) {
    vaultPathGrants.grant(file);
    main.webContents.send(IPC_CHANNELS.vaultOpenFile, file);
  }
});

// Experimental variant A only: child windows from the helper are invisible under DirectComposition.
if (rdpSurfaceMode() === 'child') app.commandLine.appendSwitch('disable-direct-composition');

// WebRTC would hide LAN addresses behind mDNS names; the lab needs plain host candidates.
if (__SHELLHERD_LABS__ && !app.isPackaged && process.env.SHELLHERD_REMOTE_LAB === '1') {
  const disabled = app.commandLine.getSwitchValue('disable-features');
  app.commandLine.appendSwitch('disable-features', [disabled, 'WebRtcHideLocalIpsWithMdns'].filter(Boolean).join(','));
}

app.whenReady().then(async () => {
  if (!singleInstance) return;
  // Late-bound: the sync host is created before the window helpers they need exist.
  let importedVaultChanged: (snapshot: import('./vault/session').VaultSessionSnapshot) => void = () => {};
  let vaultPush: ReturnType<typeof createVaultPush> | undefined;
  // Before anything reads userData (known hosts, last vault, identity, pins): take over the legacy profile files once.
  migrateUserData(join(app.getPath('appData'), 'Terminus'), app.getPath('userData'));
  const settingsFile = join(app.getPath('userData'), 'settings.json');
  // One identity store (and file) for the sync and the remote lab; load() caches.
  const identity = new RemoteIdentityStore(join(app.getPath('userData'), 'remote-identity.json'), safeStorageCipher());
  const transport = createSyncTransport({ userData: app.getPath('userData') });
  // The coordinator is created after the host; the host's hooks reach it through this reference.
  let coordinator: SyncCoordinator | undefined;
  const host = registerSyncLabIpc({
    sessions: vaultSessionManager, identity, transport,
    isEnabled: () => readAppSettings(settingsFile).beta?.serverSync === true,
    onCommitted: (snapshot, info) => vaultPush?.onCommitted(snapshot, info), // Pushes the applied state; closes nothing (B4).
    onImported: snapshot => importedVaultChanged(snapshot), // Only an imported vault switches vaults (K8).
    onManualSynced: (url, role) => coordinator?.manualSynced(url, role),
    beforeConnect: () => coordinator?.preempt() ?? Promise.resolve(),
  });
  syncLabHost = host;
  coordinator = syncCoordinator = new SyncCoordinator({
    host,
    settings: {
      read: () => { const { beta, vaultSync, sync } = readAppSettings(settingsFile); return { beta, vaultSync, sync }; },
      write: patch => writeAppSettings(settingsFile, patch),
    },
    available: () => host.enabled && safeStorageCipher().available(),
    vault: () => {
      if (!vaultSessionManager.isUnlocked()) return undefined;
      const { filePath, vault } = vaultSessionManager.getSnapshot();
      return { filePath, vaultId: vault.id };
    },
    send: status => {
      const main = windowRegistry.main();
      if (main && !main.isDestroyed() && !main.webContents.isDestroyed()) main.webContents.send(IPC_CHANNELS.syncStatusChanged, status);
    },
  });
  registerSyncStatusIpc({ coordinator, requireMain: event => windowRegistry.requireMain(event), onBetaChanged: on => { if (!on) host.reset(); } });
  // Labs are bundled only outside release builds (__SHELLHERD_LABS__); the dynamic import keeps them out of the release chunks.
  labs = __SHELLHERD_LABS__ ? await (await import('./labs')).registerLabs({ sessions: vaultSessionManager, identity, background: windowBackground }) : undefined;
  remoteLabHost = labs?.remote;
  registerGlobalDeviceGuards();
  registerPermissionHandlers(session.defaultSession, { remoteLabEnabled: false, captureGranted: () => false });
  remoteLabHost?.onSharingChange(sharing => {
    remoteSharing = sharing;
    protection.setSharing(sharing);
    const main = windowRegistry.main();
    if (main && !main.isDestroyed()) main.setTitle(mainWindowTitle());
  });
  labs?.media?.onAlive(n => protection.setAgents(n));
  // A session ending before sharing began (aborted setup) still has to let the protection fall once the windows are gone.
  remoteLabHost?.onEvent((_owner, event) => { if (event.kind === 'ended') protection.sessionEnded(); });
  // A hidden orphaned media window must not keep the app alive once the last registry window is gone.
  if (labs?.media) {
    const media = labs.media;
    app.on('browser-window-created', (_e, created) => {
      created.on('closed', () => setTimeout(() => { if (!windowRegistry.main() && windowRegistry.secondaries().length === 0) media.destroyAll(); }, 0));
    });
  }
  const languageState = localeStore.init({
    settingsFile,
    systemLanguages: () => app.getPreferredSystemLanguages(),
  });
  setMainLocale(languageState.effective);
  nativeTheme.themeSource = readAppSettings(settingsFile).theme;
  const association = new FileAssociation(process.execPath, process.defaultApp ? app.getAppPath() : null, brandIconPath());
  ipcMain.handle(IPC_CHANNELS.vaultLaunchFile, event => {
    windowRegistry.requireMain(event);
    const file = launchFile;
    launchFile = null;
    return file;
  });
  ipcMain.handle(IPC_CHANNELS.fileTypeStatus, event => { windowRegistry.requireMain(event); return association.registered(); });
  ipcMain.handle(IPC_CHANNELS.fileTypeRegister, async event => { windowRegistry.requireMain(event); await association.register(); });
  ipcMain.handle(IPC_CHANNELS.fileTypeUnregister, async event => { windowRegistry.requireMain(event); await association.unregister(); });

  ipcMain.handle(
    IPC_CHANNELS.getVersion,
    () => app.getVersion(),
  );

  // Any registered window may read the language (self-healing); only the main window changes it.
  ipcMain.handle(IPC_CHANNELS.appGetLanguage, event => {
    if (!windowRegistry.roleOf(event.sender.id) || event.senderFrame !== event.sender.mainFrame) throw new AppError('core.invalidRequest');
    return localeStore.get();
  });
  ipcMain.handle(IPC_CHANNELS.appSetLanguage, (event, value: unknown) => {
    windowRegistry.requireMain(event);
    const parsed = z.enum(LANGUAGE_SETTINGS).safeParse(value);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return localeStore.set(parsed.data);
  });
  // Main window only, as in the spec for getTheme; main applies the scheme to every window.
  ipcMain.handle(IPC_CHANNELS.appGetTheme, event => {
    windowRegistry.requireMain(event);
    return readAppSettings(settingsFile).theme;
  });
  ipcMain.handle(IPC_CHANNELS.appSetTheme, (event, value: unknown) => {
    windowRegistry.requireMain(event);
    const parsed = z.enum(THEME_SETTINGS).safeParse(value);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    if (!writeAppSettings(settingsFile, { theme: parsed.data })) throw new AppError('core.settingsWriteFailed');
    nativeTheme.themeSource = parsed.data;
    return parsed.data;
  });
  // Background colour follows the scheme; the transparent drag ghost is not registered and is skipped.
  nativeTheme.on('updated', () => {
    for (const target of [windowRegistry.main(), ...windowRegistry.secondaries()]) if (target && !target.isDestroyed()) target.setBackgroundColor(windowBackground());
  });
  // Broadcast only to main/secondary windows (not the drag ghost window).
  localeStore.subscribe(state => {
    setMainLocale(state.effective);
    const targets = [windowRegistry.main(), ...windowRegistry.secondaries()];
    for (const target of targets) {
      if (!target || target.isDestroyed()) continue;
      target.setTitle(target === windowRegistry.main() ? mainWindowTitle() : mainT('window.secondary'));
      if (!target.webContents.isDestroyed()) target.webContents.send(IPC_CHANNELS.appLocaleChanged, state);
    }
  });

  const knownHosts = createKnownHosts();
  registerKnownHostsIpc(knownHosts);
  const prompts = new AuthPrompts({ resolveTarget: resolvePromptTarget, isUnlocked: () => vaultSessionManager.isUnlocked() });
  authPrompts = prompts;
  // One memory of refused sudo passwords for container lists and container tabs.
  const sudoRejections = new SudoRejections();
  const kubes = registerKubernetesIpcHandlers(knownHosts, prompts, sudoRejections);
  kubeSessions = kubes;
  sshSessionManager = registerSshIpcHandlers(knownHosts, prompts, sudoRejections,
    (clusterId, target, size, io) => kubes.openTerminal(clusterId, target, size, io));
  containerDiscovery = registerContainerIpcHandlers(knownHosts, prompts, sudoRejections);
  rdpSessionManager = registerRdpIpcHandlers();
  sftpSessionManager = registerFileIpcHandlers(knownHosts, prompts);
  const ai = registerAiIpcHandlers(windowRegistry);
  assistant = ai.service;
  // Dry run with the form's current values; only the main window may test, nothing is stored or logged.
  ipcMain.handle(IPC_CHANNELS.connectionTest, (event, request: unknown) => {
    windowRegistry.requireMain(event);
    vaultSessionManager.getSnapshot();
    const parsed = ConnectionNodeSchema.safeParse(request);
    if (!parsed.success) throw new AppError('core.invalidConnectionData');
    return testConnection(parsed.data, {
      verifyHost: (host, port, key, isActive) => knownHosts.verify(host, port, key, isActive),
      ask: prompts.ask,
      openJump: node => openJump(node, {
        getConnection: id => findConnection(vaultSessionManager.getSnapshot().vault.nodes, id),
        openRemote: (jump, ownerId) => openRemoteHost(jump, (host, port, key, isActive) => knownHosts.verify(host, port, key, isActive), undefined,
          effectiveTimeouts(vaultSessionManager.getSnapshot().vault.settings, jump), { ask: prompts.ask, ownerId }),
      }),
    });
  });
  ipcMain.handle(IPC_CHANNELS.readClipboardText, event => {
    requireSshSender(event);
    vaultSessionManager.getSnapshot();
    return clipboard.readText();
  });
  ipcMain.handle(IPC_CHANNELS.writeClipboardText, (event, text: unknown) => {
    requireSshSender(event);
    vaultSessionManager.getSnapshot();
    if (typeof text !== 'string' || text.length > 4 * 1024 * 1024) throw new AppError('core.clipboardTooLarge');
    clipboard.writeText(text);
  });
  ipcMain.handle(IPC_CHANNELS.openExternal, async (event, raw: unknown) => {
    requireSshSender(event);
    vaultSessionManager.getSnapshot();
    const href = webLinkHref(raw);
    if (!href) throw new AppError('core.linkNotAllowed');
    await shell.openExternal(href);
  });
  const { broadcastCatalog } = registerWindowIpcHandlers({
    registry: windowRegistry, ssh: sshSessionManager, rdp: rdpSessionManager, sftp: sftpSessionManager, closeOwnerSessions,
    createSecondary: bounds => createWindow('secondary', bounds),
  });
  // Lock and unlock reach every window; the main window learns its own unlock from the IPC result.
  const announce = (channel: string, payload?: unknown): void => {
    for (const target of [windowRegistry.main(), ...windowRegistry.secondaries()])
      if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send(channel, payload);
  };
  // While locked, every Shellherd window is left out of screen capture and sharing (Windows: WDA_EXCLUDEFROMCAPTURE).
  const protectWindows = (on: boolean): void => {
    protection.setLocked(on);
  };
  const importSession = new ImportSession();
  importedVaultChanged = snapshot => {
    importSession.clear();
    // An imported vault replaces the open one: sessions created with the previous vault end.
    authPrompts?.cancelAll(); sshSessionManager?.closeAll(); rdpSessionManager?.closeAll(); sftpSessionManager?.closeAll(); assistant?.cancelAll(); containerDiscovery?.closeAll(); kubeSessions?.closeAll();
    closeSecondaryWindows(); protectWindows(false); autoLock?.touch(); announce(IPC_CHANNELS.vaultUnlocked);
    broadcastCatalog(); ai.broadcast(); rdpSessionManager.prewarm();
    const recent = new RecentVaults(join(app.getPath('userData'), 'settings.json'), join(app.getPath('userData'), 'last-vault.json'));
    void recent.touch(snapshot.filePath).catch(() => {});
  };
  // Applied syncs keep sessions and windows: the renderer adopts the state itself (B4, B5, K10).
  const sendTo = (target: BrowserWindow | null | undefined, channel: string, payload: unknown): void => {
    if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send(channel, payload);
  };
  vaultPush = createVaultPush({
    isUnlocked: () => vaultSessionManager.isUnlocked(),
    getSnapshot: () => vaultSessionManager.getSnapshot(),
    sendMain: info => sendTo(windowRegistry.main(), IPC_CHANNELS.vaultSynced, info),
    sendSecondaries: info => { for (const target of windowRegistry.secondaries()) sendTo(target, IPC_CHANNELS.connectionsChanged, info); },
    afterApply: snapshot => {
      broadcastCatalog(); ai.broadcast(); rdpSessionManager.prewarm(); kubeSessions?.refreshStatus();
      const recent = new RecentVaults(join(app.getPath('userData'), 'settings.json'), join(app.getPath('userData'), 'last-vault.json'));
      void recent.touch(snapshot.filePath).catch(() => {});
    },
  });
  const vaultIpc = registerVaultIpcHandlers({
    onSessionChange: () => { importSession.clear(); closeAllSessions(); closeSecondaryWindows(); protectWindows(false); syncCoordinator?.vaultSwitched(); },
    onLock: () => { importSession.clear(); protectWindows(true); syncLabHost?.reset(); syncCoordinator?.locked(); remoteLabHost?.reset('locked'); sshSessionManager?.stopToolbars(); authPrompts?.cancelAll(); announce(IPC_CHANNELS.vaultLocked, {} satisfies VaultLockedInfo); },
    onUnlock: () => { protectWindows(false); autoLock?.touch(); announce(IPC_CHANNELS.vaultUnlocked); syncCoordinator?.unlocked(); },
    onSaved: () => syncCoordinator?.saved(),
    onOutdated: () => vaultPush?.pushCurrent(EMPTY_DELTA, 0),
    onVaultChange: () => { broadcastCatalog(); ai.broadcast(); rdpSessionManager.prewarm(); kubeSessions?.refreshStatus(); },
    guard: event => windowRegistry.requireMain(event),
  });
  registerLocalPartsIpc({ requireMain: event => windowRegistry.requireMain(event), sessions: vaultSessionManager, saveCurrent: vaultIpc.saveCurrent });
  autoLock = new AutoLock({
    minutes: () => vaultSessionManager.isUnlocked() ? vaultSessionManager.getSnapshot().vault.settings.autoLockMinutes : 0,
    lock: minutes => { try { vaultSessionManager.lock(); } finally { importSession.clear(); protectWindows(true); syncLabHost?.reset(); syncCoordinator?.locked(); remoteLabHost?.reset('locked'); sshSessionManager?.stopToolbars(); authPrompts?.cancelAll(); announce(IPC_CHANNELS.vaultLocked, { minutes } satisfies VaultLockedInfo); } },
    systemIdleSeconds: () => powerMonitor.getSystemIdleTime(),
    rdpConnected: () => rdpSessionManager.hasConnected(),
  });
  autoLock.start();
  powerMonitor.on('resume', () => autoLock?.check());
  // Payload-free ping; only registered windows' main frames count.
  ipcMain.on(IPC_CHANNELS.vaultActivity, event => {
    if (windowRegistry.roleOf(event.sender.id) && event.senderFrame === event.sender.mainFrame) autoLock?.touch();
  });
  // Import reads only after a click in the main window; the vault must be unlocked.
  ipcMain.handle(IPC_CHANNELS.importRead, (event, source: unknown) => {
    windowRegistry.requireMain(event);
    vaultSessionManager.getSnapshot();
    const parsed = z.enum(['openssh', 'putty', 'winscp', 'mremoteng']).safeParse(source);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return readImport(parsed.data, BrowserWindow.fromWebContents(event.sender), importSession);
  });
  ipcMain.handle(IPC_CHANNELS.importUnlock, (event, password: unknown) => {
    windowRegistry.requireMain(event);
    vaultSessionManager.getSnapshot();
    const parsed = z.string().min(1).max(1024).safeParse(password);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return unlockImport(importSession, parsed.data);
  });
  ipcMain.handle(IPC_CHANNELS.importCommit, async (event, request: unknown) => {
    try {
      windowRegistry.requireMain(event);
      vaultSessionManager.getSnapshot();
      return await commitImport(importSession, request, { current: () => vaultSessionManager.getSnapshot().vault, save: vaultIpc.saveCurrent });
    } catch (error) {
      throw toVaultAppError(error);
    }
  });
  // Discarding never needs an unlocked vault.
  ipcMain.handle(IPC_CHANNELS.importDiscard, event => {
    windowRegistry.requireMain(event);
    importSession.clear();
  });

  // Test hook for the update URL: only a local fake server is accepted.
  const testUpdateUrl = localTestUrl(process.env.SHELLHERD_UPDATE_URL);
  // Test hook: unpackaged run with a local update URL and an absolute log path; plans the launch but never spawns or quits.
  const launchLog = process.env.SHELLHERD_UPDATE_LAUNCH_LOG ?? '';
  const updateHook = !app.isPackaged && testUpdateUrl !== undefined && isAbsolute(launchLog);
  const isWindows = process.platform === 'win32';
  const installKind: UpdateInstallKind | null = updateHook
    ? (isWindows ? 'setup' : 'deb')
    : detectInstallKind({
      platform: process.platform, env: process.env, execPath: process.execPath, isPackaged: app.isPackaged,
      uninstallerExists: existsSync(join(dirname(process.execPath), 'Uninstall Shellherd.exe')),
    });
  const updates = new UpdateChecker({
    current: app.getVersion(),
    settingsFile,
    url: testUpdateUrl ?? UPDATE_URL,
    now: Date.now,
    isUnlocked: () => vaultSessionManager.isUnlocked(),
    fetch: (url, init) => net.fetch(url, init),
    installKind,
  });
  ipcMain.handle(IPC_CHANNELS.updateStatus, event => { windowRegistry.requireMain(event); return updates.status(); });
  ipcMain.handle(IPC_CHANNELS.updateSetEnabled, (event, enabled: unknown) => {
    windowRegistry.requireMain(event);
    const parsed = z.boolean().safeParse(enabled);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return updates.setEnabled(parsed.data);
  });
  ipcMain.handle(IPC_CHANNELS.updateSkip, (event, version: unknown) => {
    windowRegistry.requireMain(event);
    const parsed = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/).safeParse(version);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return updates.skip(parsed.data);
  });
  ipcMain.handle(IPC_CHANNELS.updateInstall, async event => {
    windowRegistry.requireMain(event);
    vaultSessionManager.getSnapshot();
    const version = updates.state().available?.version;
    if (!version || !UPDATE_VERSION.test(version)) throw new AppError('core.invalidRequest');
    if (installKind === null) throw new AppError('core.updateUnsupported');
    const appImage = process.env.APPIMAGE;
    if (installKind === 'appimage') {
      try { accessSync(dirname(appImage ?? ''), fsConstants.W_OK); } catch { throw new AppError('core.updateUnsupported'); }
    }
    if (installKind !== 'portable' && updateStarted) return;
    let script: string;
    let stagedDir: string | null = null;
    const dropStaged = (): void => { if (stagedDir) rmSync(stagedDir, { recursive: true, force: true }); };
    if (isWindows) {
      script = updateHook ? join(__dirname, '../../install.ps1') : join(process.resourcesPath, 'install.ps1');
    } else {
      // The bundled script may sit in the AppImage mount that vanishes on quit: run a private copy.
      try {
        const source = updateHook ? join(__dirname, '../../install.sh') : join(process.resourcesPath, 'install.sh');
        stagedDir = mkdtempSync(join(tmpdir(), 'shellherd-update-'));
        script = join(stagedDir, 'install.sh');
        copyFileSync(source, script);
        chmodSync(script, 0o600);
      } catch { dropStaged(); throw new AppError('core.updateLaunchFailed'); }
    }
    let plan: ReturnType<typeof planUpdateLaunch>;
    try {
      plan = planUpdateLaunch({
        kind: installKind, version, pid: process.pid, script, execPath: process.execPath, env: process.env,
        findOnPath: name => (updateHook ? `/usr/bin/${name}` : executableOnPath(name)),
      });
    } catch (error) { dropStaged(); throw error; }
    if (updateHook) {
      const hookEnv = Object.fromEntries(Object.entries(plan.env).filter(([key]) => key.startsWith('SHELLHERD_')));
      try { writeFileSync(launchLog, JSON.stringify({ ...plan, env: hookEnv }, null, 2), { mode: 0o600 }); } catch { throw new AppError('core.updateLaunchFailed'); } finally { dropStaged(); }
      return;
    }
    if (plan.quitAfter && updateStarted) return;
    // Claim the start before spawning so a double click cannot launch two terminals.
    if (plan.quitAfter) updateStarted = true;
    const child = spawn(plan.command, plan.args, {
      detached: true, stdio: 'ignore', shell: false, env: plan.env, cwd: isWindows ? tmpdir() : homedir(), windowsHide: isWindows,
    });
    await new Promise<void>((resolve, reject) => {
      child.once('error', () => {
        if (plan.quitAfter) updateStarted = false;
        dropStaged();
        reject(new AppError('core.updateLaunchFailed'));
      });
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    if (plan.quitAfter) {
      updateQuitting = true;
      setTimeout(() => { closeSecondaryWindows(); closeAllSessions(); app.quit(); }, 300);
    }
  });

  createMainWindow(settingsFile);

  app.on('activate', () => {
    if (!windowRegistry.main()) {
      createMainWindow(settingsFile);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  protection.dispose();
  autoLock?.dispose();
  closeAllSessions();
  rdpSessionManager?.dispose();
  vaultSessionManager.lock();
});

import { ToolbarContext } from './toolbar-context';
import { DEFAULT_TOOLBAR } from '../../shared/toolbar';
import { VAULT_PASSWORD_MIN_LENGTH } from '../../shared/vault-password';
import { protocolAvailable } from './platform';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react';
import { onDiagnosis } from './kube-diagnose';

import type {
  FormEvent,
} from 'react';

import type {
  ConnectionNode,
  ConnectionProtocol,
  FolderNode,
  Vault,
  VaultNode,
  Workspace,
} from '../../shared/vault/types';

import { isHexColor } from '../../shared/vault/appearance';
import { addNode, moveNode, removeNode, removeNodeFromVault, removeWorkspace, updateNode, upsertWorkspace } from '../../shared/vault/mutations';
import type { NodeDropTarget } from '../../shared/vault/mutations';
import { VaultTree } from './components/VaultTree';
import { ContextMenu } from './components/ContextMenu';
import type { ContextMenuEntry } from './components/ContextMenu';
import { FolderEditor } from './components/FolderEditor';
import type { FolderEditorValues } from './components/FolderEditor';
import { applyFolderEdit } from './folder-edit';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DeleteNodeDialog } from './components/DeleteNodeDialog';
import { ToastStack } from './components/Toast';
import { clearNotices, notify } from './notice-store';
import { onEditRequest } from './edit-request';
import { ResizableSidebar } from './components/ResizableSidebar';
import { useTerminalTabs } from './hooks/useTerminalTabs';
import { usePersistVault } from './hooks/usePersistVault';
import { containerConnection, containerViewConnection, heldReleased, isRunning, isWelcomeTab, planContainerView, reusableTab, tabLabel, toTerminalConnection, welcomeConnection } from './terminal-tabs';
import type { TerminalConnection, TerminalTab } from './terminal-tabs';
import { newClusterFromSsh } from './cluster-form';
import type { KubeProbeResult, KubeViewSnapshot } from '../../shared/kubernetes';
import type { AutoUploadBinding, KubernetesConnectionNode, TreeActionGroup } from '../../shared/vault/types';
import { connectionsIn, NEW_CONNECTION_KINDS, redactVault } from '../../shared/vault/connections';
import { knownVaultFields } from '../../shared/vault/unknown-fields';
import { AppError } from '../../shared/errors';
import type { UnlockVaultResult, VaultSyncedInfo } from '../../shared/ipc';
import { formatNumber } from '../../shared/format';
import { SYNC_NOTICE_KEYS } from './sync-keep-keys';
import { LockScreen } from './components/LockScreen';
import { connectionAddress, protocolLabel } from './connection-labels';
import { disabledNotice, disabledTitle, sessionLimitNotice, sessionLimitText, skippedNotice } from './vault-notices';
import { LOCAL_CONTAINER_HOST, toTarget } from '../../shared/containers';
import type { ContainerAction, ContainerRuntime, DiscoveredItem, TerminalTargetMode } from '../../shared/containers';
import type { ContainerTreeProps } from './container-tree';
import { useContainerDiscovery } from './hooks/useContainerDiscovery';
import { LocalContainers } from './components/LocalContainers';
import { MAX_SSH_SESSIONS } from '../../shared/ssh';
import { SplitTerminalArea } from './components/SplitTerminalArea';
import { WorkspaceControls } from './components/WorkspaceControls';
import { isWorkspaceDirty, savableTabCount } from './workspace-state';
import type { WorkspaceSaveResult } from './workspace-state';
import { useRecentWorkspaces } from './hooks/useRecentWorkspaces';
import { WorkspaceManageDialog } from './components/WorkspaceManageDialog';
import { checkWorkspaceName } from '../../shared/vault/workspace-names';
import { useTerminalLayout } from './hooks/useTerminalLayout';
import { useTabTransfer } from './hooks/useTabTransfer';
import { useViewControls } from './hooks/useViewControls';
import { activeTabOf, activeView, fromWorkspaceViews, removeView, toWorkspaceViews, viewTabIds, workspaceSummary } from './terminal-views';
import { WelcomePage } from './components/WelcomePage';
import { ReleaseNotesDialog } from './components/ReleaseNotes';
import { AssistantPanel } from './components/AssistantPanel';
import { AiSettingsDialog } from './components/AiSettingsDialog';
import { useAssistantToggle } from './hooks/useAssistantToggle';
import { useCtrlShiftShortcut, useCtrlShortcut } from './hooks/useShortcut';
import { ConnectionForm } from './components/ConnectionForm';
import { keepAutoUpload, parentFolderId } from './connection-form';
import { findNode } from './vault-selection';
import { newTargetFolder } from './new-target';
import { TreeActionsDialog } from './components/TreeActionsDialog';
import { errorText } from './error-text';
import { useT } from './i18n';
import { SettingsDialog } from './components/SettingsDialog';
import { KnownHostsDialog } from './components/KnownHostsDialog';
import { AuthPromptDialog } from './components/AuthPromptDialog';
import { settingsShortcutAction } from './shortcut-match';
import { terminalPrefs } from './terminal-prefs';
import { effectiveTerminalSettings } from '../../shared/vault/terminal-settings';
import { effectiveViewColors } from '../../shared/vault/view-colors';
import { cwdSourceFor } from './files-start';
import { liveSessions } from './session-registry';
import { panes } from './terminal-layout';
import mark from '../../../resources/mark-64.png';
import './import-ui.css';
import type { ImportSource } from '../../shared/import';
import { ImportDialog, type ImportSaveOutcome } from './components/ImportDialog';
import { UpdateBadge } from './components/UpdateBadge';
import { RecentVaults } from './components/RecentVaults';
import { helloReady, isHelloCancel, useHelloStatus } from './hello';
import { SyncLabDialog } from './components/SyncLabDialog';
import { SyncBadge } from './components/SyncBadge';
import type { SyncStatus } from '../../shared/sync-status';
import { RemoteLabDialog } from './components/RemoteLabDialog';
import { RemoteConsentDialog } from './components/RemoteConsentDialog';
import { RemoteShareBar } from './components/RemoteShareBar';
import { RemoteSessionController } from './remote-peer';
import type { RemoteView } from './remote-peer';

type Screen = 'home' | 'create' | 'open' | 'vault';
type LockState = { minutes?: number; vaultId: string };
type AppDialog =
  | { kind: 'settings'; instant: boolean; focus: 'close' | 'manageAi' | 'manageHostKeys' | 'manageTreeActions' }
  | { kind: 'treeActions'; group: TreeActionGroup; backToSettings: boolean }
  | { kind: 'ai'; backToSettings: boolean }
  | { kind: 'hostKeys' }
  | { kind: 'import'; source: ImportSource }
  | { kind: 'workspaces' };

function createEmptyVault(name: string): Vault {
  const now = new Date().toISOString();

  return {
    format: 'terminus-vault',
    version: 2,

    id: crypto.randomUUID(),
    name: name.trim(),

    createdAt: now,
    updatedAt: now,

    nodes: [],
    workspaces: [],
    settings: {
      theme: 'dark',
      autoLockMinutes: 15,
      confirmBeforeClosingSession: true,
    },
  };
}

const notifySessionLimit = (): void => { const { title, body } = sessionLimitNotice(); notify.info(title, { body }); };
const notifyDisabled = (node: ConnectionNode): void => { notify.info(disabledTitle(), { body: disabledNotice(node) }); };

const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
const isVaultFileName = (name: string): boolean => /\.(term|terminus)$/i.test(name);

function countConnections(nodes: VaultNode[]): number {
  return nodes.reduce((count, node) => {
    if (node.type === 'connection') {
      return count + 1;
    }

    return count + countConnections(node.children);
  }, 0);
}

export default function App() {
  const { t } = useT();
  const [version, setVersion] = useState('…');
  const [screen, setScreen] = useState<Screen>('home');
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const assistant = useAssistantToggle();
  // "Mit KI analysieren" in a cluster tab opens the panel; the panel takes the request itself.
  useEffect(() => onDiagnosis(() => assistant.setOpen(true)), [assistant.setOpen]);
  const [appDialog, setAppDialog] = useState<AppDialog | null>(null);
  const [syncLabOpen, setSyncLabOpen] = useState(false);
  const [syncLabAuto, setSyncLabAuto] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [remoteLabOpen, setRemoteLabOpen] = useState(false);
  // One controller per mount, created and disposed in the effect (dispose is final; StrictMode remounts).
  const [remote, setRemote] = useState<RemoteSessionController | null>(null);
  const [remoteView, setRemoteView] = useState<RemoteView | null>(null);
  useEffect(() => {
    if (!window.desktopApi.remoteLabEnabled) return undefined;
    const controller = new RemoteSessionController(window.desktopApi, crypto.randomUUID());
    setRemote(controller);
    const unsubscribe = controller.subscribe(setRemoteView);
    return () => { unsubscribe(); controller.dispose(); setRemote(null); setRemoteView(null); };
  }, []);
  const settingsReturnFocus = useRef<HTMLElement | null>(null);
  const treeReturnNodeId = useRef<string | null>(null);

  const [vault, setVault] = useState<Vault | null>(null);
  useEffect(() => { setSyncLabOpen(false); setRemoteLabOpen(false); }, [screen, vault?.id]);
  const [vaultPath, setVaultPath] = useState<string | null>(
    null,
  );

  const [vaultName, setVaultName] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] =
    useState('');

  // Start-card errors stay inline; background events go through notify.
  const [formError, setFormError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [selectedVaultPath, setSelectedVaultPath] = useState('');

  const [showFolderForm, setShowFolderForm] =
    useState(false);

  const [folderName, setFolderName] =
    useState('');
  const terminals = useTerminalTabs();
  // Live view of each open cluster tab, saved with workspaces; a restored tab keeps its saved view on the tab itself.
  const kubeViews = useRef(new Map<string, KubeViewSnapshot>());
  const saveKubeView = useCallback((tabId: string, view: KubeViewSnapshot) => { kubeViews.current.set(tabId, view); }, []);
  // Prefilled cluster that the connection form saves as a new connection.
  const [clusterDraft, setClusterDraft] = useState<KubernetesConnectionNode | null>(null);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const terminalLayout = useTerminalLayout(terminals.tabs, terminals.activeTabId);
  const viewColors = useMemo(() => effectiveViewColors(vault?.settings), [vault?.settings]);
  const liveSessionOf = (tabId: string): string | undefined => { const session = liveSessions.get(tabId); return session?.kind === 'terminal' ? session.sessionId : undefined; };
  const transfer = useTabTransfer(terminals, terminalLayout);
  const viewControls = useViewControls(terminalLayout, terminals.select, transfer.transferView);
  // Announce readiness after the transfer listeners above are registered.
  useEffect(() => { void window.desktopApi.windowReady(); }, []);
  useEffect(() => terminalPrefs.set(effectiveTerminalSettings(vault?.settings)), [vault?.settings]);
  const containerDiscovery = useContainerDiscovery();
  // Bumped on every lock; a save that settles under another epoch must not bring the vault back.
  const lockEpoch = useRef(0);
  const getLockEpoch = useCallback(() => lockEpoch.current, []);
  // The lock screen state; the ref is set synchronously so afterLock stays idempotent.
  const [locked, setLockedState] = useState<LockState | null>(null);
  const lockedRef = useRef<LockState | null>(null);
  const setLocked = (value: LockState | null): void => { lockedRef.current = value; setLockedState(value); };
  const lockReturnFocus = useRef<HTMLElement | null>(null);
  // Vault sync (beta): the main process owns the state and pushes changes; with beta off the dialog closes.
  const applySyncStatus = useCallback((status: SyncStatus): void => { setSyncStatus(status); if (!status.beta) setSyncLabOpen(false); }, []);
  useEffect(() => window.desktopApi.onSyncStatus(applySyncStatus), [applySyncStatus]);
  // At start, whenever a vault opens or unlocks, and when Settings opens (key store availability can change meanwhile).
  const vaultUnlockedId = locked === null ? vault?.id : undefined;
  const settingsShown = appDialog?.kind === 'settings';
  useEffect(() => { void window.desktopApi.syncStatus().then(applySyncStatus).catch(() => {}); }, [applySyncStatus, screen, vaultUnlockedId, settingsShown]);
  // Windows Hello: for the locked vault and for the file selected on the open screen.
  const [lockHello, refreshLockHello] = useHelloStatus(locked ? vaultPath : null);
  const [openHello, refreshOpenHello] = useHelloStatus(screen === 'open' ? selectedVaultPath : null);
  const [helloWaiting, setHelloWaiting] = useState(false);
  const helloOpenRef = useRef<HTMLButtonElement>(null);
  const helloOpenShown = useRef(false);
  const openHelloReady = helloReady(openHello);
  useEffect(() => {
    if (openHelloReady && !passwordInputRef.current?.value) helloOpenRef.current?.focus();
    // A stale key hides the focused button: the password is the way on.
    if (!openHelloReady && helloOpenShown.current && document.activeElement === document.body) passwordInputRef.current?.focus();
    helloOpenShown.current = openHelloReady;
  }, [openHelloReady]);
  // While locked, the redacted vault must never reach the disk.
  // Revision of the state shown; main accepts a save only on top of it and bumps it on every sync commit.
  const vaultRevision = useRef(0);
  const getVaultRevision = useCallback(() => vaultRevision.current, []);
  const setVaultRevision = useCallback((revision: number) => { vaultRevision.current = revision; }, []);
  const persistVault = usePersistVault(locked ? null : vault, { setVault, setVaultPath, setBusy, setSaved, epoch: getLockEpoch, revision: getVaultRevision, setRevision: setVaultRevision });
  const vaultId = vault?.id;
  const { load: loadContainers } = containerDiscovery;
  // Local discovery once per unlocked vault.
  useEffect(() => { if (vaultId) void loadContainers(LOCAL_CONTAINER_HOST); }, [vaultId, loadContainers]);
  const [pendingSshAction, setPendingSshAction] = useState<
    { type: 'closeTab'; tabId: string } | { type: 'closeView'; viewId: string } | { type: 'openWorkspace'; workspaceId: string; dirty: boolean } | { type: 'closeWorkspace'; dirty: boolean } | null
  >(null);
  const recentWorkspaces = useRecentWorkspaces(vaultId);
  // Each increment opens the workspace menu with the name form (Ctrl+Shift+S without an active workspace).
  const [workspaceNameRequest, setWorkspaceNameRequest] = useState(0);
  const pendingTab = pendingSshAction?.type === 'closeTab' ? terminals.tabs.find(tab => tab.id === pendingSshAction.tabId) : undefined;
  const [showConnectionForm, setShowConnectionForm] = useState(false);
  const [newMenu, setNewMenu] = useState<{ x: number; y: number; parentId?: string } | null>(null);
  const closeNewMenu = useCallback(() => setNewMenu(null), []);
  const [newConnectionTarget, setNewConnectionTarget] = useState<{ protocol: ConnectionProtocol; parentId: string | null }>({ protocol: 'ssh', parentId: null });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const selectedNode = vault && selectedNodeId
    ? findNode(vault.nodes, selectedNodeId)
    : undefined;
  const folderTarget = vault ? newTargetFolder(vault.nodes, selectedNodeId) : undefined;
  const canCreateFolder = folderTarget !== undefined;
  const folderNameOf = (id: string | undefined): string => {
    const node = vault && id ? findNode(vault.nodes, id) : undefined;
    return node?.type === 'folder' ? node.name : vault?.name ?? '';
  };
  const folderTargetName = folderNameOf(folderTarget);
  const newMenuFolderName = folderNameOf(newMenu?.parentId);

  // Vault files opened from Explorer: at start and while Shellherd runs.
  const screenRef = useRef(screen);
  screenRef.current = screen;

  function openSettings(instant: boolean): void {
    setSyncLabOpen(false);
    settingsReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAppDialog({ kind: 'settings', instant, focus: 'close' });
  }
  function closeDialogs(): void {
    setAppDialog(null);
    const target = settingsReturnFocus.current;
    settingsReturnFocus.current = null;
    if (target) requestAnimationFrame(() => { if (target.isConnected) target.focus(); });
    const rowId = treeReturnNodeId.current;
    treeReturnNodeId.current = null;
    // Back to the tree row the dialog was opened from, if it still exists.
    if (rowId) requestAnimationFrame(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>('[data-node-id]')).find(el => el.dataset.nodeId === rowId);
      row?.focus();
    });
  }
  useCtrlShortcut('Comma', () => {
    const open = [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].map(item => item.className);
    const action = settingsShortcutAction(appDialog?.kind === 'settings', busy, open);
    if (action === 'open') openSettings(true); else if (action === 'close') closeDialogs();
  });
  // Ctrl+Shift+S: update the active workspace, or ask for a name when there is none. Never opens a session.
  useCtrlShiftShortcut('KeyS', () => {
    if (screenRef.current !== 'vault' || !vault || lockedRef.current || busy) return;
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    const focus = document.activeElement;
    if (focus?.matches('input, textarea, select, [contenteditable]') && !focus.matches('textarea.xterm-helper-textarea')) return;
    if (savableTabCount(liveViews()) === 0) return;
    if (vault.workspaces.some(item => item.id === activeWorkspaceId)) void saveActiveWorkspace();
    else setWorkspaceNameRequest(count => count + 1);
  }, false);
  // Explorer and drag and drop: an open vault is locked first, after a confirmation.
  const [pendingVaultFile, setPendingVaultFile] = useState<string | null>(null);
  const [fileDragActive, setFileDragActive] = useState(false);
  const openVaultFile = (filePath: string): void => {
    if (screenRef.current === 'vault') { setPendingVaultFile(filePath); return; }
    navigateTo('open');
    setSelectedVaultPath(filePath);
  };
  const openVaultFileRef = useRef(openVaultFile);
  openVaultFileRef.current = openVaultFile;
  useEffect(() => {
    const open = (filePath: string): void => openVaultFileRef.current(filePath);
    // A file from Explorer wins; otherwise the start goes straight to the vault opened last.
    void window.desktopApi.vaultLaunchFile().then(async filePath => {
      if (filePath) { open(filePath); return; }
      const last = await window.desktopApi.lastVaultFile();
      if (last && screenRef.current === 'home') open(last);
    }).catch(() => {});
    return window.desktopApi.onVaultOpenFile(open);
  }, []);
  // The open screen preselects the vault opened last; "Andere Vault-Datei auswählen" still changes it.
  useEffect(() => {
    if (screen !== 'open' || selectedVaultPath) return;
    let current = true;
    void window.desktopApi.lastVaultFile().then(filePath => { if (current && filePath) setSelectedVaultPath(previous => previous || filePath); }).catch(() => {});
    return () => { current = false; };
  }, [screen, selectedVaultPath]);
  // Files dropped anywhere the page does not handle them itself (the SFTP server side does).
  useEffect(() => {
    const hasFiles = (event: DragEvent): boolean => Boolean(event.dataTransfer?.types.includes('Files'));
    const over = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      setFileDragActive(true);
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (event: DragEvent): void => { if (!event.relatedTarget) setFileDragActive(false); };
    const drop = (event: DragEvent): void => {
      setFileDragActive(false);
      if (!hasFiles(event) || event.defaultPrevented) return;
      event.preventDefault();
      const file = [...event.dataTransfer!.files].find(item => isVaultFileName(item.name));
      const path = file ? window.desktopApi.pathForFile(file) : '';
      if (!path) { notify.info(t('app:notices.notVaultFileTitle'), { body: t('app:errors.onlyVaultFiles') }); return; }
      // Main grants dropped files on local drives only; network paths go through the file dialog.
      void window.desktopApi.dropVaultFile(path).then(
        granted => openVaultFileRef.current(granted),
        error => notify.info(t('app:notices.vaultPathRefusedTitle'), { body: errorText(error) }));
    };
    // Capture phase: areas that take the drop themselves (SFTP server side, vault tree) stop propagation, so the
    // bubbling drop above never arrives there; the hint must still go away.
    const end = (): void => setFileDragActive(false);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('drop', end, true);
    window.addEventListener('dragend', leave);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('drop', end, true);
      window.removeEventListener('dragend', leave);
    };
  }, [t]);
  const vaultFileDialog = pendingVaultFile && <ConfirmDialog title={t('app:openVaultFile.title', { name: fileName(pendingVaultFile) })}
    description={t(terminals.hasRunning ? 'app:openVaultFile.descriptionRunning' : 'app:openVaultFile.description')}
    confirmLabel={t('app:openVaultFile.confirm')} destructive={terminals.hasRunning} busy={busy}
    onCancel={() => setPendingVaultFile(null)} onConfirm={() => {
      const filePath = pendingVaultFile;
      setPendingVaultFile(null);
      switchVault(filePath);
    }} />;
  const fileDropHint = fileDragActive && <div className="file-drop-hint" aria-hidden="true">{t('app:fileDrop.hint')}</div>;

  useEffect(() => {
    void window.desktopApi
      .getVersion()
      .then(setVersion)
      .catch(() => setVersion(t('app:version.unknown')));
  }, []);

  function resetForm(): void {
    setEditorOpen(false);
    setEditorDirty(false);
    setPendingNavigation(null);
    setActiveWorkspaceId(null);
    setSaved(false);
    setShowPassword(false);
    setVaultName('');
    setPassword('');
    setPasswordConfirmation('');
    setSelectedVaultPath('');
    setSelectedNodeId(null);
    setFolderName('');
    setShowFolderForm(false);
    setShowConnectionForm(false);
    terminals.reset();
    setDraggedTabId(null);
    terminalLayout.reset();
    setPendingSshAction(null);
    setFormError(null);
    setFolderError(null);
    clearNotices();
  }

  function navigateTo(nextScreen: Screen): void {
    resetForm();
    setScreen(nextScreen);
  }

  async function handleCreateVault(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setFormError(null);

    if (!vaultName.trim()) {
      setFormError(t('app:errors.vaultNameRequired'));
      return;
    }

    if (password.length < VAULT_PASSWORD_MIN_LENGTH) {
      setFormError(t('app:errors.passwordTooShort'));
      return;
    }

    if (password !== passwordConfirmation) {
      setFormError(t('app:errors.passwordMismatch'));
      return;
    }

    const newVault = createEmptyVault(vaultName);

    setBusy(true);

    try {
      const result = await window.desktopApi.saveVault({
        vault: newVault,
        password,
        suggestedName: `${vaultName.trim()}.term`,
      });

      if (result.canceled) {
        return;
      }

      setVault(newVault);
      setVaultPath(result.filePath);
      vaultRevision.current = result.revision ?? 1;
      setScreen('vault');
      resetForm();
      terminals.open(welcomeConnection());   // after reset: never reuse a tab of the old state
    } catch (caughtError) {
      setFormError(errorText(caughtError, t('app:errors.vaultFailed')));
    } finally {
      setPassword('');
      setPasswordConfirmation('');
      setBusy(false);
    }
  }

  async function handleOpenVault(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setFormError(null);

    if (!selectedVaultPath) {
      setFormError(t('app:errors.vaultFileRequired'));
      return;
    }

    if (!password) {
      setFormError(t('app:errors.passwordRequired'));
      return;
    }

    setBusy(true);

    try {
      const result = await window.desktopApi.unlockVault({
        filePath: selectedVaultPath,
        password,
      });

      openFresh(result);
    } catch (caughtError) {
      setFormError(errorText(caughtError, t('app:errors.vaultFailed')));
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  async function handleHelloOpen(): Promise<void> {
    if (!selectedVaultPath || busy) return;
    setFormError(null); setBusy(true); setHelloWaiting(true);
    try {
      openFresh(await window.desktopApi.helloUnlock({ filePath: selectedVaultPath }));
    } catch (caughtError) {
      if (!isHelloCancel(caughtError)) { setFormError(errorText(caughtError, t('app:errors.vaultFailed'))); refreshOpenHello(); }
    } finally {
      setBusy(false); setHelloWaiting(false);
    }
  }

  async function handleSelectVaultFile(): Promise<void> {
    setFormError(null);
    setBusy(true);

    try {
      const result =
        await window.desktopApi.selectVaultFile();

      if (result.canceled) {
        return;
      }

      setSelectedVaultPath(result.filePath);
    } catch (caughtError) {
      setFormError(errorText(caughtError, t('app:errors.vaultFileSelectFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFolder(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setFolderError(null);

    if (!vault || busy) {
      return;
    }

    if (!canCreateFolder) {
      setFolderError(t('app:errors.folderTargetRequired'));
      folderInput.current?.focus();
      return;
    }

    const name = folderName.trim();

    if (!name) {
      setFolderError(t('app:errors.folderNameRequired'));
      folderInput.current?.focus();
      return;
    }

    const folder: FolderNode = {
      id: crypto.randomUUID(),
      type: 'folder',
      name,
      children: [],
    };

    const updatedVault: Vault = {
      ...vault,
      nodes: addNode(
        vault.nodes,
        folder,
        folderTarget || undefined,
      ),
    };

    if (await persistVault(updatedVault)) {
      setFolderName('');
      setShowFolderForm(false);
    }
  }

  async function saveFolder({ name, comment, icon, color }: FolderEditorValues): Promise<boolean> {
    if (!vault || busy || selectedNode?.type !== 'folder') return false;
    return persistVault({
      ...vault,
      nodes: updateNode(vault.nodes, selectedNode.id, (node) => node.type !== 'folder' ? node : applyFolderEdit(node, { name, comment, icon, color })),
    });
  }

  async function deleteNode(id: string): Promise<boolean> {
    if (!vault || busy) return false;
    const updated = removeNodeFromVault(vault, id);
    const saved = await persistVault(updated);
    if (saved) {
      terminals.retainConnections(terminals.tabs.filter(tab => findNode(updated.nodes, tab.connection.id)?.type === 'connection').map(tab => tab.connection.id));
      // The editor stays open unless its entry went away (itself or inside a deleted folder).
      if (selectedNodeId && !findNode(updated.nodes, selectedNodeId)) {
        setSelectedNodeId(null);
        setEditorOpen(false);
        setEditorDirty(false);
      }
    }
    return saved;
  }
  const deleteSelectedNode = (): Promise<boolean> => selectedNode ? deleteNode(selectedNode.id) : Promise.resolve(false);
  const pendingDeleteNode = pendingDeleteId && vault ? findNode(vault.nodes, pendingDeleteId) : undefined;

  const saveAutoUpload = (connectionId: string, bindings: AutoUploadBinding[]): Promise<boolean> => !vault ? Promise.resolve(false)
    : persistVault({ ...vault, nodes: updateNode(vault.nodes, connectionId, node => {
      if (node.type !== 'connection' || (node.protocol !== 'ssh' && node.protocol !== 'sftp')) return node;
      const { autoUpload: _old, ...rest } = node;
      return bindings.length ? { ...rest, autoUpload: bindings } : rest;
    }) }, t('files:sync.notSaved'));

  async function saveConnection(connection: ConnectionNode, parentId: string): Promise<boolean> {
    if (!vault || busy) return false;
    const existing = findNode(vault.nodes, connection.id);
    connection = keepAutoUpload(connection, existing);
    const nodes = existing
      ? parentFolderId(vault.nodes, connection.id) === parentId
        ? updateNode(vault.nodes, connection.id, () => connection)
        : addNode(removeNode(vault.nodes, connection.id), connection, parentId || undefined)
      : addNode(vault.nodes, connection, parentId || undefined);
    const saved = await persistVault({ ...vault, nodes });
    if (saved) {
      setShowConnectionForm(false);
      setSelectedNodeId(connection.id);
      setEditorDirty(false);
    }
    return saved;
  }

  function requestCloseTab(tabId: string): void {
    const tab = terminals.tabs.find(tab => tab.id === tabId);
    if (!tab || busy) return;
    if (isRunning(tab) && vault?.settings.confirmBeforeClosingSession) setPendingSshAction({ type: 'closeTab', tabId });
    else terminals.close(tabId);
  }

  /** Running tabs (connecting or connected) of a view of the main window. */
  function runningInView(viewId: string): number {
    return viewTabIds(terminalLayout.viewsState, viewId)
      .flatMap(id => terminals.tabs.find(tab => tab.id === id) ?? []).filter(isRunning).length;
  }

  /** "Close view with connections": one question for the whole view, only with the setting on and a running tab. */
  function requestCloseView(viewId: string): void {
    if (!vault || busy || lockedRef.current) return;
    if (!terminalLayout.viewsState.views.some(view => view.id === viewId)) return;
    if (runningInView(viewId) > 0 && vault.settings.confirmBeforeClosingSession) setPendingSshAction({ type: 'closeView', viewId });
    else applyCloseView(viewId);
  }

  /** Closes every tab of the view (sessions end on unmount) and removes the view; the sole view stays, empty. */
  function applyCloseView(viewId: string): void {
    if (lockedRef.current) return;
    const state = terminalLayout.viewsState;
    if (!state.views.some(view => view.id === viewId)) return;
    const ids = viewTabIds(state, viewId); // resolved now, not when the question was asked
    const wasActive = activeView(state).id === viewId;
    const next = removeView(state, viewId);
    terminalLayout.removeView(viewId);
    for (const id of ids) terminals.close(id);
    if (wasActive) terminals.select(activeTabOf(activeView(next))); // never let the reducer pick a tab of a third view
  }

  /** Current arrangement in saved form; the live cluster views come from the ref. */
  function liveViews(): ReturnType<typeof toWorkspaceViews> {
    return toWorkspaceViews(terminalLayout.viewsState, tabsWithKubeViews());
  }

  /** Writes the current arrangement over `base` (or as a new workspace) and makes it the active one. */
  async function storeWorkspace(base: Workspace | undefined, id: string, name: string): Promise<boolean> {
    if (!vault) return false;
    const windows = await window.desktopApi.workspaceWindows().catch(() => []);
    const { windows: _windows, views: _views, ...rest } = base ?? {};
    const workspace = { ...rest, id, name, ...liveViews(), ...(windows.length ? { windows } : {}) };
    if (!await persistVault({ ...vault, workspaces: upsertWorkspace(vault.workspaces, workspace) }, t('app:notices.workspaceNotSaved'))) return false;
    setActiveWorkspaceId(id);
    recentWorkspaces.remember(id);
    notify.ok(t('app:notices.workspaceSaved', { name }), { body: workspaceSummary(workspace) });
    return true;
  }

  /** Update the active workspace in place; the name is never checked here (legacy names stay). */
  async function saveActiveWorkspace(): Promise<boolean> {
    if (!vault || busy || lockedRef.current) return false;
    const existing = vault.workspaces.find(item => item.id === activeWorkspaceId);
    if (!existing) { if (activeWorkspaceId) setActiveWorkspaceId(null); return false; }   // deleted elsewhere: never re-create
    if (savableTabCount(liveViews()) === 0) return false;
    return storeWorkspace(existing, existing.id, existing.name);
  }

  /** A new workspace, or (with overwriteId) the current arrangement over an existing one that keeps its name and place. */
  async function saveNewWorkspace(name: string, overwriteId?: string): Promise<WorkspaceSaveResult> {
    if (!vault || busy || lockedRef.current) return { ok: false, reason: 'failed' };
    if (savableTabCount(liveViews()) === 0) return { ok: false, reason: 'empty' };
    if (overwriteId) {
      const target = vault.workspaces.find(item => item.id === overwriteId);
      if (!target) return { ok: false, reason: 'failed' };
      return await storeWorkspace(target, target.id, target.name) ? { ok: true, id: target.id } : { ok: false, reason: 'failed' };
    }
    const check = checkWorkspaceName(vault.workspaces, name);
    if (!check.ok) return check.error === 'exists' ? { ok: false, reason: 'exists', matches: check.matches } : { ok: false, reason: 'invalid', error: check.error };
    const id = crypto.randomUUID();
    return await storeWorkspace(undefined, id, check.name) ? { ok: true, id } : { ok: false, reason: 'failed' };
  }

  async function renameWorkspace(id: string, name: string): Promise<boolean> {
    if (!vault || busy || lockedRef.current) return false;
    const existing = vault.workspaces.find(item => item.id === id);
    if (!existing) return false;
    const check = checkWorkspaceName(vault.workspaces, name, id);
    if (!check.ok) return false;
    return persistVault({ ...vault, workspaces: upsertWorkspace(vault.workspaces, { ...existing, name: check.name }) }, t('app:notices.workspaceNotSaved'));
  }

  /** Sets ('#rrggbb') or removes ('') the colour; decoration only, the workspace never becomes dirty. */
  async function setWorkspaceColor(id: string, color: string): Promise<boolean> {
    if (!vault || busy || lockedRef.current) return false;
    const existing = vault.workspaces.find(item => item.id === id);
    if (!existing || (color !== '' && !isHexColor(color))) return false;
    const next = color.toLowerCase();
    if ((existing.color ?? '').toLowerCase() === next) return true;
    const { color: _old, ...rest } = existing;
    return persistVault({ ...vault, workspaces: upsertWorkspace(vault.workspaces, next ? { ...rest, color: next } : rest) }, t('app:notices.workspaceNotSaved'));
  }

  async function duplicateWorkspace(id: string, name: string): Promise<boolean> {
    if (!vault || busy || lockedRef.current) return false;
    const source = vault.workspaces.find(item => item.id === id);
    if (!source) return false;
    const { windows: _windows, ...rest } = source;
    return persistVault({ ...vault, workspaces: upsertWorkspace(vault.workspaces, { ...rest, id: crypto.randomUUID(), name }) }, t('app:notices.workspaceNotSaved'));
  }

  async function deleteWorkspace(id: string): Promise<boolean> {
    if (!vault || busy || lockedRef.current) return false;
    const saved = await persistVault({ ...vault, workspaces: removeWorkspace(vault.workspaces, id) }, t('app:notices.workspaceNotDeleted'));
    if (saved) { if (id === activeWorkspaceId) setActiveWorkspaceId(null); recentWorkspaces.forget(id); }
    return saved;
  }

  /** Checks and asks; the replacement itself is applyOpenWorkspace. */
  function requestOpenWorkspace(id: string): void {
    if (!vault || busy || lockedRef.current) return;
    const target = vault.workspaces.find(item => item.id === id);
    if (!target) return;
    const dirty = isWorkspaceDirty(vault.workspaces.find(item => item.id === activeWorkspaceId), liveViews());
    if (dirty || (terminals.hasRunning && vault.settings.confirmBeforeClosingSession)) setPendingSshAction({ type: 'openWorkspace', workspaceId: id, dirty });
    else applyOpenWorkspace(target, vault.nodes);
  }

  /** Does not look at busy or at the vault of this render: it also runs right after a save that is still finishing. */
  function applyOpenWorkspace(workspace: Workspace | undefined, nodes: VaultNode[]): void {
    if (!workspace || lockedRef.current) return;
    try {
      const restored = fromWorkspaceViews(workspace, connectionId => {
        const node = findNode(nodes, connectionId);
        return node?.type === 'connection' ? node : undefined;
      }, () => crypto.randomUUID());
      void window.desktopApi.closeSecondaryWindows().then(() => window.desktopApi.openWorkspaceWindows(workspace.windows ?? []))
        .catch(() => notify.error(t('app:notices.windowNotRestored'), { body: t('app:errors.workspaceWindows') }));
      terminalLayout.replaceViews(restored.state);
      terminals.restore(restored.tabs, restored.activeTabId);
      setActiveWorkspaceId(workspace.id);
      recentWorkspaces.remember(workspace.id);
      setEditorOpen(false);
      if (restored.skipped) notify.info(t('app:notices.skippedTitle'), { body: skippedNotice(restored.skipped) });
    } catch (caughtError) {
      notify.error(t('app:notices.workspaceNotOpened'), { body: errorText(caughtError, t('app:errors.workspaceOpenFailed')) });
    }
  }

  function requestCloseWorkspace(): void {
    if (!vault || busy || lockedRef.current) return;
    const active = vault.workspaces.find(item => item.id === activeWorkspaceId);
    if (!(active || terminals.tabs.some(tab => !isWelcomeTab(tab)))) return;
    const dirty = isWorkspaceDirty(active, liveViews());
    if (dirty || (terminals.hasRunning && vault.settings.confirmBeforeClosingSession)) setPendingSshAction({ type: 'closeWorkspace', dirty });
    else applyCloseWorkspace();
  }

  function applyCloseWorkspace(): void {
    if (lockedRef.current) return;
    terminals.reset();
    terminalLayout.reset();
    terminals.open(welcomeConnection());
    void window.desktopApi.closeSecondaryWindows().catch(() => {});
    setActiveWorkspaceId(null);
  }

  /** The active workspace vanished from the vault (sync or unlock): drop it and say so; the arrangement stays open. */
  function dropMissingWorkspace(before: Vault, after: Vault): void {
    if (!activeWorkspaceId || after.workspaces.some(item => item.id === activeWorkspaceId)) return;
    setActiveWorkspaceId(null);
    const name = before.workspaces.find(item => item.id === activeWorkspaceId)?.name ?? t('vault:workspaces.fallbackName');
    notify.info(t('app:notices.workspaceGone', { name }), { body: t('app:notices.workspaceGoneBody') });
  }

  /** Third button of the dialogs with unsaved changes: save, and only then switch or close. */
  async function saveThen(action: { type: 'openWorkspace'; workspaceId: string } | { type: 'closeWorkspace' }): Promise<void> {
    if (!vault) return;
    const target = action.type === 'openWorkspace' ? vault.workspaces.find(item => item.id === action.workspaceId) : undefined;   // resolved before the save
    const nodes = vault.nodes;
    setPendingSshAction(null);
    if (!await saveActiveWorkspace()) return;
    if (action.type === 'closeWorkspace') applyCloseWorkspace();
    else if (target && target.id !== activeWorkspaceId) applyOpenWorkspace(target, nodes);   // same workspace: the save already is the current state
  }

  function openWorkspaceManager(): void {
    settingsReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAppDialog({ kind: 'workspaces' });
  }

  async function lockVault(): Promise<void> {
    setBusy(true);
    try {
      await window.desktopApi.lockVault();
    } finally {
      setBusy(false);
      afterLock();
    }
  }

  // Shared by the manual lock and the main process's auto-lock; sessions, tabs and form drafts stay.
  function afterLock(minutes?: number): void {
    if (lockedRef.current || screenRef.current !== 'vault' || !vault) return;   // idempotent; ignores late events
    lockEpoch.current += 1;
    lockReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLocked({ minutes, vaultId: vault.id });
    setVault(current => current && redactVault(knownVaultFields(current)));
    setPendingSshAction(current => current && (current.type === 'openWorkspace' || current.type === 'closeWorkspace') ? null : current);
    setAppDialog(null); setSyncLabOpen(false); setRemoteLabOpen(false); settingsReturnFocus.current = null; treeReturnNodeId.current = null;
    // A clean editor holds the connection's stored secret in its draft; a dirty one is the user's unsaved input and stays.
    if (!editorDirty) setEditorOpen(false);
  }
  const afterLockRef = useRef(afterLock);
  afterLockRef.current = afterLock;
  useEffect(() => window.desktopApi.onVaultLocked(info => afterLockRef.current(info.minutes)), []);

  async function unlockFromLock(unlock: (filePath: string) => Promise<UnlockVaultResult>): Promise<void> {
    const current = lockedRef.current;
    if (!current || !vaultPath) throw new AppError('core.vaultFileMissing');
    const result = await unlock(vaultPath);
    if (result.vault.id !== current.vaultId) { openFresh(result); return; }   // main already ended the old sessions
    setVault(result.vault); setVaultPath(result.filePath); setSaved(false);
    if (result.revision !== undefined) vaultRevision.current = result.revision;
    // Tabs of connections deleted elsewhere close, the same filter as deleteSelectedNode.
    terminals.retainConnections(terminals.tabs.filter(tab => findNode(result.vault.nodes, tab.connection.id)?.type === 'connection').map(tab => tab.connection.id));
    if (selectedNodeId && !findNode(result.vault.nodes, selectedNodeId)) { setSelectedNodeId(null); setEditorOpen(false); setEditorDirty(false); }
    if (vault) dropMissingWorkspace(vault, result.vault);
    setLocked(null);
    requestAnimationFrame(() => { const target = lockReturnFocus.current; lockReturnFocus.current = null; if (target?.isConnected) target.focus(); });
  }

  function openFresh(result: UnlockVaultResult): void {
    lockEpoch.current += 1; setLocked(null);
    setVault(result.vault); setVaultPath(result.filePath); setScreen('vault'); resetForm();
    if (result.revision !== undefined) vaultRevision.current = result.revision;
    terminals.open(welcomeConnection());   // after reset: never reuse a tab of the old state
  }

  // A sync commit in main: swap the vault in place. Tabs, layout, workspace and focus stay; changed connections are only marked (R-KS-1).
  function adoptVault(info: VaultSyncedInfo): void {
    if (screenRef.current !== 'vault' || lockedRef.current || !vault || vault.id !== info.vault.id || info.revision <= vaultRevision.current) return;
    setVault(info.vault); setVaultPath(info.filePath); vaultRevision.current = info.revision;
    terminals.markConnections(info.applied);
    if (editorOpen && selectedNodeId) {
      const before = findNode(vault.nodes, selectedNodeId);
      const gone = findNode(info.vault.nodes, selectedNodeId) === undefined;
      const name = before?.name ?? '';
      if (gone) {
        if (editorDirty) notify.info(t(SYNC_NOTICE_KEYS.editorDropped, { name }));
        setEditorOpen(false); setEditorDirty(false); setSelectedNodeId(null);
      } else if (editorDirty) {
        if (info.applied.changed.includes(selectedNodeId)) notify.info(t(SYNC_NOTICE_KEYS.editorChanged, { name }));
      } else setEditorRevision(value => value + 1);   // the clean form shows the new values
    }
    dropMissingWorkspace(vault, info.vault);
    setPendingSshAction(current => current?.type === 'openWorkspace' && !info.vault.workspaces.some(item => item.id === current.workspaceId) ? null : current);
    const count = info.applied.changed.length + info.applied.removed.length;
    if (count > 0) notify.info(t(SYNC_NOTICE_KEYS.connectionsChanged, { count }), { body: t(SYNC_NOTICE_KEYS.connectionsChangedBody) });
    if (info.droppedToolbarItems > 0) notify.info(t(SYNC_NOTICE_KEYS.toolbarDropped, { count: info.droppedToolbarItems }));
  }
  const adoptVaultRef = useRef(adoptVault);
  adoptVaultRef.current = adoptVault;
  useEffect(() => window.desktopApi.onVaultSynced(info => adoptVaultRef.current(info)), []);

  // Device-local parts from a sync backup; main saves the merged vault on its current revision.
  async function restoreLocalParts(): Promise<void> {
    try {
      const result = await window.desktopApi.restoreLocalParts();
      if (result.canceled) return;
      if (screenRef.current === 'vault' && !lockedRef.current && vault?.id === result.vault.id && result.revision > vaultRevision.current) {
        setVault(result.vault); setVaultPath(result.filePath); vaultRevision.current = result.revision;
      }
      const { toolbar, windows, nodes, skipped } = result;
      if (toolbar + windows + nodes + skipped === 0) notify.info(t(SYNC_NOTICE_KEYS.localPartsNothing), { body: t(SYNC_NOTICE_KEYS.localPartsNothingBody) });
      else notify.ok(t(SYNC_NOTICE_KEYS.localPartsRestored), { body: t(SYNC_NOTICE_KEYS.localPartsRestoredBody, { toolbar: formatNumber(toolbar), windows: formatNumber(windows), nodes: formatNumber(nodes), skipped: formatNumber(skipped) }) });
    } catch (caughtError) {
      notify.error(t(SYNC_NOTICE_KEYS.localPartsNotRestored), { body: errorText(caughtError) });
    }
  }

  function switchVault(filePath?: string): void {
    lockEpoch.current += 1;   // a save in flight must not bring the old vault back on the open screen
    void window.desktopApi.lockVault({ disconnect: true }).catch(() => {});
    setLocked(null); setPendingVaultFile(null); setVault(null); setVaultPath(null); navigateTo('open');
    if (filePath) setSelectedVaultPath(filePath); else void handleSelectVaultFile();
  }

  function openWelcome(paneId: string): void {
    terminalLayout.setFocused(paneId);
    const open = reusableTab(terminals.tabs, terminals.activeTabId, welcomeConnection());
    if (open) terminals.select(open.id);
    else if (terminals.tabs.length >= MAX_SSH_SESSIONS) notifySessionLimit();
    else terminals.open(welcomeConnection());
  }

  function navigateEditor(action: () => void): void {
    if (busy) return;
    if (editorOpen && editorDirty) setPendingNavigation(() => action);
    else action();
  }

  function editNode(id: string): void {
    navigateEditor(() => { setSelectedNodeId(id); setShowConnectionForm(false); setEditorOpen(true); setEditorDirty(false); });
  }
  // The error card of a terminal asks for the connection editor (B6).
  const editNodeRef = useRef(editNode);
  editNodeRef.current = editNode;
  useEffect(() => onEditRequest(id => editNodeRef.current(id)), []);

  /** Tabs with the live view of each cluster tab, for saving a workspace. */
  function tabsWithKubeViews(): TerminalTab[] {
    return terminals.tabs.map(tab => kubeViews.current.has(tab.id) ? { ...tab, kubeView: kubeViews.current.get(tab.id) } : tab);
  }

  /** Pod logs or shell detached from a cluster tab: a tab of its own, subject to the session limit. */
  function openPopout(connection: TerminalConnection): void {
    if (terminals.tabs.length >= MAX_SSH_SESSIONS) { notifySessionLimit(); return; }
    terminals.open(connection);
  }

  /** Probes the cluster through an SSH connection, then opens the new-cluster form prefilled in the same folder. */
  async function setupCluster(sshId: string): Promise<void> {
    const ssh = vault ? findNode(vault.nodes, sshId) : undefined;
    if (!vault || busy || ssh?.type !== 'connection' || ssh.protocol !== 'ssh') return;
    if (ssh.disabled) { notifyDisabled(ssh); return; }
    const probe = await window.desktopApi.kubeProbe({ connectionId: sshId }).catch((caught: unknown): KubeProbeResult | null => {
      notify.error(t('app:notices.clusterNotChecked'), { body: errorText(caught, t('app:errors.clusterProbeFailed')) });
      return null;
    });
    if (!probe) return;
    const draft = newClusterFromSsh(ssh, vault.nodes, probe, crypto.randomUUID());
    navigateEditor(() => {
      setClusterDraft(draft);
      setNewConnectionTarget({ protocol: 'kubernetes', parentId: parentFolderId(vault.nodes, sshId) ?? '' });
      setShowConnectionForm(true); setEditorOpen(true); setEditorDirty(false); setShowFolderForm(false);
      setEditorRevision(value => value + 1);
    });
  }

  /** parentId: target folder ('' = vault root); undefined uses the current selection. */
  function newConnection(protocol: ConnectionProtocol = 'ssh', parentId?: string): void {
    navigateEditor(() => {
      setClusterDraft(null);
      setNewConnectionTarget({ protocol, parentId: parentId ?? null });
      setShowConnectionForm(true); setEditorOpen(true); setEditorDirty(false); setShowFolderForm(false);
    });
  }

  function newFolder(parentId: string): void {
    navigateEditor(() => {
      setSelectedNodeId(parentId || null); setShowConnectionForm(false); setEditorOpen(false); setEditorDirty(false);
      setFolderName(''); setFolderError(null); setShowFolderForm(true);
    });
  }

  function connectNode(id: string, paneId?: string, asFiles = false, sourceTabId?: string | null): void {
    const node = vault && findNode(vault.nodes, id);
    if (!node || node.type !== 'connection') return;
    if (node.disabled) { notifyDisabled(node); return; }
    navigateEditor(() => {
      if (terminals.tabs.length >= MAX_SSH_SESSIONS) { notifySessionLimit(); return; }
      if (paneId) terminalLayout.setFocused(paneId);
      const cwdFrom = asFiles ? cwdSourceFor(terminals.tabs, sourceTabId, id, liveSessionOf) : undefined;
      terminals.open(toTerminalConnection(node, asFiles), { cwdFrom }); setEditorOpen(false); setEditorDirty(false);
    });
  }

  /** File view of an SSH connection: reuse focuses an open one (active first), else a new tab; same checks as connectNode. */
  function openFiles(id: string, reuse = false): void {
    const node = vault && findNode(vault.nodes, id);
    if (!node || node.type !== 'connection' || node.protocol !== 'ssh') return;
    if (node.disabled) { notifyDisabled(node); return; }
    navigateEditor(() => {
      const connection = toTerminalConnection(node, true);
      const plan = planContainerView(terminals.tabs, terminals.activeTabId, connection, reuse);
      if (plan.kind === 'focus') { terminals.select(plan.tabId); setEditorOpen(false); setEditorDirty(false); return; }
      if (plan.kind === 'limit') { notifySessionLimit(); return; }
      // The terminal in the focused area is the source of the start folder.
      const sourceTabId = panes(terminalLayout.layout).find(pane => pane.id === terminalLayout.focused)?.activeTabId ?? null;
      terminals.open(connection, { cwdFrom: cwdSourceFor(terminals.tabs, sourceTabId, id, liveSessionOf) }); setEditorOpen(false); setEditorDirty(false);
    });
  }

  function openContainer(hostId: string, item: DiscoveredItem, mode: TerminalTargetMode): void {
    const host = hostId === LOCAL_CONTAINER_HOST ? undefined : vault && findNode(vault.nodes, hostId);
    if (hostId !== LOCAL_CONTAINER_HOST && host?.type !== 'connection') return;
    if (host?.type === 'connection' && host.disabled) { notifyDisabled(host); return; }
    navigateEditor(() => {
      if (terminals.tabs.length >= MAX_SSH_SESSIONS) { notifySessionLimit(); return; }
      const name = host?.type === 'connection' ? host.name : t('common:thisComputer');
      const address = host?.type === 'connection' ? connectionAddress(host) : t('app:localAddress');
      terminals.open(containerConnection(hostId, name, address, { item: toTarget(item), mode }));
      setEditorOpen(false); setEditorDirty(false);
    });
  }

  function openContainerView(hostId: string, runtime?: ContainerRuntime, reuse = false): void {
    const host = hostId === LOCAL_CONTAINER_HOST ? undefined : vault && findNode(vault.nodes, hostId);
    if (hostId !== LOCAL_CONTAINER_HOST && !(host?.type === 'connection' && host.protocol === 'ssh')) return;
    if (host?.type === 'connection' && host.disabled) { notifyDisabled(host); return; }
    navigateEditor(() => {
      const name = host?.type === 'connection' ? host.name : t('common:thisComputer');
      const address = host?.type === 'connection' ? connectionAddress(host) : t('app:localAddress');
      const connection = containerViewConnection(hostId, name, address, runtime);
      const plan = planContainerView(terminals.tabs, terminals.activeTabId, connection, reuse);
      if (plan.kind === 'focus') { terminals.select(plan.tabId); setEditorOpen(false); setEditorDirty(false); return; }
      if (plan.kind === 'limit') { notifySessionLimit(); return; }
      terminals.open(connection);
      setEditorOpen(false); setEditorDirty(false);
    });
  }

  const containerTree: ContainerTreeProps = {
    state: containerDiscovery.state,
    onExpand: id => void containerDiscovery.load(id),
    onOpenView: (id, runtime, newTab) => openContainerView(id, runtime, !newTab),
    onOpen: openContainer,
    onAction: (id: string, item: DiscoveredItem, action: ContainerAction, confirm?: string) => { if (!confirm || window.confirm(confirm)) void containerDiscovery.act(id, item, action); },
  };

  /** Opens every connection inside a folder (and its subfolders) as tabs, up to the session limit. */
  function connectFolder(folderId: string): void {
    const folder = vault && findNode(vault.nodes, folderId);
    if (!folder || folder.type !== 'folder') return;
    const { connections, disabled } = connectionsIn(folder.children);
    if (!connections.length) { notify.info(t('app:notices.nothingToConnect'), { body: disabled ? t('app:folder.allDisabled', { name: folder.name }) : t('app:folder.empty', { name: folder.name }) }); return; }
    navigateEditor(() => {
      const free = MAX_SSH_SESSIONS - terminals.tabs.length;
      for (const connection of connections.slice(0, Math.max(0, free))) terminals.open(toTerminalConnection(connection));
      setEditorOpen(false); setEditorDirty(false);
      if (connections.length > free) {
        if (free > 0) notify.info(t('app:notices.partialTitle', { opened: free, count: connections.length }),
          { body: disabled ? t('app:notices.partialBodySkipped', { max: MAX_SSH_SESSIONS, skipped: skippedNotice(disabled) }) : t('app:notices.partialBody', { max: MAX_SSH_SESSIONS }) });
        else notify.info(t('app:notices.noneOpenedTitle'), { body: sessionLimitText() });
      } else if (disabled) notify.info(t('app:notices.skippedTitle'), { body: skippedNotice(disabled) });
    });
  }

  async function saveAndConnect(connection: ConnectionNode, parentId: string): Promise<boolean> {
    if (terminals.tabs.length >= MAX_SSH_SESSIONS) { notifySessionLimit(); return false; }
    if (!await saveConnection(connection, parentId)) return false;
    if (connection.disabled) { setEditorOpen(false); setEditorDirty(false); notifyDisabled(connection); return true; }
    terminals.open(toTerminalConnection(connection)); setEditorOpen(false); setEditorDirty(false); return true;
  }

  async function moveTreeNode(id: string, target: NodeDropTarget): Promise<void> {
    if (!vault || busy) return;
    let nodes: VaultNode[];
    try { nodes = moveNode(vault.nodes, id, target); }
    catch (caught) { notify.error(t('app:notices.notMoved'), { body: errorText(caught, t('app:errors.moveFailed')) }); return; }
    if (nodes !== vault.nodes) await persistVault({ ...vault, nodes });
  }

  async function toggleDisabled(id: string): Promise<boolean> {
    if (!vault || busy) return false;
    const wasDisabled = findNode(vault.nodes, id)?.type === 'connection' && (findNode(vault.nodes, id) as { disabled?: boolean }).disabled === true;
    const saved = await persistVault({ ...vault, nodes: updateNode(vault.nodes, id, node => {
      if (node.type !== 'connection') return node;
      const { disabled: _disabled, ...rest } = node;
      return node.disabled ? rest : { ...rest, disabled: true };
    }) });
    // Releasing a held connection turns its tab hint into "Neu verbinden" (B2); tabs that were never held stay as they are.
    const released = saved && wasDisabled ? heldReleased(terminals.tabs, [id]) : [];
    if (released.length) terminals.markConnections({ changed: released, removed: [], held: [] });
    return saved;
  }

  async function renameNode(id: string, name: string): Promise<boolean> {
    if (!vault || busy || !name.trim()) return false;
    return persistVault({ ...vault, nodes: updateNode(vault.nodes, id, node => ({ ...node, name: name.trim() })) });
  }

  // Full literals, so unused keys can be found by search.
  const importLabels: Record<ImportSource, string> = {
    openssh: t('vault:import.openssh'),
    putty: t('vault:import.putty'),
    winscp: t('vault:import.winscp'),
    mremoteng: t('vault:import.mremoteng'),
  };
  const settingsVault = screen === 'vault' ? vault : null;
  const syncLinkUrl = syncStatus?.vault?.mode === 'server' ? syncStatus.vault.serverUrl : undefined;
  const openSyncLab = (autoSync: boolean): void => { setAppDialog(null); setSyncLabAuto(autoSync); setSyncLabOpen(true); };
  const syncLabDialog = syncLabOpen && <SyncLabDialog initialServerUrl={syncLinkUrl} autoSync={syncLabAuto} vaultName={screen === 'vault' && !locked ? vault?.name : undefined} onVaultChanged={result => { if (!(screen === 'vault' && !locked && vault?.id === result.vault.id)) openFresh(result); setSyncLabOpen(false); notify.ok(t('syncLab:synced')); }} onClose={() => { setSyncLabOpen(false); setAppDialog({ kind: 'settings', instant: true, focus: 'close' }); }} />;
  const remoteLabDialog = remote && remoteLabOpen && <RemoteLabDialog controller={remote} onClose={() => { setRemoteLabOpen(false); setAppDialog({ kind: 'settings', instant: true, focus: 'close' }); }} />;
  const remoteSession = remoteView?.state.session;
  const settingsDialog = appDialog?.kind === 'settings' && <SettingsDialog vault={settingsVault} vaultPath={settingsVault ? vaultPath : null} busy={busy}
    instant={appDialog.instant} initialFocus={appDialog.focus} onClose={closeDialogs}
    onManageAi={() => { if (settingsVault) setAppDialog({ kind: 'ai', backToSettings: true }); }}
    onManageHostKeys={() => { if (settingsVault) setAppDialog({ kind: 'hostKeys' }); }}
    onManageTreeActions={() => { if (settingsVault) setAppDialog({ kind: 'treeActions', group: 'ssh', backToSettings: true }); }}
    sync={{ status: syncStatus, onStatus: applySyncStatus, onOpen: openSyncLab, onRestoreLocalParts: restoreLocalParts }}
    onRemoteLab={remote ? () => { setAppDialog(null); setRemoteLabOpen(true); } : undefined}
    onSaveSettings={settings => settingsVault ? persistVault({ ...settingsVault, settings }) : Promise.resolve(false)} />;

  if (screen === 'vault' && vault) {
    const connectionCount = countConnections(vault.nodes);
    const activeWorkspace = vault.workspaces.find(item => item.id === activeWorkspaceId);
    const currentViews = liveViews();
    const canSaveWorkspace = savableTabCount(currentViews) > 0;
    const workspaceDirty = isWorkspaceDirty(activeWorkspace, currentViews);
    const hasTabs = terminals.tabs.some(tab => !isWelcomeTab(tab));
    const runningCount = terminals.tabs.filter(isRunning).length;
    const sessionsEnd = terminals.hasRunning && vault.settings.confirmBeforeClosingSession;
    const openTarget = pendingSshAction?.type === 'openWorkspace' ? vault.workspaces.find(item => item.id === pendingSshAction.workspaceId) : undefined;
    const endNote = t('app:dialogs.endConnections', { count: runningCount });
    const unsavedNote = t('app:dialogs.switchWorkspace.unsaved', { name: activeWorkspace?.name ?? '' }) + (sessionsEnd ? ' ' + endNote : '');
    const closeEditor = () => navigateEditor(() => { setEditorOpen(false); setEditorDirty(false); });
    return <ToolbarContext.Provider value={{ config: vault.toolbar ?? DEFAULT_TOOLBAR, active: !locked, saving: busy, save: locked ? undefined : toolbar => persistVault({ ...vault, toolbar }) }}>
    <main className="vault-shell" inert={locked !== null}>
      {remote && remoteSession?.role === 'agent' && (remoteSession.state === 'connecting' || remoteSession.state === 'active')
        && <RemoteShareBar session={remoteSession} onStop={() => remote.stop()} />}
      {remote && remoteSession?.role === 'agent' && (remoteSession.state === 'consent' || remoteSession.state === 'granted')
        && <RemoteConsentDialog key={remoteSession.id} controller={remote} session={remoteSession} />}
      {vaultFileDialog}{fileDropHint}
      <header className="app-header">
        <button className="icon-button sidebar-toggle" type="button" aria-label={sidebarCollapsed ? t('app:header.sidebarShow') : t('app:header.sidebarHide')}
          aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>
        </button>
        <div className="header-vault" title={vaultPath ?? undefined}><img className="brand-icon" src={mark} alt="" /><span className="brand-word">Shellherd</span><strong>{vault.name}</strong></div>
        <SyncBadge status={syncStatus} onOpen={() => openSyncLab(true)} />
        <WorkspaceControls workspaces={vault.workspaces} activeId={activeWorkspace ? activeWorkspaceId : null} dirty={workspaceDirty} busy={busy}
          hasTabs={hasTabs} canSave={canSaveWorkspace} nameRequest={workspaceNameRequest}
          onSave={saveActiveWorkspace} onSaveNew={saveNewWorkspace}
          onOpen={id => navigateEditor(() => requestOpenWorkspace(id))} onClose={() => navigateEditor(requestCloseWorkspace)}
          onManage={openWorkspaceManager} />
        <button className="secondary-button assistant-toggle" type="button" aria-pressed={assistant.open} title={t('app:header.assistantTitle', { shortcut: t('common:shortcuts.assistant') })}
          onClick={assistant.toggle}>{t('app:header.assistant')}</button>
        <button className="secondary-button lock-button" type="button" disabled={busy} onClick={() => void lockVault()}>{t('app:header.lock')}</button>
        <button className="icon-button settings-button" type="button" aria-haspopup="dialog" aria-label={t('app:header.settings')}
          title={t('app:header.settingsTitle', { shortcut: t('common:shortcuts.settings') })} onClick={() => openSettings(false)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>
        </button>
      </header>
      {pendingDeleteNode && <DeleteNodeDialog node={pendingDeleteNode} nodes={vault.nodes} busy={busy} onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => { void deleteNode(pendingDeleteNode.id).then(saved => { if (saved) setPendingDeleteId(null); }); }} />}
      {pendingNavigation && <ConfirmDialog title={t('app:dialogs.unsaved.title')} description={t('app:dialogs.unsaved.description')}
        confirmLabel={t('app:dialogs.unsaved.confirm')} busy={busy} onCancel={() => setPendingNavigation(null)} onConfirm={() => {
          const action = pendingNavigation; setPendingNavigation(null); setEditorDirty(false); setEditorRevision(value => value + 1); action();
        }} />}
      {pendingSshAction?.type === 'closeView' && <ConfirmDialog
        title={t('app:dialogs.closeView.title', { name: terminalLayout.viewsState.views.find(view => view.id === pendingSshAction.viewId)?.name ?? '' })}
        description={t('app:dialogs.endConnections', { count: runningInView(pendingSshAction.viewId) })}
        confirmLabel={t('app:dialogs.closeView.confirm')}
        busy={busy} onCancel={() => setPendingSshAction(null)}
        onConfirm={() => { const { viewId } = pendingSshAction; setPendingSshAction(null); applyCloseView(viewId); }} />}
      {pendingSshAction && pendingSshAction.type !== 'closeView' && <ConfirmDialog
        title={pendingSshAction.type === 'openWorkspace' ? t('app:dialogs.switchWorkspace.title', { name: openTarget?.name ?? '' }) : pendingSshAction.type === 'closeWorkspace' ? t('app:dialogs.closeWorkspace')
          : t('app:dialogs.closeTab.title', { name: pendingTab ? tabLabel(pendingTab, terminals.tabs) : t('app:dialogs.closeTab.fallbackName') })}
        description={pendingSshAction.type === 'closeTab' ? t('app:dialogs.closeTab.description')
          : pendingSshAction.dirty ? unsavedNote
          : pendingSshAction.type === 'openWorkspace' ? t('app:dialogs.switchWorkspace.tabsReplaced') + ' ' + endNote : endNote}
        confirmLabel={pendingSshAction.type === 'openWorkspace' ? (pendingSshAction.dirty ? t('app:dialogs.switchWorkspace.switchWithoutSaving') : t('app:dialogs.confirmReplace'))
          : pendingSshAction.type === 'closeWorkspace' ? (pendingSshAction.dirty ? t('app:dialogs.switchWorkspace.closeWithoutSaving') : t('app:dialogs.confirmDisconnect'))
          : t('app:dialogs.confirmDisconnect')}
        alternateLabel={pendingSshAction.type !== 'closeTab' && pendingSshAction.dirty ? (pendingSshAction.type === 'openWorkspace' ? t('app:dialogs.switchWorkspace.saveAndSwitch') : t('app:dialogs.switchWorkspace.saveAndClose')) : undefined}
        onAlternate={pendingSshAction.type !== 'closeTab' ? () => void saveThen(pendingSshAction) : undefined}
        busy={busy} onCancel={() => setPendingSshAction(null)} onConfirm={() => {
          const action = pendingSshAction; setPendingSshAction(null);
          if (action.type === 'openWorkspace') applyOpenWorkspace(vault.workspaces.find(item => item.id === action.workspaceId), vault.nodes);
          else if (action.type === 'closeWorkspace') applyCloseWorkspace();
          else terminals.close(action.tabId);
        }} />}
      <div className="vault-content">
        <ResizableSidebar collapsed={sidebarCollapsed}>
          <div className="sidebar-heading"><span>{t('app:sidebar.connections')} <span className="connection-count">{connectionCount}</span></span>
            <button className="new-node-button" type="button" aria-haspopup="menu" aria-expanded={newMenu !== null} disabled={busy}
              onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                setNewMenu(newMenu ? null : { x: rect.left, y: rect.bottom + 4 });
              }}>{t('app:sidebar.new')}</button>
            {newMenu && <ContextMenu x={newMenu.x} y={newMenu.y} label={t('app:sidebar.newMenu')} onClose={closeNewMenu} entries={[
              { kind: 'heading', label: newMenu.parentId !== undefined ? t('vault:tree.newConnectionIn', { name: newMenuFolderName }) : t('app:sidebar.newConnection') },
              ...NEW_CONNECTION_KINDS.filter(item => item.planned || protocolAvailable(item.protocol)).map((item): ContextMenuEntry => item.planned
                ? { kind: 'item', label: protocolLabel(item.protocol), hint: t('common:planned'), disabled: true, onSelect: () => {} }
                : { kind: 'item', label: protocolLabel(item.protocol), onSelect: () => newConnection(item.protocol as ConnectionProtocol, newMenu.parentId) }),
              { kind: 'separator' },
              { kind: 'item', label: t('app:sidebar.newFolder'), disabled: newMenu.parentId !== undefined ? false : !canCreateFolder, onSelect: () => (newMenu.parentId !== undefined ? newFolder(newMenu.parentId) : setShowFolderForm(true)) },
              { kind: 'separator' },
              { kind: 'heading', label: t('vault:import.heading') },
              ...(['openssh', 'putty', 'winscp', 'mremoteng'] as const).filter(source => (source !== 'putty' && source !== 'winscp') || window.desktopApi.capabilities?.registryImport !== false).map((source): ContextMenuEntry => ({
                kind: 'item', label: importLabels[source], onSelect: () => setAppDialog({ kind: 'import', source }),
              })),
            ]} />}
          </div>
          <button className="root-row" type="button" disabled={busy} aria-pressed={selectedNodeId === null}
            onClick={() => navigateEditor(() => { setSelectedNodeId(null); setShowConnectionForm(false); setEditorOpen(false); setEditorDirty(false); })}>{t('app:sidebar.all')}</button>
          {showFolderForm && <form className="sidebar-create-form" onSubmit={handleCreateFolder}>
            <label>{t('app:sidebar.folderName')}<input ref={folderInput} autoFocus value={folderName} disabled={busy} aria-invalid={folderError ? true : undefined}
              aria-describedby={folderError ? 'folder-error' : undefined} onChange={event => { setFolderName(event.target.value); setFolderError(null); }} /></label>
            {folderError && <p className="field-error" id="folder-error" role="alert">{folderError}</p>}
            <span className="muted">{t('app:sidebar.folderIn', { name: folderTargetName })}</span>
            <div className="sidebar-form-actions"><button type="button" onClick={() => setShowFolderForm(false)} disabled={busy}>{t('common:actions.cancel')}</button>
              <button type="submit" disabled={busy || !canCreateFolder || !folderName.trim()}>{t('app:sidebar.create')}</button></div>
          </form>}
          <LocalContainers containers={containerTree} viewColors={viewColors} disabled={busy} onOpenView={id => openContainerView(id)} />
          <VaultTree nodes={vault.nodes} selectedNodeId={selectedNodeId} disabled={busy} containers={containerTree} viewColors={viewColors}
            onSelect={id => navigateEditor(() => { setSelectedNodeId(id); setShowConnectionForm(false); setEditorDirty(false); })}
            onConnect={connectNode} onOpenFiles={(id: string, reuse?: boolean) => openFiles(id, reuse)} onConnectAll={connectFolder} onToggleDisabled={id => void toggleDisabled(id)} onMove={(id, target) => void moveTreeNode(id, target)} onEdit={editNode} onRename={renameNode} onNewConnection={newConnection} onNewFolder={newFolder} settings={vault.settings} onOpenSettings={(group, nodeId) => { treeReturnNodeId.current = nodeId ?? null; setAppDialog({ kind: 'treeActions', group, backToSettings: false }); }} onNewIn={(folderId, x, y) => setNewMenu({ x, y, parentId: folderId })} onDelete={setPendingDeleteId} onSetupCluster={id => void setupCluster(id)} onOpenContainerView={id => openContainerView(id)} />
          {!vault.nodes.length && <div className="empty-state"><p>{t('app:sidebar.emptyText')}</p><button type="button" className="secondary-button" onClick={() => newConnection()}>{t('app:sidebar.emptyAction')}</button></div>}
        </ResizableSidebar>
        <section className={`workspace${editorOpen ? ' with-editor' : ''}`}>
          <div className="terminal-area">
            <SplitTerminalArea nodes={vault.nodes} onConnect={connectNode} viewColors={viewColors} tabs={terminals.tabs} selected={terminals.activeTabId} layout={terminalLayout.layout}
              draggedTabId={draggedTabId} onDrag={setDraggedTabId}
              focused={terminalLayout.focused} busy={busy} onLayout={terminalLayout.setLayout} onFocus={terminalLayout.setFocused}
              onSelect={terminals.select} onStatus={terminals.updateStatus} onClose={requestCloseTab} onRename={terminals.rename}
              externalHover={transfer.externalHover} pendingDock={transfer.pendingDock} onDockHandled={transfer.clearPendingDock} onTearOff={transfer.tearOff}
              viewControls={viewControls} onCloseViewWithTabs={requestCloseView} onPopout={openPopout} onSnapshot={saveKubeView} onSaveAutoUpload={saveAutoUpload} onWelcome={openWelcome}
              welcomePanel={<WelcomePage vaultName={vault.name} version={version} onShowReleaseNotes={() => setShowReleaseNotes(true)} connectionCount={connectionCount}
                workspaces={vault.workspaces} busy={busy} onNewConnection={protocol => newConnection(protocol)}
                onImport={source => setAppDialog({ kind: 'import', source })} onOpenWorkspace={id => navigateEditor(() => requestOpenWorkspace(id))}
                activeWorkspaceId={activeWorkspace ? activeWorkspaceId : null} recentWorkspaceIds={recentWorkspaces.ids} onManageWorkspaces={openWorkspaceManager} />} />
          </div>
          {editorOpen && <aside className="properties-panel" aria-label={t('app:properties.aria')}>
            <div className="properties-heading"><span>{editorDirty ? t('app:dialogs.unsaved.title') : t('app:properties.title')}</span>
              <button type="button" className="icon-button" aria-label={t('app:properties.closeEditor')} disabled={busy} onClick={closeEditor}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
              </button></div>
            {showConnectionForm || selectedNode?.type === 'connection' ? <ConnectionForm
              key={`${showConnectionForm ? `new-${newConnectionTarget.protocol}-${newConnectionTarget.parentId ?? selectedNodeId ?? 'root'}` : selectedNode?.id}-${editorRevision}`}
              connection={showConnectionForm ? clusterDraft ?? undefined : selectedNode?.type === 'connection' ? selectedNode : undefined} isNew={showConnectionForm}
              nodes={vault.nodes}
              protocol={showConnectionForm ? newConnectionTarget.protocol : undefined}
              initialParentId={showConnectionForm ? newConnectionTarget.parentId ?? folderTarget ?? '' : parentFolderId(vault.nodes, selectedNodeId ?? '') ?? ''}
              busy={busy} onDirtyChange={setEditorDirty} onConnect={showConnectionForm ? undefined : () => { if (selectedNode?.type === 'connection') connectNode(selectedNode.id); }}
              onSave={saveConnection} onSaveAndConnect={saveAndConnect} onCancel={closeEditor} onDelete={showConnectionForm ? undefined : deleteSelectedNode}
              onTest={connection => window.desktopApi.connectionTest(connection)}
              onPickKey={async () => { const result = await window.desktopApi.selectPrivateKeyFile(); return result.canceled ? null : result.filePath; }} />
              : selectedNode?.type === 'folder' ? <FolderEditor key={`${selectedNode.id}-${editorRevision}`} folder={selectedNode} busy={busy}
                onDirtyChange={setEditorDirty} onSave={saveFolder} onDelete={deleteSelectedNode} onCancel={closeEditor} /> : null}
          </aside>}
          {assistant.open && <AssistantPanel tabs={terminals.tabs} activeTabId={terminals.activeTabId} onClose={() => assistant.setOpen(false)}
            onManageProviders={() => setAppDialog({ kind: 'ai', backToSettings: false })} />}
        </section>
      </div>
      {appDialog?.kind === 'treeActions' && <TreeActionsDialog settings={vault.settings} initialGroup={appDialog.group} busy={busy}
        onSave={settings => persistVault({ ...vault, settings })}
        onClose={() => appDialog.backToSettings ? setAppDialog({ kind: 'settings', instant: true, focus: 'manageTreeActions' }) : closeDialogs()} />}
      {appDialog?.kind === 'ai' && <AiSettingsDialog settings={vault.ai} busy={busy}
        onClose={() => appDialog.backToSettings ? setAppDialog({ kind: 'settings', instant: true, focus: 'manageAi' }) : closeDialogs()}
        onSave={settings => persistVault({ ...vault, ai: settings })} />}
      {appDialog?.kind === 'hostKeys' && <KnownHostsDialog busy={busy}
        onClose={() => setAppDialog({ kind: 'settings', instant: true, focus: 'manageHostKeys' })} />}
      {appDialog?.kind === 'workspaces' && <WorkspaceManageDialog workspaces={vault.workspaces} activeId={activeWorkspace ? activeWorkspaceId : null} busy={busy} nodes={vault.nodes}
        onOpen={id => navigateEditor(() => requestOpenWorkspace(id))} onRename={renameWorkspace} onDuplicate={duplicateWorkspace} onDelete={deleteWorkspace} onSetColor={setWorkspaceColor} onClose={closeDialogs} />}
      {appDialog?.kind === 'import' && <ImportDialog source={appDialog.source} nodes={vault.nodes} busy={busy} onClose={closeDialogs}
        onImport={async (list, parentId, passwords) => {
          let next = vault.nodes;
          for (const node of list) next = addNode(next, node, parentId);
          const updated = { ...vault, nodes: next };
          if (!passwords || Object.keys(passwords).length === 0) {
            return (await persistVault(updated)) ? { passwordsImported: 0, passwordsFailed: 0 } : null;
          }
          let outcome: ImportSaveOutcome = { passwordsImported: 0, passwordsFailed: 0 };
          const saved = await persistVault(updated, undefined, async (target, baseRevision) => {
            const result = await window.desktopApi.importCommit({ vault: target, passwords, baseRevision });
            outcome = { passwordsImported: result.passwordsImported, passwordsFailed: result.passwordsFailed };
            return { filePath: result.filePath, vault: result.vault, revision: result.revision };
          });
          return saved ? outcome : null;
        }} />}
      {settingsDialog}
      {syncLabDialog}
      {remoteLabDialog}
      <ToastStack />
      <footer className="app-status"><span role="status">{busy ? t('common:status.saving') : saved ? t('app:status.saved') : t('app:status.open')}</span>
        <span>{t('app:status.activeSessions', { count: runningCount })}</span><span className="status-path" title={vaultPath ?? undefined}>{vaultPath}</span>
        <UpdateBadge />
        <button type="button" className="version-button" title={t('app:status.whatsNew')} onClick={() => setShowReleaseNotes(true)}>v{version}</button></footer>
      {showReleaseNotes && <ReleaseNotesDialog version={version} onClose={() => setShowReleaseNotes(false)} />}
    </main>
    <AuthPromptDialog locked={locked !== null} />
    {locked && <LockScreen vaultName={vault.name} minutes={locked.minutes} running={runningCount}
      onUnlock={password => unlockFromLock(filePath => window.desktopApi.unlockVault({ filePath, password }))}
      onHelloUnlock={helloReady(lockHello)
        ? () => unlockFromLock(filePath => window.desktopApi.helloUnlock({ filePath })).catch((error: unknown) => { refreshLockHello(); throw error; })
        : undefined}
      onSwitch={() => switchVault()} />}
    </ToolbarContext.Provider>;
  }

  return (
    <main className="app-shell">
      {fileDropHint}
      <ToastStack />
      {settingsDialog}
      {syncLabDialog}
      {remoteLabDialog}
      <AuthPromptDialog locked={locked !== null} />
      <section className="welcome-card">
        <div className="brand large-brand">
          <img className="brand-mark" src={mark} alt="" />
          <span>Shellherd</span>
        </div>

        {screen === 'home' && (
          <>
            <h1>{t('app:home.title')}</h1>

            <p className="subtitle">{t('app:home.subtitle')}</p>

            <div className="action-grid">
              <button
                className="secondary-button"
                type="button"
                onClick={() => navigateTo('create')}
              >
                {t('app:home.create')}
              </button>

              <button
                className="primary-button"
                type="button"
                onClick={() => navigateTo('open')}
              >
                {t('app:home.open')}
              </button>
            </div>

            <div className="status-row">
              <span className="status-dot" />
              <span>
                {t('app:home.crypto')}
              </span>
            </div>
          </>
        )}

        {screen === 'create' && (
          <form onSubmit={handleCreateVault}>
            <h2>{t('app:create.title')}</h2>

            <label>
              {t('app:create.name')}
              <input
                autoFocus
                value={vaultName}
                onChange={(event) =>
                  setVaultName(event.target.value)
                }
                placeholder={t('app:create.namePlaceholder')}
                disabled={busy}
              />
            </label>

            <label>
              {t('app:create.password')}
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                autoComplete="new-password"
                disabled={busy}
              />
            </label>

            <label>
              {t('app:create.passwordRepeat')}
              <input
                type={showPassword ? 'text' : 'password'}
                value={passwordConfirmation}
                onChange={(event) =>
                  setPasswordConfirmation(event.target.value)
                }
                autoComplete="new-password"
                disabled={busy}
              />
            </label>

            <p className="field-hint">{t('app:create.hint')}</p>
            <label className="password-toggle"><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} />{t('app:create.showPasswords')}</label>
            {formError && <div className="error-message" role="alert">{formError}</div>}

            <div className="form-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={busy}
                onClick={() => navigateTo('home')}
              >
                {t('app:create.back')}
              </button>

              <button
                className="primary-button"
                type="submit"
                disabled={busy}
              >
                {busy
                  ? t('app:create.submitting')
                  : t('app:create.submit')}
              </button>
            </div>
          </form>
        )}

        {screen === 'open' && (
          <form onSubmit={handleOpenVault}>
            <h2>{t('app:open.title')}</h2>

            <p className="form-description">{t('app:open.description')}</p>

            <RecentVaults selectedPath={selectedVaultPath} disabled={busy}
              onSelect={filePath => { setFormError(null); setSelectedVaultPath(filePath); requestAnimationFrame(() => passwordInputRef.current?.focus()); }}
              onRemoved={filePath => { if (filePath === selectedVaultPath) setSelectedVaultPath(''); }} />

            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              onClick={() => void handleSelectVaultFile()}
            >
              {selectedVaultPath
                ? t('app:open.selectOther')
                : t('app:open.selectFile')}
            </button>

            {selectedVaultPath && (
              <label>
                {t('app:open.selectedFile')}
                <input
                  value={selectedVaultPath}
                  readOnly
                  title={selectedVaultPath}
                />
              </label>
            )}

            {openHelloReady && (
              <button ref={helloOpenRef} className="secondary-button" type="button" aria-disabled={busy || undefined}
                onClick={() => void handleHelloOpen()}>
                {helloWaiting ? t('app:hello.waiting') : t('app:hello.open')}
              </button>
            )}

            <label>
              {t('app:open.password')}
              <input
                // With a preselected vault only the password is left to type.
                key={selectedVaultPath ? 'with-file' : 'without-file'}
                ref={passwordInputRef}
                autoFocus={Boolean(selectedVaultPath)}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                autoComplete="current-password"
                disabled={busy}
              />
            </label>

            <label className="password-toggle"><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} />{t('app:open.showPassword')}</label>
            {formError && <div className="error-message" role="alert">{formError}</div>}

            <div className="form-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={busy}
                onClick={() => navigateTo('home')}
              >
                {t('app:create.back')}
              </button>

              <button
                className="primary-button"
                type="submit"
                disabled={
                  busy ||
                  !selectedVaultPath ||
                  password.length === 0
                }
              >
                {busy
                  ? t('app:open.submitting')
                  : t('app:open.submit')}
              </button>
            </div>
          </form>
        )}

        <footer>Shellherd {version} · <button type="button" className="link-button" onClick={() => openSettings(false)}>{t('app:home.settings')}</button></footer>
      </section>
    </main>
  );
}

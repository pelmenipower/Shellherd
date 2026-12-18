# Changelog

All notable changes to Shellherd (called Terminus up to 0.9.0). Version numbers follow [Semantic Versioning](https://semver.org/):
MAJOR for incompatible changes (e.g. to the vault format), MINOR for new features, PATCH for bug fixes.
Every version needs a section `## [x.y.z] – YYYY-MM-DD` here; the build fails otherwise.
A hard compatibility break is the first entry of a version, marked **Breaking:** (minimum versions, update order, way back); an announcement uses Deprecated:. Rules in [docs/compatibility.md](docs/compatibility.md) (German).

## [0.46.0] – 2026-12-18

- New: App and server state their minimum version. A server can require a minimum app version (`SHELLHERD_SERVER_MIN_CLIENT`); an app that is too old then reports “This server requires Shellherd x.y.z or newer”. A new app reports a server that is too old with the image version it needs. If another device saves a state this version cannot read, the sync names the required version instead of “unreadable objects”; the same applies when opening a newer vault. After signing in, the sync dialog shows the server version.
- Note on sync: Devices with Shellherd 0.45 or older send no version; if a server requires 0.46.0 or newer, they see a connection error. This version itself is not a break: it locks out nobody that 0.45 served.
- Deprecated: One of the next versions changes the sync and thereby breaks older clients. Planned are (A) password enrollment per user closes after the first device, and deleted objects go to a trash; (B) only states of known, confirmed devices are taken over; (C) “Remove device” renews the sync key and distributes it per device. Older clients will then need a minimum version, and servers and devices before 0.46 are no longer served. Bring all devices and the server image to 0.46 beforehand; from then on each side says which version is missing.

## [0.45.0] – 2026-12-18

- Changed: Vault sync now accepts states with fields this version does not know and keeps them unchanged when merging, saving and uploading. New optional vault fields of later versions no longer break the sync.
- Note on sync: Devices with Shellherd 0.44 or older still refuse states with unknown fields. Bring all devices to 0.45 before a later version adds new vault fields.

## [0.44.0] – 2026-12-17

- New: Right-click a view → “Close view with connections” closes all tabs of the view and ends their sessions. At most one prompt appears for the whole view, stating the number of running connections. “Close view” still moves the tabs on to the neighboring view.
- Changed: “Ask before closing running connections” now lives under Settings → Connections instead of Vault. When it is off, tabs, views, windows and workspace switches close without a prompt.
- Note: The setting was previously called “Ask before disconnecting running sessions”; its value is kept.

## [0.43.0] – 2026-12-17

- New: The workspace switcher in the header shows the active workspace or “No workspace” and marks changes with “changed”. The menu offers Save, “Save as new workspace…”, Close, “Switch to” and “Manage workspaces…”. Workspace names are at most 60 characters long and unique regardless of case; an existing name can be overwritten deliberately.
- New: When switching and closing, a dialog with three buttons (“Cancel”, “… without saving”, “Save and …”) protects against lost changes. If saving fails, Shellherd does not switch.
- New: “Manage workspaces…” to rename, duplicate (without windows), open and delete. Workspaces with the same name from older vaults are marked “duplicate” and come with a hint.
- New: Under “Workspaces”, the welcome page shows “Recently used” first (up to three, local per device and vault, IDs only) and then “All workspaces”. Nothing opens without a click.
- New: Ctrl+Shift+S saves the active workspace; without one it opens “Save as new workspace…”.
- New: Workspaces have their own color. Under “Manage workspaces…” you pick it per workspace with the color picker or reset it with “Default color”. A colored dot then appears before the name in the switcher, under “Switch to” and on the welcome page. Duplicating keeps the color.
- New: Every row under “Manage workspaces…” lists the workspace’s connections in the order of its tabs, deleted ones as “deleted connection”. From seven names on, “+ N more” shortens the list; a click expands it.
- Sync note: As soon as a workspace has its own color, devices running Shellherd 0.42 or older no longer take over new states. They report skipped, unreadable objects and later an error about the encrypted history. Update all devices to 0.43.

## [0.42.0] – 2026-12-16

- New: Folders have their own icon and color. Under right-click → “Edit…” the folder editor shows the “Icon and color” block with 20 icons (all connection icons plus twelve more such as Company, Star or Archive) and the color picker. The color only tints the folder icon in the tree; connections inside the folder keep their own look.
- Sync note: As soon as a folder has its own icon or color, devices running Shellherd 0.41 or older no longer take over new states. They report skipped, unreadable objects and later an error about the encrypted history. Update all devices to 0.42.
- Fixed: In the editor, the connect button for PowerShell, CMD, Bash, Zsh and Fish now reads “Connect” instead of “Start shell”, like in the context menu.
- Fixed: In an empty pane the “+” sits right next to “Empty pane” instead of in the middle of the header.
- Fixed: When connecting a local shell (PowerShell, CMD, Bash, Zsh, Fish), an AI agent or a container or cluster shell, the card no longer shows a step list with the single step “Opening shell”, only the name, the time and “Cancel”.

## [0.41.0] – 2026-12-16

- New: A sync server has several users (company network). Every user has their own separate storage area with their own vault, devices and recovery code; the server still only sees encrypted data.
- New: At the end the installer prints a setup code (valid for 24 hours, single use) instead of a password. In the sync dialog you use it under “Create new account” to create the first account, which is the admin. Shellherd suggests the password and shows it only there.
- New: Admins manage users under Settings → Team (lock, unlock, remove) and create invitation links (1 to 30 days, optionally with a maximum number of uses). Anyone who pastes a link into the address field of the sync dialog creates their own account; the fingerprint in the link replaces the comparison on the first connection.
- New: An existing server with one account is migrated to a multi-user server automatically when the new image starts for the first time; the old account becomes admin, and signing in with username and password stays unchanged for all devices.

## [0.40.1] – 2026-12-16

- Fixed: Disabling and re-enabling a connection in the tree no longer shows a wrong “connection changed – reconnect” hint on tabs that were never held. Connections held after a sync still show it when released.
- Fixed: Settings, host keys, Windows Hello data, sync trust and the remote identity are written on Windows even when a virus scanner briefly locks the file.

## [0.40.0] – 2026-12-15

- New: The editor for connections and clusters is organized in tabs: Connection, Session, Forwards, Cluster and General, each type showing only the ones it needs. The name stays above the tabs, the arrow keys, Home and End switch tabs, and an error on save or test jumps to the field in its tab.
- New: “Delete…” sits directly at the left of the bar in the connection and folder editor. The collapsible sections “More options”, “Manage connection” and “Manage folder” are gone.

## [0.39.0] – 2026-12-15

- New: Tree rows no longer have buttons. Everything works via the context menu (right-click, menu key or Shift+F10) and always applies to the row you clicked.
- New: The right-click menu is organized in groups (header, bar, open, detected services, host functions, manage, settings, delete). The entries for creating things are gone; create connections and folders with "New", in the folder of the selection.
- New: Settings → Connections → "Double-click and context menu…" or right-click → "Settings…" sets, in tabs per connection type, what a double-click does and which actions the context menu bar has, with a preview, dragging or Alt+Arrow to sort, and "Restore defaults". The choice applies to the whole vault and travels with sync. Enter, F2 and Del stay unchanged.
- New: In the connection editor you choose the color only with the color picker; the value is shown next to it.

## [0.38.1] – 2026-12-11

- New: Delete connections and folders right in the tree with right-click → “Delete” or the Del key. A dialog asks first and names the connections that use a jump host. No need to open the editor.

## [0.38.0] – 2026-12-09

- Fixed: A sync with the server closed open sessions and secondary windows, reset the view and layout, and dropped toolbar commands, workspace windows, startup commands, forwards and auto upload. The sync now leaves everything open and keeps these local parts.
- New: Incoming changes are applied without a restart. Tabs of affected connections carry a marker; the terminal shows the bar "Connection was changed – reconnect". For deleted connections the tab says so and the session keeps running.
- New: If another device changes the target of a connection (host, port, user, jump host, authentication), it stays disabled until you release it with right-click "Enable". Disabled connections no longer open a session in the main process.
- New: The upload starts about 5 seconds after saving, and fetching follows an interval (Settings → Vault, default 5 minutes). Saving on an outdated state is rejected instead of overwriting changes.
- New: "Restore local parts from a backup …" brings toolbar, windows and device-local connection data back from a backup "<vault>.sync-backup-….term" next to the vault file.

## [0.37.0] – 2026-12-09

- New: SFTP opens in the terminal's current folder when a connected SSH terminal of the same connection is active (Linux servers only). With several panes, the terminal of the pane whose button you press counts. Without a terminal, SFTP starts in the home folder as before.
- New: The settings are organized in tabs (General, Vault, Connections, Terminal, Views, AI assistant); the last tab you used stays selected the next time you open them.
- New: The Views tab lets you pick a color per view type (terminal, SFTP, containers, Kubernetes, remote desktop). It shows as an edge on the tab and on the tree sub-entry; defaults: SFTP red, containers blue, Kubernetes yellow. The choice applies to the whole vault.
- Changed: The tree is more compact. The sub-entries are named "SFTP", "Docker" and "Podman", "AI CLI" is now "AI agent", and the empty hint for containers only appears for Proxmox.

## [0.36.0] – 2026-12-09

- New (beta): Vault sync with your own server as a beta in the release app: switch it on in the settings, keep each vault local or sync it with a server, see the state in the header; no independent security review.
- New: Server installer with HTTPS through Caddy (Let's Encrypt or an internal certificate with fingerprint) and a firewall guide.
- New: Sync now also runs on Windows.

## [0.35.0] – 2026-12-08

- New: The mRemoteNG import now also reads encrypted files (whole-file encryption, AES-GCM and older versions). Shellherd tries the default password first and otherwise asks for the master password. User name, password, domain, port and protocol are taken over from the folders, and the description becomes the comment. Serpent, Twofish, the modes CCM, EAX and OCB, and a key derivation above 50,000 iterations are not supported and reported with a note.
- New: The checkbox "Import passwords too" (off by default) takes over the mRemoteNG passwords, encrypted, into the vault. Passwords from OpenSSH, PuTTY and WinSCP are still never imported.

## [0.34.0] – 2026-12-08

- New (development): The storage and rendezvous server can be set up on a Linux host with Docker in one command (install-server.sh, quick test with --local or operation behind HTTPS with --origin). The server image is published signed in the GitHub Container Registry and anchored through server-image.txt in the release's signed checksums. Also new: init --generated for setup without a terminal; the generated password still lives only in a protected file.

## [0.33.0] – 2026-11-16

- New: Search in container and pod logs with a match count ("1 of 100"), match case, regular expressions and whole words, highlighted matches and Ctrl+F. An "Auto-scroll" switch keeps the view at the end or holds it in place.
- New: Every SSH host in the sidebar has a "File view (SFTP)" entry that opens the file view without a terminal session; the host menu still works. The container shell can be opened as a tab directly from the dock.
- Fixed: The log area grows when the dock is dragged larger; the hint for dropping a .term file disappears after a drop on the file view or the vault tree; a shell or log tab opened from the row menu stays in front; file tabs show the files icon.
- Security: Content Security Policy and deny-by-default permissions for every window; the main process accepts privileged IPC calls only from registered windows.
- New (development): Sync and remote-access lab hardened: devices enroll with Ed25519 keys and invite codes, vault keys rotate in epochs, the session channel runs over Noise XX, and the server limits requests per source. Screen sharing runs in an isolated window without access to the vault, SSH or Kubernetes, only after a typed fingerprint and native consent; Shellherd and RDP windows are excluded from capture on Windows. Still only in unpacked development builds.

## [0.32.0] – 2026-11-07

- New: Kubernetes clusters can be set up without SSH: access "Direct" with a pasted kubeconfig (stored encrypted in the vault) or a file on this computer, with a context list and visible consent for login programs (`exec`) from pasted kubeconfigs. Older versions do not open a vault containing a direct cluster entry.
- Security: `token-file` in kubeconfigs is now refused for every access type, including SSH. Direct access also refuses `auth-provider`, `proxy-url`, `insecure-skip-tls-verify` and UNC or device paths; the AI assistant masks tokens, passwords and client keys of pasted kubeconfigs.
- New (development): Self-hosted storage and rendezvous server as a hardened Docker container (unprivileged, read-only root filesystem) with setup, password rotation, backup and restore. It stores only a password hash and encrypted vault versions; sign-ins can be extended for up to 12 hours. See server/README.md.
- New (development): First remote-access milestone: view the screen of another Shellherd device on the same network, directly and encrypted over WebRTC, only after a fingerprint comparison and consent on the target device, with a persistent sharing bar. Only in unpacked development builds with SHELLHERD_REMOTE_LAB=1, separate from the sync lab; no remote control and no independent security review. Packaged releases do not include these screens.

## [0.31.0] – 2026-10-30

- New: Linux x86_64 with a DEB for Ubuntu/Debian and a portable AppImage. Windows continues to receive setup and portable EXEs. Packages are built and tested on Windows and Linux; Linux packages include Electron and native modules.
- New: Local Bash, Zsh and Fish terminals on Linux, SSH agents through SSH_AUTH_SOCK, desktop integration and remote text editing with an installed graphical editor. Embedded RDP and Windows Hello remain Windows features; transferred vaults can be opened with their password.
- New: A customizable SSH terminal toolbar replaces the workflow palette. Command buttons and dynamic displays apply to one connection or all SSH connections. Insert or execute mode, optional confirmation, icons, colors, ordering and JSON value mappings are encrypted in the vault. Previous workflow data is retained in the vault but is not automatically converted to toolbar items.
- New: Background commands provide dynamic displays as JSON, on click or at an interval. Pick scripts through the remote file browser; Tab completes command paths. CPU and RAM example scripts and setup instructions are included under examples/toolbar and in the README.
- New: Linux and Windows installation and update scripts verify downloads against SHA256SUMS. A release contains both Windows EXEs, AppImage, DEB, install.sh, install.ps1 and checksums; publication waits for successful builds on both platforms.
- Docs: README for 0.31.0 with new screenshots from the running app, platform limitations, installation, updates and release instructions through a separate branch → staging → main. An already published version still does not produce a second release.

## [0.30.0] – 2026-10-25

- New: Argo CD and Harbor in the cluster tab. With the Argo CD and Harbor addresses in the cluster entry, `Open in Argo CD` and `Open in Harbor` open the app or the image in your browser, for pods the running artifact. Shellherd recognizes objects managed by Argo CD by the tracking annotation or the `argocd.argoproj.io/instance` label.
- New: scaling, suspending, resuming and deleting a job on objects managed by Argo CD say in the confirmation whether Argo CD reverts the change through self-heal, with the app's sync and health status.
- Security: Shellherd only reads for this (`get` on the Application) and triggers nothing in Argo CD or Harbor. Links only go to the https addresses you entered; labels, annotations and image names from the cluster never decide the host.

## [0.29.0] – 2026-10-25

- New: AI analysis in the cluster tab. Right-click a pod, workload, job or event → `Analyze with AI`; for pod problems also `Analyze` in the red bar. Shellherd collects status, events, the latest log lines (also of the previous container) and the spec and shows what goes out before sending. The AI assistant then explains the likely cause.
- Security: the analysis only reads and runs nothing. Suggested commands have no button, changing ones are marked as such. Shellherd never reads Secrets, references to them stay references, and masking is always on for analyses.

## [0.28.0] – 2026-10-25

- New: logs of all pods. Right-click a Deployment, StatefulSet, DaemonSet, Job or Service → `Logs of all pods` shows the logs of all its containers together in the bottom panel, sorted by time and with a colored `pod/container` prefix. With `Filter`, container chips to hide sources and `Follow`; new pods of a rollout join by themselves.
- New: permission pre-check. Actions the Kubernetes account may not run (restart, scale, delete, cordon, shell, logs, port forward and more) are grayed out in the context menu up front and name the missing permission. Shellherd asks for the permissions once per namespace without changing anything in the cluster; if the cluster cannot answer, everything stays as before.

## [0.27.0] – 2026-10-25

- New: Port forwards to pods and services. Right-click in the cluster tab → `Forward port…` picks the port and the local port. The “Port forwards” bar at the bottom of the cluster tab lists them with `Open in browser`, `Copy address` and `Stop`. A service goes to a ready pod and finds the next one by itself after a rollout.
- Security: Port forwards listen on 127.0.0.1 only, live only as long as their cluster tab and are never saved. Shellherd changes nothing in the cluster for them, so “Read-only” allows them too. They need the `create` permission on `pods/portforward`.

## [0.26.0] – 2026-10-25

- New: Windows Hello. Settings → Vault → `Unlock with Windows Hello (PIN, face or fingerprint)` turns it on per vault and device. Afterwards `Unlock with Windows Hello` unlocks the lock screen, also after the automatic lock, and `Open with Windows Hello` opens the file in `Open vault`, also after a restart. The password keeps working.
- Security: Shellherd never stores the password for this, but the vault key, encrypted with a key that only a Windows Hello signature creates (with a TPM in the security chip). A replaced vault file or a newly set up Windows Hello makes it invalid; `×` under `Recently used` deletes it.

## [0.25.0] – 2026-10-25

- Security: The AI assistant masks secrets before anything goes to the provider: passwords, passphrases and API keys from the vault, private keys, `password=` and `secret:` values, passwords in addresses, Bearer and Basic headers, keys from AWS, GitHub, GitLab, Slack, Stripe, npm, OpenAI, Anthropic, Google and Azure, passwords in `.netrc` and `ConvertTo-SecureString`, JWTs and the data of Kubernetes secrets. The same value keeps the same placeholder in the history (`[SECRET_1]`); Shellherd never puts real values back into answers or commands.
- New: Below the question, the assistant shows how many sensitive values were masked. Commands with a placeholder carry a hint. Masking is on for every provider, local models included, and can be switched off per provider.
- Fixed: The assistant reads wrapped terminal lines as one line and cuts long output only at line boundaries.

## [0.24.0] – 2026-10-25

- New: Settings → Connections → `Manage server keys` lists all confirmed and imported server keys with SHA-256 fingerprint, with search and `Remove`. An intended key change can thus be accepted.
- New: Import from OpenSSH `known_hosts`, also with hashed names, `[host]:port` and several key types. `@revoked` is respected, `@cert-authority` and patterns are skipped. The import never changes keys confirmed in Shellherd.
- Security: While locked, all Shellherd windows are excluded from screen captures and screen sharing.
- Security: Shellherd opens vault files only from the file dialog, Explorer, `Recently used` or by dragging from a local drive. Network paths from other sources are refused.

## [0.23.0] – 2026-10-25

- New: Path field in the file view with `Ctrl+L`, also via ⚙ → `Go to…`; the double-click works as before. It understands `~`, paths from the current folder and locally `/` instead of `\`. Errors such as “The file or folder was not found.” or “This is not a folder.” appear at the field; the previous folder stays.
- New: Filter by name with `Ctrl+F` in the file list, separately per side. It checks “contains”, ignoring upper and lower case, and ends when the folder changes. Copy, move, delete and `Ctrl+A` act only on visible entries.
- New: ⚙ → `Hide hidden files/Show hidden files`, per side, for names starting with a dot. The default stays: show everything. The footer counts the hidden entries.
- Security: The local file view no longer opens device paths (`\\?\`, `\\.\`).

## [0.22.0] – 2026-10-25

- New: `Open vault` shows the up to eight most recently used vault files with date and folder. One click selects a file; missing files are marked and can be removed from the list with `×`. Only paths and times are stored in `settings.json`, never contents.
- New: Light theme. Settings → General → `Appearance` offers `System`, `Dark` and `Light`; the default stays `Dark`. The change applies at once in all windows, including window frames and Windows dialogs; in the light terminal Shellherd raises colors that are too pale to a readable contrast.
- Docs: chapter “Workflows” in the manual (palette, placeholders, managing, taking over from the assistant).

## [0.21.0] – 2026-10-24

- New: Import connections from OpenSSH (`~/.ssh/config`, choose the file), PuTTY and WinSCP (sessions from the Windows registry, not from a portable `WinSCP.ini`) and mRemoteNG (`confCons.xml`, choose the file). Find it under `New` → `Import` and on the welcome page. A preview shows all connections found with checkboxes before anything is saved. Existing connections stay unchanged. Reading runs apart from the rest of the app and stops after 5 seconds, so a damaged file cannot block Shellherd.
- New: Host, port, user name, key path, port forwards and the folders of WinSCP and mRemoteNG are imported. Passwords, passphrases and key contents are not: key files are never opened, only their path is stored. Enter the password once in the form. WinSCP sessions with SCP come in as SFTP; sessions of other protocols (such as FTP, Telnet or VNC) are left out. PuTTY keys (`.ppk`) get a hint, because Shellherd reads only format 2 with RSA. RDP connections from mRemoteNG arrive as remote desktop connections with a domain, without a password.
- New: Duplicates, that is connections with the same host, port and user name as an existing SSH or SFTP connection (RDP is compared with RDP), are marked and unchecked in advance. A jump host is imported only if it is exactly one hop to another entry of the same source and is selected too; WinSCP and mRemoteNG import no jump host. Port forwards do not start automatically after the import, only by click.
- New: The target folder is by default a new folder “OpenSSH import”, “PuTTY import”, “WinSCP import” or “mRemoteNG import” at the top level. You can also choose an existing folder or the top level. A new import folder can be taken back with one delete.
- New: Update notice. At most once a day, after unlocking, Shellherd asks GitHub for the latest version and shows it in the status bar. There you open the release notes or skip this version. The notice is on by default and can be switched off under Settings → General. Only the request to GitHub is sent, with your IP address and the Shellherd version, nothing from the vault. There is no automatic update; you install updates yourself.

## [0.20.0] – 2026-10-24

- New: Search in the terminal with `Ctrl+Shift+F`. `Enter` finds the next match, `Shift+Enter` the previous one, `Esc` closes the search. Upper and lower case do not matter. Matches are highlighted by the selection and are not copied to the clipboard. The terminals in the container and cluster docks have no search; there `Ctrl+Shift+F` goes to the terminal.
- New: Links in the terminal open in the browser with `Ctrl+click`. Only `http` and `https` addresses up to 2048 characters are allowed, without user name and password. Everything else stays text. Hovering over a link shows a hint in the terminal.
- New: Tab shortcuts in the focused pane: `Ctrl+Tab` and `Ctrl+Shift+Tab` switch the tab, `Ctrl+Shift+T` opens the connection picker, `Ctrl+Shift+W` closes the active tab with the usual confirmation. `Ctrl+F`, `Ctrl+T` and `Ctrl+W` stay with the shell (one character forward, swap characters, delete word), which is why the Shift variants are used.
- New: Settings → Terminal (after unlocking) for font, font size (8 to 32 pixels, default 14), scrollback (1,000 to 50,000 lines, default 5,000), cursor shape and blinking. The values apply at once to all open terminals of the vault; a smaller scrollback trims open terminals.
- New: When closed, the main window remembers its size, position and maximized state in `settings.json`, not in the vault. The next start restores them if the place is still visible. A window closed while minimized keeps the saved position.
- New: A tab whose terminal is not visible shows a ring after its name when new output arrives; the name turns bold and light. As soon as the tab becomes visible, the mark disappears.
- New: Input to all panes, in the pane header menu (from two panes). What you type goes to all connected SSH and local terminals of the shown view. Containers, pods, RDP, SFTP, clusters and the welcome page stay out. The panes show a warning line and the button “To all”, which stops the input. It ends when you switch views, and also when fewer than two terminals remain.
- Note: Older Shellherd versions remove the terminal settings when saving.

## [0.19.0] – 2026-10-24

- New: Servers that ask questions during sign-in (one-time code, PIN, second password, 2FA) open a "Sign in to …" dialog. If the server asks only for the password, Shellherd enters the stored password once automatically. Answers are never stored.
- New: Jump host for SSH and SFTP connections (exactly one hop). Shellherd connects to the jump host first and continues from there, in the terminal, the file view, containers, clusters and the connection test. Choose it under "More options".
- New: Port forwards on SSH connections: local (-L), remote (-R) and SOCKS proxy (-D). Local and SOCKS listen on 127.0.0.1 only. The "Port forwards" bar below the terminal starts and stops them; a port forward runs in only one tab at a time across the app. Changes apply from the next connection.
- Older Shellherd versions remove jump hosts and port forwards when saving.

## [0.18.1] – 2026-10-22

- The installer is about 14 MB smaller. The package ships only the German and English Chromium locale packs and no longer carries sourcemaps, TypeScript sources or duplicated UI libraries.

## [0.18.0] – 2026-10-21

- New: Canceled or failed transfers can be resumed with Resume from where they stopped, also after Reconnect. A leftover partial file is reused when the same file is transferred again and it matches the source.
- Cancel now keeps the partial file, Discard partial file deletes it (local files go to the recycle bin). Auto-upload still cleans up its own partial files.
- Transfers now keep many requests in flight instead of one at a time and copy up to four files of a folder in parallel. Over the internet they are many times faster.
- New: Verify compares the SHA-256 checksum of every file locally and on the server after a resumed transfer.
- New: Right-clicking a tab offers Rename. The name applies to the tab only, not to the saved connection.
- Removed: Connect without start commands from the tab menu.

## [0.17.0] – 2026-10-21

- New: In the file view, typing a letter jumps to the next entry that starts with it. Typing quickly builds a name prefix; the same letter again moves to the next match. This works on the local and the server side.
- New: Transfers show their speed (e.g. 12 MB/s) next to the progress after the first second.

## [0.16.0] – 2026-10-21

- New: SSH connections can become root after login (sudo -i). With password login, Shellherd answers the sudo prompt once with the stored password; with a key or agent, sudo asks in the terminal if NOPASSWD is not set up.
- New: Start commands per SSH connection, one line per command. They are typed after login, visible and in the shell history.
- New: Right-clicking an SSH tab offers Connect without start commands. This connects once without the root shell and without start commands.
- Older Shellherd versions remove these settings when saving.

## [0.15.0] – 2026-10-21

- New: Locking no longer disconnects. A lock screen covers the window; sessions and tabs keep running and are back after unlocking. New connections and Reconnect work only after unlocking. The credentials of open sessions stay in memory.
- New: Detached windows lock too and show their own lock screen; you unlock in the main window. The automatic lock no longer closes detached windows.
- New: On the lock screen, Other vault file switches the file after a confirmation and disconnects all sessions.
- The lock button locks without a confirmation.
- New: The welcome page is a tab. It appears when a vault opens, can be reopened from the + menu (Welcome page) and can only be closed.
- Without tabs, the stage shows the empty area instead of the welcome page.
- The local command prompt is now called cmd (local).

## [0.14.0] – 2026-10-21

- New: The vault locks automatically. `Lock automatically after … minutes without input` under Settings → Vault counts mouse and keyboard in all Shellherd windows; terminal output does not count. All sessions are disconnected, detached windows closed, and the start card names the reason. Unsaved input in the connection form is lost.
- Existing vaults now lock after 15 minutes without input (the value was already stored but had no effect). `0` turns the lock off.
- With a connected RDP session, any input on the computer counts, because the RDP window bypasses Shellherd.
- New: Settings → Connections with idle disconnect (default: never), keepalive interval and misses, and connection timeout. The values apply to SSH and SFTP, including containers and clusters over SSH, from the next connection.
- New: Under `More options` of an SSH or SFTP connection, the four values can be overridden one by one.
- New: After an idle disconnect, the disconnected bar shows “idle timeout”. Local shells, RDP and cluster views have no idle limit; a file view with a transfer, auto-upload or an open edit does not disconnect.
- Note: The connection timeout keeps running during the host key prompt; with a short value, accept new keys through `Test connection`. An older Shellherd removes the new values when saving the vault.

## [0.13.0] – 2026-10-20

- New: Auto-upload in the file view. A local folder is mirrored into a server folder while the file view is open; set up from the gear ⚙ in the local pane (`Auto-upload`). The binding is stored in the vault and starts by itself.
- Auto-upload only uploads local → server and never deletes on the server. A file that is newer there is skipped; `Overwrite anyway` replaces it.
- Excludes are patterns as in `.gitignore` (e.g. `node_modules/`, `*.log`, `/build/`), set when setting up and editable later. The defaults do not exclude `.env` and keys.
- After a lost connection, `Reconnect` catches up on missed changes; setting up and editing work in the main window only.

## [0.12.1] – 2026-10-20

- Fixed: Downloads from the file view only land in the chosen target folder; names Windows cannot store (`\`, `:`, device names, trailing dot or space) are skipped or rejected with a message.
- Fixed: When overwriting, the old file is kept until the new one has arrived completely.
- Fixed: Uploaded files keep their permissions when overwritten; new files get 0644 instead of 0666.
- Changed: `Edit` opens only text, configuration and source files in the default program; scripts and everything else open in Notepad, locally too.
- Changed: The AI assistant no longer types commands itself; `Type in` writes the suggestion to the input line.
- Fixed: The vault file is written to disk before it is renamed; saving while locking no longer returns a wrong result; after `.term` is appended, Shellherd remembers the new path.
- Fixed: Failed RDP connections show the error instead of staying on “Connecting”.
- Fixed: Moving a view to another window leaves no session behind when one of them has just ended.
- Fixed: The cluster view shows only the events of the selected object; the kubeconfig search works despite a login banner; the pod terminal names the cause.
- Fixed: The connection test waits while the host key dialog is open; the language setting reports when it cannot be saved.
- Fixed: Numbers in messages follow the language (e.g. “1,000 skipped”); the drag preview in other windows also disappears when the view is closed during the drag.

## [0.12.0] – 2026-10-19

- Shellherd is now available in German and English. It follows the Windows display language by default; “Language” in Settings (gear in the header, `Ctrl+,`, also on the start card) switches between System, Deutsch and English. The change applies to all windows at once, and open sessions keep running.
- New “Settings” dialog: the language, the `.term` file association, the question before disconnecting running sessions (per vault, previously without a switch) and the entry to the AI providers in one place.
- Error messages, dialogs, window titles and the AI assistant follow the selected language; the assistant answers in that language.
- Dates, numbers, file sizes, sorting and search follow the language. The “Describe” output in the cluster view now uses English field names like `kubectl describe`.
- The installer shows its texts in German or English to match the Windows language. Release notes and the manual are available in both languages (`docs/manual.md`).

## [0.11.0] – 2026-10-19

- New color scheme “Bernese Copper”: the accent is now copper instead of cyan, matching the Shellherd mark. Surfaces and text are a touch warmer; copper is used only for focus, selection and actions, and yellow, green and red only for states.
- Connecting in steps: if connecting takes longer than 0.4 seconds, the terminal shows “Reaching server”, “Checking server key”, “Signing in” and “Opening shell” with the time per step and a hint when the server answers slowly. `Esc` cancels.
- Understandable connection errors: a card in the terminal names the cause and the next step (sign-in rejected, server not responding, server key changed and more) and offers `Edit connection`, `Reconnect` or `Copy fingerprint`; `Details` shows the raw text.
- Disconnected sessions: the output stays in place, a bar shows how long ago the disconnect happened, and `Reconnect` (`Enter`) starts over. This also applies to RDP and the file view.
- Notices at the bottom right come in three levels: errors stay until you close them, info and success notices disappear after 5 and 3 seconds (a bar shows the time left). Error messages appear right at the field or in the area instead of only at the top of the window.
- Save buttons show “Saving…” and “Saved” without changing their width. Write errors of the vault file name the reason (read-only, locked, folder missing, drive full).
- Cluster view: the table stays readable while reconnecting. A status bar shows “Live” with the age of the data, while reconnecting the host and the attempt, and afterwards “Reconnected via <host>”. Actions are locked until then.
- Container view: while an action runs, the status cell shows the target state (“stopping”, “restarting”) instead of fading the row.
- Consistent texts: prompts without “please”, “…” as a single character, one status vocabulary for tabs, terminal, RDP and file view. Status dots have the same size everywhere, and arrows on banners and docks are icons instead of text characters.
- If connecting is waiting for you to confirm the server key, the card says so instead of warning about a slow connection.
- Fixed: release notes show `keys` and buttons as code instead of raw backticks; the dot in notices sits at the height of the title; “Details” in the error card no longer changes its width; checkboxes and radio buttons in forms have their normal size again.

## [0.10.0] – 2026-10-19

- First public release on GitHub: installer (`Shellherd-Setup-0.10.0.exe`) and portable version (`Shellherd-Portable-0.10.0.exe`) for Windows x64, MIT license.
- Terminus is now called Shellherd: new app icon in the window, taskbar, header and start card, new name in all texts. Vault files (`.term`, older `.terminus`) and their format stay unchanged.
- Settings migrate automatically on first start: known SSH host keys and the last opened vault file are taken over from the old Terminus folder; the old folder stays in place.
- File association: “Open with Shellherd” replaces the old entry the next time you associate; `.term` shows the Shellherd icon in Explorer.
- The RDP helper is now called `Shellherd.RdpHost.exe`; the developer switches are `SHELLHERD_RDP_DEBUG`, `SHELLHERD_RDP_MODE` and `SHELLHERD_RDP_SMARTSIZE`.
- Local interface preferences (selected AI provider, assistant open, release notes already seen) start over once after the move.

## [0.9.0] – 2026-10-18

- Container view for Docker and Podman, per SSH connection and for “This computer”: right-click → “Open container view” (locally “Open local container view”). Tabs for containers, images, volumes and networks with column filters, chips, grouping, sorting, context menus and keyboard shortcuts; filters and grouping apply per tab. The list refreshes every 10 seconds while the tab is visible, and with `F5`.
- Dock with logs, shell and inspect; inspect masks env values with sensitive names. Starting runs without confirmation, stopping, restarting and removing ask first, and removing requires typing the name.
- Container views of SSH hosts are saved in workspaces.
- Sidebar: under SSH connections and “This computer”, the entries “Docker view” and “Podman view” (only for installed runtimes) replace the container lists. One click opens the view or focuses the open tab; “Open Docker view” in the context menu opens another one. The tabs are fixed to their runtime and are saved with it in the workspace. Proxmox guests stay unchanged.
- Container view: with `sudo` in password mode, each poll now signs in only once, and the four lists run in a single command. A fixed Docker or Podman tab shows an error when the runtime is missing instead of querying the other runtime in the background. Inspect also masks secrets behind other entries on the same line in unparsable output.
- Consistent look: colors, shadows and layers come from a shared design system. Dialogs, the connection picker and the workspace and layout menus fade in briefly, and buttons give slightly when clicked. If Windows animation effects are turned off, only the fade-in remains. The help in the cluster and container views now sits above the header.
- Error messages appear as a notice at the bottom right and no longer shift the terminal. Bars, buttons, font sizes and spacing follow a fixed scale; the chip bar and pane headers are more compact.

## [0.8.0] – 2026-10-18

- Kubernetes table with column filters: text (contains), selection for namespace, status, type, node and roles, numbers (`>3`, `<=5`, `3`) and age (`<10m`, `>1h`, `<2d`). `/` jumps to the name filter (events: message), `F` resets all filters of the tab.
- “Group by” (e.g. namespace, node, status, owner) with collapsible groups; filters and grouping are kept per tab and in the workspace.
- The command line at the top right (`/` search and `:` commands such as `:ns`, `:filter`, `:status`) is gone. Namespaces without pods are reachable through “all” and the namespace filter. Text filters from the context menu (e.g. `app=api`) appear as a “Filter” chip.
- The last opened vault file is preselected on start.
- A cluster tab without a configured namespace starts with all namespaces.

## [0.7.0] – 2026-10-18

- Kubernetes search: multiple terms (AND), `"phrase"`, `!exclusion`, `key=value` and `key!=value` for labels, `field:value` qualifiers and number comparisons (`restarts>3`, `count>=5`); the help (`?`) lists syntax and qualifiers per tab.
- Chip bar with status filters and counts per tab; `w` shows only notable items, `F` resets search and chips, `:filter` and `:status` set them by command, and the context menu offers “Show only <filter>”. Search and chips are kept per tab.
- Jobs show their status, pods also Evicted and Unknown, nodes a hint under pressure.
- Events are sorted by “Last seen” descending by default.

## [0.6.0] – 2026-10-16

- Kubernetes context menus: right-click and `Shift+F10` on rows, containers, node tiles, problems, column headers, the bottom area and the background of the cluster tab.
- Copy (name, namespace, `kubectl` commands, YAML, describe) and jumps to owner, node, namespace and involved object; “Open SSH connection” finds the matching vault connection for the node.
- New actions with confirmation: resume, suspend and run a CronJob now, cordon and uncordon a node; `drain` only as a copyable command.

## [0.5.0] – 2026-10-16

- Kubernetes clusters (stage 1): setup from an SSH connection (“Set up as Kubernetes cluster…”), access through an SSH tunnel with failover across further access hosts; cluster tab with a live table for nodes, workloads, pods and events, drill-down, logs, shell, YAML, describe, restart, scale and delete with confirmation; production and read-only mode.

## [0.4.0] – 2026-10-15

- Disable connections (right-click → “Disable”): grayed out, cannot be opened and are skipped by “Connect all” and in workspaces; credentials are kept.

## [0.3.0] – 2026-10-14

- Containers and VMs under SSH connections: Docker, Podman and Proxmox (LXC/VMs) are detected on expanding; nothing needs to be installed on the server.
- Shell in containers and LXC by double-click, follow logs, start/stop/restart; serial console for Proxmox VMs.
- Local Docker Desktop or Podman under “This computer”.
- Option “Run container commands with sudo” (sudo -n) per SSH connection.

## [0.2.0] – 2026-10-14

- Remote desktop (RDP) right in the tab, without additional installation, with key combinations such as Ctrl+Alt+Del.
- Local PowerShell and Command Prompt as a connection type.
- SFTP file browser in WinSCP style: this computer on the left, the server on the right, a queue and a prompt for existing files.
- Edit server files (default program or Notepad); every save uploads automatically.
- Create new files and folders, change permissions (chmod), open files of an SSH connection.
- Undock tabs and whole views into their own windows and dock them back.
- Views combine several panes; workspaces save all views and windows.
- AI assistant next to SSH, PowerShell and CMD tabs (Ctrl+Shift+K): reads the terminal, explains, types commands into the input line without running them, and then interprets the output.
- Freely selectable AI provider: OpenAI-compatible (also Ollama, LM Studio, internal gateways), Azure AI Foundry, Anthropic and Google Gemini; keys encrypted in the vault.
- Workflows: saved commands with placeholders, searched via the palette (Ctrl+Shift+Space) and typed in without running them.
- AI CLIs as a tab: Claude Code, Codex CLI, Gemini CLI or a custom command, started in the selected project folder.
- Test a connection before it is saved.
- Move connections and folders by drag and drop; right-click a folder → “Connect all”.
- Welcome page instead of an empty form on start.
- Vault files are now called `.term` and open with a double-click in Windows; `.terminus` files keep working.
- Undocked windows disconnect their connections when closed.
- Vault format 2 with automatic migration and an encrypted backup of the old file.

## [0.0.1] – 2026-09-18

- First version: encrypted vault, SSH terminals, folders, split panes and workspaces.

<div align="center">

<img src="resources/icon.png" width="112" alt="Shellherd logo">

# Shellherd

**A local, encrypted connection manager for SSH, RDP, containers and Kubernetes.**

[![Release](https://img.shields.io/github/v/release/pelmenipower/Shellherd?sort=semver)](https://github.com/pelmenipower/Shellherd/releases/latest)
[![CI](https://github.com/pelmenipower/Shellherd/actions/workflows/ci.yml/badge.svg)](https://github.com/pelmenipower/Shellherd/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20x64-0078D6)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

[**Download**](https://github.com/pelmenipower/Shellherd/releases/latest) · [Changelog](CHANGELOG.en.md) · [Änderungen (German)](CHANGELOG.md) · [User guide (English)](docs/manual.md) · [Handbuch (German)](docs/handbuch.md)

</div>

<p align="center">
  <img src="docs/images/screenshot-terminals.png" alt="Shellherd 0.31 on Linux with SSH sessions, a customizable terminal toolbar and the connection tree" width="100%">
</p>

Shellherd keeps all your servers, desktops and clusters in one window. Connections and their credentials live in a single encrypted vault file (`.term`) that you can carry around, back up or keep in sync – no account and no cloud service required.

## New in 0.46.0

**Sync names the missing version:** a server can require a minimum app version (`SHELLHERD_SERVER_MIN_CLIENT`), and an app that is too old says which version it needs. A new app reports a server that is too old with the image version it needs. A state saved by another device that this version cannot read, or a newer vault, is reported with the required version instead of a vague error.

Recent releases also brought:

- **0.45** – sync keeps vault fields from newer versions: a device accepts states with fields it does not know yet and keeps them when it saves and syncs.
- **0.44** – “Close view with connections” ends all sessions of a view with at most one prompt.
- **0.43** – a workspace switcher with one active workspace, “changed” marker, Save / Save as, a guard before switching, a manager to rename, duplicate and delete, workspace colors and the connections of each workspace at a glance.
- **0.42** – folders with their own icon (20 to choose from) and color.
- **0.41** – several users per sync server: setup code for the first admin, invitation links and a Team tab in the settings.
- **0.40** – a tabbed connection editor with Delete in the action bar.

See the [full changelog](CHANGELOG.en.md).

## Features

- **SSH terminals** – up to 16 sessions as tabs, password, private key (with passphrase) or SSH agent, verified host keys. Two-factor sign-in prompts and one jump host per connection are supported.
- **Connection tree** – a grouped right-click menu with a configurable bar and double-click per connection type, settings in tabs. Folders get their own icon (20 to choose from) and color.
- **Tabbed connection editor** – name on top, then tabs for connection, session, forwards, cluster and general, each type showing only what it needs; errors jump to the field in its tab, and Delete sits in the bar.
- **Port forwards** – local, remote and SOCKS forwards per SSH connection, started and stopped from the terminal tab.
- **Root shell and start commands** – per SSH connection, become root with `sudo -i` after login and type start commands, one line each.
- **Split views and workspaces** – drag tabs into up to four panes, rename tabs and views, save the layout as a named workspace, switch between workspaces and manage them in one place.
- **Remote Desktop (RDP, Windows)** – embedded in a tab, no extra install, including shortcuts like Ctrl+Alt+Del.
- **SFTP file browser** – two-pane, WinSCP style (go to path, filter, hide dotfiles), with a transfer queue, edit-and-upload for remote files and Auto-Upload that mirrors a local folder to the server while the view is open. Every SSH host in the sidebar has an **SFTP** entry that opens it without a terminal session. Transfers keep many requests in flight, resume where they stopped and can be verified by SHA-256 checksum. Edit remote files in a local text editor; remote scripts are opened as text.
- **Docker and Podman** – a container view per SSH host or for the local machine: containers, images, volumes and networks with filters, logs, shell and inspect; logs and shell also open as tabs of their own.
- **Proxmox** – LXC containers and VMs under their host, with shell, serial console and power actions.
- **Kubernetes** – live nodes, workloads, pods and events through an existing SSH connection or directly from a pasted or local kubeconfig. Inspect YAML, describe resources, open shells, stream merged workload logs and forward pod or service ports to 127.0.0.1. RBAC pre-checks disable forbidden actions; production changes require typing the resource name.
- **Cluster diagnosis and GitOps links** – preview a read-only AI analysis of failing resources with masking always enabled and no Secrets read. Open matching resources in Argo CD or Harbor, and see a self-heal warning before changing an Argo CD managed resource.
- **German and English UI** – follows the system language by default; switch any time without a restart. Dates, numbers and sorting follow the language too.
- **Lock screen** – lock by hand or automatically after a set time without input; sessions keep running behind it and are back after unlocking. Idle disconnect, keepalive and connection timeout are set per vault and can be overridden per connection.
- **Settings in one place** – gear in the header or `Ctrl+,`: language, light or dark appearance, Windows `.term` file association, confirmation before disconnecting, auto-lock, connection timeouts and the AI providers.
- **SSH terminal toolbar** – customizable command buttons and JSON-driven dynamic displays, scoped to one connection or all SSH connections. Choose insert/execute mode, optional confirmation, icons, colors and exact value mappings. [CPU/RAM examples](#cpu-and-ram-toolbar-examples).
- **Terminal comfort** – search in the terminal with `Ctrl+Shift+F`, links opened with Ctrl+click (http and https only), tab shortcuts, a mark on background tabs with new output, input to all panes, and font, scrollback and cursor settings.
- **Log viewer** – search container and pod logs with match count, case, whole-word and regex options, and turn auto-scroll off per log with a checkbox.
- **Vault sync with your own server (beta)** – switch it on in the settings, then keep each vault local or sync it with a server you run with one installer command (HTTPS through Caddy). A server can have several users (company network): the first account is created with a setup code, admins invite colleagues with a link under Settings → Team, and every user's data stays separate. A server vault keeps a local copy and works offline; no independent security review. See the [manual](docs/manual.md).
- **Local shells** – PowerShell and CMD on Windows; automatically detected Bash, Zsh and Fish on Linux.
- **Import** – connections from OpenSSH (`~/.ssh/config`), PuTTY, WinSCP and mRemoteNG, shown as a preview with checkboxes before anything is saved. mRemoteNG files can be encrypted (master password prompt, folder inheritance), and passwords are imported only on an explicit opt-in, stored encrypted in the vault; for the other sources they are never imported. Key files stay where they are and only their path is stored.
- **AI assistant** (optional) – reads the terminal, explains output and suggests the next command. Nothing reaches the terminal until you click **Type in**, and nothing runs until you press Enter. Works with OpenAI-compatible endpoints (including Ollama and LM Studio), Azure AI Foundry, Anthropic and Google Gemini.

## Screenshots

Captured from Shellherd 0.31.0 running on Linux with a synthetic vault and local demo services. CPU/RAM status values are simulated; screenshots contain no real infrastructure or credentials. [Reproduce the gallery](docs/images/README.md).

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshot-terminals-light.png" alt="Two SSH terminals with command buttons and CPU/RAM status displays in the light theme"></td>
    <td width="50%"><img src="docs/images/screenshot-toolbar.png" alt="Toolbar editor with a background JSON command, remote script picker and refresh interval"></td>
  </tr>
  <tr>
    <td align="center"><sub>Light theme, root shell and shared SSH toolbar</sub></td>
    <td align="center"><sub>Configure commands and dynamic displays per vault or connection</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/screenshot-kubernetes.png" alt="Kubernetes view of a production cluster: node tiles with CPU and RAM, a problem banner and the pod table" width="100%">
</p>
<p align="center"><sub>Kubernetes: live nodes, workloads and pods; production clusters are clearly marked</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshot-sftp.png" alt="Two-pane SFTP file browser with a local folder on the left and the remote home directory on the right"></td>
    <td width="50%"><img src="docs/images/screenshot-containers.png" alt="Container view of an SSH host with six Docker containers, their images, ports and Compose project"></td>
  </tr>
  <tr>
    <td align="center"><sub>SFTP file browser: local folder and server side by side</sub></td>
    <td align="center"><sub>Docker containers per SSH host</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screenshot-settings.png" alt="Linux settings with language, appearance and platform-specific options"></td>
    <td width="50%"><img src="docs/images/screenshot-assistant.png" alt="AI assistant panel next to a terminal, suggesting a command with buttons to type it in or copy it"></td>
  </tr>
  <tr>
    <td align="center"><sub>Settings in one place</sub></td>
    <td align="center"><sub>AI assistant: explains output and suggests the next command, nothing runs on its own</sub></td>
  </tr>
</table>

## Installation

Download the latest version from the [releases page](https://github.com/pelmenipower/Shellherd/releases/latest):

| File | Use it when |
|---|---|
| `Shellherd-Setup-x.y.z.exe` | You want a normal installation with Start menu entry. No admin rights needed. |
| `Shellherd-Portable-x.y.z.exe` | You want to run Shellherd without installing it, e.g. from a USB stick. |
| `Shellherd-x.y.z-amd64.deb` | You use Ubuntu/Debian and want desktop integration and dependency installation. |
| `Shellherd-x.y.z-x86_64.AppImage` | You want the portable Linux build; see the sandbox requirements below. |

Windows files are signed through the [SignPath Foundation](https://signpath.org) once the project has been approved there; until then they are unsigned and Windows SmartScreen may warn on first start (choose **More info → Run anyway**). Each release carries `SHA256SUMS`, its Sigstore bundle `SHA256SUMS.sigstore.json` and a GitHub build attestation. The release notes state whether the Windows files of that release are signed; see [Verify a download](#verify-a-download) and [Code signing policy](#code-signing-policy).

**Supported platforms:** Windows 10/11 x64 and Linux x86_64 (Ubuntu 22.04/24.04 or newer with a graphical desktop). Linux packages include Electron and their native modules; end users do not need Node.js. Linux packages and the installation scripts are included starting with 0.31.0; older releases may contain only Windows executables.

### Windows installation

The setup EXE installs Shellherd for the current user and adds a Start menu entry. For releases from 0.31.0 onward, you can also paste this into **PowerShell**:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://github.com/pelmenipower/Shellherd/releases/latest/download/install.ps1')))
```

The script downloads the latest setup EXE, verifies it against the release's `SHA256SUMS` (and the Sigstore signature of that file if `cosign` is installed), checks the Authenticode signature of the setup, and opens the normal setup wizard. A setup that is unsigned (a release from before signing) is reported with a note; an invalid signature stops the installation. It requires Windows 10/11 x64 and PowerShell 5.1 or newer. No Node.js or administrator PowerShell session is needed. It does not change your execution policy or bypass SmartScreen.

To inspect the script first, download `install.ps1` from the release and open it in a text editor. A downloaded script can be run with a process-only execution-policy override:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Optional: `-Version 0.31.0` selects a published version, `-Silent` runs the setup without its wizard, and `-InstallerPath .\Shellherd-Setup-0.31.0.exe` uses a trusted local build. Local EXEs are supplied by you and are not checked against release checksums.

**Availability:** The online installation commands require a published release of **0.31.0 or later** with the scripts, `SHA256SUMS` and matching packages. Preparing or merging a release branch alone does not publish these files; the Release workflow must finish successfully on `main`. Until then, use a local installer or an existing Windows download.

### Linux installation

For a published release of 0.31.0 or later, install the Linux DEB with:

```bash
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install.sh | bash
```

The script downloads the DEB, verifies its SHA-256 checksum (and the Sigstore signature of `SHA256SUMS` if `cosign` is installed) and installs it through APT, including dependencies and desktop integration. Only APT requests sudo privileges. No Node.js is required. The selected release must contain `install.sh`, `SHA256SUMS` and the Linux DEB (0.31.0 or later).

For a local build, use `bash ./install.sh --package ./dist/Shellherd-0.31.0-amd64.deb`.

For Ubuntu, the DEB is the recommended installation. Download the matching version and install it with APT so desktop libraries are resolved:

```bash
sudo apt install ./Shellherd-x.y.z-amd64.deb
shellherd
```

The package installs a Shellherd icon and application-menu entry. The installer configures Chromium's sandbox and, where supported, an application-specific AppArmor profile. Run Shellherd as your normal user.

For a portable AppImage:

```bash
chmod +x Shellherd-x.y.z-x86_64.AppImage
./Shellherd-x.y.z-x86_64.AppImage
```

The AppImage requires FUSE 2 (`libfuse2` on Ubuntu 22.04, `libfuse2t64` on newer Ubuntu), or it can be extracted with `--appimage-extract` and started using `squashfs-root/AppRun`. It requires working unprivileged user namespaces for Chromium's sandbox. Ubuntu installations that restrict these through AppArmor may refuse startup; use the DEB, whose fixed installation path supports the application-specific profile. Extraction alone does not solve a sandbox restriction. The launcher never falls back to disabling the sandbox.

Linux runtime libraries include GTK 3, NSS, ALSA, X11/Wayland support and a glibc-based x86_64 system. A desktop session is required. Bash, Zsh and Fish are offered only when executable on `PATH`. SSH agents use `SSH_AUTH_SOCK`; load keys into your session's agent before starting Shellherd. Docker/Podman must be installed and accessible to the current user for local integration. Proxmox access continues through the configured SSH host; Kubernetes also works directly.

### Updating Shellherd

**Linux (Ubuntu/Debian):** run the same installer again to install the latest published DEB:

```bash
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install.sh | bash
```

This requires a published release with `install.sh`, `SHA256SUMS` and the DEB, just like the initial installation. If you have already downloaded the script, use `bash ./install.sh`.

**Local development build:** from the repository directory, install your freshly built DEB with:

```bash
bash ./install.sh --package ./dist/Shellherd-0.31.0-amd64.deb
```

Replace the filename if your build uses another version. The installer uses APT's `--reinstall`, so this also updates a local build whose version number has not changed. Local packages are supplied by you and are not verified against release checksums. The script does not build the app. After the installation completes, finish your sessions, fully close Shellherd and reopen it to load the updated app. Vault files are retained.

**Windows:** run the PowerShell installer again to download the latest published setup and open its wizard:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://github.com/pelmenipower/Shellherd/releases/latest/download/install.ps1')))
```

**Portable builds:** with the portable EXE, download the new file from the release, close the running app and replace the old executable (or run `install.ps1 -PortableDir <folder>` to download and verify it). An AppImage can be replaced in place with `bash ./install.sh --appimage /absolute/path/Shellherd.AppImage`; the plain installer installs the DEB and does not touch an AppImage.

**Update from the app:** after unlocking, Shellherd checks GitHub for a newer stable release, at most once every 24 hours after a successful check. When one is available, the status bar displays its version. Its menu opens the release notes, skips that version or, for most installations, starts the update with **Update now** after a confirmation:

- **DEB and Windows setup:** the app opens a terminal or PowerShell window and runs the release's own `install.sh` or `install.ps1` there, then closes itself while the update runs. The script verifies `SHA256SUMS` (and the Sigstore signature if `cosign` is installed) before it installs; on Windows it also checks the Authenticode signature of the setup. Keep the window open until it finishes. Linux asks for sudo through APT in that window; for an all-users Windows installation the setup opens and asks for administrator rights.
- **AppImage:** the same script runs in a terminal and replaces the AppImage file in place.
- **Portable EXE:** **Download new version** opens, after a confirmation, a PowerShell window that downloads the new portable EXE into the folder of the running file and verifies it. Nothing is replaced and Shellherd keeps running; you start the new file yourself.
- If no terminal is found on Linux, the app shows the command to run yourself. Development builds and unrecognized installations have no update entry, only the release notes.

You can disable the check under **Settings → General**. The app never downloads or installs anything in the background; nothing happens before you confirm. Unpublished local changes, builds with the same version number, drafts and prereleases do not trigger a notification.

### Verify a download

Every release lists all its files in `SHA256SUMS`, signed through [Sigstore](https://www.sigstore.dev) by the Release workflow (`SHA256SUMS.sigstore.json`), and carries a GitHub build attestation. Download the files you need together with `SHA256SUMS` and `SHA256SUMS.sigstore.json` into one folder and run:

```bash
cosign verify-blob --bundle SHA256SUMS.sigstore.json \
  --certificate-identity https://github.com/pelmenipower/Shellherd/.github/workflows/release.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify Shellherd-Setup-x.y.z.exe --repo pelmenipower/Shellherd
```

The first command proves that `SHA256SUMS` was produced by the Release workflow of this repository on `main`, the second that your files match it, the third that GitHub built the file from this repository. Releases before the signing work have no Sigstore bundle; only the checksum check applies to them. `server-image.txt` names the server image by digest and is covered by `SHA256SUMS`; `cosign verify ghcr.io/pelmenipower/shellherd-server@<digest>` with the same identity and issuer checks the image signature.

On Windows (PowerShell), check the checksum and, where the release is signed, the Authenticode signature:

```powershell
Get-FileHash .\Shellherd-Setup-x.y.z.exe -Algorithm SHA256   # compare with the line in SHA256SUMS
Get-AuthenticodeSignature .\Shellherd-Setup-x.y.z.exe | Format-List Status, SignerCertificate
```

`Status` is `Valid` for a signed file and `NotSigned` for an unsigned one. The release notes say which applies. The uninstaller (`Uninstall Shellherd.exe`, created during installation) is not signed yet.

### Code signing policy

Free code signing on Windows provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). This applies once the project is approved by the foundation and the pipeline is configured; releases before that are unsigned, and their release notes say so.

- **Build rule:** Windows binaries are signed only by the [Release workflow](.github/workflows/release.yml) on GitHub Actions from the public repository. No maintainer machine holds a certificate.
- **Roles:** Committers and reviewers: [@pelmenipower](https://github.com/pelmenipower). Approver: [@pelmenipower](https://github.com/pelmenipower).
- **Privacy policy:** Shellherd transfers nothing to other systems except (1) the connections you create in the vault and start, (2) the daily version check at GitHub, which you can turn off under Settings → General, and, when you start an update yourself, the download of the release files from GitHub, and (3) requests to the AI provider you configured yourself. See [Privacy](#privacy).

### Platform limitations

- Embedded RDP and Windows Hello are available only on Windows. Linux RDP requests fail with a specific unavailable error, including connections in a vault copied from Windows. FreeRDP's stdin credential support was investigated, but embedded window management, certificate prompts and session lifecycle have not been implemented or validated; no credentials are passed to an external RDP process.
- Vault encryption and the `.term`/`.terminus` format are unchanged. Unlock transferred vaults with their password. Device-specific Windows Hello enrollment does not transfer. Update machine-specific private-key paths, working directories and auto-upload paths after moving a vault. New Linux shell entries are additive and require a version that understands those protocols.
- Remote file editing on Linux uses an installed graphical text editor: gedit, Kate, Mousepad, Xed or GNOME Text Editor. A missing editor produces a clear error. Files are opened as text instead of executing remote scripts through desktop associations.
- Windows registry imports (PuTTY/WinSCP) and the per-user Windows file-association setting remain Windows-specific. OpenSSH and mRemoteNG file import are portable. Proxmox remains an SSH-host integration, not a local Linux hypervisor adapter.
- Linux vault files and remote-edit temporary files are created with owner-only permissions. Linux paths and vault grants are case-sensitive; Windows path matching retains its existing behavior.

## CPU and RAM toolbar examples

Two ready-to-use Linux scripts show how a server-side command can drive an icon, color and text:

- [`examples/toolbar/cpu.sh`](examples/toolbar/cpu.sh): approximate CPU utilization across all logical CPUs, sampled over one second.
- [`examples/toolbar/ram.sh`](examples/toolbar/ram.sh): RAM utilization based on `MemTotal - MemAvailable`, with used/total GiB in the tooltip.

They require Bash, AWK and a mounted Linux `/proc`; CPU sampling also uses `sleep`. They need no sudo, Node.js, Python, jq or extra monitoring packages, and make no system changes. These are machine-wide readings, not per-process measurements or container/cgroup quota readings. CPU sampling counts idle and I/O-wait time as idle. RAM uses available memory so reclaimable caches are not simply treated as unavailable RAM; see the [Linux `/proc` documentation](https://www.kernel.org/doc/html/latest/filesystems/proc.html).

### 1. Put the scripts on your Linux server

From a local checkout, replace `USER@HOST` with your SSH destination:

```bash
ssh USER@HOST 'mkdir -p "$HOME/.local/share/shellherd"'
scp examples/toolbar/cpu.sh examples/toolbar/ram.sh USER@HOST:.local/share/shellherd/
ssh USER@HOST 'chmod 700 "$HOME/.local/share/shellherd/cpu.sh" "$HOME/.local/share/shellherd/ram.sh"'
```

You can also upload the two files with Shellherd's SFTP browser and grant the owner execute permission. Test the scripts on the server:

```bash
~/.local/share/shellherd/cpu.sh
~/.local/share/shellherd/ram.sh
```

Typical output (your measurements will differ):

```json
{"value":"low","message":"CPU: 23.7% (1 second sample, all logical CPUs)","percent":23.7}
```

```json
{"value":"medium","message":"RAM: 75.0% (6.00 / 8.00 GiB used)","percent":75.0}
```

`value` selects your exact mapping. `message` supplies the tooltip. The additional numeric `percent` field demonstrates that extra JSON fields are allowed; Shellherd currently ignores it. Actual live percentages appear in the tooltip, while the icon and optional short text follow your mappings.

### 2. Add the displays in Shellherd

Open an SSH terminal, click `＋` in its toolbar, and create two **Dynamic display** items (**Dynamische Anzeige** in German):

| Setting | CPU example | RAM example |
|---|---|---|
| Name | `CPU` | `RAM` |
| Background command | `"$HOME/.local/share/shellherd/cpu.sh"` | `"$HOME/.local/share/shellherd/ram.sh"` |
| Refresh | On click and periodically | On click and periodically |
| Interval | `5000` ms | `5000` ms |
| Timeout | `3000` ms | `3000` ms |
| Scope | Current connection, or all SSH connections where you installed the script | Same |

**Choose file on server** opens a read-only SFTP file picker on the connected SSH server. Selecting a script inserts its absolute path with shell quoting; it does not upload or run the file. You can also type a path (`~/`, `$HOME/`, absolute or relative paths) and press **Tab** to complete it. **Shift+Tab** leaves the command field. Completion supports a direct script path or `bash /path/script.sh` / `sh /path/script.sh` with ordinary arguments; compound shell commands remain editable without path completion. **Check path** checks existence and Unix executable mode bits, without running the command. Effective permissions still depend on the remote user, ACLs and mounts. Browsing requires SFTP and an active SSH connection.

For each item, add these suggested mappings. Pick the actual symbols from the visual icon picker:

| Exact `value` | Example icon | Example color | Optional short text |
|---|---|---|---|
| `low` | Check mark | Green `#3fb950` | `CPU` or `RAM` |
| `medium` | Warning | Yellow `#d29922` | `CPU busy` or `RAM busy` |
| `high` | Stop | Red `#f85149` | `CPU high` or `RAM high` |

These are examples, not built-in meanings. Choose any icons, colors and texts you prefer. The commands and their JSON output stay out of the terminal; only your display and its tooltip update. Failed commands or invalid JSON produce a technical error with details in the tooltip.

### 3. Change the examples to suit your server

By default, the scripts return `low` below 70%, `medium` from 70% up to (but not including) 90%, and `high` from 90%. Customize the thresholds without editing either script:

```bash
env WARN_PERCENT=60 CRITICAL_PERCENT=85 "$HOME/.local/share/shellherd/ram.sh"
```

Use that same command in the toolbar's background-command field. Both variables must be integer percentages with `0 <= WARN_PERCENT < CRITICAL_PERCENT <= 100`. Change the script's returned strings and add matching mappings if you want different categories. Only the small JSON contract is fixed: one object on stdout, a string `value`, optional `message`, and exit code 0 after a successful reading. Diagnostics go to stderr with a nonzero exit code. CPU refreshes take at least one second, so choose an interval and timeout longer than that sample.

## Security

- Vault files are encrypted with **AES-256-GCM**; the key is derived from your password with **Argon2id**. Saving writes the file to disk before it replaces the old one, so a crash cannot leave an empty vault.
- The renderer has no Node, file system or network access; everything sensitive stays in the main process.
- Server host keys must be confirmed once and are pinned afterwards; a changed key aborts the connection.
- File transfers never write outside the chosen folder: server file names that Windows cannot store safely are skipped. Overwrites keep the old file until the new one is complete, and uploads keep the file's permissions.
- Terminal output is never written to disk. Kubeconfigs stay in memory, the API tunnel only listens on `127.0.0.1`, and secrets are masked in YAML and inspect views.

Found a vulnerability? Please open a [private security advisory](https://github.com/pelmenipower/Shellherd/security/advisories/new) instead of a public issue.

## Privacy

Shellherd makes no requests of its own besides the ones listed here. Connections you open (SSH, SFTP, containers, Kubernetes, RDP) go only to the hosts you configured. Argo CD and Harbor links open in your browser only after your click; Shellherd itself never contacts either.

- **AI providers** (optional): once you set one up, the assistant sends your questions and the terminal output it reads to the endpoint you chose.
- **Update check** (on by default): at most once a day, after unlocking, Shellherd asks GitHub for the latest release. The request contains only your IP address and `User-Agent: Shellherd/<version>`, nothing from the vault. Turn it off under Settings → General.

## Development

Requires [Node.js](https://nodejs.org/) 24. Windows builds compile RDP/Hello helpers with the .NET Framework 4.8 compiler. Linux skips those helpers and builds native modules on Linux.

On Ubuntu, install build prerequisites before `npm ci`:

```bash
sudo apt update
sudo apt install build-essential python3 libx11-dev libxkbfile-dev libgtk-3-0 libnss3
npm ci
npm run dev
npm run typecheck
npm test
npm run dist:linux
```

If an unpacked Electron development build reports a sandbox-helper error, its `chrome-sandbox` must be owned by root with mode 4755, or the system must permit Chromium's user-namespace sandbox. This requires an administrator; do not run Electron as root or add sandbox-disabling flags. Build output directories are recreated during packaging, so local helper permissions do not carry over. The installed DEB handles its own fixed-path sandbox setup.

`npm run dist:linux` produces AppImage and DEB in `dist/`; `npm run dist:win` produces the existing setup and portable EXEs on Windows. After a Linux build, `node scripts/smoke-linux.mjs` checks the packaged window, preload capabilities and renderer sandbox in a graphical session. An administrator may need to configure the unpacked helper first; CI can use `xvfb-run -a node scripts/smoke-linux.mjs`.

```powershell
git clone https://github.com/pelmenipower/Shellherd.git
cd Shellherd
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the app with hot reload |
| `npm run typecheck` | TypeScript checks for main and renderer |
| `npm test` | Run the test suite (Vitest) |
| `npm run dist` / `npm run dist:win` | Build Windows installer and portable EXE into `dist/` |
| `npm run dist:linux` | Build Linux x86_64 AppImage and amd64 DEB into `dist/` |
| `npm run drive` | Start the app under Playwright for automated clicking and screenshots |
| `npm run drive:sshd` | Local SSH/SFTP test server plus Kubernetes API and AI fakes, all synthetic, for `drive` |

### Driving the app (screenshots, UI checks)

[`.claude/skills/run-app/`](.claude/skills/run-app/SKILL.md) runs the built app under Playwright with an isolated profile, a synthetic demo vault and a local SSH test server, plus local fakes for SFTP, Docker, Kubernetes and the AI assistant. Native dialogs are stubbed, links never open a browser, and real vaults and `%APPDATA%\Shellherd` are never touched. A small HTTP driver on `127.0.0.1:9333` accepts clicks, typing and screenshots. It writes a new token to `%TEMP%\shellherd-run\token` on every start and rejects requests without it, or from a browser, with 403:

```powershell
npx electron-vite build
npm run drive:sshd                              # second terminal
npm run drive                                   # third terminal
node .claude/skills/run-app/demo-setup.mjs      # demo vault with web-01, files-01, prod-k8s, Demo-KI, …
node .claude/skills/run-app/screens.mjs         # one screenshot per component (SFTP, containers, Kubernetes, settings, assistant, lock screen, start commands, …); --readme refreshes docs/images/
$token = Get-Content "$env:TEMP\shellherd-run\token"
curl.exe -H "x-driver-token: $token" "http://127.0.0.1:9333/ss?name=start&crop=status"
```

The skill file lists every driver command and the known pitfalls. Claude Code loads it as the `run-app` skill; the README screenshots were taken this way.

Built with Electron, TypeScript, React, xterm.js, ssh2 and the Kubernetes JavaScript client. UI rules are documented in [`docs/design-system.md`](docs/design-system.md).

### Selfhosted server (beta)

The optional [storage and rendezvous server](server/README.md) has a separate
Docker Compose setup. It stores a password hash and encrypted vault versions,
tracks online devices and forwards bounded encrypted signaling messages after
explicit approval. Build and initialize it with the commands in the server guide.
`node server/smoke.mjs` demonstrates two synthetic peers; after building the image,
`node scripts/check-server-container.mjs` checks container restart, backup/restore
and account rotation using disposable volumes (requires Docker access).
One command sets it up on a Linux host with Docker: `curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https your.host` (HTTPS through Caddy, from 0.36.0; `--local` and `--origin https://your.host` remain); it pulls the signed image `ghcr.io/pelmenipower/shellherd-server`. Vault sync with this server is a beta in the release app (Settings → General → Beta, off by default, no independent security review); see the [manual](docs/manual.md).

A first remote-access milestone (view only) runs in unpacked development builds
with `SHELLHERD_REMOTE_LAB=1`: after a fingerprint comparison and consent on the
target, the screen is streamed directly over WebRTC between devices on the same
network; the server only relays signaling. Remote input, a TURN relay, a system
service and an independent review of the session protocol remain open. Packaged
Shellherd releases do not enable the remote-access development UI.

### Branches

Feature branches merge into `staging` by pull request. `main` only receives pull requests from `staging`. It is protected: no direct pushes (admins included), CI must pass on an up-to-date branch, and force pushes and deletion are blocked. `staging` blocks force pushes and deletion.

### Releasing

1. Create a dedicated release branch from the current `origin/main` (or from `origin/staging` when preparing changes already staged). A separate worktree keeps other work isolated: `git worktree add -b release/0.31.0 ../shellherd-release origin/main`.
2. On that branch, bump the version with `npm run version:minor` (or `:patch` / `:major`). Add a matching `## [x.y.z] – YYYY-MM-DD` section to both [`CHANGELOG.md`](CHANGELOG.md) (German) and [`CHANGELOG.en.md`](CHANGELOG.en.md) (English), with the same number of entries.
3. Update the README and screenshots, run `npm run build` and `npm test`, then commit and push only the release branch. Open its pull request **against `staging`**.
4. The maintainer merges the release branch into `staging`, then opens and merges the `staging` → `main` pull request after CI passes. Never work, commit or push directly on `main` or `staging`.

On every push to `main`, the [release workflow](.github/workflows/release.yml) reads the version from `package.json`. For a version without an existing tag, it tests and packages **Windows and Linux**, validates the Linux packages, signs the Windows files through SignPath when that is configured, signs `SHA256SUMS` through Sigstore, and uploads all four installers, both installation scripts, `SHA256SUMS` and `SHA256SUMS.sigstore.json` to a draft. Only the final `publish` job has write access: it creates the GitHub build attestation, and only after every asset is uploaded does it publish the release and mark it as latest, with bilingual release notes that include a "Verify / Prüfen" section.

**Windows signing (SignPath).** Signing runs only when the repository has the secret `SIGNPATH_API_TOKEN` and the variables `SIGNPATH_ORGANIZATION_ID` and `SIGNPATH_PROJECT_SLUG`. Optional variables are `SIGNPATH_POLICY_SLUG` (default `release-signing`) and `SIGNPATH_WAIT_SECONDS` (default `7200`, how long the workflow waits for the signing request). No values are stored in the repository. Without the secret or the variables the release is published unsigned and the workflow stays green; the release notes then say that the Windows files are not signed. The artifact configurations SignPath needs are mirrored in `.github/signpath/`; the workflow does not read them.

**Dry run.** Pull requests that touch the release pipeline, and manual runs outside `main`, build, sign nothing through SignPath, publish nothing and attest nothing. They only check that the packages and, where possible, the Sigstore signature are valid. The `dist:win:dir` and `dist:win:pack` scripts are the two workflow steps for Windows; `npm run dist:win` remains the unsigned one-step local build.

**Uninstaller.** electron-builder creates `Uninstall Shellherd.exe` during the build and embeds it in the setup. It is not signed in the SignPath flow yet, and the release notes say so.

**A merge does not bump the version automatically.** If `vX.Y.Z` is already published, the Release workflow skips packaging and publication. CI still builds and tests the code on both platforms, but creates no downloadable release installers. Rerunning Release with the same published version does not change this. Prepare a new version on a separate branch instead of replacing published assets or moving tags.

## License

[MIT](LICENSE) © Alexander Schmidt

# Shellherd – Manual

<img src="../resources/icon.png" width="96" alt="Shellherd">

Detailed description of the features. For a short overview, download and installation, see the [README](../README.md).

German version: [handbuch.md](handbuch.md)

Local connection manager for SSH, RDP, containers and Kubernetes with encrypted, portable vault files (`.term`).

Shellherd was called Terminus up to version 0.9.0; vault files (`.term`, older `.terminus`) remain compatible. On first start, Shellherd takes over the settings (known host keys, last opened vault file) once from `%APPDATA%\Terminus`; the old folder stays untouched. Repository: <https://github.com/pelmenipower/Shellherd>.

## Running locally

```powershell
npm install
npm run dev
```

DevTools are disabled in the app window, including during development.

## Checking quality

```powershell
npm run typecheck
npm test
npm run build
```

## Design system

Colors, sizes, radii, layers, shadows and motion come from a single file: `src/renderer/src/tokens.css`. The rules for new surfaces are in [`docs/design-system.md`](design-system.md). The test `src/renderer/src/design-tokens.test.ts` checks all CSS files for hard-coded colors and sizes, built-in easings, fixed durations and z-index values, as well as motion without `prefers-reduced-motion`.

## Icons

The app icon and interface glyphs are generated from `resources/brand/shellherd-master.png` and the small variants in `resources/brand/`. `npm run icons` produces `resources/icon.png`, `resources/icon.ico` and `resources/mark-64.png` from them.

## Current state

Create, open and lock vaults; create, edit and delete nested folders and SSH connections. Changes are saved encrypted.
Up to 16 SSH sessions can run at the same time as terminal tabs, including several
sessions of the same connection. Pressing Enter on a connection starts
a session in the focused pane; what a double-click does is configurable (see “Connection tree controls”). A single click only selects.
Search finds names, hosts, users, tags and folder paths. Folders can be
collapsed; the connection list can be resized and hidden.

`New` → `New connection` opens the compact form; `New` creates connections and folders in the selected folder (next to a selected connection, or at the top level with no selection). `Save and connect`
saves encrypted and then starts SSH. The name is at the top, and tabs organize the editor below it: `Connection` (host, login, jump host; for clusters access and context), `Session` for SSH and SFTP (sudo, startup commands, timeouts), `Forwards` for SSH, `Cluster` for clusters (namespace, production, read-only, web interfaces) and finally `General` (icon and color, target folder, comment, tags). The arrow keys, Home and End switch tabs; an error on save or test jumps to the right tab. Key files can be selected.
Under `Icon and color` there are seven icons and a freely selectable color per
connection. You pick the color with the color picker, the value is shown next to it; `Default color` resets it. They appear in the connection list, terminal tabs and
connection picker. Changes also apply to tabs that are already running and are saved
in the encrypted vault; existing vaults use the terminal icon.

Folders get the same `Icon and color` block between name and comment under right-click → “Edit…”, with 20 icons: Folder (default), the seven connection icons and Company, Home, Star, Test, Production, Development, Security, World, Team, Tools, Lock and Archive. The color only tints the folder icon in the tree; connections inside the folder keep their own look. Folders without a choice look as before. Once a folder is styled, devices running Shellherd 0.41 or older no longer take over new states through sync; update all devices to 0.42.

Open the properties with right-click → “Edit…” (or double-click, if you set it up that way). Unsaved
input is protected when you switch away. Folders can be renamed directly with F2. Delete connections and folders with right-click → “Delete…” or the Del key; a dialog asks first. In the editor, `Delete…` sits at the left of the bar.
Right-click → `Disable` grays out a connection: it can no longer be
opened, `Connect all` and workspaces skip it, and credentials are
kept. Tabs that are already running stay open. `Enable` releases it again.
Background tabs stay connected and
keep processing their output. In the tab strip, the arrow keys as well as
Home/End switch between tabs. Closing a tab only ends its session.
Locking does not disconnect: sessions keep running in the background, and all tabs are back after unlocking. New connections and `Reconnect` work only after unlocking. `Other vault file` on the lock screen always asks and disconnects everything. Saved workspaces can be opened selectively after
unlocking; this starts new SSH sessions.

### Recently used vaults

`Open vault` lists up to eight vault files under `Recently used` that you opened, created or saved last, newest first, with date and folder. A click selects the file; only the password is left. At start the newest file that still exists is preselected. If a file is gone (moved, deleted or network drive disconnected), it shows `File not found` and cannot be selected; it stays until you remove it. The `×` next to an entry only takes it off the list, the file stays untouched. The list holds paths and times only, never passwords or contents, and lives in `settings.json` in the user data folder. Paths show the folder and therefore often your Windows user name; keep that in mind before you share a screenshot of the start screen.

Shellherd opens a vault file only if it comes from `Select vault file`, a double-click in Explorer, `Recently used`, or by dragging it from a local drive. A vault file on a network share (`\\server\…`) you open once via `Select vault file`; after that it is listed under `Recently used`. Shellherd refuses to open a file dragged from a network share. This way, injected code cannot make Shellherd trigger a network sign-in to a foreign server.

### Locking and the welcome tab

The lock button in the header locks without a confirmation. An opaque lock screen covers the window; the keyboard reaches nothing behind it. Detached windows are locked too and show their own lock screen (without a password field); you unlock in the main window.

- **Credentials in memory:** The credentials of open sessions stay in Shellherd's memory while locked. A changed, unsaved connection editor keeps its content, including the connection's stored password; an unchanged editor closes on lock. The lock does not protect against reading the process memory.
- **Screen captures:** While locked, Shellherd excludes all its windows from screen captures and screen sharing (Teams, Zoom, Snipping Tool); there the background appears instead. After unlocking this is lifted. Photos of the screen and the preview of a minimized window in the taskbar are not reliably covered by this.
- **Windows Hello:** If it is on for the vault, `Unlock with Windows Hello` stands above the password field, also after the automatic lock. See “Windows Hello”.
- **Idle disconnect:** It keeps running while locked. A long lock can disconnect sessions; the disconnected bar waits after unlocking.
- **Assistant:** Automatic assistant requests (reading output) fail while locked with “No vault is unlocked.”
- **Host key:** An open host key prompt can appear above the lock screen. It shows only the host and fingerprint.
- **Welcome tab:** When a vault opens, the welcome page appears as a tab. Reopen it from the `+` menu (`Welcome page`). The tab can only be closed: no dragging, no splitting, no moving to another window. It is not saved in a workspace and counts toward the limit of 16 tabs.

Selecting text in the terminal automatically copies the selection to the clipboard.
Right-click pastes the clipboard text into the terminal you clicked.
Pasting goes through xterm and respects the server's bracketed paste mode.
The usual copy and paste shortcuts remain available.

Search in the terminal with `Ctrl+Shift+F`. `Enter` finds the next match, `Shift+Enter` the previous one, `Esc` closes the search. Upper and lower case do not matter. Matches are highlighted by the selection and are not copied to the clipboard. The terminals in the container and cluster docks have no search; there `Ctrl+Shift+F` goes to the terminal.

Open links with `Ctrl+click`. Only `http` and `https` addresses up to 2048 characters without user name or password are allowed; everything else stays text. Hovering over a link shows a hint in the terminal that names the target: “Ctrl+click opens <host> in your browser”. If a link appears under the resting mouse, move the mouse briefly to another line.

A tab whose terminal is not visible shows a ring after its name when new output arrives; the name turns bold and brighter. The mark disappears once you see the tab.

When closed, the main window remembers its size, position and maximized state. The values are stored in `settings.json` in the user data folder, not in the vault. A window closed while minimized keeps its previous position.

File view: `Edit` opens only text, configuration and source files in the default program, everything else in Notepad.

### Windows Hello

Settings → Vault → `Unlock with Windows Hello (PIN, face or fingerprint)` turns on unlocking the open vault with Windows Hello. Windows asks once for PIN, face or fingerprint, the very first time twice, because Shellherd then creates its Windows Hello key. Afterwards the lock screen shows `Unlock with Windows Hello`, and `Open vault` shows `Open with Windows Hello` for this file, also after a restart. Shellherd never asks on its own, only after a click or `Enter` on the button. The password keeps working; if you cancel the Windows prompt, the password field simply stays.

- **What is stored:** not the password, but the key of this vault derived from it, encrypted with a key that only a Windows Hello signature creates. It lies in `hello-unlock.json` in the user data folder, for at most eight vaults. The private Windows Hello key stays with Windows, in the TPM security chip where available; Shellherd never sees it.
- **Only here:** for this vault file, on this device, in this Windows account. It does not work on another computer or with a copy of the user data folder.
- **When it ends:** Switching it off in the settings and `×` under `Recently used` delete the stored key. If the vault file is replaced or newly created, or you set up Windows Hello again (for example after resetting the PIN), Shellherd reports “Windows Hello no longer matches this vault …” and deletes the entry. You then unlock with the password and can turn Windows Hello on again. The Shellherd Windows Hello key stays in Windows until you reset the PIN; without an entry it opens nothing.
- **What it protects against:** people at your device who do not know the vault password, and reading the stored key without your confirmation; with a TPM also from a copy of the disk.
- **What it does not protect against:** malware under your Windows account can trigger a Windows Hello prompt; only confirm prompts you started yourself. Against malware that reads the memory of an unlocked Shellherd or records your password, Windows Hello does not help. Without a TPM (for example in some virtual machines) Windows protects the key only in software.
- **Limits:** Detached windows still unlock only through the main window. In a Remote Desktop session Windows Hello is usually not available. The Windows prompt is a Windows window and is not part of the lock's window protection; it shows nothing from the vault.

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+,` | Open settings |
| `Ctrl+Shift+K` | Show or hide the AI assistant |
| `Ctrl+Shift+F` | Search in the terminal |
| `Ctrl+click` | Open a link in the terminal (http and https only) |
| `Ctrl+Tab` | Next tab in the focused pane |
| `Ctrl+Shift+Tab` | Previous tab in the focused pane |
| `Ctrl+Shift+T` | Open the connection picker of the focused pane |
| `Ctrl+Shift+W` | Close the active tab of the focused pane (with confirmation) |
| `Ctrl+Shift+S` | Save the active workspace (without one: save as a new workspace) |

`Ctrl+F`, `Ctrl+T` and `Ctrl+W` stay with the shell (one character forward, swap characters, delete word), which is why the Shift variants are used. The tab shortcuts do nothing while a dialog is open or while you type in a text field; in the terminal itself they work. `Ctrl+Shift+T` and `Ctrl+Shift+W` do not repeat when you hold the keys down.

### Input to all panes

In the pane header menu, `Send input to all panes` turns it on; the entry appears from two panes. What you type then goes to all connected SSH and local terminals of the shown view. Containers, pods, RDP, SFTP, clusters and the welcome page stay out. The assistant still types into one tab only. Member panes show a warning line and the button `To all`; a click on it stops the input. It also ends when you switch views or when fewer than two terminals remain.

## Settings

The gear on the right of the header opens the settings, as does `Ctrl+,`. Before unlocking, the `Settings` link at the bottom of the start card leads there. Every value applies immediately; there is no “Save”. Detached windows have no settings of their own; language, appearance and vault settings still apply there. While an RDP session has the focus, shortcuts go to the remote computer, `Ctrl+,` included.

With a vault open, the settings are split into six tabs: `General`, `Vault`, `Connections`, `Terminal`, `Views` and `AI assistant`. Use the mouse or `←`/`→` (and `Home`/`End`) on the tab bar; the selection follows the focus. The dialog reopens on the tab you used last. Without an open vault there is a single section and no tabs.

### Language

Shellherd follows the system language by default: German on a German Windows, English otherwise. The `Language` setting under Settings → General offers `System`, `Deutsch` and `English`. A change takes effect immediately in all windows, without a restart. The choice is stored in `settings.json` in the user data folder (`%APPDATA%\Shellherd\settings.json`), not in the vault.

The AI assistant answers in the selected language. kubectl-like output and raw status values stay in English. The installer follows the Windows language.

### Appearance

`Appearance` under Settings → General offers `System`, `Dark` and `Light`; the default is `Dark`. `System` follows the Windows app color mode and changes along when you switch it. The change applies to all windows at once, without a restart; open sessions keep running. Window frames and Windows dialogs follow too. In light mode the terminal, manifests and code are light as well; Shellherd lifts terminal colors that are too faint to at least 4.5:1 contrast. The picture of a Remote Desktop session stays unchanged. Like the language, the choice is stored in `settings.json` in the user data folder, not in the vault, so it applies before unlocking.

### File association

`Add to Windows` under Settings → General associates `.term` files with Shellherd: a double-click in Explorer or right-click → “Open with Shellherd” opens the vault. The association applies to the signed-in user only (HKCU) and needs no administrator rights. `Remove association` takes it out again.

### Updates

`Check for new versions` under Settings → General is on by default. At most once a day, after unlocking, Shellherd asks GitHub for the latest version (`releases/latest`) and shows it in the status bar. A click opens the release notes or skips this version. Only the request itself is sent, that is your IP address and `User-Agent: Shellherd/<version>`, nothing from the vault. Before unlocking there is no network request, and with the switch off there is none at all. The switch is also available without a vault. When a new version is available, `Update now` in the status bar menu starts the update after a confirmation; nothing happens in the background and nothing without your confirmation. For the DEB installation and the Windows setup, Shellherd opens a terminal or PowerShell window, runs the release's own `install.sh` or `install.ps1` there and closes itself while the update runs. Keep the window open until it finishes. Before installing, the script verifies the checksums (`SHA256SUMS`) and, if `cosign` is installed, their Sigstore signature; on Windows it also checks the Authenticode signature of the setup. On Linux, APT asks for sudo in that window. The same script replaces an AppImage file in place. If Shellherd finds no terminal on Linux, it shows the command to run yourself. For the portable EXE, `Download new version` opens, after a confirmation, a PowerShell window that downloads the new portable EXE into the folder of the running file and verifies it; nothing is replaced, Shellherd keeps running and you start the new file yourself. For an all-users Windows installation the setup opens and asks for administrator rights. Development builds and unrecognized installations have no update entry, only the release notes. Between unlocking and your confirmation nothing is downloaded; once you confirm, the script fetches the release files from GitHub. Whether the Windows files of a release are signed is stated in its release notes; the README section “Verify a download” explains how to check a download.

### Vault

`Lock automatically after … minutes without input (0: never)` locks the vault when neither mouse nor keyboard was used in any Shellherd window (range 0 to 1,440, default 15). Open sessions and tabs are kept. The value is taken over on blur or `Enter` and applies immediately.

- **What counts:** Only mouse and keyboard in Shellherd windows. Terminal output does not count: if you only watch a long run, the vault locks. Work in other programs does not count either.
- **RDP:** While an RDP session is connected, any input on the computer counts as well, because mouse and keyboard in the RDP window bypass Shellherd.
- **Nothing is asked:** The lock works like manual locking, without a confirmation. Open settings and provider dialogs close. Detached windows are locked, not closed. After the lock, the lock screen names the reason.
- **Imprecision:** The lock comes up to 10 seconds earlier or up to 30 seconds later than set; after waking from sleep, Shellherd locks immediately if the time has run out.
- **Existing vaults:** Every vault carries the value 15, so from this version on they lock after 15 minutes; `0` turns the lock off.

`Unlock with Windows Hello (PIN, face or fingerprint)` applies only to this vault on this device and is not stored in the vault. If Windows Hello is not set up, a hint appears here instead. See “Windows Hello”.

### Connections

`Ask before closing running connections` (default: on) asks before closing a tab, a view or a window, or switching workspaces, ends running connections. At most one prompt appears per action. The setting belongs to the vault and is saved encrypted with it; it appears only after unlocking.

Settings → Connections (after unlocking only) holds four values for SSH and SFTP of this vault. They also apply to container and cluster access over SSH and are saved with the vault. Each field takes its value on blur or `Enter`; a number outside the limits appears as an error below the field.

| Value | Default | Limits |
|---|---|---|
| `Disconnect when idle after … minutes without input or output (0: never)` | 0 | 0 to 1,440 |
| `Keepalive every … seconds` | 15 | 5 to 300 |
| `Disconnect after … unanswered keepalives` | 3 | 1 to 10 |
| `Connection timeout … seconds` | 120 | 5 to 300 |

- **Applies from the next connection.** Open sessions keep their values; `Reconnect` picks up the new ones.
- **Idle:** Input or output resets the time. Afterwards the bar shows “idle timeout” and `Reconnect` (`Enter`). This applies to SSH terminals, container tabs, pod terminals and the file view. Local shells, RDP and cluster views have no idle limit. A file view with a running transfer, active auto-upload or an open edit does not disconnect when idle.
- **Per connection:** In the `Session` tab of an SSH or SFTP connection, the four values can be overridden one by one (`Idle disconnect (min)`, `Keepalive (s)`, `Keepalive misses`, `Connection timeout (s)`). Empty means: default from the settings. Containers and clusters inherit the values of the SSH node they use.
- **Short connection timeout:** It keeps running while the host key prompt is open. With a very short value, accepting a new key fails if you read for longer. Accept new keys through `Test connection` (its timer pauses in the prompt) or set a larger value.

### Terminal

Under Settings → Terminal (after unlocking) there are font, font size, scrollback, cursor shape and blinking. The values apply at once to all open terminals of this vault and are saved with it. Older Shellherd versions remove them when saving.

| Value | Default | Limits |
|---|---|---|
| `Font` | Consolas | at most 64 characters: letters, digits, spaces, `.`, `_`, `-` |
| `Font size` | 14 pixels | 8 to 32 |
| `Scrollback` | 5,000 lines | 1,000 to 50,000 |
| `Cursor` | Block | Block, Bar or Underline |
| `Cursor blinks` | yes | yes or no |

- **Font:** A name, not a list of installed fonts. Empty or not installed on this computer, Shellherd uses Consolas, then Cascadia Mono and a standard monospace font.
- **Scrollback:** Every line takes memory; 10,000 lines need about 15 MB per terminal, up to 240 MB with 16 open terminals. A smaller value trims the scrollback of open terminals.

### Views

Settings → Views (after unlocking) sets a color per view type: `Terminal`, `SFTP`, `Containers`, `Kubernetes` and `Remote desktop`. The choices are `None`, `Red`, `Orange`, `Yellow`, `Green`, `Blue` and `Violet`. The color shows as a narrow edge on the left of the tab and of the sub-entry in the sidebar. It is a category only, never a state. Defaults: SFTP red, containers blue, Kubernetes yellow, terminal and remote desktop without a color. The choice applies to the whole vault (also in detached windows and on other devices that open it).

### AI providers

Settings → AI assistant shows the number and the default of the configured providers. `Manage providers` opens the provider list, `Done` returns to the settings. The gear in the assistant panel opens the same list; keys are stored encrypted in the vault.

### Masking in the AI assistant

Before the assistant sends anything to a provider, Shellherd replaces secrets with placeholders such as `[SECRET_1]`. This applies to your question, the terminal excerpt, read output and the history sent along. The same value always gets the same placeholder within a history, so the model can refer to it. A value recognized once stays hidden in the whole history, even where no pattern shows; for this Shellherd remembers the last 1,000 recognized values per history, vault values always. `Clear history` starts over.

Recognized are:
- passwords, passphrases and API keys stored in this vault (6 characters or more), wherever they appear in the text,
- private keys (`-----BEGIN … PRIVATE KEY-----`), also cut off and base64-encoded,
- values after names such as `password`, `DB_PASSWORD`, `secret`, `token`, `api_key`, `client_secret` or `AccountKey`, with `=` or `:` and as an option (`--password …`),
- passwords in addresses (`postgres://app:…@db`),
- `Authorization: Bearer …` and `Basic …`,
- keys from AWS (`AKIA…`), GitHub (`ghp_…`, `github_pat_…`), Slack (`xox…`, webhooks), OpenAI and Anthropic (`sk-…`) and Google (`AIza…`), GitLab (`glpat-…`), Stripe (`sk_live_…`, `rk_live_…`), npm (`npm_…`), Azure signatures (`sig=`) and JWTs,
- passwords in `.netrc` (`password …`, also across several lines) and the string of `ConvertTo-SecureString`,
- values under `data:` and `stringData:` when the text contains a Kubernetes secret (`kind: Secret`).

Below your question, the assistant then shows “Sensitive values masked: 2”. The answer shows the placeholders unchanged. Shellherd never puts real values into answers or commands; otherwise injected terminal text could make the model write your password into a command. If a suggested command contains a placeholder, it shows “Contains masked values. Fill them in yourself before pressing Enter.”

Masking is on for every provider, local models included, because a local endpoint may log or forward requests. It can be switched off per provider under `Manage providers` → `Edit` → `Mask secrets before sending`. The assistant then shows “Masking is off for this provider”. For `Analyze with AI` in a cluster tab it always stays on. If a text cannot be checked, Shellherd sends nothing.

**Limits.** Masking recognizes patterns and known values; it does not understand content. Not recognized are, for example:
- passwords without a recognizable name, such as right after a short option (`mysql -pSecret`, `sshpass -p Secret`, `curl -u admin:Secret`) or in running text, unless they are stored in the vault,
- vault passwords shorter than 6 characters, the vault password itself and answers to login prompts,
- altered values: base64 or hex encoded, split up or with spaces, `;` or `&` without quotes (then only up to that character),
- passwords in addresses that contain `/`, `?` or `#` unencoded, and values longer than 4,096 characters (then only the beginning),
- keys without a fixed format, such as plain hex keys from Azure, unless they follow a name such as `api-key`,
- Kubernetes secrets as JSON (`-o json`),
- cookies (`Cookie: …`, `Set-Cookie: …`) and PuTTY key files in the `.ppk` format,
- more than 256 histories in one session: Shellherd then forgets the placeholders of the oldest one. Values it recognized there earlier are later masked only by the patterns and the vault values,
- a single line longer than the excerpt sent along (6,000 or 8,000 characters); it is cut.

Hashes, commit IDs and UUIDs stay on purpose. AI command line tools in their own tabs (Claude Code, Codex …) send by themselves and do not go through this masking. If sensitive output is on the screen, clear it (`clear`) before asking the assistant.


## Terminal toolbar

Each plain SSH terminal has a configurable bottom toolbar. Use `＋` to add an item; right-click to edit, duplicate, disable, move or delete. Drag items to reorder them. Configuration is encrypted in the vault. Items apply to all SSH connections or the current connection. Detached windows share the configuration; edit it in the main window.

Command buttons have a name, icon, color, optional short text and description. The Enter switch on the right toggles immediate execution; its tooltip names the current mode. This vault-wide setting either inserts the command without Enter or executes it by appending Enter. A button can require confirmation showing the target connection and complete command. Commands target only their own terminal, even when input broadcasting is enabled. Recognized fullscreen applications block insertion; Shellherd cannot reliably detect other prompts. Use command buttons at a normal shell prompt. Example: `clear && cd /`, or an absolute path to your server-side script.

Dynamic displays execute invisibly through independent channels on the same SSH session. Their commands and output never enter the terminal. They use the original SSH account, not an interactive terminal's current directory or `sudo -i` environment. Checks must be noninteractive.

You decide which returned values select each icon, color and text. Values can represent a choice, information or a result. Select symbols directly from the visual icon picker, including individual mappings and the unknown-value fallback.

```json
{"value":"banana","message":"Optional tooltip text"}
```

stdout must contain one JSON object. `value` is a required string (`"1"`, not `1`); `message` is optional. Extra fields are ignored. Exit code 0 means the check ran successfully, including when reporting `"value":"stopped"`. User-defined exact, case-sensitive mappings determine icon, color and optional text; unknown values have a separate configurable appearance.

Refresh on click, periodically or both. Intervals range from 100 ms to one day, timeouts from 100 ms to five minutes. Periodic checks run immediately after connecting/enabling. Checks are per terminal tab; overlapping runs are skipped, with at most four simultaneous checks per session; other due indicators wait for a free channel. Combined stdout/stderr is limited to 32 KiB. The vault supports 64 items and 100 mappings per item.

Technical errors and disconnected sessions appear gray and never inherit a successful green mapping. Tooltips include errors, check times and the last successful run. Failed checks can display bounded stderr. Locking the vault or closing/disconnecting the session stops checks; running channels receive TERM and close. Remote scripts remain responsible for any background processes they start.

## Split views and workspaces

Drag a terminal tab or the free title bar to the left, right, top or bottom
edge of a pane. A semi-transparent preview shows the new
layout before you release. In the middle, the tab is moved into the existing
pane. Escape cancels the drag. Up to four panes are possible;
invalid splits are marked in the preview. Source panes that are left empty
are merged automatically. Each pane has its own tabs.
The `+` right next to the tabs opens a searchable list of saved
connections and starts the chosen connection as a new tab in that pane.
Enter opens the first match, the arrow keys select and Escape closes the
list. The `×` inside the shared tab area closes its session.
In the tab strip, an insertion line shows where the tab will be placed. This way
existing panes can be merged again and tabs can be
reordered within their bar. The free title bar drags the pane's active tab. This also works
after several splits and moves; Escape or releasing
outside the terminal area discards the preview.

In the three-dot menu of each pane, `Split side by side`,
`Split top and bottom`, `Move active tab` and `Merge pane`
remain available as a keyboard alternative. Dividers can be dragged directly or
focused and adjusted with the arrow keys; double-clicking resets to equal sizes.
The maximize icon temporarily enlarges a pane. These actions
keep running sessions and their terminal output. In a small window, the
editor fills the work area while the terminals keep running in the background.

Right-clicking a view in the view bar offers `Move to new window`, `Rename`, `Close view` (its tabs move to the neighboring view) and `Close view with connections`. The latter closes all tabs of the view and ends their sessions; if it is the only view, it stays behind empty. If `Ask before closing running connections` is on and at least one connection is running, Shellherd asks once for the whole view and states the number. The detached window does not have this entry.

The header shows the switcher on the left with the name of the active workspace
or `No workspace`. At most one workspace is active at any time. After opening a
vault, after starting the app and after switching vaults none is active; a
workspace never opens by itself. If the active workspace has been changed (other
tabs, arrangement or sizes), `changed` appears next to it. Changes to secondary
windows are not detected by the marker.

The switcher menu contains:

- `Save` (only with an active workspace, `Ctrl+Shift+S`) updates the active
  workspace. It is available even without `changed`, so changes to secondary
  windows can be saved too.
- `Save as new workspace…` asks for a name. Without an active workspace,
  `Ctrl+Shift+S` opens this form. A name has at most 60 characters and is
  unique regardless of case (`dev` and `DEV` are the same name). If the name
  exists, the form offers `Overwrite “dev”`; the target keeps its name, position
  and comment, only the arrangement, views and windows are replaced.
- `Close workspace`.
- `Switch to` lists the other workspaces, sorted by name.
- `Manage workspaces…` opens the management dialog.

Saving is disabled while no savable connection is open (the welcome tab, local
container tabs and pod popouts do not count). What is saved: the layout, size
ratios, connection references, views, the active connection per pane and
secondary windows, in the encrypted vault. Terminal output is not saved.
`Open workspace` replaces the current tabs and starts at most 16 sessions.

When switching and when closing, Shellherd protects your changes: if the active
workspace is `changed`, a dialog with three buttons asks: `Cancel`,
`Switch without saving` (or `Close without saving`) and `Save and switch` (or
`Save and close`). If saving fails, Shellherd does not switch. Without changes, a
confirmation appears only if sessions are running, according to the vault
setting. `Close workspace` ends all tabs, keeps the saved layout and shows the
welcome tab; the header shows `No workspace` again. If you pick the active
workspace again, Shellherd reloads its saved state.

`Manage workspaces…` lists all workspaces with a summary. There you rename (Enter
confirms, Escape cancels), duplicate (`<name> copy`, without windows, the copy
does not become active), open and delete (with confirmation; tabs and sessions
stay open). If several workspaces share a name, for example from older vaults,
each carries a `duplicate` badge and a hint tells you to rename them or delete
one. New duplicates can no longer be created.

Every row in `Manage workspaces…` lists the workspace’s connections below the
summary, in the order of its tabs, each only once, including those in detached
windows. If a connection is missing from the vault, the row shows
`deleted connection`. From seven names on, the row shows the first six and
`+ N more`; a click expands the list, `Show fewer` collapses it again. The names
are display only; nothing connects from here.

Below that you pick the workspace’s color with the color picker; next to it are
the value and `Default color` to reset it. The color applies as soon as you
close the picker. A colored dot then appears before the name in the switcher,
under `Switch to` and on the welcome page. Workspaces without a color have no
dot, and their names still line up. The color is pure decoration and does not
mark a workspace `changed`. Duplicating keeps it, `Save as new workspace…`
starts without a color, saving and overwriting keep the target’s color. Once a
workspace has a color, devices running Shellherd 0.42 or older no longer take
over new states through sync; update all devices to 0.43.

Under `Workspaces`, the welcome page shows `Recently used` first (up to three,
remembered locally per device and vault, as IDs only and never with names) and
then `All workspaces`. A click opens the workspace and starts its sessions;
nothing opens without a click.

Several tabs of the same connection are restored; their active instance
within a pane is set to the first instance of that connection.

The terminals support password, private key with optional
passphrase, and SSH agent. On Windows, without `SSH_AUTH_SOCK` the
OpenSSH agent at `\\.\pipe\openssh-ssh-agent` is used; the service must be running
and contain the matching key. On Unix, `SSH_AUTH_SOCK` must be set.

Agent forwarding is disabled.

If the server asks for more information during sign-in (one-time code, PIN, second
password), the dialog "Sign in to …" opens in the tab's window (terminal and file view); for containers, clusters and
the connection test it opens in the most recently used Shellherd window. Your answers go
only to this server; they are not stored and not logged. If the server asks
exactly once for a password and the connection has a stored password, Shellherd
enters it once automatically; every other question goes to the dialog. At most 6
prompts per connection, after which it fails with a message. Cancel in the dialog
ends the attempt. The connection timeout (Settings → Connections) keeps running
during the prompt; with 2FA, set the connection timeout to at least 60 s. The
dialog never appears over the lock screen; locking cancels an open prompt. Several
tabs with prompts ask one after another.


### After login

For each SSH connection, the form (`Session` tab) lets you define what happens after login.
Both apply on every connect, including `Reconnect` and when a workspace is
restored.

- `Become root after login (sudo -i)` starts the shell as root. With password
  login, Shellherd answers the sudo prompt exactly once with the stored
  password; neither the password nor the sudo call appears in the history. With
  a key or the SSH agent, Shellherd checks with `sudo -n true` whether sudo works
  without a password (NOPASSWD, also next to a `%sudo` rule). If not, a note
  appears in the terminal and sudo asks itself: you type the password once and
  it continues. There is no separate sudo password field. If sudo refuses the
  stored password, Shellherd tries again only after the login data changes.
- `Start commands` are free text, one line per command: at most 20 lines of at
  most 500 characters, no control characters and no tab (use spaces instead).
  Blank lines are dropped. Shellherd types them after login, as you would. They
  are visible and end up in the shell history. Do not put passwords or tokens in
  them.

With `root`, the start commands go out only after sudo succeeded, in the root
shell. Without `root`, they go out right after the shell starts. If the server
asks something first (expired password, selection menu, a prompt in `.bashrc`),
the start commands land there. A startup script on the server that discards
input sent ahead makes the commands disappear; Shellherd does not repeat them.
A full-screen or input program (`vim`, `top`, `ssh`) belongs on the last line
only, otherwise it reads the following lines as key presses. Typed commands can
appear twice, once as an echo before the prompt and once at the input line; that
is normal for input typed ahead.

The root shell starts without a greeting (no MOTD, no `Last login`), and `exit`
in it closes the tab instead of returning to the user shell. Every sudo call
appears in the server's auth.log; that is normal.

Older Shellherd versions remove these settings when the connection is saved.

Right-click a tab (Shift+F10 or the menu key work too) to `Rename` it. The
name applies to this tab only, not to the saved connection, and it travels
with the tab to other windows. An empty name restores the connection name. A
workspace does not save it.

## Jump host

An SSH or SFTP connection can run through another SSH connection (jump host,
bastion). In the form, choose the connection under `Jump host` in the `Connection` tab.
Shellherd connects to the jump host first and continues from there to the host
and port in the form; those are seen from the jump host.

- Exactly one hop. The jump host may not have a jump host of its own and may not be
  the connection itself. Chains are not supported yet. The form rejects both;
  Shellherd checks again when connecting.
- Deactivated SSH connections are marked; a connection cannot be saved while it
  uses a deactivated jump host.
- The jump host uses its own credentials, timeouts and host key check. If it asks
  for 2FA, the dialog names it.
- The jump host applies to the terminal, the file view, containers, clusters and the
  connection test. The connection test shows the step "Jump host … connected".
- Deleting: the selection in other connections stays, and the delete dialog states
  how many use it. Those connections fail with a message until you choose another
  jump host or `None`. Shellherd does not silently switch to a direct connection,
  because that would bypass the bastion.
- A changed key of the jump host appears as the cause in the error card, without
  fingerprints. `Test connection` on the jump host shows it.

Risks:

- **known_hosts:** The same internal address (e.g. `10.0.0.5:22`) behind two
  different jump hosts shares one key entry in Shellherd. The second connection then
  reports "key changed". Shellherd has no alias like OpenSSH `HostKeyAlias`. Avoid
  connections with the same target address behind different jump hosts.
- **Several 2FA hosts:** If you open a workspace with many connections through 2FA
  jump hosts, the prompts come one after another. Later sessions can run into the
  connection timeout; then use `Reconnect`.
- **No sharing:** Each tab builds its own jump host hop and is asked the 2FA again.
- **Older versions** (0.18 and older) remove the setting when saving.

## Port forwards

In the `Forwards` tab of an SSH connection you define port forwards (at most 16).
They belong to a terminal session of this connection.

| Kind | What happens |
|---|---|
| Local (-L) | Listens on 127.0.0.1 of this computer only. The target (host and port) is seen from the server. |
| Remote (-R) | Listens on the server at `localhost`. Other machines reach the port only with `GatewayPorts` in `sshd_config`. The target is seen from this computer. |
| Dynamic (-D) | SOCKS5 proxy without authentication on 127.0.0.1. Enter it as SOCKS proxy in your browser or program. TCP only, no UDP. |

- The "Port forwards" bar below the terminal shows each forward with its state and a
  button to start or stop it. It appears as soon as the connection is up.
- With "Start on connect", Shellherd starts the forward after sign-in if it is not
  running in another tab. This happens only for a connection you open yourself.
- A forward runs at most once across the app. If it runs in another tab, the bar
  shows only "running in another tab". As soon as the other tab stops or closes it,
  a "Start" button appears here.
- Changes to the list apply from the next connection; `Reconnect` picks them up.
- Ending the session (closing the tab, disconnecting, idle timeout) stops its
  forwards. Open connections through a forward keep the session from idling out.
- While locked, running forwards keep running; starting is not possible.
- If the port is already used on this computer, the bar says so. If the server refuses,
  the cause is usually `AllowTcpForwarding` or a port in use on the server.
- Pods and services in the cluster are forwarded from the cluster tab, see “Kubernetes → Forward port”.
- **Risk remote:** With `GatewayPorts yes` on the server, the port is reachable from
  the network. Shellherd does not prevent this; without that setting it stays on
  `localhost` of the server.
- **Older versions** (0.18 and older) remove the forwards when saving.

## Importing connections

`New` → `Import` (or the welcome page) takes over connections from other programs. The source is read only after the click; a preview with checkboxes shows everything found before anything is saved. Existing connections stay unchanged. Reading runs apart from the rest of the app and stops after 5 seconds, so a damaged file cannot block Shellherd.

- **OpenSSH:** the file `~/.ssh/config`, chosen in the file dialog (default `%USERPROFILE%\.ssh\config`).
- **PuTTY:** the sessions under `HKCU\Software\SimonTatham\PuTTY\Sessions`, read only, via `reg.exe export`.
- **WinSCP:** the sessions under `HKCU\Software\Martin Prikryl\WinSCP 2\Sessions`, also read only. Sessions from a portable `WinSCP.ini` are not read. SFTP sessions become file connections, SCP sessions become SFTP.
- **mRemoteNG:** the file `confCons.xml`, chosen in the file dialog (default `%APPDATA%\mRemoteNG\confCons.xml`). Shellherd also reads encrypted files: whole-file encryption as well as AES-GCM and older versions. It tries the default mRemoteNG password first; if that does not fit, a form asks for the master password (a wrong entry shows an error in the dialog). User name, password, domain, port and protocol that an entry inherits from its folder are resolved; the description becomes the comment. Not supported are the ciphers Serpent and Twofish, the modes CCM, EAX and OCB, and a key derivation (KDF) above 50,000 iterations; the import then stops with a note. RDP connections arrive as remote desktop connections with a domain.

Imported are host, port, user name, key path, port forwards and, for WinSCP and mRemoteNG, the folders. Not imported are passphrases and key contents. Passwords from OpenSSH, PuTTY and WinSCP are never imported. Key files are never opened; Shellherd stores only the path. PuTTY keys (`.ppk`) get a hint, because Shellherd reads only format 2 with RSA.

- **Duplicates:** a connection with the same host, port and user name as an existing SSH or SFTP connection is marked and unchecked in advance; RDP is compared with RDP. You can still select it.
- **Jump host:** imported only if it is exactly one hop to another entry of the same source and is selected too. WinSCP and mRemoteNG import no jump host.
- **Port forwards** do not start automatically after the import, only by click.
- **Passwords (mRemoteNG only):** entries with a password carry a badge in the preview. The checkbox for importing passwords is off by default; only if you tick it, the passwords end up encrypted in the vault. The final notice says how many passwords were imported and how many could not be decrypted.
- **Target folder:** by default a new folder “OpenSSH import”, “PuTTY import”, “WinSCP import” or “mRemoteNG import” at the top level. You can also choose an existing folder or the top level. A new import folder can be taken back with one delete.
- **Not imported:** sessions of other protocols such as FTP, Telnet or VNC. The preview names their number.

### Connection tree controls

The row shows no buttons. Everything works via right-click, the menu key or Shift+F10 on the focused entry. The menu always applies to the row you clicked, not to the selection. Long names are truncated; the tooltip shows the full name.

SSH default: double-click connects, the bar in the context menu has `Connect via SSH`, `Open SFTP` and `Edit…`. Other types get `Connect` and `Edit…`; folders expand or collapse on double-click and have `Edit…` and `Rename`.

The right-click menu of a connection is built in groups, and each action appears only once:

1. Header with name and connection type
2. Bar (the actions you set in the dialog)
3. Open: the default actions not in the bar
4. Detected services (Docker, Podman) and clusters linked via access hosts (“Open cluster “X””), only if present
5. More host functions: show runtimes, container view, “Set up as Kubernetes cluster…”
6. Manage: Edit…, Rename (F2), Disable or Enable
7. Settings…
8. Delete… (Del), separated at the end

Actions not in the bar stay available as normal menu entries. Hover and opening the menu start no connection and no detection. If a service is temporarily unavailable or the connection is disabled, the action shows a short notice and opens nothing else. The menu of a connection contains no entries for creating things; use `New`. The folder menu has “New in “X”…”, which opens the New menu.

Right-click → `Settings…` or Settings → Connections → `Double-click and context menu…` opens the “Connection tree controls” dialog. It has one tab per connection type (SSH, SFTP, remote desktop, local terminals and AI agents, Kubernetes clusters, folders), switchable by click, Left/Right arrow, Home and End; the change applies to all entries of that type in the vault, also on other devices with sync. In a tab you first set the double-click, then add, remove and sort actions of the context menu bar by dragging or Alt+Up/Down. A preview shows the menu bar. `Save` keeps the changes of all tabs at once, `Restore defaults` resets only the active tab in the draft (changes in other tabs are kept), `Cancel` discards everything. Enter, F2 and Del stay unchanged regardless.

## Containers and VMs

When you expand an SSH connection, Shellherd detects whether Docker and Podman
are installed and shows one entry per runtime, `Docker` or
`Podman`; a click opens the container view or switches to an
already open tab. Another tab can be opened from the entry's context menu
(`Open Docker`). Proxmox LXC containers and VMs still appear as a
list. Every expansion reloads. Nothing is installed on the server.
Double-clicking or pressing Enter opens a shell only in running LXC containers. VMs
offer `Serial console` in the context menu; this only works with a
serial port.
The context menu of Proxmox guests contains `Open shell`, `Start`,
`Shut down` and `Stop`. A hard stop of a VM asks first.

At the top of every expanded SSH connection sits the entry `SFTP`, right away and regardless of whether detection is still running, fails or finds no runtime. A click or `Enter` switches to an open file view of that connection or opens one; `Open SFTP` in the entry's context menu always opens another. If you open SFTP while a connected SSH terminal of the same connection is active, the file view starts in that terminal's current folder (Linux servers only), otherwise in the home folder. With several panes, the terminal of the pane whose button you press, or of the focused pane, counts. Because expanding itself opens a connection for detection, connections with a code prompt ask twice; `Open SFTP` in the connection's context menu asks only once. That menu entry and the button in the header of an SSH pane stay.

`This computer` shows `Docker` and `Podman` if the respective
CLI is installed. This is checked after the vault is unlocked and can be repeated
via the context menu of the free area in the connection tree (`Find local runtimes`).

The SSH user needs access to Docker via the `docker` group; for Proxmox
they must be able to run the commands as root. Alternatively, the option
`Run container commands with sudo` runs the commands with sudo per SSH connection.
If the connection logs in with a password, Shellherd answers the sudo prompt
once with the saved password, but only if sudo actually asks. With
key or agent login, `sudo -n` is used; this requires a NOPASSWD rule
for that user. If sudo rejects the password, Shellherd does not send it
again until the connection settings have been changed.

Container tabs of SSH hosts are saved in workspaces, local container tabs
are not. This version offers no file browser in containers and no Proxmox API.
Kubernetes has its own section.

### Container view

For Docker and Podman there is also a view in the style of the cluster tab. It
opens from the context menu of an SSH connection (`Open container view`)
or, for your own machine, via `Open local container view` (heading
`This computer` or the free area in the connection tree). The view has four tabs:
Containers, Images, Volumes and Networks. Each tab has column filters, chips,
grouping and sorting; filters and grouping are kept per tab, `F`
resets the filters. A tab opened from the sidebar is fixed to its runtime.
The free tab (`Open container view`, `Open local container view`)
has a switch in the header if both Docker and Podman are installed. The list
refreshes every 10 seconds while the tab is visible, as well as after every
action and with `F5`.

The dock below the table shows logs (`l`), a shell (`s`, starts only on
button press, only for running containers) and inspect (`i`). Images, volumes and
networks only have inspect. Start runs without a prompt. Stop, Restart
and Remove open a dialog; when removing containers, images and volumes
you have to type the name or reference. Images and volumes that are in use
cannot be removed.

Limits:

- Inspect only masks the values in `Config.Env` whose name sounds sensitive. Labels,
  `Cmd` and mounts stay visible unchanged, so a secret in `Cmd` is readable.
  Credentials in values such as `DATABASE_URL=postgres://u:p@…` are not masked,
  because only the names are checked.
- Without sudo, Podman only shows the containers of the SSH user (rootless).
- A second tab of the same host polls twice. With `sudo` in password mode, every poll
  logs in once via sudo; this shows up in the host's auth log.
- If the runtime of a fixed tab is missing on the host, the tab shows an error. In the
  background it only checks, without sudo, whether the runtime is back.

## Kubernetes

A cluster is set up from an existing SSH connection: choose `Set up as Kubernetes cluster…`
in the context menu. Shellherd reads the kubeconfig on the host
and suggests name, context and further access hosts, such as `k8s-cp2` and
`k8s-cp3` in the same naming pattern. The access hosts are tried in order.
If one fails, Shellherd reconnects through the next one; the status bar
below the header shows which host the cluster is currently reachable through.

The kubeconfig is searched in this order: `$KUBECONFIG` of the login shell
(first file), `~/.kube/config`, then `/etc/kubernetes/admin.conf`. Shellherd reads the file under
`/etc/kubernetes` via sudo with the SSH connection's login:
if a password is saved, Shellherd answers the sudo prompt with it, otherwise
it uses `sudo -n` (the user needs NOPASSWD for that). Through SSH, Shellherd rejects kubeconfigs with `exec` or
`auth-provider` sections, because their plugins would run on this machine
instead of on the server.

### Direct access

A cluster entry does not need an SSH connection. New cluster entries start with “Access” set to “Direct”;
switch entries that go through SSH there. Shellherd then talks to the API server from this computer.
The kubeconfig comes from one of two sources:

- “Pasted (stored in the vault)”: you paste the text. It is stored encrypted in the
  vault and travels with it. A stored text shows “Kubeconfig stored · … characters”;
  “Replace” swaps it.
- “File on this computer”: enter an absolute path or `~/…`, or pick the file with
  “Choose file…”. The file is read again at every connect. After changing it, close the
  cluster tab and open it again. UNC paths are not supported.

You pick the context from the list read from the kubeconfig. Direct access does not
reconnect automatically; if the connection drops, open the tab again.

If the chosen context contains a login program (`exec`), it runs on this computer with
your permissions, without a terminal (no TTY) and for at most 60 s. For a pasted
kubeconfig it only starts after you confirm “Run login program when connecting: …” under
Context; changing the text or the context voids the confirmation. The confirmation appears after you click “Read contexts”. A file on this computer
needs no confirmation. Relative program paths are resolved against the file's folder
(they are not allowed for pasted text). On Windows, Shellherd does not start `.cmd` or
`.bat` files; use an `.exe` (program name or full path).

Not supported are `token-file`, `auth-provider`, `proxy-url` and
`insecure-skip-tls-verify`; `token-file` is now also refused for clusters through SSH. If the
kubeconfig refers to certificate files, use embedded certificates (`…-data`) or
“File on this computer”.

Older Shellherd versions do not open a vault that contains a direct cluster entry.

### Setup and use

In the setup form (`Cluster` tab), “Production” is preselected; deselecting it is a deliberate
decision. “Read-only” blocks restart, scale, delete and the shell; logs, `Logs of all pods`, YAML,
events, describe, `Forward port…` and `Analyze with AI` stay allowed. Every change asks for confirmation. For
production you have to type the resource name before the button becomes active. In the `Cluster` tab, under “Web interfaces (optional)”, you can enter the addresses of Argo CD and Harbor (see “Argo CD and Harbor”).

The cluster tab shows nodes, workloads, pods and events live. A status bar below the
header shows the state: “Live” with the age of the data (“updated 12 s ago”); while
reconnecting, in yellow, the host and the attempt (“Connecting via k8s-cp2… (attempt 2)”);
afterwards, briefly in green, “Reconnected via <host>”. The table stays readable and unchanged
during this and is no longer grayed out; actions that change something or need a connection
are locked until the cluster is reachable again. `Enter` drills down,
for example from a deployment through its pods to the containers, `Esc` goes back
one level. At the bottom, a pane opens for logs (`l`), shell (`s`), events
(`e`), YAML (`y`) and describe (`d`). `?` shows the help with all keys and filter forms.

Every column of the table has a filter field below the header: text (contains), a selection for
namespace, status, type, node and roles, numbers (`>3`, `<=5`, `3`) and age (`<10m`,
`>1h`, `<2d`). All filters apply together; invalid input is marked red and does not
filter. `/` jumps to the name filter (events: message), `F` resets all filters of the tab.
Above, a chip bar shows status filters with a counter (pods for example “Running”, “Waiting”,
“Error”, “Not ready”, “With restarts”; jobs “Running”, “Succeeded”, “Failed”;
events “Warning”, “Normal”, “Last 5 min”). Chips within a group combine with OR,
groups with each other with AND; `w` shows only what needs attention (for events only warnings).
Text filters from the context menu (e.g. `app=api`) appear as a “Filter” chip and can
be removed with ×. “Group by” (e.g. namespace, node, status, owner) combines rows
into groups that can be expanded and collapsed with a click. Each tab
remembers its filters and grouping, also in the workspace. Namespaces without pods are reached via “all”
and the namespace filter; without a configured namespace, the cluster tab starts with all
namespaces. Events are sorted by “Last seen” in descending order; jobs show their status, pods
also “Evicted” and “Unknown”, nodes a hint under pressure.

Right-click or `Shift+F10` opens a context menu in the cluster tab, also on node tiles,
problems and the bottom pane. It copies names, namespace, `kubectl` commands as well as
YAML and describe (masked the way they are displayed), jumps to owner, node and
related object, and with `Open SSH connection` opens the matching vault connection
to the node. New are Resume, Suspend and `Run now…` for CronJobs as well as
`Cordon node…` and `Uncordon node…`; all of them ask for confirmation and are blocked in
“Read only”. `drain` is only available as a copyable command.

The kubeconfig lives only in the main process's memory and is not written to
disk. The tunnel to the API server listens only on `127.0.0.1`.
Secret data is masked in the YAML view.

### Forward port

Right-click a running pod or a service → `Forward port…`. In the dialog you pick the port in the pod (the ports named in the manifest or `Other port…`) or the service port, and the local port. The same port is suggested; if you leave the field empty, Shellherd picks a free one. `Forward` starts the forward. The “Port forwards” bar at the bottom of the cluster tab shows `127.0.0.1:<port> → <target>`, the open connections and the last error, with `Open in browser`, `Copy address` and `Stop`.

- **127.0.0.1 only:** The port can only be reached from this computer, never from the network. There is no field for it.
- **Service:** Shellherd reads the selector and connects to the first ready pod (by name), on its `targetPort`, also when the port has a name. If the pod goes away, for example during a rollout, the next connection finds a new one by itself; running connections to the old pod end. Unlike `kubectl port-forward svc/…`, nothing has to be restarted. The bar names the pod (“via api-…:8080”). All connections go to this one pod; there is no load balancing.
- **Pod:** The forward stays with this pod name. After a container restart it keeps working, as it does for StatefulSet pods that come back under the same name. If the pod is replaced, the bar reports “Pod … does not exist (any more).” For Deployments, use the service instead.
- **Lifetime:** A forward belongs to its cluster tab. Closing the tab or the window, opening another vault or quitting Shellherd stops it. If the cluster reconnects, the local port stays open: new connections wait up to 30 seconds for the cluster, existing ones end. While locked, forwards keep running; new ones can only be started after unlocking. Nothing is saved, not even in the workspace.
- **“Read-only” and production:** A port forward changes nothing in the cluster and is therefore allowed under “Read-only” too. For production clusters the dialog names what becomes reachable; there is no name to type. Through the forward, programs can still read and write data, for example in a database, with that database's own login.
- **Permissions:** Kubernetes requires `create` on `pods/portforward` in the namespace (older versions `get`). The `edit` role has it, `view` does not. Services also need `get` on the service and `list` on pods. Without the permission the bar reports “No permission for port forwards in …”.
- **Limits:** At most 10 forwards at a time, at most 32 simultaneous connections per forward, TCP only. `Open in browser` uses `http`, for ports 443 and 8443 `https`. Programs that close their side of the connection after sending (for example `nc -N`, `socat`) get no reply.
- **Who reaches the port:** Every program and every user on this computer, including web pages in the browser through tricks such as DNS rebinding. There is no login on the port, just as with `kubectl port-forward`. So keep forwards open only as long as you need them, and on shared computers (terminal servers) do not forward to sensitive services.

### Logs of all pods

Right-click a Deployment, StatefulSet, DaemonSet, Job or Service → `Logs of all pods`. The **Logs** tab in the bottom panel then shows the logs of all its containers together. With the row only selected, `Show logs of all pods` starts the view; scrolling through rows alone never opens streams.

- **Order:** by the timestamp Kubernetes adds to every line, in UTC (`HH:MM:SS.mmm`), even when a node runs in local time. Each line starts with `pod/container` in one of four colors. If the node clocks drift apart, the order across pods can be off by that drift.
- **Filter and sources:** `Filter` shows only lines that contain the text, in the prefix or the message; matches are marked. Clicking a container chip hides it and shows it again.
- **Follow:** New lines appear at the bottom. Scroll up and the view stops; `Follow (12 new)` shows what came in, and a click jumps to the end.
- **Rollouts:** New pods join by themselves as soon as their container runs. Ended pods stay with “ended”. When a container restarts, Shellherd reads on from the last line. When a proxy or load balancer ends a quiet stream, Shellherd reads on after 5 seconds. When a stream fails, its chip shows “error” with the reason in the tooltip; switching `Compact`/`Raw` starts the view again.
- **`Compact` / `Raw`** work as for single logs; colors from the app are removed. `Copy` takes all matches, including those not shown.
- **Limits:** at most 20 containers at once (more wait and move up), the last 200 lines per container, 10,000 lines in total, the newest 2,000 matches shown. Lines over 4,000 characters are cut. With more than 8,000 lines per second Shellherd skips some and says so. Only the selector’s `matchLabels` count, as with “Show pods”; init containers are not included. After 100 containers in one view no new ones join; switching `Compact`/`Raw` starts the view again.
- **Permissions:** `list` and `watch` on pods and `get` on `pods/log`. “Read-only” allows the view. Changing the row, the tab or the format ends it; after a reconnect it starts again.

### Permission pre-check

Shellherd asks once per namespace what the Kubernetes account may do (`SelfSubjectRulesReview`, a pure query with no effect on the cluster). Context menu entries the account may not run are grayed out up front and name the missing permission, e.g. “No permission: patch on deployments in shop”. This covers restart, scale, delete, cordon/uncordon, suspend, resume and `Run now…`, as well as logs, shell, `Logs of all pods` and `Forward port…`. The keys `r`, `S`, `Ctrl+D`, `s`, `l` and `p` report the same reason.

- Shellherd asks at most once a minute per namespace while the cluster tab is visible, and right after a reconnect. A permission granted a moment ago can therefore look blocked for up to a minute.
- If the cluster cannot answer completely (for example with an external authorizer as on GKE or with Azure RBAC), if the query is forbidden, reports an evaluation error (such as a binding to a deleted role) or takes longer than 10 seconds, Shellherd greys out nothing; a missing permission then shows up as before, when you run the action.
- Rules that only cover certain object names count as allowed. Only what certainly fails is grayed out.
- Nodes are checked with the rules of the cluster’s default namespace.

### Analyze with AI

Right-click a pod, a Deployment, StatefulSet, DaemonSet, a Job or an event → `Analyze with AI`. For pod problems in the red bar, `Analyze` next to them is enough. The AI assistant opens with a matching question, for example “Why does this pod keep restarting?”, which you can change, and a preview of what Shellherd wants to send. Nothing goes out before `Send analysis`. `Discard` cancels without sending anything.

- **What goes along:** status, conditions and spec of the object (images, command, resources, probes, env, volumes), the last 15 events and the last 100 log lines of the conspicuous containers. After a restart the log lines of the previous container come along, plus the owning workload and the node. For a workload its pods come along, with events and logs of the most conspicuous pod. For an event, the event itself and the object it concerns go along. `Show the text to be sent` shows everything word for word, the preview names the size.
- **What never goes along:**
  - Secrets: Shellherd reads no Secrets and no ConfigMaps.
  - Env values from `secretKeyRef`: they appear as a reference only (`<Secret checkout-db/password>`).
  - Values of variables with names such as `PASSWORD`, `TOKEN` or `KEY`: they appear as `<hidden>`.
  - Annotations.

  Whatever still looks like a secret after that, for example a password in a log line, masking replaces with placeholders. For analyses it is always on.
- **Read-only:**
  - Shellherd only reads for this (`get`, `list` and `get` on `pods/log`) and never runs what the AI suggests. Commands in the answer have no button.
  - If a command changes the cluster (for example `delete`, `scale`, `rollout restart`, `apply`), it says “Changes the cluster. For information only, Shellherd does not run it.” below it.
  - “Read-only” allows the analysis.
- **Permissions:** If the account may not read logs, events, the owner or the node, only that part is missing. The preview says which one and why.
- **Follow-up questions:** After sending you can keep asking. Shellherd sends the context along every time so the model knows it. `Clear history` or a new analysis starts over.
- **Size and cost:**
  - at most 16,000 characters, about 4,000 tokens per request;
  - every follow-up question costs at least as much as the first;
  - for models with a small context window (below 8,000 tokens) an analysis is too large.
- **Limits:**
  - The AI only sees this excerpt: no metrics, no services, ingresses or network policies, no other namespaces, no logs before the last 100 lines and no content of ConfigMaps and Secrets.
  - Its answer is a guess from this data. Check it with the suggested read-only commands.
  - Logs can contain personal data. For production clusters the preview points this out separately.

### Argo CD and Harbor

In the cluster entry (`Edit` → `Cluster` tab → “Web interfaces (optional)”) you can enter the address of Argo CD and of Harbor, for example `https://argocd.example.com` and `https://harbor.example.com`. Only `https` addresses without a user name are allowed.

- **Recognizing Argo CD:** If an object carries the annotation `argocd.argoproj.io/tracking-id` (default since Argo CD 3) or the label `argocd.argoproj.io/instance`, its context menu shows “Argo CD: app …” at the top. Shellherd does not evaluate the label `app.kubernetes.io/instance`, because Helm sets it too.
- **`Open in Argo CD`** opens the app in your browser. Without an address the entry is grayed out and says why.
- **Self-heal hint:** Scaling, suspending, resuming and deleting a job on an object that Argo CD manages say in the confirmation whether Argo CD reverts the change, with the app’s sync and health status. For this Shellherd reads the Application in the cluster (`get` on `applications.argoproj.io`, in the namespace `argocd` or the namespace before `_` in the app name). If the account may not do that, if Argo CD runs in another cluster or if the cluster does not answer within 5 seconds, it says “may revert differences from Git (self-heal)”. For a restart the confirmation says that Argo CD usually does not revert it.
- **`Open in Harbor`** is offered on pods, containers, Deployments, StatefulSets and DaemonSets when the registry host of the image matches the Harbor address. For pods the link leads to the running artifact (with the vulnerability scan, if Harbor scans) as long as the cluster reports its digest; otherwise, and for workloads, it leads to the repository page with all tags. If the image lies elsewhere, the entry is grayed out: “Image is not in harbor.example.com.”
- **Read-only, links only:** Shellherd triggers no sync, no refresh, no rollback and no scan, and never queries Argo CD or Harbor itself. It only opens your browser; sign-in and permissions are handled there by Argo CD and Harbor as usual. The host of a link always comes from the cluster entry. Labels, annotations and image names from the cluster only decide the path.
- **Limits:** If the Applications live in a namespace other than `argocd` (for example `openshift-gitops`), the confirmation says “may revert”. Harbor links use the project name instead of Harbor’s internal project ID. If Harbor shows the project list or an error page instead of the artifact, your Harbor version does not accept the name.

## File view: keyboard and transfers

Typing in the file list jumps to the next entry whose name starts that way. The search follows the order shown, folders first. When you type quickly, Shellherd searches for the whole prefix (`no` finds `notes.md`); the same letter repeated moves to the next match each time. After a one-second pause the search starts over. Upper and lower case do not matter. This works on the local and the server side. The space bar, combinations with `Ctrl` or `Alt` and characters that need `AltGr` (such as `@`) do not jump.

`Ctrl+L` in the file list, a double-click on the path bar or ⚙ → `Go to…` turns the path bar into an input field. `Enter` opens the folder, `Esc` cancels. On the server, `~` and `~/…` lead to the home folder; a path without a leading `/` starts from the current folder. Locally, drive paths (`D:\Projects`, also with `/`), network shares (`\\server\share`), `~` and paths starting from the current folder work; device paths such as `\\?\` do not. If the folder is missing, is a file or you lack the rights, the error appears under the field and the previous folder stays.

`Ctrl+F` in the list or ⚙ → `Filter…` shows a filter field. It shows only entries whose name contains the text; upper and lower case do not matter. `Enter` or `↓` returns to the list. `Esc`, `×` or a folder change removes the filter.

⚙ → `Hide hidden files` hides names that start with a dot (`.bashrc`, `.git`). This applies separately to the local and the server side and is remembered for all connections. Locally only the dot counts, not the Windows attribute “Hidden”. The default is to show everything.

Hidden and filtered-out entries cannot be selected, copied, moved or deleted; `Ctrl+A` selects only what is visible. A folder is always copied or deleted completely, including the hidden files inside it. The status line shows how many entries are hidden (`4 hidden`). Nothing from the file view can be dragged into Explorer. To download, select the target folder on the left (for example with `Ctrl+L`) and press `F5`.

Running transfers show their speed next to the progress after the first second (`12 MB/s`), smoothed over the last few seconds. While the question about an existing file is open and on finished transfers no speed is shown. Auto-upload shows none. Shellherd keeps just under four megabytes of requests in flight and copies up to four files of a folder in parallel; the row names the files currently running.

Canceled or failed transfers can be resumed with `Resume`, also after `Reconnect`. This applies to uploads and downloads. Each file is first written as `name.part` and replaces the target only at the end. If you transfer the same file again later, Shellherd resumes automatically; there is no automatic reconnecting.

Before resuming, Shellherd checks the leftover `.part`: it must not be larger or older than the source, and the last megabyte before the resume point must equal the source. Shellherd resumes just under four megabytes before the end of the partial file, because data up to that point may still have been in flight; the megabyte before it is compared with the source. The row then shows “resumed from 4.1 GB”. If the partial file does not match, the transfer starts over and the row says so. A partial file of up to just under four megabytes is rewritten without a check and without a note.

`Cancel` keeps the partial file. `Discard partial file` deletes it (local files go to the recycle bin) and is unavailable while a transfer is running. For uploads it needs a connection. To start over, discard the partial file and transfer again. For folders Shellherd asks about files that are already finished as usual; `Only if newer` with `For all` skips them. Resuming works per file. Auto-upload still cleans up its own partial files.

`Verify` on a finished, resumed transfer computes the SHA-256 checksum of every file locally and with `sha256sum` (or `shasum` on macOS) on the server and shows whether they match. This needs a shell on the server; SFTP-only accounts report that no checksum is possible. File names with characters such as `&`, `$`, `\` or `'` cannot be verified. `Verify` is not offered for moves, covers up to 10,000 files per transfer and works only in the session in which the transfer ran.

Limits: If the source gets shorter while a resumed transfer runs, the target stays too long; `Verify` reveals it. Shellherd treats a file named `name.part` as its own. A folder with that name is never touched; the transfer reports an error instead.

## File view: auto-upload

Auto-upload mirrors a local folder into a server folder while the connection's file view is open. You set it up in the local pane: the gear ⚙ in the pane header offers `New file`, `New folder` and `Auto-upload` for the folder shown. Right-clicking a folder works too. The dialog asks for the local folder, the server folder (prefilled with the current server folder) and the excludes. `Start auto-upload` begins the comparison; a list below shows each binding as “Watching”, “Syncing…” or the error. The binding is stored in the vault and starts by itself the next time the file view opens.

**Rules:**

- **Local → server only.** Nothing is downloaded; Shellherd never fetches changes from the server.
- **Never deletes.** If you delete or rename a local file, the old one stays on the server (also for `Foo` → `foo`: the server then has both).
- **At start** size and modification time are compared: missing and locally newer files are uploaded once, afterwards only changes.
- **Newer on the server:** A file that is newer on the server, or was changed there by someone else, is skipped. The row shows the number (“2 skipped, newer on the server”), a notice the names. `Overwrite anyway` replaces all skipped files with the local ones.
- **Pause, Resume, Edit, Remove** are on the row. `Remove` only deletes the binding, no files.
- **Lost connection:** The binding pauses with the connection. After `Reconnect` it starts again and catches up on everything missed.

**Excludes** are a list of patterns, one per line, as in `.gitignore`. The defaults are `.git`, `node_modules/`, `~$*`, `*.swp`, `*.tmp` and `.DS_Store`.

| Pattern | Matches |
|---|---|
| `.git` | any file or folder `.git` at any level, with its contents |
| `node_modules/` | folders of that name only (trailing `/`) |
| `*.log` | all files ending in `.log`, hidden ones too |
| `/build/` | only the folder `build` directly in the bound folder, not `src/build` |
| `secrets/**/*.pem` | `.pem` files under `secrets` at any depth, from the bound folder only |

Without `/` a pattern applies at every level, with a leading or inner `/` only from the bound folder, with a trailing `/` only to folders. `\` counts as `/`. Upper and lower case do not matter (`Build/` also excludes `build`). There are no exceptions with `!`. Excluded folders are not traversed.

**Good to know:**

- **Exclude secrets:** The defaults do not exclude `.env`, keys or credential files. Exclude them yourself (for example `.env` and `*.pem`), otherwise they land on the server, new files with permissions 0644.
- **Renaming folders:** While the file view with an active binding is open, Windows does not let you rename or move the parent folder. Pause the binding or close the file view.
- **Unreadable subfolders:** If Shellherd cannot read a local subfolder, the comparison stops and the binding shows an error. Exclude the folder with a pattern.
- **Two bindings, one server folder:** Allowed. They do not overwrite each other silently but skip with a notice.
- **Paths are machine-specific:** The local path only applies on the computer that created the binding. On another computer the row reports that the folder is missing; you can edit or remove it there.
- **Set up in the main window only:** Setting up, editing, pausing and removing work in the main window only. In other windows bindings keep running, and `Overwrite anyway` works everywhere.
- **Network drives:** Changes on shares are reported unreliably; anything missed is caught up at the next start.

## Notices and connection state

Shellherd shows problems where they occur.

- **At the field:** An invalid entry appears in red directly below the field, and focus jumps to it.
- **In the pane:** If something fails in an area (sidebar, menu, terminal), a card with title, cause and button appears there.
- **Bottom right:** Background events appear as a notice. Errors stay until you close them. Info notices (5 seconds) and success notices (3 seconds) disappear on their own; a thin bar shows the time left, and it pauses while the mouse is over it or the window is hidden. At most three notices are visible.

**Connecting:** If connecting takes longer than 0.4 seconds, the pane shows the steps “Reaching server”, “Checking server key”, “Signing in” and “Opening shell” with the time per step. `Esc` or `Cancel` aborts. If the server answers slowly, a hint appears.

**Errors:** If the connection fails, the card names the cause (for example “Sign-in rejected”, “Server not responding”, “Server key has changed”) and the next step. Depending on the case, `Edit connection`, `Reconnect` or `Copy fingerprint` are offered; `Details` shows the server's raw text.

**Disconnected:** If the server ends the session or it drops, the output stays visible. A bar at the bottom says how long ago that was and offers `Reconnect` (`Enter`). This also applies to RDP and the file view. If Shellherd ended the session because of the configured idle time (see Settings → Connections), the bar names the reason “idle timeout”.

**Saving:** Buttons show “Saving…” and then briefly “Saved” without changing their width. If saving the vault file fails, the notice names the reason (read-only, locked by another program, folder missing, drive full). For container actions, the status column shows the target state (“stopping”, “restarting”) until the list has refreshed.

## Server keys

On first contact, compare the displayed SHA-256 fingerprint with a trusted source. Only explicitly confirmed keys are saved in `known-hosts.json` in the Electron user data directory. This file contains hosts, ports and public fingerprints, no credentials. It is located at `%APPDATA%\Shellherd\known-hosts.json`; on first start Shellherd takes it over once from `%APPDATA%\Terminus`. Mismatching keys and corrupted trust files abort the connection.

Settings → Connections → `Manage server keys` shows all confirmed and imported keys with host and port (hashed entries: “Hashed host name”), type for imported entries and SHA-256 fingerprint. The search field filters by host, type or fingerprint. `Remove` deletes an entry immediately; on the next connection Shellherd asks again. To accept an intended key change: remove the old entry, connect again, check the new fingerprint and confirm it. You find a hashed entry by the fingerprint that the error card names as `expected`.

`Import from known_hosts…` reads an OpenSSH file that you choose in the dialog (suggested: `%USERPROFILE%\.ssh\known_hosts`, at most 4 MiB). Taken over are host names, `[host]:port` and hashed names (`|1|…`) with Ed25519, ECDSA and RSA keys, also several per server. The list shows hashed entries as “Hashed host name”. `@revoked` lines apply to all hosts: a key marked this way is never accepted by Shellherd, not even after a prompt. Skipped are `@cert-authority`, patterns such as `*.example.com` or `!host`, certificates and security keys (`sk-…`). The import does not change any key you have confirmed in Shellherd: for such servers Shellherd's entry continues to apply, and if the file deviates from it, the result names the server. Shellherd reads `known_hosts` only after this click and never writes it.

## Remote access (development)

Only in an unpacked development build with `SHELLHERD_REMOTE_LAB=1` (independent of vault sync, which needs no development build), explicitly without security sign-off: the feature has no independent security review. Do not use it for real devices or real credentials.

**Flow:**

1. Both devices: Settings → `Set up remote access (development)`, enter the server address, `Connect`, then enroll the device with username, server password and a name for this device (`Enroll device`). The password goes to the server exactly once per device, and the server stores the device's public keys. After that the device signs in with its key only, without a password. The vault must be unlocked. The server password must not be the vault password: Shellherd checks this before sending and reports “The server password must not be your vault password. Nothing was sent to the server.” The device name has 1–64 characters: letters, digits, spaces and `- _ . , ( ) '`; a run of 8 or more characters from 0–9 and a–f is forbidden, even separated by spaces, because it looks like a verification code. If the device is already enrolled for this server at another address, enrollment first requires the tick `I have checked the address and enroll this device here again.` An already enrolled device shows `Open session` instead and needs no password. Without an operating system key store (note `Temporary device identity`) the enrollment lasts only until the server restarts or twelve hours after the last session.
2. `Announce this device online` (the name from the enrollment is used). Under `Fingerprint of this device` the dialog shows this device's fingerprint.
3. On the viewing device, the other device appears under `Online devices`, at first without a fingerprint. On the other device read its `Fingerprint of this device` and type the first 16 characters (the first two groups) into the field `First 16 characters of the fingerprint from the other device (the first two groups)` (case and spaces do not matter). Only then is `View screen` active. Read the fingerprint only from the other device's screen, never from the server, your own dialog or a device name.
4. The other device asks `Share your screen?` in the Shellherd window. On first contact you type there the first 16 characters of the requester's fingerprint, read from the requester's screen. The fingerprint is not shown in this window. `Share screen` is locked for the first second and active only with 16 valid characters.
5. After the click `Share screen` is locked (no double click), and the dialog says that the system dialog appears shortly and that you confirm there once more. The system dialog appears after about half a second at the earliest, with the requester's full fingerprint in groups of eight, the buttons `Decline` and `Share screen` and the note that the entire primary screen is shared. Only this click releases the capture. Capture and connection run in a separate window without access to your vault. On the viewing device the dialog shows `Establishing the encrypted connection…` until the encrypted channel is up (20 s at most, otherwise a connection error); the picture then appears in the “Remote view” window, without vault access. On the sharing device a bar in the main window shows who is watching, with `End`.
6. Either side can end at any time (`End connection` or `End`). If the viewing device closes the “Remote view” window, the connection ends as well and the sharing device loses the bar. Locking the vault also ends the connection.

**Verification and pins:**

- Signalling (offer, answer, candidates) runs through an encrypted channel between the two devices: Noise XX (`Noise_XX_25519_ChaChaPoly_BLAKE2b`) with the static device keys, ephemeral keys per session (forward secrecy) and a fixed prologue of server ID, session, nonce and purpose. The server only relays frames and sees no plaintext. The handshake confirms the other device's key against the verified fingerprint (full 256 bits); if it does not match, the session ends with an error before anything is sent. A server without this mechanism (`rendezvousNoise`) is rejected, there is no downgrade.
- A device counts as verified only after the typed check succeeded. Shellherd then remembers name and fingerprint, shows `Verified on …` and asks for no field again. Verified devices are listed with their full fingerprint.
- If the fingerprint of a known name changes, Shellherd reports “The fingerprint of … has changed. Verify it again.” and asks for the field again.
- Three wrong entries per session decline the request (`Verification failed three times. The request was declined.`).
- Whoever declines a request or misses the check three times mutes that device for 10 minutes. Further requests are deleted without a dialog; the dialog counts them as `… requests muted`. After a decline the server additionally refuses a new request from the same pair for 30 s.
- The pins are stored in the identity file, authenticated with a key from the operating system key store. A modified file is rejected (device identity error), not replaced. An older file from before this version is taken over; all devices then count as unverified.

**Limits:**

- View only. Mouse and keyboard are not transmitted.
- Same network (LAN) only, no TURN relay. Signalling through the server also works over WireGuard or Tailscale (see “Private network”); the picture connection itself stays limited to direct host candidates. Only direct connections over host candidates exist; behind NAT or across separate networks setup fails with “No direct connection possible”.
- A session lasts five minutes at most; after that a new request is needed.
- Lock screen, UAC prompts and the sign-in screen are not transmitted.
- On Linux there is no window protection: the Shellherd window is visible in the picture, too; the title of the main window reads “Shellherd – Bildschirm wird angesehen” (German UI) or its English equivalent. On Wayland the system shows its own picker for what is shared.
- On Windows Shellherd excludes its windows and RDP surfaces from the transmitted picture (V6). This is implemented, but the runtime on Windows has not been checked (recipe below). Before Windows 10 version 2004 there is only a black area instead of the exclusion, and child mode relies on Electron's window affinity.
- End closes the Remote view or sharing window immediately and ends its process; your main window stays untouched.
- The device identity is only persistent with an operating system key store. Without one it is temporary and the fingerprint changes on the next start. This also applies when the identity file cannot be written.
- Restoring an older valid identity file brings back old pins. A file in the old format resets all pins to unverified. The pins cannot be forged that way.
- An existing picture connection keeps running after a device is removed, because it runs directly between the devices (at most until the session ends after five minutes). The server rejects new requests from the removed device.
- Changing the server address requires a new enrollment. If the device is enrolled for another address, the dialog warns (“A foreign server can pose as your server by reporting the same server ID. …”), and enrollment only proceeds after the tick `I have checked the address and enroll this device here again.` Pins are kept per server ID and address. The real protection is the server: proofs are bound to its origin (see “Vault sync with your own server (beta)”).
- The name rule knows only a small table of lookalikes. Latin confusions (`O`/`0`, `l`/`1`) and separator letters outside 0–9 and a–f cannot be ruled out. Rely on the fingerprint on the other device, never on the name.
- Foreign objects in the account that are not a vault of this account are skipped by the sync and reported. They still use the server quota (100 objects, 32 MiB) until you remove them deliberately (see “Vault sync with your own server (beta)”).
- Existing pins from before the 16-character version (48 bits) stay valid and verified. The handshake nevertheless compares the full fingerprint.
- So far only a test picture has been transmitted (scene with fake capture); the scene can check real capture under X11 (`SHELLHERD_REMOTE_CAPTURE_FAKE=0`); this run is still pending. In a Wayland session (also via XWayland) screen capture currently delivers no picture or hangs; only the fake mode has been checked. Real capture on Windows has not been checked manually, and neither has the window protection on Windows and macOS during sharing.
- No network filter for the media window: a compromised media window could only send what it sees anyway through its own WebRTC, and it has no vault access. Video decoding may run in the GPU process on some hardware, which is shared with the main window.
- The `remote-scene.mjs` scene and real tests need a network interface with a LAN address on each device; loopback alone is not enough for WebRTC.

**What the check protects, and what it does not:**

- The typed check protects against a malicious server with an honest renderer: if the server substitutes a foreign key for a device, that device's fingerprint does not match the typed input and the request fails.
- It does not protect against a compromised renderer. The renderer knows the fingerprint and can fill the field itself. The native dialog with the full fingerprint secures the regular flow: screen sharing goes through permission and screen-source handlers in the main process, which release nothing without the dialog's consent for the current session. Remaining risk: a fully compromised renderer cannot click the dialog, but it can trigger a capture at any time and thereby open the dialog itself. Whether anything is shared is then decided solely by the person at the computer in the dialog.
- The typed check compares 16 hex characters, that is 64 bits. Whoever runs the server knows the fingerprints of all devices and can precompute a key with the same start for one device. That takes 2^64 key generations, clearly more expensive than with the former 48 bits, but no proof against an attacker with very large computing power. In addition the Noise handshake confirms the other device's key against the full fingerprint. A previously pinned 48-bit device stays valid; a pin theoretically ground in the lab in the meantime would be “confirmed” by the handshake. If in doubt, remove the pin and verify again.
- Capture and connection no longer run in the main window but in a separate media window with its own partition, no `desktopApi` and no vault access. Only this window may capture, exactly once and only after consent. The main window sees no data from the other side.
- Boundary (M4 remainder, now only for the media window): the media window is not attackable before the capture, because until then, after `hello` (with an empty `peerName`), it has processed no data from the other side in the agent window: the offer is only created after consent, and the answer follows later. After that the grant is used up and the main process rejects further requests. What remains are consent per session, main frame only and the CSP. On the viewing side the same holds for the “Remote view” window.
- The system dialog delay (V8) stops a double click from confirming in the system dialog: it appears after about 550 ms at the earliest, and the button in the main window is locked until then.

### Checking manually (Windows)

The window protection on Windows (V6) is implemented, but its runtime has not been checked on a real Windows machine yet. How to check it:

1. Start Shellherd with `SHELLHERD_REMOTE_LAB=1` on Windows 10 version 2004 or later, or Windows 11, unlock the vault and open an RDP tab.
2. Share the screen with a second device (flow above).
3. On the viewing device neither Shellherd windows nor the RDP surface may be visible: they are missing from the picture (Windows 10 from 2004) or black (older versions).
4. Alternatively check locally: lock the vault, start the Snipping Tool or OBS during the share and record the screen. The recording must not show Shellherd.
5. After `End`, Shellherd must be visible again in a new recording.

Report the result (Windows version, path, anything unusual) as a finding.

## Vault sync with your own server (beta)

**Beta · no independent security review.** Vault sync ships in the release app but is off by default. It has no independent security review. A server vault always keeps a local copy; without the server you keep working offline. The default is “local only”. A tunnel is no longer needed: the server speaks HTTPS directly.

### From zero to a synced vault

**1. Install the server on a Linux host.** Requirements: Docker Engine 28 or newer and Docker Compose v2. The installer pulls the signed image, sets up the server and Caddy (HTTPS) and prints a setup code for the first account at the end. It never asks for a password, never prints one and never changes a firewall.

```bash
# DNS name: Let's Encrypt, renewed automatically
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https sync.example.org
# IPv4 address or local name: internal certificate, the installer prints the fingerprint
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https 192.168.1.20
```

Without `--tls` the installer picks the internal certificate for IPv4 addresses, names without a dot and the endings `.local`, `.lan`, `.internal` and `.home.arpa`, and Let's Encrypt otherwise. The output ends with the line `Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.` (the installer prints in German); with the internal certificate it also prints `Zertifikat: intern, Fingerabdruck SHA-256: …`. Write the fingerprint down. The installer also prints the setup code (`Einrichtungscode (24 Stunden gültig, genau einmal): …`); note it for step 4. Running it again updates the server and keeps the accounts, devices and data; the fingerprint is printed again. An existing single account becomes the admin (see “Multiple users (company network)”).

**2. Open the firewall.** The installer prints the command but never changes the firewall. Inbound TCP: with Let's Encrypt **80 and 443** (80 only for issuing and renewing the certificate), with the internal certificate only **443**; no UDP, not 8787.

```bash
# ufw
sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw status
# firewalld
sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload
```

In the cloud (Hetzner, AWS, Azure, GCP) open the same ports in the security group. For Let's Encrypt the DNS name must point at the host. Docker trap: ports published by Docker bypass `ufw` rules because Docker writes its own iptables chains. That is why only Caddy publishes 80 and 443; the server itself has no host port. `ufw` protects host services here, not container ports; to block 80 or 443, do it in the security group or in the `DOCKER-USER` chain. Check from another machine with `curl -sS https://<host>/v1/info`. More notes (IPv6, pins per hostname, ACME errors): `server/README.md`, “Firewall und Netz”.

**3. Switch the beta on.** In Shellherd: Settings → General → “Beta” section → tick “Vault sync with your own server (beta)”. The hint reads: “No independent security review. A server vault always keeps a local copy; without the server you keep working offline. The default is "local only".” If the system has no secure key storage (for example Linux without a keyring) the box is disabled (“This system has no secure key storage; sync cannot be used here.”): the device enrollment would be lost on restart.

**4. Link the vault to the server.** Unlock the vault, Settings → Vault → “Synchronization” section (“This vault is local only.”) → “Sync with server…”. The dialog is titled “Sync your vault with your server” and carries the badge “Beta · no independent security review”.

1. Enter the server URL, exactly the address from the installer (`https://sync.example.org/`), and “Connect”. This only checks the server. The field also accepts an invitation link (`shellherd://join?…`).
2. With an internal certificate the dialog shows “The certificate of … is not publicly trusted. Compare the fingerprint with the installer output:” with the fingerprint and expiry date. Compare it **character by character** with the installer line, tick “The fingerprint matches” and choose “Trust certificate”. Shellherd remembers the fingerprint per hostname and connects again. A publicly trusted certificate (Let's Encrypt) skips this step.
3. On a new server “Create new account”: setup code, user name, suggested password and device name, “Create account”; the first account is the admin (see “Multiple users (company network)”). On a server with an existing account “With user name and password” and the device name, “Enroll device”. The password goes to the server once per device and is not stored.
4. On an empty account the first sync creates a recovery code and shows it exactly once. **Write it down.** Without it and without a device holding the sync key the account cannot be loaded.

After a successful manual sync the vault is linked: Settings → Vault shows “Server: <address>” with the buttons “Sync now” and “Use local only”.

**5. Status chip and offline behavior.** For a linked vault the header shows a chip next to the vault name. Clicking it opens the dialog and syncs. Open sessions, tabs and secondary windows stay in place. The phases:

| Chip | Meaning |
| --- | --- |
| “Sync: pending” | No run yet since unlocking or the last change |
| “Syncing…” | A run is active |
| “Sync: up to date” | Last synced (time in the tooltip) |
| “Sync: offline – local copy” | The server is unreachable; you keep working on the local copy |
| “Sync: conflict” | Two versions cannot be merged automatically; resolve in the dialog |
| “Sync: action needed” | The tooltip names the reason, such as a changed certificate or a device that is not enrolled |

The automatic mode runs on unlock, about 5 seconds after saving (upload) and at the fetch interval. It uploads local changes, fetches new versions from the server and applies them to the local vault file. It **never creates a recovery code, never replaces the sync key, never resolves conflicts, never imports and never trusts a certificate**; those only happen in the dialog after your confirmation. A certificate problem always shows “action needed” (never “offline”) because a changed fingerprint can be an attack; fetching pauses on a certificate problem too. A server vault stays usable when the server is down: everything keeps running on the local copy and the next run reconciles.

**Fetch interval:** Settings → Vault → “Fetch changes from the server”: every minute, every 5 (default), 15 or 60 minutes, or “Only on unlock and after saving”. The value applies to all linked vaults on this device. Shellherd uploads saved changes about 5 seconds after saving.

**The sync keeps sessions open.** Incoming changes are applied without touching tabs, sessions, secondary windows, the view (layout, workspace) or open dialogs. A running session keeps the values it started with. Affected connections are marked:

- A dot in the tab shows that the connection changed. Everything except name, comment, tags, color, icon, timeouts, Argo CD/Harbor address and folder position counts as a change. A connection that goes through a changed jump host counts too.
- The terminal shows the bar “Connection was changed – reconnect”. It never takes focus from the terminal; “Reconnect” starts the session with the new values and clears the marker.
- If the connection was deleted on another device, the tab says “Connection deleted” and the session keeps running until you close it.
- An open connection editor keeps your draft (saving overwrites the new values). If the connection was deleted, the editor closes with a notice.
- After applying, a notice tells how many connections changed. Toolbar commands that belonged to a deleted connection are removed and reported as well.

**Local parts and release.** The toolbar, workspace windows and the device-local connection data (startup commands, forwards, auto upload, key paths) belong to this device only and survive every sync. If another device changes the **target** of a connection (protocol, host, port, user, jump host, domain, authentication method, tool/command, kubeconfig, context, namespace, access hosts), Shellherd sets it to “disabled” so nobody can attach your local startup commands or forwards to a planted target. The tab shows “Connection changed, release needed”; the bar names the release and has no button. **Release required:** disabled connections open no terminal, SFTP, remote desktop or container session (message “Connection disabled”), not even through “Reconnect”. Check the connection in the editor and release it with right-click → “Enable”; then “Reconnect” appears. Sessions that are already running are not ended.

**Saving on an outdated state.** If a sync lands while you are editing, Shellherd rejects the save with “The vault was just updated by the sync …” instead of overwriting the new changes. Repeat your change.

**Restoring local parts from a backup.** Before applying incoming changes, every sync leaves a backup next to the vault file: `<vault>.sync-backup-<timestamp>.term`. Shellherd does **not** clean them up; delete old backups yourself. If toolbar commands, windows or device-local connection data are missing after a sync (for example from a version before 0.38.0), Settings → Vault → “Restore local parts from a backup …” brings them back. You choose a backup from the vault folder. Only gaps are filled: existing values stay, connections whose target has changed in the meantime are skipped, and new connections, target data or a release never come back. The backup must belong to the same vault and be encrypted with the same password.

**6. Lock enrollment, more devices with an enrollment code.** After the first device, lock password enrollment. The installer prints the command:

```bash
docker compose -f <folder>/compose.yaml stop server && docker compose -f <folder>/compose.yaml run --rm -T server lock-enrollment && docker compose -f <folder>/compose.yaml up -d
```

From then on the server accepts new devices only with an enrollment code. On an enrolled device “Invite device” creates the code (ten minutes, valid once); the new device chooses “With enrollment code” in the step “Enroll this device” (details below). Switch the beta on there as in step 3, link the vault as in step 4 or, without an open vault, load it via Settings → General → “Download vault from server…”. The downloaded vault is then linked to the server.

**7. Back to “Local only”.** Settings → Vault → “Use local only” and confirm (“Use local only?”). The vault stays a local file. The server copy and this device's enrollment remain, other devices keep syncing, and you can connect the vault again at any time. Switching the beta off ends the automatic mode immediately and closes all connections; the links are kept.

Quick test on one machine only: `install-server.sh --local` (address `http://127.0.0.1:8787/`, not `localhost`). Operation behind your own reverse proxy or `tailscale serve`: `--origin https://sync.example.home`. `--https` cannot be combined with `--origin`, `--local` or `--port`. Details and server operation: `server/README.md`, “Mit einem Befehl einrichten”.

**Private network (WireGuard/Tailscale):** In the remote access and sync dialogs the option `Private network (WireGuard/Tailscale): allow HTTP` allows HTTP for the address of a private tunnel (10/8, 172.16/12, 192.168/16, 100.64/10, IPv6 `fc00::/7`; no names, no `fe80::`, no public addresses). The option is meant only for a WireGuard or Tailscale address of this server: outside such a tunnel the network could read the server password and data. Your vault password stays local. Without the tick HTTP stays allowed only for `127.0.0.1` and `::1`. **Caution with 100.64/10:** this range is allowed because Tailscale uses it. Many providers also use it for carrier-grade NAT (CGNAT); then other customers share the same “private” network and could read the server password and data. Use the option only with Tailscale or WireGuard, not inside a provider NAT. Server operation is described in the server README (`compose.wireguard.yaml`).

**Compaction:** Every version carries its predecessors. If after a successful run the sync has exactly one head, no pending change and more than 32 versions, it uploads a summary of the head, keeps the newest 16 versions and removes the rest on the server. The summary lists the removed versions as a cumulative list (at most 256 entries, the oldest drop first). The dialog reports the result (`{{count}} older versions were compacted and removed from the server.`).

- A device that returns after a long absence with a locally present, since compacted version merges over the compacted base instead of reporting a history error.
- If it returns after such a long absence that the list has already cut off the common base, a history message appears. Reloading from the server then helps.
- If a device builds a change on a base that has since been compacted, other devices may see it as a conflict without a common base until that device syncs again.
- If an account has two heads with no computable common base, it stays a conflict without a resolution path, as before, and no compaction runs.
- An H1 server without delete lets the account keep growing with an H2 client until the server answers 507. Update server and clients together.
- Every sign-in of the account holds the right to delete (token, 15 min). Whoever abuses it can remove objects. The sync detects deletion of already confirmed objects (history message). Objects never seen before can be withheld unnoticed.

**Enrolling devices:** Settings → Vault → `Sync with server…`, server URL, `Connect` (the server is only checked, progress “Checking server …”), then username, server password and device name, `Enroll device`. The password crosses the wire once per device (TLS or private network). After that `Open session` opens a session with the device's key, without a password. There is no password login any more. The address you enter must be exactly the one the server knows as `SHELLHERD_SERVER_ORIGIN` (scheme and host, no path); enrollment, session and revocation are bound to this origin. If it differs, the dialog reports on `Connect` that the server could not be confirmed. If the device is already enrolled for this server at another address, `Enroll device` first requires the tick `I have checked the address and enroll this device here again.` The device name has 1–64 characters (letters, digits, spaces and `- _ . , ( ) '`); a run of 8 or more characters from 0–9 and a–f is forbidden, even separated by spaces. A server or client from before this procedure is not compatible: the dialog reports that the server does not support device sign-in. The server password must not be the vault password. This check before sending runs **only while the vault is unlocked**: with a locked vault there is nothing to compare, and the enrollment is not blocked. Unlock the vault first or deliberately choose a different password.

**Enrolling with an enrollment code:** In the step “Enroll this device” choose `With enrollment code` at the top instead of `With server password`. Then enter the enrollment code (32 characters) and a device name, `Enroll with code`; no server password is needed. An already enrolled device creates the code (see “Inviting a device”). If the server reports `invite-only` (the operator ran `lock-enrollment`, see the server README), `With enrollment code` is preselected. The password form stays selectable but ends with “This server accepts new devices only with an enrollment code. Create it on an enrolled device.” If the code is wrong, expired or already used, “The enrollment code is wrong, expired or already used. Create a new one on the enrolled device.” appears.

**Inviting a device:** On an enrolled device with an open vault, `Invite device` creates an enrollment code. It is shown in groups of four in the dialog, exactly once; `I have entered the code there` removes it. There is no copy button. The code is valid **ten minutes and exactly once**, even if the enrollment fails afterwards. From it the inviting device derives two separate values: one for the server (the enrollment) and one that opens an invite keybox with the sync key. The server only knows the enrollment derivation and cannot read the keybox. The new device thus gets enrollment **and** sync key with one code; it does not need the recovery code. The inviting device needs an existing sync key (otherwise `The recovery code is required for this sync.`) and a completed bootstrap. At most 4 invites per device and 16 in total are open, ten requests per minute. The device list shows `enrolled with a code from <name>` for the new device and `enrolled with the server password` for a password enrollment.

**Recovery code:** The sync encrypts versions with a random sync key, not with a key derived from the vault password. On the first sync of an empty account the first device creates a recovery code (32 characters, shown in groups of four) and stores a keybox with the sync key on the server. The dialog shows the code exactly once; `I have written the code down` removes it from the interface. There is deliberately no copy button (clipboard histories). The server does not know the code. Without the code and without a device that holds the sync key the account cannot be loaded. The code opens exactly the **current** sync key (the current epoch); after `Renew sync key` a new code applies and the old one opens nothing new. A new code without a new key no longer exists (`Generate a new recovery code` is gone). If the account holds versions of another sync key, Shellherd does not renew the key but reports this.

**Renewing the sync key (key epoch):** `Renew sync key` creates a new random sync key and a new recovery code. All data is stored again on the server under the new key (epoch +1), the data of the old epoch is removed. Removed devices, old codes and old server copies then can **no longer read anything new**. This replaces the earlier, honestly limited code change. The dialog asks first (“Sync on all devices first so nothing ends in a conflict.”, `Renew now`). The precondition: the sync is complete and without conflict, there are no unsynced local changes, and no other device has uploaded anything since your last sync; otherwise `Before renewing, the sync must be complete without conflicts and without pending local changes. Sync first.` The new code appears exactly once like the first one. After a device is removed (also a temporary one) the dialog shows `A device was removed. Renew the sync key so it can no longer read new data.`; the rotation never runs automatically.

Every other device reports at its next sync `The sync key was renewed on another device. Enter the new recovery code from the device that renewed it. An old code does not open the new key. Your local vault stays unchanged.` You enter the new code and the device adopts the new epoch, but only if a version of that epoch carries a valid author stamp of a known, not removed and acknowledged device. A device with an open “New device” notice does not count until you acknowledge it. On a freshly enrolled device, however, the first device list comes from the server unchecked. Otherwise it reports that a new key comes from no known device and takes nothing over. Local changes since the last sync are not lost: they are merged from a common base with the state of the new epoch, and a real contradiction becomes an ordinary conflict. If there is no unambiguous common base, the device reports the conflict without writing anything (way out: delete `.sync-state` and reload, re-enter unsynced changes by hand). If two devices rotate at the same time, one wins; the other reports `Another device renewed the sync key at the same time. Nothing was changed. Sync and try again.` The rotation needs a server with delete (an H1 server gives the message about the size, version or encryption profile). If the host ends the connection between the completion of the rotation and the display, the new code is lost; then `Renew sync key` again helps. **What the rotation cannot do:** an old server copy together with the old code still reads the old data. A device that was not removed but is secretly compromised keeps reading. A malicious server can withhold the new epoch from a device that has not adopted it yet; that device then keeps writing under the old key. The server sees the epoch number.

**Loading the vault on a second device:** Enroll the second device, then without an open vault (Settings → General → “Download vault from server…”) enter the `Recovery code` and a new vault password for the local file (repeat it), `Download vault from server`. If the device was enrolled with an enrollment code there is **no** code field (“This device was enrolled with an enrollment code and holds the sync key. Choose only a new password for the local vault file.”); the code stays in the main process (never in the dialog) until the import succeeds and is wiped afterwards. If the invite keybox is gone by then (ten minutes passed or key renewed), the dialog reports `The sync key from the enrollment code is no longer on the server, …`; then the recovery code helps. The same applies when syncing an open vault with a held code. The password stays local and may differ from the one on the first device. Received connections start disabled. When syncing an open vault on a device that does not yet hold the sync key, the dialog asks for the code.

**Managing devices:** `Devices of this account` lists all enrolled devices with name, time and the badges `this device`, `temporary` and `removed`. `Remove` revokes another device: it loses access to the server and the rendezvous at once, without further confirmation (enrolling it again with the password is possible). The own device cannot be removed in the interface. Changing the server password does not revoke devices. Next to each device it says how it was enrolled.

**New device in the account (roster TOFU):** For each enrollment the device pins the server's device list (in the identity file, at most 64 entries). On the first run it takes the list silently. After that a notice appears, `New device in the account: <name> (<how>). If you did not enroll it yourself, remove it, change the server password and renew the sync key.`, with `Acknowledged`, as soon as a device shows up that this device did not invite. A device that enrolled with an own enrollment code in the same connection appears as information, `Signed in with your enrollment code: <name>. If that was not you, remove the device, change the server password and renew the sync key.`, and is acknowledged the same way (so an intercepted code stands out). The notice does not block the sync. A known device with **another signing key** is a hard error: `The server’s device list contradicts the one stored last: a known device has another key. Nothing was synced. Check the server.` A revocation that the server “forgets” or lifts stays in force locally; `<name> was removed and is active again according to the server. This device keeps treating it as removed until you confirm.` appears, and only `Acknowledged` lifts the local revocation. After a server reset with a new roster the device reports all devices as new; for the same device with another key the way out is to forget the enrollment and enroll again. Temporary identities keep the pins in RAM only.

**Versions of removed devices:** Every version carries an author stamp (device and signature). A version of a removed device created after the removal is not applied automatically; the dialog reports `{{count}} versions from removed devices were not applied.` Versions from devices the server no longer knows (for example expired temporary devices) stay valid and are counted (`… come from devices the server no longer knows`).

**Remove foreign objects:** A server account holds exactly one vault. If the sync reports foreign objects, `Remove foreign objects` removes only objects that cannot be read with this account's sync key (vault unlocked), including objects in the format from before this version. Readable objects, including those of newer clients, are kept. The result reads `{{count}} foreign objects were removed.` (with zero, nothing is deleted). Encrypted **versions** made with another sync key are removed only on explicit request: the tick `Also remove encrypted versions created with another sync key` warns that a device still syncing with that key loses its server history (its local vault is kept).

**Other server (`.sync-state`):** The sync state next to the vault remembers the server ID. If it belongs to another server, the sync ends without changes with “The sync state of this vault belongs to another server. …”. To connect the vault to this server, delete the file `.sync-state` next to the vault (back it up first; with several devices follow the order in “Migration”).

**Upgrade to H3.1 (lab break):** The proof format changes (binding to the server origin). There is no compatibility path: all devices enroll again. Set `SHELLHERD_SERVER_ORIGIN` on the server and move away a `devices.json` of the previous stage (the server reports this at start). On each device `Open session` then fails with the sign-in message (username or server password wrong, or the device was removed); Shellherd forgets the old enrollment and you enroll the device again with the password. The old `.sync-state` of a vault stays readable. Sync first on the leading device, then on the others. Steps and commands are in the server README (“Upgrade auf H3.1”).

**Administering the server:** With the server stopped, `node server/main.mjs list-devices` (in the container `docker compose -f server/compose.yaml run --rm server list-devices`) lists all devices and `revoke-device <id>` revokes one. `lock-enrollment` and `unlock-enrollment` (also only with the server stopped) switch password enrollment off or on again. **Recommendation:** run `lock-enrollment` right after the first device; then the server accepts further devices only with an enrollment code (password form: 403, before the password check), and there is no value left that can be guessed online. At start `serve` warns while devices are enrolled and password enrollment is still open. Whoever loses all devices runs `unlock-enrollment` and enrolls one device with the password. After a password leak: stop the server, `rotate-password`, identify and revoke unknown devices, `lock-enrollment`, start the server and in the app `Renew sync key` (server README, “Nach einem Passwortleck”). A password change alone does not revoke devices. An optional Unix socket instead of a TCP port (`SHELLHERD_SERVER_SOCKET`, override `compose.socket.yaml`) limits setting `X-Forwarded-For` to processes with access to the socket (the proxy's group, root) (server README, “Unix-Socket hinter Caddy”). A **global password lock** limits guessing: after 20 wrong server passwords within 10 minutes the server answers everyone with 429 until the window ends. This can also keep the owner from enrolling if someone triggers the lock on purpose. Enrolled devices are not affected, and restarting the server lifts the lock. Own server passwords need at least 20 characters; the default is a generated password.

**Import with the same password:** If the device was enrolled with the password in the same connection and the new vault password on import is also that server password, the import is cancelled: “The vault password is also your server password, and that one was already sent to the server. The import was cancelled. Change the vault password on the source device and rotate the server password.” After a passwordless session this check does not exist, because Shellherd does not keep the password.

**Upgrade to H4 (lab break):** Envelope, keybox, author stamp, proof, sync state and identity file get new formats (key epochs, body digest in the proof, roster snapshot). Devices do **not** enroll again; the identity file becomes v4 automatically on first read. Update all devices and the server together (a client before H4 gets 400 and 401 on the new server, a new client reports `unavailable` on the old server). Order as in the migration below: sync everywhere first, on the first device delete `.sync-state` and sync again (epoch 1, new recovery code), on every further device reload the vault from the server. The old state gives `The local sync state comes from an older lab version. …`. Afterwards run `lock-enrollment` on the server.

**Checking the app (scenes):** The scene `sync-scene.mjs` (skill `run-app`) shows the flow with two instances: enrollment with the password, enrollment code, loading with the code, the “New device” notice, renewing the key, adoption with the new code, removal. It also runs in CI (Linux, `xvfb-run`). The scene `sync-beta-scene.mjs` shows the beta switch, the linked vault, the status chip and the certificate step on Windows and Linux without Docker and without a sync server.

**Migrating from a state before H3:** The sync state (`.sync-state`) and the server objects have a new format. Order with several devices: first sync all devices with the old state. Then on the first device delete the `.sync-state` file and sync again (the local vault is uploaded as a new root and the recovery code appears). On every further device do not sync the vault, reload it with `Download vault from server`. Syncing several devices independently creates two roots without a common base and thus a conflict without a resolution path. Old objects on the server can be deleted with `Remove foreign objects`.

**Limits (state H4):**

- Whoever knows the server password can enroll devices, revoke all others and delete objects. Without the code they do not read plaintext. Way out: stop the server, change the password (`rotate-password`), identify unknown devices with `list-devices` and revoke them with `revoke-device`, and enroll your own devices again if needed.
- Enrollment proves possession of the signing key, not of the Noise key. Whoever knows the password can occupy a foreign, not yet enrolled device ID (visible in the list; the real device then gets a conflict).
- A removed device keeps the sync key and its local data. It only stops reading new data after `Renew sync key`. The rotation never runs automatically.
- The enrollment code is valid ten minutes and once. Whoever intercepts it in that time gets enrollment and the current key (visible through “New device” and the enrollment type); way out: remove and rotate. After a server restart invite keyboxes stay until the inviting device syncs or rotates.
- The first run of the roster comparison trusts the device list (TOFU).
- A malicious server can withhold the new epoch from a device that has not adopted it; a forged higher epoch only blocks the sync. A fresh device with an old code sees `The recovery code is wrong …` after the cleanup instead of the renewal message.
- The quarantine applies to removed persistent devices. Removed temporary devices leave the device list; their versions are accepted and counted as “unknown author”. They cannot upload after removal because their session is gone.
- The quarantine can be bypassed: a device with the sync key can enter an unknown author, and the version is then accepted. It only holds back honest, stale or later replayed versions of removed devices. The stamp uses the author's clock; a clock running ahead can hold back a version created shortly before the removal, but never locks anything.
- Withholding objects never seen before (a consistent cut) stays undetectable.

### Multiple users (company network)

Since 0.41 a sync server has several users, for example for a team in a company network. Every user has their own separate storage area with their own vault, devices, enrollment codes and recovery code; the server still only sees encrypted data. A device always belongs to exactly one account. If you only need one account, none of this changes anything for you.

**Create the first account (admin).** At the end of the installation the installer prints a setup code (`Einrichtungscode (24 Stunden gültig, genau einmal): …`, the installer prints in German; it is stored in no file and in no process argument). In Shellherd open the sync dialog (Settings → Vault → “Sync with server…”), enter the server URL and, with an internal certificate, confirm the fingerprint. On a fresh server the switch at the top is on “Create new account”. Enter the setup code, a user name (1–64 characters: letters, digits, `_ . -`; the first character a letter, a digit or `_`) and the device name. Shellherd suggests the password (24 characters, “Suggest another” rolls a new one) and shows it only in this form. It is **not** your vault password; you only need it to enroll further devices of your own with “With user name and password”. Write it down. “Create account” signs the device in, the dialog says “Role: admin”, and the first sync creates the recovery code as usual. The setup code works exactly once and for 24 hours. If it has expired or was used, `setup-code` on the server creates a new one (see `server/README.md`).

**Manage the team (admins only).** As soon as an admin's vault is linked to the server, Settings has a “Team” tab. It connects to the stored server and shows:

- **Users:** per row name, badges “Admin”, “you” and “disabled”, devices, usage (of 32 MiB) and creation date. “Disable” ends all sessions and enrollment codes of this account at once; devices and data stay and come back with “Enable”. “Remove” asks first (“Remove account “…”?”) and deletes all server data and devices of the account; local vault files on the devices are kept. Your own row has no buttons, and the last active admin cannot be disabled or removed.
- **Invitation link:** validity in days (1–30, default 7) and optionally a maximum number of joins (1–100), then “Create invitation link”. The link (`shellherd://join?…`) is shown exactly once; “Copy” puts it on the clipboard. Lost it? Revoke it and create a new one. Below you see all links with expiry, number of joins and the names of those who joined; open links can be revoked.

**Joining with a link.** The invited person pastes the link unchanged into the first field of the sync dialog (“Server URL or invitation link”) and chooses “Connect”. If the link carries the fingerprint, the dialog shows “The fingerprint matches the invitation link.”; the box is pre-ticked, and you still confirm by clicking “Trust certificate”. Then comes “Create new account” without a setup code (“Invitation link recognized: create an account on <host>.”): user name, suggested password, device name. Whoever holds the link can create accounts while it is valid; share it only internally. An invalid, expired, revoked or used-up link says to ask the admin for a new one.

**Existing server.** A server with one account is migrated automatically when the new image starts for the first time: the old account becomes admin and keeps its user name, password, devices and data. Old devices keep working unchanged; you enroll further devices as before with “With user name and password” or “With enrollment code”. “Create new account” and the “Team” tab exist only on a server with multi-user support; on an older server Shellherd hides both. Details and the way back are in `server/README.md`, section “Mehrere Benutzer” (German).

### Older devices and new fields

From Shellherd 0.45 on, a device accepts sync states even if they contain fields its version does not know yet. It keeps these fields unchanged, also when you edit connections, folders or settings on this device, and uploads them again with the next sync. Devices with 0.44 or older still refuse such states, so keep all devices on 0.45 or later. New connection types, icons or colors still need the new version on every device.

### App or server too old

From Shellherd 0.46 on, the sync says which version is missing instead of just failing:

- **App too old:** A server can require a minimum app version. The sync chip and the dialog then show “This server requires Shellherd {version} or newer. Update Shellherd on this device; nothing is synced until then.” Update the app; your local vault stays unchanged.
- **Server too old:** If the server lacks a capability this app needs, the message names the server image that has it (“It needs the server image version {version} or newer”). Run `install-server.sh` again or update the image (see `server/README.md`, “Image aktualisieren”, German).
- **State from another device:** If another device saved a state this version cannot read, the sync does not take it over and names the required version. Update Shellherd on this device; your local vault is kept, and the other states keep syncing. The version named is the one the content needs, not the version of the device that saved it.
- **Newer vault:** A vault file that needs a newer version cannot be opened (“This vault needs Shellherd {version} or newer”).
- After signing in, the sync dialog shows “Server version {version}” if the server reports it.

Devices on 0.45 or older send no version. If a server requires 0.46.0 or newer, they see only a connection error; bring them to 0.46. This version itself is not a break: it locks out no device that worked with 0.45. Upcoming versions change the sync (enrollment, trash, known devices only, key renewal when a device is removed); bring all devices and the server image to 0.46 beforehand.

## Process boundaries and lifecycle

- Main: encrypted files, vault session key, `ssh2`, host key verification.
- Preload: explicit, typed IPC methods; events without the Electron event object.
- Renderer: React and xterm.js; no Node, file system or socket access.
- Media window (remote view, development only): own partition, no `desktopApi`, own preload (`remote-media.cjs`). It ends with the session, with the vault lock and with the main window.
- SSH requests use saved connection IDs and ownership-bound session IDs.
- Output pauses while xterm acknowledgements are pending; input and scrollback
  are limited. Terminal output is not logged to disk.
- Disconnecting, idle disconnect, closing the window, `Other vault file` and a renderer crash end the SSH session. Locking the vault (manual or automatic) does not; the credentials of open sessions stay in memory for that.
  With active sessions, closing is confirmed according to the vault setting.

The SSH tests run a local `ssh2` server with test keys generated at runtime
and synthetic credentials. They check real handshakes,
shell I/O, resize, errors, ownership boundaries, parallel sessions and backpressure.
Further tests cover tab selection and closing individual tabs as well as
serialized host key confirmations.

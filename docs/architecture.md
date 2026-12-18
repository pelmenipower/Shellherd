# Shellherd – Architektur und Stand

Diese Seite ist für Entwickler und neue Mitwirkende. Sie beschreibt, wie Shellherd gebaut ist, wo was liegt und was bis Version 0.44.0 fertig ist. Sie ersetzt weder das Handbuch (`docs/handbuch.md`, Sicht der Anwender) noch die Specs unter `docs/superpowers/specs/` (Entscheidungen je Änderung). Der Ablauf einer Änderung steht in `CONTRIBUTING.md`, die verbindlichen Regeln für Claude in `CLAUDE.md` und `AGENTS.md`, die Oberflächenregeln in `docs/design-system.md`.

Alle Pfade sind relativ zur Repo-Wurzel. Wo der Code etwas nicht festlegt, steht hier nichts.

## 1. Überblick

Shellherd ist ein lokaler, verschlüsselter Verbindungsmanager für Windows (x64) und Linux (x86_64, Ubuntu/Debian als DEB, AppImage). Er ist für Administratoren und Entwickler gedacht, die viele Server, Container und Cluster bedienen. Die Verbindungen liegen in einem Vault, einer einzelnen `.term`-Datei, verschlüsselt mit Argon2id und AES-256-GCM. Es gibt keinen Zwang zu einem Konto oder einem Server.

Hauptfunktionen:

- SSH-Terminals (xterm.js, `ssh2`) mit Sprunghost, Port-Weiterleitungen, Startbefehlen, Toolbar und Host-Schlüssel-Prüfung; lokale Shells (PowerShell, cmd, Bash, Zsh, Fish) und KI-Agenten-CLIs als Tab.
- SFTP-Dateiansicht mit Übertragungswarteschlange, Fortsetzen, Bearbeiten und Auto-Upload; eingebettetes RDP (nur Windows).
- Container-Ansichten für Docker, Podman und Proxmox (LXC/VMs) und Kubernetes-Cluster-Tabs (Live-Tabelle, Logs, Shell, Port-Weiterleitung, Aktionen), erreichbar über SSH-Hosts oder direkt.
- KI-Assistent neben dem Terminal, der Geheimnisse maskiert, bevor etwas den Rechner verlässt.
- Ansichten (Split-Layouts), Workspaces, abdockbare Nebenfenster, Deutsch und Englisch, helles und dunkles Thema.
- Optionaler Vault-Sync (Beta) über einen selbst betriebenen Server, bei dem der Server nur Verschlüsseltes sieht.

Technik: Electron 44, TypeScript, React 19, `electron-vite`, `zod`, `vitest`, `i18next`. Native Helfer: `native/Shellherd.RdpHost` und `native/Shellherd.Hello` (C#, nur Windows).

## 2. Prozessmodell

### 2.1 Prozesse und Fenster

| Teil | Ort | Aufgabe |
|---|---|---|
| Main | `src/main/index.ts` und Module | Dateien, Vault-Schlüssel, Netzwerk, Sitzungen, Fensterverwaltung. Kein UI. |
| Preload | `src/preload/index.ts` | baut per `contextBridge` das typisierte Objekt `desktopApi` (Typ `DesktopApi` in `src/shared/ipc.ts`). Im Kern reicht er `ipcRenderer.invoke`/`send` durch und abonniert Ereignisse. |
| Renderer, Hauptfenster | `src/renderer/src/App.tsx` (Rolle `main`) | hält den geöffneten Vault im Speicher, baut die ganze Oberfläche. Genau ein Hauptfenster. |
| Nebenfenster (Secondary) | `src/renderer/src/SecondaryWindow.tsx` (Rolle `secondary`, URL `?role=secondary`) | abgedockte Tabs und Ansichten. Kennt nur den Verbindungskatalog ohne Geheimnisse. |
| Medienfenster | `src/renderer/remote-media.html`, `src/preload/remote-media.ts`, `src/main/remote/media-window.ts` | nur im Fernzugriff-Lab (Entwicklungsbuilds): Bildaufnahme und -anzeige. Eigene Partition, kein `desktopApi`, nicht in der Fensterregistry. |
| Drag-Ghost | `src/main/drag-ghost.ts` | transparentes Fenster für die Ziehvorschau beim Abdocken, nicht registriert. |
| Native Helfer | `native/…` | `Shellherd.RdpHost.exe` (RDP-Fläche) und `Shellherd.Hello.exe` (Windows-Hello-Signatur), als Kindprozesse gestartet. |

`src/main/windows.ts` hält die `WindowRegistry`: Fenster nach `webContents.id`, Rolle, Bereitschaft (`whenReady`), Schließfreigabe (`allowClose`) und `windowAt(point)` für das Abdocken per Ziehen. `createWindow` in `src/main/index.ts` setzt für alle Fenster `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `devTools: false`, verweigert `window.open` und blockiert `will-navigate`. Locale und Fähigkeiten (`capabilities`, `src/main/platform/index.ts`) gehen als `additionalArguments` an den Preload. Es gibt eine Einzelinstanz-Sperre (`requestSingleInstanceLock`); eine zweite Instanz reicht eine Vault-Datei an das laufende Fenster weiter.

Sitzungen gehören einem Fenster (`ownerId` = `webContents.id`). `closeOwnerSessions` in `src/main/index.ts` ist der gemeinsame Abbau bei Absturz, Navigation, Schließen und Sperren. Tabs wechseln per `tabs:transfer` und `views:transfer` das Fenster; `moveSession` in `src/main/window-ipc.ts` überträgt den Besitzer, ohne die Sitzung zu beenden.

### 2.2 IPC

- **Kanäle:** `IPC_CHANNELS` in `src/shared/ipc.ts` listet die Namen (`vault:save`, `ssh:connect`, `sftp:transfer`, `kube:…` und so weiter, Muster `<bereich>:<aktion>`). Der Preload verwendet teils dieselben Konstanten, teils die gleichen Literale; maßgeblich ist der Typ `DesktopApi`.
- **Aufrufe:** `ipcMain.handle` für Anfragen und Antworten, `webContents.send` für Ereignisse (zum Beispiel `ssh:event`, `sftp:event`, `vault:locked`, `sync:status-changed`). Terminalausgabe läuft mit Sequenznummern und Quittungen (`ssh:ack`), damit xterm nicht überläuft (Rückdruck).
- **Validierung:** Jeder Handler prüft Eingaben im Main, nie im Vertrauen auf den Renderer. Die Schemas stehen bei den Handlern (`src/main/ssh/validation.ts`, `src/main/window-ipc.ts`, `src/main/files/ipc.ts`, `src/main/containers/validation.ts`, `src/main/kubernetes/ipc.ts`) oder in `src/shared/*-schema.ts`. `parseRequest(schema, request, code)` wirft bei Verstoß einen `AppError`. Die Schemas sind meist `.strict()`; das Vault-Schema ist es bewusst nicht (siehe 5.3).
- **Absender:** Berechtigungen prüft der Main am Sender, nicht am Kanalnamen.
  - `windowRegistry.requireMain(event)` verlangt Rolle `main` und den Hauptframe (`core.mainWindowOnly`). Das gilt für alles, was Vault, Einstellungen, Sync, Sprache und Thema ändert.
  - `requireSshSender(event)` (`src/main/ssh/ipc.ts`) lässt jedes registrierte Fenster zu, aber nur im Hauptframe. Das Medienfenster ist nicht registriert und erreicht damit nichts, was am Vault hängt.
  - Der Vault-Handler `registerVaultIpcHandlers` hat einen eigenen `guard`.
- **Fehler:** `AppError` (`src/shared/errors.ts`) trägt einen Code `<bereich>.<schlüssel>`, optionale `params`, `detail` (höchstens 500 Zeichen) und `causes`. Die Nachricht ist `§<code> {json}` (`encodeError`). Der Renderer erkennt sie mit `decodeError`, auch hinter dem Präfix `Error invoking remote method '…': ` von Electron, und übersetzt sie aus `src/shared/locales/<locale>/errors/<bereich>.json` (Bereiche: `ai`, `containers`, `core`, `files`, `kubernetes`, `ssh`). Der Typ `ErrorCode` leitet sich aus dem Katalog ab, ein unbekannter Code ist ein Typfehler. Fremder Text (Bibliotheksfehler) bleibt als `detail` an einem Code hängen, nie als Anzeigetext.
- **Ereignisse:** Main sendet gezielt an das besitzende Fenster (`ownerId`) oder an Haupt- und Nebenfenster (`windowRegistry.main()`, `secondaries()`).

### 2.3 Sicherheitsgrenzen

- **CSP:** `src/renderer/csp.ts` erzeugt die Richtlinie, das Vite-Plugin `shellherd-csp` in `electron.vite.config.ts` setzt sie als `<meta>` in beide HTML-Seiten. Produktiv: `default-src 'none'`, `script-src 'self'`, `connect-src 'self'`, `frame-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`. Die Medienseite hat zusätzlich `img-src 'none'` und `connect-src 'none'`. Test: `src/renderer/csp.test.ts`; die Szenen von `run-app` schlagen bei jeder CSP-Meldung in der Konsole fehl.
- **Berechtigungen:** `src/main/permissions.ts` verweigert alles, auch Geräte (HID, seriell, USB, Bluetooth). Bildschirmaufnahme gibt nur der Fernzugriff-Lab nach nativer Zustimmung frei, in Release-Builds nie.
- **Keine Geheimnisse im Renderer, soweit möglich:**
  - Sitzungen tragen nur eine Verbindungs-ID. Passwörter, Schlüsselpassphrasen und Kubeconfigs löst der Main selbst auf (`findConnection` in `src/main/ssh/session.ts`).
  - Nebenfenster bekommen `ConnectionCatalog` (`src/shared/windows.ts`), gebaut aus `redactSecrets` (`src/shared/vault/connections.ts`): SSH/SFTP-Anmeldung wird `agent`, RDP-Passwort und Login-Block fehlen, der Text einer eingefügten Kubeconfig ist leer.
  - Beim Sperren ersetzt der Hauptfenster-Renderer den Vault durch `redactVault` (wie oben, zusätzlich ohne `ai`, `toolbar` und `workflows`); ein Editor mit ungespeicherten Änderungen bleibt mit seinem Entwurf offen. Der Sitzungsschlüssel verlässt den Main nie.
  - Ausnahme, bewusst: Das entsperrte Hauptfenster hält den entschlüsselten Vault samt gespeicherter Zugangsdaten im Speicher, weil Editoren sie anzeigen und speichern. Der Schutz dort ist Sandbox, CSP und das Fehlen von Node.
- **Pfade und Dateien:** Vault-Dateien öffnet der Main nur nach einer Freigabe (`src/main/vault/path-grants.ts`: Dateidialog, Explorer-Start, „Zuletzt benutzt“, Ziehen von einem lokalen Laufwerk). UNC- und Gerätepfade lehnt er ab. Lokale Dateiansicht und Auto-Upload lehnen `\\?\` und `\\.\` ab (`AUTO_UPLOAD_LOCAL_PATH` in `src/shared/vault/schema.ts`).
- **Links:** `shell.openExternal` bekommt nur `http(s)`-Adressen über `webLinkHref` (`src/shared/links.ts`); Kubernetes-Links gehen nur an hinterlegte https-Basisadressen (`src/shared/kube-links.ts`).
- **Bildschirmaufnahme:** Während der Sperre und beim Fernzugriff nimmt `SharingProtection` (`src/main/remote/sharing-protection.ts`, in `index.ts` über `setLocked` und `setSharing` verdrahtet) alle Fenster aus Aufnahmen (`setContentProtection`).
- **Paketprüfung:** `scripts/check-win-package.mjs` liest die Electron-Fuses der gebauten App, `scripts/check-linux-package.mjs` prüft die Linux-Pakete.

## 3. Module im Main-Prozess

`src/main/index.ts` (rund 660 Zeilen) verdrahtet alles: Registrierung der IPC-Gruppen, Fenster, Sperren, Updates, Beenden. Die Fachlogik steht in den Ordnern darunter. Reine Logik liegt in `src/shared` oder in kleinen Modulen ohne Electron-Import, damit sie ohne App testbar ist.

### 3.1 Vault (`src/main/vault/`, `src/shared/vault/`)

- **Format:** `EncryptedVaultFile` (`src/shared/vault/file-format.ts`, `format: 'terminus-encrypted-vault'`, `version: 1`) mit `kdf` (Argon2id, Salt, Speicher, Durchläufe), `cipher` (AES-256-GCM, Nonce, Tag) und `payload`. Zusätzliche authentifizierte Daten sind `terminus-encrypted-vault:v1` (`crypto.ts`). Die Klartext-Struktur ist `Vault` (`format: 'terminus-vault'`, `version: 2`). Die Namen stammen aus der Zeit vor dem Umbenennen und bleiben, damit Dateien kompatibel sind. Dateiendung `.term`, ältere `.terminus` bleiben gültig (`ensureVaultFileExtension` in `storage.ts`).
- **Sitzung:** `VaultSessionManager` (`session.ts`) hält den abgeleiteten Schlüssel (`Buffer`), den Dateipfad, die Revision und die aktuelle Momentaufnahme. `saveCurrent` verlangt `baseRevision`; ein Speichern auf veraltetem Stand wird abgelehnt statt zu überschreiben (relevant, wenn ein Sync-Abgleich dazwischenkommt). `usePersistVault` im Renderer führt die Revision mit und macht ein fehlgeschlagenes Speichern rückgängig.
- **Schreiben:** `writeEncryptedVaultFile` (`storage.ts`) schreibt in eine Temp-Datei (`wx`, Modus 0600), `fsync`, dann `renameWithRetry` (`src/main/platform/rename-retry.ts`) und bei Bedarf ein Verzeichnis-`fsync`. `renameWithRetry` wiederholt unter Windows bis zu zehnmal (rund 1,8 s), wenn ein Virenscanner die Datei kurz sperrt (`EPERM`/`EACCES`/`EBUSY`); andere Fehler und Plattformen scheitern sofort. Dieselbe Hilfe nutzen `app-settings.ts`, `known-hosts.ts`, `hello.ts`, die Sync-Zustandsdateien und die Remote-Identität (`renameWithRetrySync` für synchrone Aufrufer). Vor Migrationen und Sync-Übernahmen legt `backupVaultFile` verschlüsselte Sicherungen neben die Datei (`<vault>.sync-backup-<Zeit>.term`, werden nie automatisch gelöscht).
- **Migration:** `src/shared/vault/migrations.ts` (`parseVaultDocument`) hebt ältere Dokumentstände an; `crypto.ts` prüft nach dem Entschlüsseln Schema (`VaultSchema`) und Konsistenz (`validateVaultConsistency`, `src/shared/vault/consistency.ts`).
- **Entsperren:** Passwort (`unlockVault`) oder Windows Hello (`hello.ts`, `hello-helper.ts`). Hello speichert nie das Passwort, sondern den Vault-Schlüssel, verschlüsselt mit einem Schlüssel aus einer Hello-Signatur (`Shellherd.Hello.exe`); Datei `hello-unlock.json` im Benutzerdatenordner, je Vault und Gerät.
- **Sperre:** `auto-lock.ts` zählt Eingaben aller Fenster (bei verbundenem RDP zusätzlich die Systemleerlaufzeit). Sperren trennt keine Sitzungen; die Zugangsdaten offener Sitzungen bleiben im Main-Speicher. `Andere Vault-Datei` trennt alles und schließt Nebenfenster.
- **Gerätelokale Teile im Vault:** Siehe 5.2. `local-parts.ts` und `local-parts-ipc.ts` stellen sie aus einer Sicherung wieder her.
- **Kleine Dateien im Benutzerdatenordner** (nicht im Vault): `settings.json` (`app-settings.ts`: Sprache, Thema, Fensterplatz, zuletzt benutzte Vaults, Update-Stand, Beta-Schalter, Sync-Verknüpfungen), `known-hosts.json`, `hello-unlock.json`, `remote-identity.json`, `sync-trust.json`. `user-data.ts` übernimmt beim ersten Start die Dateien des alten Terminus-Ordners.

### 3.2 SSH und Terminal (`src/main/ssh/`)

- `session.ts` (`SshSessionManager`): ein Manager für SSH-Shells, lokale Shells (`node-pty`), KI-Agenten-CLIs, Container- und Pod-Terminals. Höchstens `MAX_SSH_SESSIONS = 16` (`src/shared/ssh.ts`). Sitzungs-IDs sind UUIDs und besitzgebunden (`owns`, `transferOwner`).
- `client-config.ts` baut die `ssh2`-Konfiguration (Anmeldung per Agent, Schlüsseldatei oder Passwort, Keepalive, Verbindungs-Timeout, Leerlauf aus `src/shared/vault/timeouts.ts`). `auth-prompts.ts` führt `keyboard-interactive`-Dialoge (Einmalcode, 2FA) und setzt ein gespeichertes Passwort einmal automatisch ein.
- `jump.ts`: Sprunghost mit genau einem Hop; der Hop nutzt die eigenen Zeitlimits, Host-Schlüssel-Prüfung und Rückfragen der Sprunghost-Verbindung.
- `forwards.ts`, `socks5.ts`: lokal (-L), entfernt (-R) und SOCKS (-D); lokal und SOCKS hören nur auf `127.0.0.1`. Eine Weiterleitung läuft app-weit nur in einem Tab (`state: 'elsewhere'`).
- `known-hosts.ts`, `known-hosts-ipc.ts`, `known-hosts-parse.ts`: bestätigte Schlüssel in `known-hosts.json` (SHA-256-Fingerabdrücke), Rückfrage bei unbekannten oder geänderten Schlüsseln (serialisiert), Import aus OpenSSH-`known_hosts` (gehashte Namen, `@revoked`; `@cert-authority` und Muster werden übersprungen), Verwaltung unter Einstellungen → Verbindungen.
- `login.ts` (Startbefehle, `sudo -i`), `shell-cwd.ts` und `remote-path.ts` (aktuelles Verzeichnis des Terminals für SFTP, nur Linux-Server), `toolbar-checks.ts` und `src/shared/toolbar.ts` (Toolbar mit Hintergrundbefehlen und JSON-Anzeigen).
- `connection-test.ts` (`src/main`): Verbindungstest vor dem Speichern, auf Linux lehnt er RDP vor jedem Netzzugriff ab.

### 3.3 SFTP, Dateien, Übertragungen (`src/main/files/`)

- `sftp-session.ts` (`SftpSessionManager`): SFTP-Sitzung je Dateiansicht, ebenfalls besitzgebunden. `file-system.ts` abstrahiert lokal gegen entfernt (`sftp-file-system.ts`); entfernte Pfade sind immer POSIX.
- `transfer.ts`, `transfer-rate.ts`: Warteschlange, viele parallele Anfragen je Datei, bis zu vier Dateien parallel bei Ordnern, Fortsetzen von Teildateien, Konfliktabfragen. `verify.ts` vergleicht SHA-256 lokal und entfernt.
- `remote-edit.ts`: entfernte Textdateien lokal bearbeiten und beim Speichern hochladen; Skripte und Unbekanntes in Notepad, unter Linux ein erkannter grafischer Editor.
- `auto-upload.ts`: spiegelt einen lokalen Ordner einseitig auf den Server, löscht dort nie, Ausschlussmuster wie `.gitignore` (`src/shared/exclude-glob.ts`). Bindungen stehen am Verbindungsknoten (`autoUpload`, gerätelokal).
- Namen, die Windows nicht speichern kann, werden beim Download übersprungen oder abgelehnt.

### 3.4 RDP (`src/main/rdp/`, `native/Shellherd.RdpHost/`)

`host.ts` (`RdpSessionManager`) startet `Shellherd.RdpHost.exe` als Kindprozess und spricht ein zeilenbasiertes Protokoll mit ihm; die RDP-Fläche ist ein natives Fenster, das der Renderer per Geometrie (`rdp:bounds`, `rdp:visible`) positioniert (`src/renderer/src/native-surface.ts`). Zugangsdaten gehen nur im Main an den Helfer; `SHELLHERD_RDP_DEBUG` maskiert Passwörter. Nur Windows (`capabilities.rdp`); unter Linux erkennen UI und Main RDP als nicht unterstützt. Der Helfer wird mit `npm run build:rdp-host` gebaut (`scripts/build-rdp-host.mjs`). RDP-Fenster fallen unter Windows aus Aufnahmen heraus (`rdpSessionManager.protect`).

### 3.5 Lokale Shells und KI-CLIs

Lokale Shells laufen über `node-pty` in `ssh/session.ts`; welche es gibt, bestimmt `src/main/platform/index.ts` (Windows-Systempfade für PowerShell/cmd, Linux: Bash/Zsh/Fish aus absoluten `PATH`-Verzeichnissen). `node-pty` wird erst beim ersten lokalen Start geladen, ein defektes Modul bricht den App-Start nicht. KI-CLIs (`aicli`: Claude Code, Codex CLI, Gemini CLI oder ein eigener Befehl; `src/shared/ai-cli.ts`) sind lokale Shells mit Startbefehl im gewählten Ordner.

### 3.6 Container (`src/main/containers/`, `src/shared/containers*.ts`)

- `discovery.ts` (`ContainerDiscovery`): erkennt je SSH-Host Docker, Podman und Proxmox (`pct`/`qm`) und führt Aktionen aus. Auf dem Server wird nichts installiert; alle Befehle laufen über `runner.ts` (`RemoteHost`, eine SSH-Verbindung oder lokal per `execFile` ohne Shell).
- `commands.ts` baut Argumentlisten, nie Shell-Strings aus Nutzereingaben (`ContainerInputError`, `shellJoin`). Für entfernte Ausführung zitiert es sie sicher; die POSIX-Tests laufen nur mit vorhandener `sh`.
- `sudo.ts`, `sudo-run.ts`, `sudo-rejections.ts`: Option „Container-Befehle mit sudo ausführen“ (`sudo -n`, im Passwortmodus einmal je Poll anmelden); abgelehnte Passwörter merkt sich ein gemeinsames `SudoRejections` für Listen, Tabs und Cluster.
- `inventory-batch.ts`, `inventory-parsers.ts`: die vier Listen (Container, Images, Volumes, Netzwerke) in einem Befehl; `maskInspect` maskiert Umgebungswerte mit sensiblen Namen im Inspect.
- Renderer: `container-view.ts` (reiner Reducer), `container-*.ts`, `src/renderer/src/components/containers/`.

### 3.7 Kubernetes (`src/main/kubernetes/`)

- **Zugang** (`access.ts`, `direct.ts`, `kubeconfig.ts`, `tunnel.ts`, `session.ts`):
  - *Über SSH-Host:* `openAccess` liest die Kubeconfig auf dem Zugangshost (automatisch erkannt oder Pfad; `sudo` für `admin.conf`) und öffnet einen lokalen SSH-Tunnel zum API-Server. Mehrere `accessHosts` dienen als Ausweichziele (Failover). Der Client verbindet gegen `127.0.0.1:<Port>` mit dem ursprünglichen Namen als `tlsServerName`.
  - *Direkt:* `kubeconfig.source` ist `inline` (eingefügter Text, verschlüsselt im Vault) oder `file` (Datei auf diesem Rechner). Dann gibt es keine `accessHosts` (`KubernetesConnectionNodeSchema.refine`). Login-Programme (`exec`) laufen nur nach ausdrücklicher Freigabe des genauen Befehls (`execConsent`).
  - `KubeconfigPolicy` (`ssh`, `inline`, `file`) entscheidet, was erlaubt ist. `token-file` wird immer abgelehnt; bei direktem Zugang auch `auth-provider`, `proxy-url`, `insecure-skip-tls-verify` sowie UNC- und Gerätepfade.
- **Daten:** `watch.ts` (`ResourceWatcher`, Watch mit Wiederaufnahme), `overview.ts`, `rows.ts`, `describe.ts`; Ansicht und Filter sind im Renderer reine Module (`kube-view.ts`, `kube-columns.ts`, `src/shared/kube-filter.ts`).
- **Logs:** `workload-logs.ts` (Logs aller Pods eines Workloads, nach Zeit gemischt), `log-format.ts`; Suche in Logs `src/renderer/src/log-search.ts`.
- **Port-Weiterleitung:** `forwards.ts`: nur `127.0.0.1`, nicht gespeichert, lebt so lange wie der Cluster-Tab, braucht `create` auf `pods/portforward`.
- **Aktionen:** `actions.ts` (Neustart, Skalieren, Löschen, CronJob, cordon/uncordon, Job löschen); `drain` ist nur ein kopierbarer Befehl. Vorabprüfung der Rechte über `selfsubjectrulesreviews` je Namespace (`src/shared/kube-access.ts`, `renderer/kube-access.ts`); gesperrte Aktionen nennen das fehlende Recht. Cluster mit `readOnly` und `production` ändern Bestätigungen und Sperren.
- **Argo CD und Harbor:** `argo.ts` liest nur (`get` auf die Application); Links nur an hinterlegte https-Adressen.
- **Diagnose:** `diagnose.ts` sammelt Status, Events, Logzeilen und Spezifikation für „Mit KI analysieren“; Secrets liest Shellherd nie.

### 3.8 KI-Assistent (`src/main/ai/`, `src/shared/ai.ts`)

`assistant.ts` (`AssistantService`) führt Unterhaltungen (höchstens 3 parallel, 256 gemerkte Unterhaltungen), `providers.ts` spricht OpenAI-kompatible Endpunkte (auch Ollama, LM Studio), Azure AI Foundry, Anthropic (`@anthropic-ai/sdk`) und Gemini. Schlüssel liegen verschlüsselt im Vault (`ai.providers`). Der Assistent tippt nie selbst Befehle ein; „Eintippen“ schreibt in die Eingabezeile.

`secret-mask.ts` (`SecretMasker`) ersetzt vor dem Senden Geheimnisse durch stabile Platzhalter `[SECRET_n]` je Unterhaltung: Vault-Werte ab sechs Zeichen (`MIN_LITERAL_LENGTH`), private Schlüssel, `password=`-Werte, Passwörter in Adressen, Bearer- und Basic-Header, bekannte Schlüsselformate (AWS, GitHub, GitLab, Slack, Stripe, npm, OpenAI, Anthropic und weitere) und Werte aus Kubeconfigs. Überschreiten neue Funde die Grenzen je Unterhaltung (`MAX_NUMBERS`, `MAX_STORED_CHARS`), scheitert die Maskierung geschlossen; Vault-Werte werden nie abgewiesen. Sie ist für jeden Anbieter an und je Anbieter abschaltbar (`maskSecrets`); für Cluster-Analysen ist sie immer an.

### 3.9 Fernsteuerung und Remote-Agent (`src/main/remote/`, nur Entwicklung)

Der Fernzugriff ist ein Lab: Er ist nur in Entwicklungsbuilds enthalten (`__SHELLHERD_LABS__`, in Release-Builds mit `SHELLHERD_RELEASE=1` auf `false`, `src/main/labs.ts` wird dort nicht importiert) und braucht zusätzlich `SHELLHERD_REMOTE_LAB=1`. Umfang: Bildschirm eines anderen Shellherd-Geräts ansehen (kein Steuern), direkt per WebRTC (nur Host-Kandidaten, kein TURN), Sitzungen von höchstens fünf Minuten. `presence.ts` und der Rendezvous-Server vermitteln Geräte; der Signalkanal läuft über Noise XX; der Anfang des Fingerabdrucks (16 Hex-Zeichen) muss beidseitig getippt werden, außer das Gerät ist schon bestätigt; die Freigabe erteilt ein nativer Systemdialog im Main (`dialog.showMessageBox` in `lab-ipc.ts`), nie ein Renderer-Klick. Aufnahme und Bild leben im Medienfenster (`media-window.ts`) mit eigener Partition. Es gibt keinen unabhängigen Sicherheitsreview. Hintergrund: `docs/plans/selfhosted-e2ee.md`, `docs/plans/selfhosted-threat-model.md`.

### 3.10 Sync (`src/main/sync-prototype/`)

Der Ordnername stammt aus dem Prototyp; der Code ist die Beta-Funktion der Release-App. Siehe Abschnitt 6.

### 3.11 Import (`src/main/import-*.ts`, `src/shared/import*.ts`)

Importe aus OpenSSH (`~/.ssh/config`), PuTTY und WinSCP (Registry, nur Windows) und mRemoteNG (`confCons.xml`, auch verschlüsselt: `import-mremoteng-crypto.ts`). `import-worker.ts` parst in einem Worker, `import-session.ts` hält die Vorschau, `import-commit.ts` schreibt in den Vault. Passwörter werden nie importiert, außer bei mRemoteNG auf ausdrücklichen Wunsch.

### 3.12 Updates (`src/main/update-check.ts`, `update-launch.ts`)

Höchstens einmal am Tag fragt Shellherd nach dem Entsperren bei GitHub (`releases/latest`) und zeigt eine neuere Version in der Statusleiste an. Gesendet wird nur die Anfrage; der Schalter ist unter Einstellungen → Allgemein abschaltbar. „Jetzt aktualisieren“ startet nach Bestätigung `install.ps1` bzw. `install.sh` in einem sichtbaren Terminal (`planUpdateLaunch`, getrennt nach `setup`, `portable`, `deb`, `appimage`; Umgebung ohne `SHELLHERD_*`/`ELECTRON_*`/AppImage-Variablen), das die Downloads gegen die signierten Prüfsummen des Releases prüft. Dev-Builds und nicht erkannte Installationsarten bieten das nicht an.

### 3.13 Sprache im Main

`src/main/i18n.ts` hat eine eigene `i18next`-Instanz mit dem Namespace `main` (`mainT`), getrennt vom Renderer. `src/main/locale.ts` hält die Spracheinstellung (`system`, `de-DE`, `en-US`) und sendet Änderungen an alle Fenster.

## 4. Renderer

### 4.1 Aufbau

- **Einstieg:** `src/renderer/src/main.tsx` wählt `App` oder `SecondaryWindow` nach `?role=`. `App.tsx` (rund 1.500 Zeilen) ist die Zentrale: Vault-Zustand, Tabs, Ansichten, Dialoge, Sperren, Sync-Anzeige. Neue Logik gehört nicht dorthin, sondern in reine Module und in `components/`.
- **Baum:** `components/VaultTree.tsx`. Zeilen haben keine Knöpfe; alles läuft über das Kontextmenü (`components/ContextMenu.tsx`, Rechtsklick, Menütaste, Umschalt+F10) und gilt immer für die angeklickte Zeile. Was Doppelklick und die Leiste des Menüs tun, legen `tree-actions.ts` (IDs sind ein Vertrag: nur hinzufügen, nie umbenennen) und `settings.treeActions` im Vault fest; ausgeführt wird in `tree-action-run.ts`. Suche: `vault-search.ts`.
- **Editoren:** `ConnectionForm.tsx`, `ClusterForm.tsx`, `FolderEditor.tsx` mit Tabs (`editor-tabs.ts`: Verbindung, Sitzung, Weiterleitungen, Cluster, Allgemein; je Protokoll die passenden, Fehler springen zum Feld im passenden Tab). Formularwerte sind Strings (`connection-form.ts`), Validierung und Umwandlung in Knoten sind reine Funktionen. Symbol und Farbe: `AppearanceFields.tsx`, `ColorField.tsx`, `FolderIcon.tsx`.
- **Einstellungen:** `components/SettingsDialog.tsx` mit Tabs aus `settings-sections.ts`: `general`, `vault`, `connections`, `terminal`, `views`, `assistant` und `team` (nur für Admins eines Mehrbenutzer-Servers bei eingeschalteter Beta). Ohne Vault gibt es nur `general`. Der zuletzt gewählte Tab bleibt im Modulzustand erhalten.
- **Tabs, Ansichten, Layout:**
  - `terminal-tabs.ts`: ein Tab trägt nur Metadaten (`TerminalTab`), nie Zugangsdaten. Es gibt SSH-, Datei-, Container-, Cluster-, RDP- und Willkommens-Tabs.
  - `terminal-layout.ts`: Split-Baum aus Bereichen (`pane`) und Teilungen (`split`), bis zu vier Bereiche je Ansicht, Hooks `useTerminalLayout`, `useTerminalTabs`.
  - `terminal-views.ts`: Ansichten (`LiveView`), jeder Tab gehört genau einer Ansicht; `syncViews` hält sie konsistent. Ansichten haben Namen (gespeichert höchstens 60 Zeichen) und lassen sich als Ganzes abdocken oder mit ihren Verbindungen schließen (`useViewControls`).
  - Workspaces: gespeicherte Ansichten, Fenster (`windows`, bis zu 8) und Farbe; Umschalter `components/WorkspaceControls.tsx`, Verwaltung `WorkspaceManageDialog.tsx`, Namensregeln `src/shared/vault/workspace-names.ts`, Verbindungen eines Workspaces `workspace-connections.ts`.
  - Abdocken: `useTabTransfer.ts` mit Ziehen über Fenstergrenzen (Main liefert `tabs:drag-move`/`tabs:drag-hover`).
- **Sperre und Sync-Anzeige:** `LockScreen.tsx`, `SyncBadge.tsx` (`sync-badge.ts`), `SyncLabDialog.tsx`, `TeamSettings.tsx`.
- **Texte:** `src/renderer/src/i18n.ts` (`t()` für Logikmodule, `useT()` in Komponenten). Kataloge in `src/shared/locales/{de-DE,en-US}/<namespace>.json` (`app`, `assistant`, `common`, `connection`, `containers`, `files`, `kubeActions`, `kubernetes`, `main`, `remoteLab`, `syncLab`, `terminal`, `toolbar`, `vault`) und `errors/`. Zahlen, Daten und Sortierung nur über `src/shared/format.ts` (`formatDateTime`, Zahlenformat, Collator), nie `localeCompare` oder `new Intl.*` in Komponenten.
- **Design:** `src/renderer/src/tokens.css` ist die einzige Quelle für Farben, Maße, Ebenen, Schatten und Bewegung; jede andere CSS-Datei nutzt nur `var(--…)`. Details in `docs/design-system.md`. Dunkel ist Standard; das helle Thema tauscht nur Werte (`src/shared/theme.ts`, `nativeTheme.themeSource` im Main).

### 4.2 Wichtige reine Module (Auswahl)

| Modul | Aufgabe |
|---|---|
| `terminal-layout.ts`, `terminal-views.ts`, `terminal-tabs.ts` | Layout, Ansichten, Tab-Zustand ohne React |
| `container-view.ts`, `kube-view.ts` | Reducer der Container- und Cluster-Ansicht |
| `connection-form.ts`, `folder-edit.ts`, `cluster-form.ts`, `forward-form.ts` | Formularlogik |
| `tree-actions.ts`, `tree-action-run.ts`, `tree-actions-draft.ts` | Baum-Aktionen und ihr Editor |
| `confirm-action.ts`, `connect-timeline.ts`, `connection-error-text.ts` | Rückfragen, Verbindungsschritte, Fehlerkarten |
| `src/shared/vault/mutations.ts`, `connections.ts`, `connection-delta.ts`, `consistency.ts` | Vault ändern, Verbindungen finden, Änderungen nach Sync erkennen, Verweise prüfen |
| `src/shared/format.ts`, `errors.ts`, `kubernetes.ts`, `containers.ts` | gemeinsame Typen und Formate |

## 5. Datenmodell

### 5.1 Vault

Typen in `src/shared/vault/types.ts`, Schemas in `src/shared/vault/schema.ts` (`VaultSchema`). Oberste Ebene:

| Feld | Inhalt |
|---|---|
| `format`, `version` | `'terminus-vault'`, `2` |
| `id`, `name`, `comment`, `createdAt`, `updatedAt` | Identität; `updatedAt` wird bei jedem Speichern streng wachsend gesetzt |
| `nodes` | Baum aus Ordnern und Verbindungen (`VaultNodeSchema`) |
| `workspaces` | gespeicherte Arbeitsumgebungen |
| `settings` | `VaultSettings` (siehe unten) |
| `ai` | Anbieter des Assistenten (optional) |
| `toolbar` | Toolbar-Konfiguration (optional) |
| `workflows` | stillgelegte Altdaten; bleiben beim Speichern erhalten, keine Funktion mehr |

**`nodes`:**

- *Ordner* (`FolderNodeSchema`): `id`, `name`, `comment?`, `icon?` (eines von 20, `FOLDER_ICONS`), `color?` (Zeichenkette; der Renderer wendet nur `#RRGGBB` an), `children`.
- *Verbindungen* (`ConnectionNodeSchema`, diskriminiert nach `protocol`): gemeinsam `id`, `name`, `comment?`, `tags`, `color?`, `icon?` (`CONNECTION_ICONS`), `disabled?`. Protokolle: `ssh` (Anmeldung `agent`/`password`/`privateKey`, `jumpHost?`, `forwards?`, `autoUpload?`, `timeouts?`, `login?` mit `sudo` und `commands`, `containers.sudo?`), `sftp`, `rdp` (`password?`, `rdp.domain`, `rdp.clipboard`), `powershell`/`cmd`/`bash`/`zsh`/`fish` (`workingDirectory?`), `aicli` (`tool`, `command?`) und `kubernetes` (`accessHosts`, `kubeconfig` als `auto`/`path`/`inline`/`file`, `context?`, `namespace?`, `production`, `readOnly`, `argoUrl?`, `harborUrl?`).
- Grenzen stehen im Schema (zum Beispiel höchstens 16 Weiterleitungen und 16 Auto-Upload-Bindungen je Verbindung, höchstens 20 Startbefehle zu je 500 Zeichen).

**`settings`:** `theme`, `autoLockMinutes` (0 = aus, höchstens 1.440), `confirmBeforeClosingSession`, `timeouts?`, `terminal?` (Schrift, Größe, Verlauf, Cursor), `viewColors?` (je Ansichtsart), `treeActions?` (je Typ `ssh`, `sftp`, `rdp`, `local`, `kubernetes`, `folder`: `doubleClick` und `quick`; unbekannte IDs bleiben Zeichenketten und werden von `effectiveTreeActions` gefiltert).

**`workspaces`:** `id`, `name`, `comment?`, `color?` (wie bei Ordnern nur `#RRGGBB` wirksam), `layout` (Baum aus `pane`/`split`; ein `pane` nennt `connectionIds` und optional `fileBrowsers`, `containerViews`, `containerTabs`, `kubeTabs`), `views?` (1 bis 12, je Name und Layout), `windows?` (bis 8 Nebenfenster mit Position, Layout und Ansichten).

**`toolbar`:** `ToolbarConfig` (`src/shared/toolbar.ts`, `ToolbarConfigSchema`): Befehlsknöpfe und dynamische Anzeigen für eine Verbindung oder alle SSH-Verbindungen.

### 5.2 Gerätelokale Teile

Manche Daten stehen im Vault, gelten aber nur für dieses Gerät, weil sie Pfade oder Gewohnheiten dieses Rechners enthalten. Beim Sync trennt `splitVaultForSync` (`src/main/sync-prototype/vault-merge.ts`) sie ab und `materializeVault` setzt sie nach der Übernahme wieder ein:

- je Verbindung `workingDirectory`, `autoUpload`, `login`, `forwards`, `containers`, `disabled`, `keyPath` und `passphrase` (Schlüsselanmeldung), `kubeconfig.path` (Quelle `path`), `rdp.clipboard`;
- je Workspace `windows`;
- `toolbar` und `workflows`;
- die Sitzungsrichtlinie `settings.autoLockMinutes`, `confirmBeforeClosingSession`, `timeouts`.
- Neue gerätelokale Felder stehen ab 0.45 ausschließlich unter `device` (Wurzel, Ordner, Verbindung, Workspace). Der Sync trennt `device` ab wie `keyPath`, setzt es beim Übernehmen wieder ein und lehnt eine portable Form mit `device` ab. Wer einen Eintrag aus `device` liest, prüft ihn mit einem eigenen Schema.

`ai` bleibt Teil des geteilten Dokuments, ist aber freigabepflichtig: Ändert ein anderes Gerät die KI-Anbieter, behält das Gerät seine eigenen, bis der Nutzer die geänderten freigibt (`needsApproval`).

Außerhalb des Vaults, nur lokal: alles aus 3.1 unter „Kleine Dateien im Benutzerdatenordner“, die Sync-Zustandsdatei `<vault>.term.sync-state` neben dem Vault und die zuletzt benutzten Workspaces (nur IDs, je Gerät und Vault; `useRecentWorkspaces.ts`).

### 5.3 Schema-Strenge und ältere Clients

Die verbindlichen Regeln für Abwärtskompatibilität und harte Brüche stehen in [compatibility.md](compatibility.md). Dieser Abschnitt beschreibt den technischen Stand.

- Die Objekt-Schemas des Vault-Baums sind ab 0.45 `loose` (`z.looseObject`): Unbekannte Felder bleiben beim Laden, Speichern und im Sync erhalten. Beim Speichern aus dem Renderer setzt `preserveUnknownFields` (`src/shared/vault/unknown-fields.ts`) Felder wieder ein, die ein Editor beim Neuaufbau weggelassen hat; Nebenfenster und der gesperrte Renderer bekommen nur deklarierte Felder. Versionen bis 0.44 entfernen unbekannte Felder beim Speichern.
- Der Sync bewahrt unbekannte Felder: `checkedVault` verlangt weiter `equal(raw, normalized)`, das Schema darf also nichts normalisieren. Unbekanntes gehört zur Einheit, in der es steht (Kern eines Knotens oder Workspace, Wurzelfeld), und wird nie interpretiert. Geräte mit 0.44 oder älter übernehmen solche Stände weiterhin nicht.
- Weiterhin ein Sync-Bruch: neue Werte einer Diskriminante (`protocol`, `kubeconfig.source`, `authentication.method`, `forwards[].kind`, Layout-`type`) oder einer Aufzählung (Symbole, Ansichtsfarben, `theme`, `cursorStyle`, `tool`, `kind`, `runtime`) und neue Felder in den `.strict()`-Einträgen `containerViews`, `containerTabs` und `kubeTabs`.
- Ein Vault mit direktem Kubernetes-Zugang (`kubeconfig.source` `inline` oder `file`, 0.32) lässt sich in älteren Versionen gar nicht öffnen, weil die Diskriminante unbekannt ist.
- Vertrag der IDs: Werte, die im Vault stehen (Symbolnamen, Baum-Aktions-IDs, Ansichtsfarben), werden nur ergänzt, nie umbenannt oder entfernt.
- Das äußere Dateiformat (`EncryptedVaultFile`) ist unverändert seit der ersten Version; eine Formatänderung wäre eine MAJOR-Version.

## 6. Sync und Server

### 6.1 Clientseite (`src/main/sync-prototype/`)

Stand: Beta in der Release-App, standardmäßig aus (Einstellungen → Allgemein → „Beta“), ohne unabhängigen Sicherheitsreview. Voraussetzung ist ein sicherer Schlüsselspeicher (`safeStorage`; unter Linux ohne Schlüsselbund ist der Sync nicht verfügbar).

- **Zero-Knowledge:** Der Server speichert nur Chiffrat und Gerätelisten. Versionen werden auf dem Gerät unter einem zufälligen **Sync-Schlüssel** verschlüsselt (Hülle `shellherd-sync-object`, AES-256-GCM, kanonisches JSON, höchstens 1 MiB). Der Schlüssel kommt nicht aus dem Vault-Passwort. Das Serverpasswort darf nicht das Vault-Passwort sein; der Import bricht ab, wenn es gleich ist.
- **Geräte:** Jedes Gerät hat Ed25519- und X25519-Schlüssel (`src/main/remote/identity.ts`, Datei `remote-identity.json`, geschützt über `safeStorage`). Das Serverpasswort dient nur der einmaligen Einschreibung eines Geräts (`POST /v1/devices`) oder der Einladung per Anmeldecode (zehn Minuten, einmal gültig). Danach öffnet das Gerät Sitzungen mit signierter Challenge, ohne Passwort. Der Roster (Geräteliste) wird je Konto gepinnt; ein neues Gerät erzeugt den Hinweis „Neues Gerät im Konto“ (`roster-pins.ts`). Versionen entfernter Geräte ab dem Entfernen werden in Quarantäne gehalten.
- **Wiederherstellungscode und Epochen:** Das erste Gerät erzeugt beim ersten Abgleich einen Wiederherstellungscode (128 Bit, 32 Zeichen in Vierergruppen, einmal angezeigt, `src/shared/recovery-code.ts`) und legt eine Keybox mit dem Sync-Schlüssel ab. „Sync-Schlüssel erneuern“ erzeugt einen neuen Schlüssel und Code, legt alle Daten neu ab (Epoche +1, `SYNC_EPOCH_MAX`) und entfernt die der alten Epoche; andere Geräte übernehmen die neue Epoche nur mit dem neuen Code. Die Rotation läuft nie automatisch.
- **Zustand:** `<vault>.term.sync-state` (`vault-sync-state.ts`, Format `shellherd-private-sync-state-v3`, mit Sperrdatei `.lock`) hält die verschlüsselte Historie. Er gehört zu genau einem Server (Server-ID) und wird nie hochgeladen.
- **Koordinator** (`coordinator.ts`): Phasen `idle`, `syncing`, `synced`, `offline`, `conflict`, `attention`. Automatik: beim Entsperren, rund 5 Sekunden nach dem Speichern (`SAVE_DEBOUNCE_MS = 5_000`) und im Abholintervall (`SYNC_INTERVALS` 0/1/5/15/60 Minuten, Standard 5). Die Automatik erzeugt nie einen Wiederherstellungscode, ersetzt nie den Schlüssel, löst keine Konflikte und vertraut nie einem Zertifikat; das geht nur im Dialog (`lab-host.ts`, `lab-ipc.ts`, `SyncLabDialog.tsx`).
- **Transport:** `transport.ts` mit Zertifikatsbestätigung je Hostname (`sync-trust.json`, Fingerabdruck eines selbst signierten Zertifikats). HTTP ist nur für Loopback und, mit ausdrücklicher Option, für Adressen privater Tunnel (WireGuard/Tailscale) erlaubt (`src/shared/sync-server-url.mjs`).
- **Mindestversion (0.46):** Drei Richtungen, alle ohne Änderung an Hülle, Nachweisen oder Einschreibung. (1) Server an App: Der `AccountStore` sendet `X-Shellherd-Client` (nur aus dem Main, nie aus dem Renderer); der Server antwortet bei gesetztem `minClient` mit 426 und `{ error, minClient }` (`syncClientTooOld`). Ein fehlender Header gilt als 0.45.0. (2) App an Server: `lab-host.ts` prüft `/v1/info.minClient` und die Fähigkeiten (`REQUIRED_SERVER_FEATURES`, `since` 0.34.0; `syncServerTooOld`) vor jeder Kontoanfrage. (3) Stände: `requiredAppVersion` (`src/shared/vault/required-version.ts`, Regeltabelle `REQUIRED_VERSION_RULES`) bestimmt, welche Version der Inhalt braucht; nur ein Wert über `MIN_APP_VERSION_FLOOR` (0.46.0) wird als `minAppVersion` in die Nutzlast einer `version`-Datei und in die Vault-Datei geschrieben, sonst bleibt das Feld weg. Ein zu neues Objekt ist ein Hinweis (`tooNew`, `syncAppTooOld`), keine Blockade; eine zu neue Keybox oder ein Import ohne lesbaren Stand bricht ab. Die Version der App steht als `APP_VERSION` (Define `__SHELLHERD_VERSION__`) in `src/shared/app-version.ts`; Prüfungen nehmen sie als Parameter. Vergleich: `src/shared/version-compare.mjs` (auch im Server-Image).
- **Kompaktierung:** Hat der Sync einen Kopf und mehr als 32 Versionen, lädt er eine Zusammenfassung hoch, behält die jüngsten 16 Generationen ab dem Kopf und entfernt den Rest auf dem Server (kumulative Liste, höchstens 256 Einträge). Das geschieht nur, wenn der Server Löschen unterstützt.
- **Sitzungen behalten (0.38):** Ein Abgleich schließt nie Tabs oder Nebenfenster und setzt Ansicht und Layout nicht zurück. `connectionDelta` (`src/shared/vault/connection-delta.ts`) bestimmt, welche Verbindungen sich geändert haben; deren Tabs bekommen einen Marker und die Leiste „Verbindung wurde geändert – neu verbinden“. Ändert ein anderes Gerät das **Ziel** (`connectionTarget`: Protokoll, Host, Port, Benutzer, Sprunghost, Domäne, Anmeldeart, Tool/Befehl, Kubeconfig, Kontext, Namespace, Zugangshosts), bleibt die Verbindung deaktiviert, bis der Nutzer sie freigibt (`needsApproval`, Guard über `targetGuard`).

### 6.2 Merge (`vault-merge.ts`)

Drei-Wege-Merge aus Basis, links und rechts auf der portablen Form (`PortableVault`, Format `shellherd-sync-vault`, höchstens 512 KiB, Tiefe 48, 20.000 Werte). `mergePortableVaults`:

- **Je Knoten** (Ordner oder Verbindung) gilt: Hat eine Seite nichts geändert, gewinnt die andere. Haben beide den Kern geändert, ist es ein Konflikt (`configuration-or-move`). Kern ist alles außer den **Metadaten** `name`, `comment`, `tags`, `color`, `icon`; diese fünf Felder werden **feldweise** gemerged. Dadurch lassen sich Ordnerfarbe auf Gerät A und Umbenennen auf Gerät B vereinen.
- **Löschen gegen Ändern** und gleiche ID auf beiden Seiten neu angelegt sind Konflikte (`delete-edit`, `id-collision`).
- **Workspaces:** Kern (Layout, Ansichten, Name, Kommentar) **atomar**; nur `color` wird feldweise gemerged (`workspaceMetadata`). Unterschiedliche Änderungen am Kern auf beiden Seiten sind ein Konflikt.
- Unbekannte Felder eines Knotens oder Workspace gehören zum atomaren Kern; ein unbekanntes Feld in `kubeconfig` zählt zum Ziel und verlangt eine Freigabe, ebenso ein Feld, dessen Name `connectionTarget` liest (`host`, `port`, `username`, `jumpHost`, `tool`, `command`, `context`, `namespace`, `accessHosts`), auch wenn die eigene Variante es nicht deklariert. Ein solches `jumpHost` ohne gültiges SSH-Ziel verwirft das ganze Dokument (`validateReferences`).
- **Übrige Felder der Vault-Wurzel** (zum Beispiel `settings`, `ai`, `name`): als Ganzes pro Feld, mit `pick`; Einstellungen werden also nicht feldweise zusammengeführt.
- **Reihenfolge:** Eine einseitige Umsortierung bleibt; gleichzeitige Ergänzungen hängen sich nach stabiler ID sortiert an; widersprüchliche Reihenfolgen sind ein Konflikt (`order`).
- Das Ergebnis muss Struktur, Zyklenfreiheit und Verweise erfüllen (`structure`, `references`), sonst blockiert es.
- Konflikte löst nur der Dialog, und nur als ganze Konfiguration je Verbindung: „Bei Konflikten meine Verbindungsdaten behalten“ (`keepLocal` in `vault-sync.ts`) nimmt für alle Konflikte die lokale Seite (`resolveVaultConfigurationConflicts`). Das geht nur, wenn alle Konflikte `configuration-or-move` an Verbindungen ohne Verschieben sind; andere Konflikte (Löschen, Metadaten, Reihenfolge, Workspaces, Wurzelfelder, Verschieben) bleiben blockiert.

### 6.3 Server (`server/`, `scripts/sync-prototype/*.mjs`)

Ein eigenständiger Node-Server ohne Electron und ohne Laufzeit-Abhängigkeiten. Einstieg `server/main.mjs`; die Logik liegt in `scripts/sync-prototype/` (der Ordner heißt noch Prototyp; `server/Dockerfile` kopiert die benötigten Dateien daraus). Gemeinsam mit der App: `src/shared/sync-server-url.mjs`.

- **Mehrbenutzer (ab 0.41):** `user-registry.mjs` führt `users.json`. Jeder Benutzer hat einen eigenen Namespace `users/<namespace>/` mit eigenen Objekten, Geräten (`devices.json`) und eigenem Rendezvous; ein Gerät gehört zu genau einem Benutzer. Rollen `admin` und `member`, Grenzen je Benutzer 100 Objekte, 32 MiB, 16 dauerhafte plus 8 temporäre Geräte; je Server 100 Benutzer.
- **Einrichtungscode:** Der Installer erzeugt beim ersten Lauf einen Code (24 Stunden, einmal gültig, steht in keiner Datei und keinem Prozessargument). Er legt den ersten Zugang an, der Admin ist (`POST /v1/users` mit `setup`). Ein abgelaufener Code lässt sich bei gestopptem Server mit `setup-code` neu erzeugen.
- **Team-Links:** Admins erzeugen `shellherd://join?server=<origin>&code=<32 Hex>[&cert=<Fingerabdruck>]` (1 bis 30 Tage, optional 1 bis 100 Beitritte, widerrufbar); der Server speichert nur den SHA-256-Digest des Geheimnisses. Parser: `src/shared/join-link.ts`.
- **Admin-Routen:** `GET /v1/admin/users`, `POST /v1/admin/users/action` (sperren, entsperren, entfernen; signiert, Name nur im Body), `GET`/`POST /v1/admin/team-links`, `DELETE /v1/admin/team-links/<id>`. Der Server prüft die Rolle bei jeder Anfrage; die App-Oberfläche (Einstellungen → Team) ist nur Komfort. Der letzte aktive Admin und der eigene Zugang lassen sich nicht sperren oder entfernen.
- **Migration:** Ein Server mit einem Konto (vor 0.41) wird beim ersten Start des neuen Images automatisch migriert (`users.json` aus `server.json`, `objects/` wird zu `users/<namespace>/`, Sicherung `server.json.pre-users`). Der Start bricht bei widersprüchlichem Zustand ab, statt zu raten. Ältere Clients arbeiten für das migrierte Konto weiter. Ein neuer Client gegen einen alten Server blendet „Neuen Zugang anlegen“ und „Team“ aus, wenn `/v1/info` kein `users` meldet.
- **Schutz:** Limits je Quelladresse (`rate-limit.mjs`, Proxy-Betrieb mit `SHELLHERD_SERVER_TRUSTED_PROXY` als IP des Proxys), Backoff bei falschen Passwörtern je Benutzername, Besitznachweis des Geräteschlüssels bei jeder Registrierung (`device-proof.mjs`, an die Origin gebunden, `SHELLHERD_SERVER_ORIGIN` ist Pflicht). Das Rendezvous (`rendezvous.mjs`) ist ein Signalisierungsrelay, kein Datenrelay.
- **Installer** (`install-server.sh`, im Release): holt das Image per Digest aus `server-image.txt`, prüft es gegen die signierten `SHA256SUMS`, legt `/opt/shellherd-server` (oder `~/shellherd-server`) mit `compose.yaml` und `shellherd-server.conf` an. Betriebsarten: `--https <name>` (Caddy als zweiter Container, Let's Encrypt oder internes Zertifikat mit Fingerabdruck), `--origin <url>` (hinter eigenem Proxy), `--local` (Schnelltest auf `127.0.0.1`). Voraussetzung Docker Engine ab 28 und Compose v2. Der Installer ändert nie die Firewall und fragt nie nach einem Passwort.
- **Container:** `server/Dockerfile` (`node:22-bookworm-slim` per Digest), `server/compose.yaml` mit nicht privilegiertem Benutzer, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `pids_limit`, Speicher- und CPU-Grenze, Port nur an `127.0.0.1:8787`. Varianten: `compose.socket.yaml` (Unix-Socket hinter Caddy), `compose.wireguard.yaml`. Das Image erscheint signiert in `ghcr.io/pelmenipower/shellherd-server`.
- **nginx:** `server/nginx.example.conf`: nur `location /v1/` durchreichen, **`gzip off;` ist Pflicht** (Shellherd lehnt Antworten mit `Content-Encoding` ab), `proxy_buffering off`, `access_log off`, `X-Forwarded-For $remote_addr` (setzt, hängt nichts an), kein `http2 on;`. Beim Ändern einer eingehängten `nginx.conf` nicht `sed -i` verwenden (neuer Inode). Einzelheiten und der ganze Betrieb (Backup, Passwortwechsel, Geräte offline verwalten, Upgrades): `server/README.md`.
- **Mindestversion und Server-Version (0.46):** `createSyncServer` nimmt `minClient` und `serverVersion`. Die Umgebungsvariable `SHELLHERD_SERVER_MIN_CLIENT` setzt `minClient` (über `.env` und Compose-Interpolation, nicht über `shellherd-server.conf`); `BUILT_IN_MIN_CLIENT` bleibt `null`. Geprüft wird der Header `X-Shellherd-Client` nach `GET /v1/info` bei allem außer `GET /v1/challenge`; zu alt ergibt 426 mit eigenem Body. `/v1/info` meldet `clientVersion` und `minClient`, `POST /v1/session` die `serverVersion` (aus der `package.json` neben `server/`); anonym nennt der Server seine Version nie.
- **Befehle bei gestopptem Server:** `list-devices`, `revoke-device <id>`, `lock-enrollment`, `unlock-enrollment`, `rotate-password <benutzer>`, `setup-code`.

Entwurfsunterlagen: `docs/plans/selfhosted-e2ee.md` (Plan und Stand je Härtungsstufe H1 bis H4), `selfhosted-protocol.md`, `selfhosted-threat-model.md` (Bedrohungsmodell und bekannte Grenzen), `docker-rendezvous.md`; Prototyp-Werkzeuge: `scripts/sync-prototype/README.md`.

## 7. Qualität und Ablauf

### 7.1 Tests

- **Runner:** `vitest` (`vitest.config.ts`): `src/**/*.test.ts`, `scripts/**/*.test.mjs` und `.claude/skills/run-app/*.test.mjs`; `src/test/setup.ts` und `src/test/vault-helpers.ts` sind gemeinsam. Das Zeitlimit beträgt unter Windows 15 s, sonst 5 s. `__SHELLHERD_LABS__` ist in Tests `true`.
- **Aufruf:** `npx vitest run` (alles), `npx vitest run <Datei>` (fokussiert), `npm run typecheck` (zwei `tsc`-Läufe für Node und Web). Beides muss vor jedem Commit grün sein.
- **Plattformabhängig:** Tests mit `it.runIf(process.platform === …)` oder `it.skipIf(!sh)` laufen nur dort, wo ihre Voraussetzung gilt (zum Beispiel RDP-Erreichbarkeit nur Windows, Linux-Ablehnung von RDP nur Linux, POSIX-`sh`-Tests der Container- und Kubernetes-Befehle, Dateinamen-Regeln von Windows, `sftp-loopback` auf beiden). Die Sync-Szenen von `run-app` brauchen ein 0700-Datenverzeichnis und laufen nur unter Linux.
- **Wächter:**
  - `src/shared/locales/i18n-catalog.test.ts`: Parität de-DE/en-US, gleiche Platzhalter, keine verwaisten Schlüssel, Regeln für „…“, „Bitte“ und Anführungszeichen, keine deutschen Literale im Code (Ausnahme nur mit `i18n-ignore` und Grund).
  - `src/renderer/src/design-tokens.test.ts`: lintet alle CSS-Dateien (R0 bis R19) auf harte Werte, `transition: all`, Bewegung ohne `prefers-reduced-motion`, Ebenen und Tokens.
  - `src/renderer/csp.test.ts`, `src/shared/version.test.ts` (Version, CHANGELOG-Abschnitt), `scripts/*.test.mjs` (Installer, Pakete, Release-Notizen), `src/main/ssh/*.test.ts` gegen einen echten lokalen `ssh2`-Server mit zur Laufzeit erzeugten Schlüsseln.
- **Testdaten:** nur synthetisch; keine echten Vaults oder Zugangsdaten.

### 7.2 Skill `run-app`

`.claude/skills/run-app/SKILL.md`. Die App läuft aus `out/` unter Playwright, ein HTTP-Treiber auf `127.0.0.1:9333` (Token nach `%TEMP%\shellherd-run\token`, Header `x-driver-token`) nimmt Befehle an.

- **Isoliert:** Das Profil liegt unter `%TEMP%\shellherd-run\profile` (`SHELLHERD_RUN_DIR`); `%APPDATA%\Shellherd` bleibt unberührt. Demo-Vault `demo.term` mit synthetischem Passwort (`demo-setup.mjs`), native Dialoge und `shell.openExternal` sind ersetzt.
- **Gegenstellen** (nur `127.0.0.1`): SSH/SFTP-Testserver (`sshd.mjs`, Port 2222, Daten in `fixtures.mjs`), Kubernetes-API-Fake (`kube-fake.mjs`, 9334, nur per SSH-Tunnel erreichbar), OpenAI-kompatibler KI-Fake (`ai-fake.mjs`, 9335), Rendezvous-Fake (8788).
- **Szenen:** `screens.mjs [Block …]` fährt Blöcke durch (zum Beispiel `sftp`, `containers`, `kubernetes`, `settings`, `assistant`, `lock`, `folder-appearance`, `workspaces`, `close-view`, `host-keys`) und schreibt Screenshots nach `%TEMP%\shellherd-run\shots`; jeder Screenshot wird angesehen. `release-screens.mjs` erzeugt die README-Bilder. Eigene Szenen für zwei Instanzen: `remote-scene.mjs`, `sync-scene.mjs`, `sync-beta-scene.mjs`, `sync-keep-sessions-scene.mjs`, `team-scene.mjs`. `ci-sync-scene.mjs` fährt die Sync-Szenen in der CI.
- **Pflichtprüfung CSP:** Danach darf `GET /console` keine Meldung mit `Content Security Policy` enthalten.
- **Sichtbare Änderungen** werden zusätzlich in der echten App geprüft (`CLAUDE.md`).

### 7.3 CI (`.github/workflows/ci.yml`)

Läuft bei Push auf `main` und `staging` und bei jedem Pull Request, auf `windows-latest` und `ubuntu-latest` (Node 24):

- Windows: Prüfung der Installer-Skripte (Windows PowerShell 5.1 und PowerShell 7, `scripts/test-windows-installer.ps1`) und der Signaturregeln (`scripts/check-win-signatures.test.ps1`).
- Beide: `npm ci`, `npm run build` (enthält `check:version`, `typecheck`, `electron-vite build`, RDP-Host und Hello-Helfer), `npx vitest run`.
- Linux zusätzlich: die Sync-Szene mit zwei App-Instanzen und lokalem Sync-Server unter `xvfb-run` (Screenshots als Artefakt bei Fehlern); Server-Smoke, Bau des Server-Images, `scripts/check-server-container.mjs` und `scripts/check-server-installer.mjs` (inklusive echtem HTTPS-Lauf mit Caddy, belegt die Ports 80 und 443); Start der gepackten Linux-App (`scripts/smoke-linux.mjs`, `scripts/toolbar-smoke.mjs`).

### 7.4 Release (`.github/workflows/release.yml`)

- **Auslöser:** Push auf `main` (echter Lauf), `workflow_dispatch` und Pull Requests gegen `staging` oder `main`, die die Release-Pipeline berühren (Probelauf). Ein Probelauf baut und prüft alles, veröffentlicht, bescheinigt und schreibt aber nichts (`dry`). Per Hand: `gh workflow run release.yml --ref <branch>`; außerhalb von `main` ist jeder Lauf ein Probelauf.
- **Version:** Job `version` liest `package.json` und prüft, ob der Tag `v<version>` schon existiert. Existiert er (oder der Merge ändert die Version nicht, etwa bei Doku), entsteht kein Release. Die Version erhöht man in der Änderung selbst (`npm run version:minor|patch`); der CHANGELOG braucht den Abschnitt `## [x.y.z] – JJJJ-MM-TT`, sonst bricht `npm run build` ab. Tags legt nur die Pipeline an.
- **Jobs:** `build-windows` (Test, entpackte App, Paketprüfung, optionale **Signierung über SignPath** der App-Ordner und der Installer, wenn Token und Variablen gesetzt sind, sonst unsigniert mit Warnung; Hash vor und nach dem Verpacken muss gleich sein), `build-linux` (DEB und AppImage, Installationsprüfung mit `xvfb-run`), `container-check` und `container` (Server-Image bauen, nur im echten Lauf nach GHCR pushen), `sign` (Release-Notizen, `server-image.txt` mit Digest, `SHA256SUMS` über alle Dateien, Signierung mit Sigstore/cosign und Prüfung) und `publish` (nur echter Lauf auf `main`: erneute Prüfung, Build-Provenance-Attestierung, Release als Entwurf anlegen und alle Dateien hochladen, Image taggen, signieren, bescheinigen und anonym abrufbar prüfen, erst dann `--draft=false --latest`).
- **Release-Dateien:** `Shellherd-Setup-<v>.exe`, `Shellherd-Portable-<v>.exe`, AppImage, DEB, `install.sh`, `install.ps1`, `install-server.sh`, `server-image.txt`, `SHA256SUMS` und `SHA256SUMS.sigstore.json`. Die Installer-Skripte und der In-App-Updater prüfen Downloads gegen diese Prüfsummen.

### 7.5 Branch- und PR-Ablauf

Maßgeblich ist `CONTRIBUTING.md`. Kurz:

- `main` ist tabu. Jede Änderung hat einen eigenen Branch `claude/{batch}/{typ}/{id}-{thema}` (`typ`: `feature`, `fix`, `refactor`, `docs`; Hotfix `claude/hotfix/{id}-{thema}`; der Batch steht in `.batch` als Kurz-UUID, ein Cut erzeugt mit `node scripts/new-change.mjs cut` eine neue); Name, Ledger und Spec-Präfix erzeugt `node scripts/new-change.mjs <typ> "<Thema>" [--write]` mit einer Change-ID (UUID, erste acht Zeichen als Kurz-ID).
- PRs gehen **direkt gegen `staging`**, der Body beginnt mit `Change-ID:` und `Batch:`. Der Maintainer mergt Branch → `staging` → `main`; der Merge nach `main` löst das Release aus. Agenten pushen nur den eigenen Branch und mergen nie.
- Die CI baut für PRs gegen `staging` die Windows-exe; der Nutzer testet die **Portable-exe** vor dem Merge von Hand. Erst danach wird der PR von Entwurf auf bereit gesetzt.
- Keine Versionsnummern, Tags oder Releases ohne ausdrücklichen Auftrag (`AGENTS.md`).

### 7.6 Feature-Pipeline

Pflicht für jedes neue Feature und jede größere Änderung (`CLAUDE.md`, Skill `.claude/skills/feature-pipeline/SKILL.md`). Kleine Fehlerbehebungen mit einer Ursache gehen direkt nach `superpowers:systematic-debugging`, test-first.

| Stufe | Wer | Ergebnis |
|---|---|---|
| Konzept | Agent `konzept` (Fable) | Recherche und Empfehlung nach `.superpowers/sdd/<batch>/<id>-<thema>/research.md` |
| Spec und Plan | Orchestrator | `docs/superpowers/specs/<batch>/<id>-<thema>-design.md`, bei größeren Features ein Plan mit Wellen unter `docs/superpowers/plans/` |
| Validierung | Agent `pruefer` (Opus) | `…-validation.md` mit Vertrag, Blockern, Korrekturen, Wellen; **bindend**, geht der Spec vor |
| Umsetzung | Agenten `umsetzer` (Sonnet), parallel in Wellen | je Welle getrennte Dateien, test-first, kein Commit; nach jeder Welle `npm run typecheck` und `npx vitest run`, dann committet der Orchestrator pro Task |
| Doku | im selben Task | Abschnitt in `docs/handbuch.md` und `docs/manual.md`, CHANGELOG (DE und EN), Version, Feature-Punkt in `README.md`, bei geänderten Flächen neue README-Bilder |
| Review | `pruefer` | `…-review.md` über den ganzen Branch |
| Fix-Welle und Nachprüfung | `umsetzer`, `pruefer` | `…-recheck.md`/Nachprüfung; es gibt keine zweite Fix-Welle, Restbefunde gehen an den Nutzer |
| Abschluss | Orchestrator | Push, PR gegen `staging`, Zusammenfassung mit allen Rulings |

Zwischen den Stufen gibt es keine Rückfragen. Entscheidungen stehen als `Ruling: <was> — <warum> — <Kosten, falls falsch>` im Ledger `.superpowers/sdd/<batch>/<id>-<thema>/progress.md` (ältere Ledger liegen unter `.superpowers/sdd/<datum>-<thema>/`). `.superpowers/` steht in `.gitignore`; Ledger werden mit `git add -f` eingecheckt. Die Agenten mit festen Modellen liegen in `.claude/agents/`. Die Reihenfolge der Spezifikationsunterlagen: Validierung vor Spec vor Plan. Agenten löschen nichts außerhalb ihrer Task, nutzen keine Worktrees mit `node_modules`-Junction und führen gegen echte Cluster nichts Veränderndes aus.

## 8. Stand bis 0.46.0

Version 0.46.0 vom 2026-12-18 (`package.json`, `CHANGELOG.md`). „Seit“ nennt die Version, in der der Bereich zum ersten Mal im CHANGELOG steht. Spätere Ergänzungen stehen in der Spalte „Status“.

| Bereich | Seit | Status |
|---|---|---|
| Vault (Verschlüsselung, Ordner, SSH, Splits, Workspaces) | 0.0.1 | stabil; Format 2 mit Migration seit 0.2.0; `.term` seit 0.2.0 |
| Umbenennung Terminus → Shellherd, erste öffentliche Version | 0.10.0 | stabil; Dateiformat und Einstellungen wandern automatisch |
| Sperren, Auto-Sperre, Sperrbildschirm, Windows Hello | 0.14.0, 0.15.0, 0.26.0 | stabil; Sitzungen laufen bei der Sperre weiter; Hello nur Windows |
| SFTP, Bearbeiten, Auto-Upload, Fortsetzen, Pfadfeld und Filter | 0.2.0, 0.13.0, 0.18.0, 0.23.0 | stabil; SFTP im Terminal-Ordner seit 0.37.0 (nur Linux-Server) |
| RDP eingebettet | 0.2.0 | stabil, nur Windows |
| Lokale Shells, KI-CLIs | 0.2.0 | stabil; Bash, Zsh, Fish unter Linux seit 0.31.0 |
| Container (Docker, Podman, Proxmox), Container-Ansicht | 0.3.0, 0.9.0 | stabil |
| Kubernetes über SSH, Kontextmenüs, Suche und Filter | 0.5.0, 0.6.0, 0.7.0, 0.8.0 | stabil |
| Kubernetes: Logs aller Pods, Rechte-Vorabprüfung, Port-Weiterleitung, Argo CD/Harbor, KI-Analyse, Logsuche | 0.27.0 bis 0.30.0, 0.33.0 | stabil |
| Kubernetes direkt (kubeconfig eingefügt oder Datei) | 0.32.0 | stabil; ältere Versionen öffnen solche Vaults nicht |
| KI-Assistent, Anbieter, Maskierung von Geheimnissen | 0.2.0, 0.25.0 | stabil; Maskierung für jeden Anbieter an |
| Sprunghost, Weiterleitungen, Rückfragen bei der Anmeldung | 0.19.0 | stabil |
| Startbefehle, `sudo -i` | 0.16.0 | stabil |
| Zeitlimits, Leerlauf-Trennung | 0.14.0 | stabil |
| Terminal: Suche, Links, Einstellungen, Eingabe an alle | 0.20.0 | stabil |
| Toolbar (ersetzt die Workflow-Palette) | 0.31.0 | stabil; Workflow-Daten bleiben im Vault, werden nicht übernommen |
| Import (OpenSSH, PuTTY, WinSCP, mRemoteNG) | 0.21.0, 0.35.0 | stabil; verschlüsseltes mRemoteNG seit 0.35.0 mit Grenzen (Serpent, Twofish, CCM, EAX, OCB, >50.000 Durchläufe) |
| Server-Schlüssel verwalten, `known_hosts`-Import | 0.24.0 | stabil |
| Deutsch und Englisch | 0.12.0 | stabil; Wächter `i18n-catalog.test.ts` |
| Designsystem, Farbwelt „Berner Kupfer“, helles Thema | 0.9.0, 0.11.0, 0.22.0 | stabil; Wächter `design-tokens.test.ts` |
| Update-Hinweis, In-App-Aktualisierung | 0.21.0 (Hinweis) | stabil; „Jetzt aktualisieren“ nur für erkannte Installationsarten, im CHANGELOG nicht eigens aufgeführt |
| Linux (DEB, AppImage), Installationsskripte, signierte Prüfsummen | 0.31.0 | stabil |
| Einstellungen in Tabs, Ansichtsfarben | 0.37.0 | stabil |
| Baum nur über Kontextmenü, Löschen im Baum, konfigurierbarer Doppelklick | 0.38.1, 0.39.0 | stabil; Wahl gilt vault-weit und wandert mit dem Sync |
| Editor in Tabs | 0.40.0 | stabil |
| Ordner mit Symbol und Farbe | 0.42.0 | stabil; ältere Clients siehe unten |
| Workspace-Umschalter, Verwaltung, Farbe, Speichern-Dialog | 0.43.0 | stabil; ältere Clients siehe unten |
| Ansicht mit Verbindungen schließen, Einstellung unter Verbindungen | 0.44.0 | stabil; nur Hauptfenster |
| Sync bewahrt unbekannte Vault-Felder (`loose`-Schemas, Bereich `device`) | 0.45.0 | Beta; Geräte mit 0.44 oder älter lehnen solche Stände weiter ab, siehe 5.3 |
| Mindestversion von App, Server und Sync-Ständen | 0.46.0 | Beta; Server-Variable `SHELLHERD_SERVER_MIN_CLIENT`, Header `X-Shellherd-Client`, `minAppVersion` nur bei Bedarf geschrieben |
| Vault-Sync mit eigenem Server | Entwicklung seit 0.32.0, Release-App seit 0.36.0 | **Beta**, ohne unabhängigen Sicherheitsreview; Sitzungen bleiben offen seit 0.38.0 |
| Server-Installer (HTTPS mit Caddy), signiertes Image | 0.34.0, 0.36.0 | Beta |
| Mehrbenutzer-Server, Einrichtungscode, Team-Links | 0.41.0 | Beta |
| Fernzugriff (Bildschirm ansehen) | 0.32.0 | **nur Entwicklungsbuilds**, ohne Steuerung und ohne Sicherheitsreview; Release-Builds enthalten ihn nicht |

### Bekannte Einschränkungen und offene Punkte

- **Ältere Clients und neue Felder:** Wer Ordner mit Symbol oder Farbe (ab 0.42) oder Workspaces mit Farbe (ab 0.43) hat, kann auf Geräten mit 0.41 oder 0.42 und älter keine neuen Stände mehr übernehmen (siehe 5.3). Alle Geräte müssen aktualisiert werden. Beim lokalen Öffnen verliert eine ältere Version die Felder beim Speichern.
- **Kontrast heller Farben im hellen Thema:** Ordner-, Workspace- und Verbindungsfarben werden unverändert angewendet (Rulings der Spezifikationen zu 0.42 und 0.43, „Farbe ist Schmuck“). Eine sehr helle Farbe ist im hellen Thema, eine sehr dunkle im dunklen Thema schlecht sichtbar. Nur das Terminal hebt im hellen Thema zu blasse Farben an.
- **Nebenfenster:** „Ansicht mit Verbindungen schließen“ und die zugehörige Rückfrage gelten nur im Hauptfenster (Ruling R3 der Spec zu 0.44); abgedockte Fenster haben eigene Tabs und Ansichten. Beim Schließen eines Nebenfensters gilt weiter dessen eigene Rückfrage nach `confirmBeforeClosingSession`.
- **`run-app`-Szenenreihenfolge:** Läuft der Block `host-keys` vor `workspaces` oder `tree-actions`, scheitern diese (lockere Vorbedingung in `screens.mjs`, die Fixture-Einträge bleiben stehen). Ursache liegt nicht im Produktcode (Review zu 0.44, Ledger `.superpowers/sdd/2026-12-17-close-view-and-confirm/progress.md`); `host-keys` daher zuletzt starten. Eigenes Härtungsthema.
- **Sync:** Beta ohne unabhängigen Sicherheitsreview. Bekannte Grenzen stehen im Handbuch (Abschnitt „Grenzen (Stand H4)“) und in `docs/plans/selfhosted-threat-model.md`: Wer das Serverpasswort kennt, kann Geräte einschreiben und Objekte löschen; die Quarantäne entfernter Geräte ist umgehbar; das Zurückhalten noch nie gesehener Objekte bleibt unerkennbar; ein entferntes Gerät behält seinen Schlüssel bis zur Rotation. Konflikte lassen sich nur als ganze Verbindungskonfiguration lösen. Ein Server ohne `DELETE` (H1) lässt das Konto wachsen, bis er 507 meldet.
- **Sync ohne Schlüsselspeicher:** Unter Linux ohne Schlüsselbund ist der Sync nicht verfügbar (die Checkbox ist gesperrt).
- **Plattformen:** RDP, Windows Hello und der Import aus der Windows-Registry gibt es nur unter Windows; macOS wird nicht gebaut. Die RDP-Entscheidung für Linux steht in `docs/linux-compatibility.md`.
- **Fernzugriff:** nur Ansehen, nur Entwicklungsbuilds, WebRTC nur im selben Netz (Host-Kandidaten, kein TURN); kein Agent als Dienst.
- **Nebeneffekt der Struktur:** `App.tsx` hat rund 1.500 Zeilen und der Sync-Ordner heißt weiter `sync-prototype`; beides ist historisch und nicht Teil einer geplanten Änderung.

## 9. Wo anfangen

| Ich will … | Dann lies zuerst |
|---|---|
| eine neue Verbindungsart anlegen | `src/shared/vault/schema.ts`, `types.ts`, `connections.ts`, `ConnectionForm.tsx`, `connection-form.ts`, `src/main/ssh/session.ts`, Locale-Kataloge; Schema-Folgen siehe 5.3 |
| ein neues IPC | `src/shared/ipc.ts`, `src/preload/index.ts`, Handler mit Schema und `requireMain` bzw. `requireSshSender`, Fehlercodes in `src/shared/locales/*/errors/` |
| einen neuen Text | Schlüssel in `de-DE` und `en-US`, `t()`/`useT()`, danach `npx vitest run src/shared/locales/i18n-catalog.test.ts` |
| neues CSS | `docs/design-system.md`, `tokens.css`, danach `npx vitest run src/renderer/src/design-tokens.test.ts` |
| ein neues Vault-Feld | Schema, Typ, Mutationen, Merge (`vault-merge.ts`: Metadaten oder Kern?), Test `schema.test.ts`, Hinweis im CHANGELOG für ältere Clients |
| etwas am Server | `server/README.md`, `scripts/sync-prototype/README.md`, `node server/smoke.mjs` |
| eine Änderung starten | `CONTRIBUTING.md`, `node scripts/new-change.mjs …` |
| ein Format, Feld oder eine Server-Route ändern | `docs/compatibility.md` (Verträge, Regeln, Bruchverfahren) |

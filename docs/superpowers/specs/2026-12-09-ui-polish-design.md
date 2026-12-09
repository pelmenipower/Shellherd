# UI-Feinschliff: SFTP-Startordner, KI-Agent, Einstellungs-Tabs, Ansichtsfarben – Design

Stand 2026-12-09. Grundlage: `.superpowers/sdd/ui-polish-research.md` (Konzept, Datei:Zeile-Belege). Diese Spec ist bindend, wo sie vom Konzept abweicht.

Version 0.36.0 (MINOR). Branch `claude/feature/ui-polish`, gestapelt auf `claude/feature/mremoteng-import`.

## 1. Umfang

1. **SFTP öffnet im Ordner des Terminals.** Öffnet der Nutzer SFTP für eine Verbindung, während ein verbundenes SSH-Terminal derselben Verbindung aktiv ist, startet die Dateiansicht im aktuellen Arbeitsordner der Shell dieses Terminals. Sonst, oder wenn der Ordner nicht ermittelbar ist: Home wie heute.
2. **„KI-CLI (Claude Code, Codex, Gemini)“ → „KI-Agent“.** Kurz, ohne Klammer; Eintrag ans Ende der Neu-Menüs.
3. **Einstellungen in Tabs:** Allgemein · Vault · Verbindungen · Terminal · Ansichten · KI-Assistent.
4. **Verbindungsbaum:**
   - (a) Ohne Container-Laufzeit kein Hinweis mehr, einfach nichts.
   - (b) „Dateiansicht (SFTP)“ → „SFTP“, „Docker-Ansicht“ → „Docker“, kompaktere Zeilen.
   - (c) Farbliche Trennung je Ansichtsart, einstellbar.

## 2. Rulings

- **R1 cwd über procfs-Seitenkanal** (Konzept §1 ★★★): fester `exec`-Befehl auf dem `ssh2.Client` des Terminal-Tabs, Shell mit gleicher `SSH_CONNECTION`, TTY und Session-Leader; cwd der Vordergrund-Prozessgruppe, sonst der Shell. Kein Tippen in die Shell, kein OSC 7 (Extra). — Warum: funktioniert ohne Einrichtung für bash/zsh/fish auf Linux. — Kosten falls falsch: auf Nicht-Linux-Hosts bleibt es beim Home-Ordner.
- **R2 Name „KI-Agent“ / „AI agent“**, Formular-Titel „Neuer KI-Agent“, Knopf „Agent starten“. Protokollwert `aicli` bleibt (Vault-Format).
- **R3 Sechs Tabs.** Abweichend vom Konzept bekommt die Farbeinstellung einen eigenen Tab **„Ansichten“** statt eines Blocks im Tab Terminal — sie betrifft SFTP, Container, Kubernetes und RDP, nicht nur das Terminal. Ohne Vault keine Tab-Leiste (nur Allgemein). Letzter Tab im Modulzustand (nicht auf Platte).
- **R4 Rot und Gelb sind wählbar.** Der Nutzer will ausdrücklich „SFTP rot, kubectl gelb“. Das schlägt die Konzept-Empfehlung „keine Ampelfarben“. Damit die Designregel „Ampel nur für Zustände“ nicht verletzt wird, sind die Ansichtsfarben eine **eigene Tokenfamilie** `--color-view-*` (eigene Werte, kein Alias auf `--color-danger`/`--color-warning`) mit fester Rolle: nur als 3-px-Kante an Baum-Untereintrag und Tab, nie Text, Fläche oder Zustand. Die Produktions-Kante (`navigation-ui.css:8`) sitzt nur an Top-Level-Knoten, die Ansichtskanten nur an Untereinträgen und Tabs; keine Überschneidung. — Kosten falls falsch: Rot an SFTP-Tabs liest sich für manche als Warnung; der Nutzer kann umstellen.
- **R5 Palette:** sieben Presets `none | red | orange | yellow | green | blue | violet`, keine freie Farbwahl (Kontrast in beiden Themes belegbar, kein Inline-Style).
- **R6 Vorgaben nach dem Nutzerbeispiel:** `terminal: none`, `files: red`, `kubernetes: yellow`, `containers: blue`, `rdp: none`.
- **R7 Speicherort Vault** (`VaultSettings.viewColors`, optional), wie die Terminal-Einstellungen. Ältere Vaults bleiben lesbar.
- **R8 Zweitfenster bekommt die Farben** über `ConnectionCatalog.viewColors` (kleine Main-Änderung; Abweichung vom Konzept, das es als Extra führte — sonst zeigt ein abgelöstes Fenster andere Farben als eingestellt).
- **R9 „kubectl“ = Ansichtsart `kubernetes`:** Cluster-Tabs, Pod-Logs, Pod-Shells. Es gibt keinen kubectl-Untereintrag im Baum; Top-Level-Clusterknoten bekommen keine Kante (R4).

## 3. Vertrag

### 3.1 cwd (Main)

- `src/main/ssh/shell-cwd.ts` (neu): `SHELL_CWD_SCRIPT` (Konstante, Konzept §1, keine JS-Interpolation), `parseShellCwd(text): string | null` (genau eine nicht leere Zeile, beginnt mit `/`, keine Steuerzeichen U+0000–U+001F/U+007F, ≤ 4096 Zeichen, nicht auf ` (deleted)` endend, sonst `null`), `shellCwd(client, allowed, timeoutMs = 3000): Promise<string | null>` nach Muster `remote-path.ts` (stdout-Limit 4 KiB, Timeout → `stream.close()` → `null`, Exit ≠ 0 → `null`, nie throw).
- `SshSessionManager.cwd(ownerId, sessionId): Promise<string | null>`: Gate wie `remotePath` (eigener Owner, `connected`, kein `target`, kein `kube`; sonst `AppError('ssh.notConnected')`), höchstens eine laufende Anfrage je Session (zweite → `null`), Abbruch beim Session-Ende.
- IPC `sshCwd: 'ssh:cwd'`, Request `{ sessionId: string }` (Zod `SessionSchema`), `requireSshSender`, Antwort `string | null`. Preload `sshCwd`.

### 3.2 cwd (Renderer)

- `TerminalTab.cwdFrom?: string` (Session-ID des Quell-Terminals); nicht im gespeicherten Layout, nicht im Fenstertransfer.
- `src/renderer/src/files-start.ts` (neu, rein): `cwdSourceFor(tabs, activeTabId, connectionId, liveSessionOf): string | undefined` — nur wenn der aktive Tab ein SSH-Terminal (`view` leer, kein `target`, kein `kube`, nicht `files`) derselben `connectionId` ist und eine Live-Session hat.
- Alle Wege zum Öffnen von SFTP im Hauptfenster (Pane-Knopf, Baum-Eintrag, Kontextmenü) und im Zweitfenster geben `cwdFrom` mit.
- `FilesPanel.connected()`: Ist ein Transfer-Pfad vorhanden, gilt er wie heute. Sonst `Promise.allSettled([sftpHome, cwdFrom ? sshCwd : null])`; lädt `cwd ?? home`; scheitert `load(cwd)`, lädt es still `home`. Kein Toast für cwd-Fehler. Der Tab erscheint sofort.

### 3.3 Ansichtsfarben

- `src/shared/view-kind.ts`: `type ViewKind = 'terminal' | 'files' | 'containers' | 'kubernetes' | 'rdp'`, `VIEW_KINDS` (diese Reihenfolge), `viewKindOf(connection): ViewKind | null` (Welcome → null; files → files; Container-Ansicht/-Shell oder `target` → containers; `kube` oder `protocol === 'kubernetes'` → kubernetes; `rdp` → rdp; sonst terminal).
- `src/shared/vault/view-colors.ts`: `type ViewColor = 'none' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet'`, `VIEW_COLORS`, `DEFAULT_VIEW_COLORS` (R6), `effectiveViewColors(settings): Record<ViewKind, ViewColor>` (fehlende/ungültige → Vorgabe).
- `VaultSettings.viewColors?: Partial<Record<ViewKind, ViewColor>>`; Schema `z.object({...}).partial().strict()` mit `z.enum(VIEW_COLORS)`.
- `ConnectionCatalog.viewColors?: Record<ViewKind, ViewColor>`; `catalog()` in `window-ipc.ts` füllt es mit `effectiveViewColors`.
- Tokens `--color-view-red|orange|yellow|green|blue|violet` in `tokens.css`, dunkel und hell, je ≥ 3:1 gegen `--color-bg-panel` und `--color-bg-elevated` des jeweiligen Themes (Werte und Kontraste in `design-system.md` belegen). `design-tokens.test.ts` Namensliste ergänzen. Rolle in `design-system.md`: „Ansichtsfarben: nur 3-px-Kante an Baum-Untereintrag und Tab“.
- Darstellung nur per Attribut `data-view-color="<color>"` und CSS-Regeln je Farbe (`box-shadow: inset 3px 0 0 var(--color-view-…)`); `none` → kein Attribut. Kein Inline-Style, `INLINE_VARS` bleibt leer.
  - Baum: SFTP-Zeile (`files`) und Laufzeit-Zeilen (`containers`) in `ContainerChildren.tsx`.
  - Tabs: `TerminalTabs.tsx` je Tab über `viewKindOf(tab.connection)`; die aktive Akzent-Unterkante bleibt.
- Tab „Ansichten“: je `ViewKind` eine Zeile (Label „Terminal“, „SFTP“, „Container“, „Kubernetes“, „Remotedesktop“) mit sieben `aria-pressed`-Farbfeldern (16 px, `--radius-sm`, gedrückt = Rand `--color-accent`, „Keine“ als durchgestrichenes/leeres Feld), `aria-label` „{{kind}}: {{colour}}“, Tastatur per Tab/Leertaste. Speichern sofort über `onSaveSettings` mit `withViewColors(settings, kind, color)`. Hinweis „Gilt für diesen Vault.“

### 3.4 Einstellungs-Tabs

- Tabs = `settingsSections(vault)` + neuer Abschnitt `views` zwischen `terminal` und `assistant`; Labels aus `app:settings.sections.*` (neu: `views` „Ansichten“/„Views“).
- Markup/Tastatur nach Konzept §3 (`role=tablist|tab|tabpanel`, Roving-Tabindex, ←/→ zyklisch, Home/End, Auswahl folgt Fokus); nur das aktive Panel wird gerendert; `h3` je Abschnitt entfällt; keine Bewegung (Motion-Gate-Zeile „Einstellungs-Tabs – Tastatur – keine Bewegung“).
- `initialSettingsSection(vault, initialFocus)`: `manageAi` → `assistant`, `manageHostKeys` → `connections`, sonst gemerkter Tab, falls verfügbar, sonst `general`. `rememberSettingsSection(section)` bei jedem Wechsel.

### 3.5 Texte

Alle neuen/geänderten Keys nach Konzept §2, §3, §4b, §4c (mit R3/R5-Anpassung: Farbnamen Keine/Rot/Orange/Gelb/Grün/Blau/Violett, en None/Red/Orange/Yellow/Green/Blue/Violet; Abschnitt `app:settings.sections.views`). `containers:tree.noRuntime` wird in beiden Locales gelöscht. Keine dynamischen Keys (Maps mit vollen Literalen).

## 4. Nicht in diesem Lauf

OSC-7-Handler, cwd-Verfolgung zur Laufzeit, freie Farbwahl, Kante am Ansichtskopf, Kante an Top-Level-Clustern, Persistenz des Einstellungs-Tabs auf Platte.

## 5. Tests

Nach Konzept §1–§4 (Unit: `shell-cwd`, `session` Gate, `files-start`, `terminal-tabs` `cwdFrom`, `view-kind`, `view-colors`, `schema`, `settings-sections`, `window-ipc` Katalog, `connection-labels`, `design-tokens`). run-app: Szenen `settings`, `settings-terminal`, `hello`, `host-keys`, `theme-light`, `files-entry`, neue Szene `files-cwd` (`cd /tmp` im Terminal von `web-01`, Pane-Knopf → Dateiansicht zeigt `/tmp`; ohne aktives Terminal → `/home/demo`), neue Szene oder Shot `views` (Tab Ansichten, SFTP-Tab mit roter Kante). Hinweis: Der Testserver `sshd.mjs` ist ein Fake; liefert er für den procfs-Befehl nichts Sinnvolles, simuliert die Szene das cwd über einen im Fake erkannten festen Befehl (der Fake darf `SHELL_CWD_SCRIPT` erkennen und das zuletzt per `cd` gesetzte Verzeichnis liefern).

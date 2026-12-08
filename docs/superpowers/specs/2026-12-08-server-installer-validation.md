# Validierung: Ein-Befehl-Installer für den Shellherd-Server

Stand 2026-12-08 · Branch `claude/feature/server-quickstart` · Prüfer: Opus (Stufe 3)
Geprüft gegen: `docs/superpowers/specs/2026-12-08-server-installer-design.md` (im Folgenden „Spec“) und den Code auf `d6e1669`.

**Urteil: ready after corrections** · 11 Blocker (alle mit Fix) · 19 Korrekturen · 12 Entscheidungen · 2 Wellen, 5 Umsetzungs-Tasks + 1 Prüfschritt

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo Spec und Anhang sich widersprechen, gilt der Anhang. Zeilenangaben der Spec sind teils veraltet (siehe K1). Umsetzer suchen deshalb nach den hier genannten Ankern (Jobname, Stepname, Funktionsname), nicht nach Zeilennummern.

Lokale Grenzen: Weder `docker` noch `gh` sind installiert. Alles, was Docker braucht, gilt erst mit einem grünen Linux-CI-Lauf und einem grünen Release-Dry-Run. Lokal geprüft: `npx vitest run` auf `scripts/installer.test.mjs`, `scripts/sync-prototype/server-main.test.mjs` und `scripts/release-verify-notes.test.mjs`. Ergebnis: 1 Datei grün, 2 Dateien sauber übersprungen (`describe.runIf`/`it.runIf(process.platform === 'linux')`), 11 passed, 43 skipped. Dieses Muster ist damit für Windows belegt.

---

## 1. Blocker (mit Fix)

**B1 – Widerspruch zu CHANGELOG und Version (Spec §0 gegen §3.5 und R6).**
§0 verlangt einen CHANGELOG-Eintrag und `npm run version:minor`. §3.5, letzter Punkt, sagt dagegen „Kein CHANGELOG-Eintrag“, und die R6-Zeile von T4 führt weder CHANGELOG noch `package.json`.
*Fix:* §0 gilt. T4 besitzt `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json` und `package-lock.json`. `npm run version:minor` hebt 0.33.0 (bereits getaggt, `git tag` zeigt `v0.33.0`) auf **0.34.0** und schreibt auch `package-lock.json`. Wortlaut: siehe E11. `version.test.ts` verlangt, dass der neueste Abschnitt beider Dateien `0.34.0` ist, gleiche Anzahl Punkte hat und **keine Backticks** in den Punkten enthält (`leaves no backtick …`).

**B2 – Docker Engine < 28 ist eine Sicherheitslücke und keine bloße Warnung.**
Die Spec (§3.3 Schritt 1) will bei Engine < 28 nur im `--origin`-Modus warnen. `server/README.md:77-80` nennt Engine 28 aber als **Voraussetzung**: Vor 28 erreichen Rechner im selben Netz per direct routing Ports, die nur an `127.0.0.1` veröffentlicht sind. Im `--local`-Modus läge damit eine Klartext-HTTP-Anmeldung mit Serverpasswort im LAN offen.
*Fix:* In **beiden** Modi Abbruch, wenn die Engine-Hauptversion < 28 ist oder sich nicht ermitteln lässt. Der Abbruch kommt vor jedem Schreiben und jedem Compose-Aufruf. Text siehe V5.

**B3 – `.env`-Interpolation lässt sich von der Shell überschreiben.**
Compose v2 gibt beim Interpolieren der **Shell-Umgebung Vorrang vor `.env`**. `server/README.md:18` lässt Nutzer `export SHELLHERD_SERVER_ORIGIN=…` setzen. Steht das noch in der Shell, starten der Installer (`up`) und jeder später ausgegebene Befehl mit einer falschen Origin, einem falschen Image oder einem falschen Port. Das umgeht die Digest-Bindung des Images.
*Fix (E1):* Der Installer schreibt Origin, Image-Referenz und Port **als geprüfte Literale** in `compose.yaml`. Es gibt keine `${…}`-Interpolation und keine `.env`. Den Zustand für Folgeläufe hält eine eigene Datei `shellherd-server.conf`. Compose liest sie nicht, der Installer parst sie strikt und führt sie nie per `source` aus (V4).

**B4 – Rechte im Release-Workflow: Der `container`-Job vermischt Schreibrecht mit fremdem Code.**
Laut Spec §3.2 hat `container` die Rechte `packages: write` und `id-token: write` und führt im selben Job `check-server-container.mjs` aus. Diese Datei importiert `noise-handshake` (npm, über `rendezvous-client.mjs`) und braucht deshalb `npm ci`. `actions/checkout` legt den Job-Token (mit `packages: write`) standardmäßig in `.git/config` ab, und `docker login` schreibt `~/.docker/config.json`. Damit läuft npm-Code mit Zugriff auf den Push-Token. `id-token: write` braucht der Job gar nicht, denn Signatur und Attestierung macht nur `publish`.
*Fix (E5):* Den Job in zwei Jobs teilen:
- `container-check`: nur `contents: read`, baut `shellherd-server:local` und führt beide Checks aus, **in Dry-Run und echtem Lauf**.
- `container`: nur `contents: read` und `packages: write`, kein `npm`, kein Node-Skript, `persist-credentials: false`, `needs: [version, container-check]`.
Vertrag siehe V9.

**B5 – Platzhalter-Digest und Referenzformat in der Kette `SHA256SUMS` → `server-image.txt` → Digest.**
(a) Die Spec erlaubt den 64-Nullen-Platzhalter „falls leer“. Sie verbietet ihn aber nicht ausdrücklich im echten Lauf.
(b) Kein Schritt prüft das Format des Digests, der aus dem Job-Output kommt oder aus `server-image.txt` gelesen wird.
(c) Ob eine Referenz in der Form `name:tag@sha256:…` angenommen wird, hängt vom Werkzeug ab (Compose, cosign/go-containerregistry, `imagetools`).
*Fix (E3):*
- Platzhalter nur bei `DRY == 'true'`. Im echten Lauf brechen ein leerer oder ungültiger Digest `sign` ab.
- `sign` und `publish` prüfen den Digest per Regex `^sha256:[a-f0-9]{64}$`. `publish` prüft zusätzlich die ganze Zeile gegen `$TAG`.
- An `docker`, Compose und `cosign` geht **nur** die Form `ghcr.io/pelmenipower/shellherd-server@sha256:<hex>`. Der Tag in `server-image.txt` ist Information und Versionsbindung, keine Pull-Referenz.

**B6 – `publish`: sichtbare Image-Tags dürfen nicht vor einem vollständigen Release entstehen, das öffentliche Release nicht ohne Image.**
Die Spec ordnet nicht an, wann `imagetools create`, `cosign sign` und Attestierung laufen, verglichen mit `gh release create --draft`, Upload und `--draft=false`.
*Fix:* Reihenfolge wie in V9.4. Das Image wird getaggt, signiert und attestiert **nach** dem Upload in den Draft und **vor** `gh release edit --draft=false --latest`. Der bisher letzte Befehl des Steps „Stage release and upload all installers“ wandert in einen eigenen, letzten Step.

**B7 – Falsche Stelle in `server/main.mjs`.**
Die Spec sagt „`main.mjs:115` lässt `init` nur ohne weitere Argumente zu“. Die Argumentprüfung steht aber in **Zeile 112** (`check(process.argv.length <= (… ? 4 : 3))`). Zeile 114 ist der `init`-Zweig, Zeile 120 der `spawn`. Ändert der Umsetzer nur 115–120, bleibt `init --generated x` an Zeile 112 hängen.
*Fix:* Vertrag V1. Die Prüfung in Zeile 112 wird ersetzt, und die Argumente des `spawn` in Zeile 120 werden erweitert.

**B8 – `curl | bash`: Kindprozesse dürfen das Skript-stdin nicht lesen; kein `curl | grep -q` unter `pipefail`.**
Unter `curl … | bash -s` ist stdin der Rest des Skripts. `docker compose run -T` reicht stdin in den Container weiter. Die Spec schreibt `</dev/null` nur für Downloads vor. Die Spec-Probe „`curl … ` mit `grep`“ als Pipe scheitert außerdem unter `set -o pipefail`, weil `grep -q` früh schließt und `curl` dann SIGPIPE bekommt.
*Fix:* **Jeder** Aufruf von `docker`, `curl`, `cosign`, `python3` und `sleep` im Installer bekommt `</dev/null`. Die Probe liest den Body in eine Variable und vergleicht mit Bash-Mustern (V5, Schritt 8). Ein Test belegt das (V6, Fall 12).

**B9 – Die Compose-Prüfung „meldet v2“ lehnt aktuelle Compose-Versionen ab.**
Docker Compose ist inzwischen bei Hauptversion 5. Die Spec-Regel „v2, v1 wird abgelehnt“ würde, wörtlich umgesetzt, aktuelle Hosts ablehnen.
*Fix:* `docker compose version --short` muss Hauptversion **≥ 2** liefern, mit oder ohne führendes `v`. Das eigenständige `docker-compose` (v1) wird nie aufgerufen.

**B10 – `check-server-installer.mjs` ließe sich so, wie beschrieben, nicht ausführen.**
(a) `probeSyncServer` prüft `info.origin === new URL(url).origin` (`scripts/sync-prototype/http-common.mjs:22`). Im Proxy-Modus mit Origin `https://shellherd.example.org` scheitert er am Aufruf über `http://127.0.0.1:<p2>/`.
(b) Ein „zweiter Installer-Lauf ohne Argumente“ würde das neueste Release von GitHub laden, statt das lokal gebaute Image zu nutzen, und braucht ohnehin `--dir`.
(c) Ordner wie `<tmp>/local` und `<tmp>/proxy` ergäben die Compose-Projektnamen `local` und `proxy`.
*Fix:* Vertrag V7. Der Proxy-Modus wird per `fetch` mit Feldvergleich geprüft. Der zweite Lauf bekommt `--image … --dir …` ohne Modus-Argument. Die Ordnernamen bekommen ein Hex-Suffix.

**B11 – Abnahme „`node server/smoke.mjs` lokal grün“ ist unter Windows nicht erfüllbar, und `init --generated` läuft unter Windows nicht.**
`privateDirectory` (`server/main.mjs:30-33`) verlangt `(mode & 0o077) === 0`. Windows meldet für Ordner immer Gruppen- und Weltbits, deshalb scheitert `startServer` in `smoke.mjs` auf dem lokalen Windows-Rechner. Aus demselben Grund und wegen `open(directory, 'r')` + `sync()` in `writeInitialPassword` (`account-auth.mjs:29`) ist `init --generated` unter Windows nicht ausführbar.
*Fix:* Spec §0 „Abnahme“ wird so korrigiert: **lokal** `npm run typecheck` und `npx vitest run` (Linux-Tests werden übersprungen), **CI-Linux** zusätzlich `node server/smoke.mjs`, Container-Check und Installer-Check. `scripts/sync-prototype/account-init.test.mjs` läuft vollständig unter `describe.runIf(process.platform === 'linux')` (E9).

---

## 2. Korrekturen

**K1 – Zeilenangaben der Spec (Ist-Stand `d6e1669`).**

| Spec | richtig | Inhalt |
| --- | --- | --- |
| `main.mjs:115` | `:112` (Prüfung), `:114` (Zweig), `:120` (`spawn`) | `init`-Argumente |
| `main.mjs:91` | `:76` | Origin-Prüfung `originOk` |
| `release.yml:34-61` | `:38-68` | Job `version` |
| `release.yml:248-290` | `:279-329` | Job `sign` |
| `release.yml:269` | `:306` | `sha256sum … > SHA256SUMS` |
| `release.yml:273-275` | `:315-317` | `cosign verify-blob` mit Identität |
| `release.yml:291` | `:331` | Kommentar „The only job with write access“ |
| `release.yml:293-333` | `:332-376` | Job `publish` |
| `release.yml:316-317` | `:361-362` | Draft-Kommentar |
| `release.yml:320-323` | `:366-369` | `test -n`-Zeilen |
| `release.yml:124,264` | `:134,308` | SHA-gepinnte Actions |
| `install.sh:26-38` | `:26-40` | `usage` |
| `install.sh:138-147` | `:142-149` | `latest_version` |
| `install.sh:149-162` | `:151-164` | `expected_sum`/`verify_asset` |
| `install.sh:164-182` | `:166-184` | `verify_signature` |
| `install.sh:184-198` | `:186-200` | `handoff_if_stale` |
| `install.sh:255-285` | `:258-286` | `main` |
| `installer.test.mjs:276-285` | `:265-289` | PTY-Helfer |
| `check-server-container.mjs:27-30` | `:26-29` | `freePort` |
| `check-server-container.mjs:50-53` | `:52-56` | Volumes + Bootstrap |
| `check-server-container.mjs:56-60` | `:59-62` | `enroll` |
| `check-server-container.mjs:120-121` | `:122-128` | `!reset`-Hinweis |
| `server/README.md:40-50` | `:44-62` | `init` und Passwortdatei |
| `server/README.md:60-62` | `:72-73` | Volume-Rechte aus dem Image |
| `server/README.md:65-68` | `:77-80` | Engine 28 |
| `README.md:125-136` | `:126-140` | „Linux installation“ |
| `README.md:190-204` | `:193-204` | „Verify a download“ |
| `README.md:377-384` | `:377-385` | „Selfhosted server (development)“ |

Richtig sind: `account-init.mjs:10,26,28-31`, `account-auth.mjs:10,13-18,21-32`, `server.mjs:222`, `check-server-container.mjs:13`, `ci.yml:60-65`, `docs/handbuch.md:862`, `docs/manual.md:809`, `server/README.md:13,325-345,386-392,394-405`.

**K2 – Lab-Aussage in der Doku.** Die Spec-README-Passage sagt „unter Windows funktionieren Einschreiben, Sitzung, Geräte und Anmeldecodes“. `docs/handbuch.md:864` sagt, das Sync-Lab gebe es „nur unter Linux“. Die neue Doku darf diesem Handbuchabsatz nicht widersprechen. Sie sagt deshalb nur, was beide Quellen tragen: „Der Abgleich läuft im Entwicklungsstand nur unter Linux.“ Wortlaut in V8.

**K3 – Ziel der Probe.** Statt nur nach `"rendezvous":true` zu suchen, prüft die Probe zusätzlich `"origin":"<ORIGIN>"`. Damit erkennt sie, ob auf dem Port ein fremder oder alter Server antwortet.

**K4 – Port-Bereich.** Erlaubt ist `--port` von 1024 bis 65535. Bei 80 oder 443 würde `originOk` den Standardport aus der Lokal-Origin entfernen, und der Server startete nicht. Niedrige Ports haben ohnehin keinen Nutzen, weil der Port nur auf Loopback veröffentlicht wird.

**K5 – `--dir`.** Der Pfad muss absolut sein und auf `^/[A-Za-z0-9._/-]{1,200}$` passen. Er darf kein Segment `..` enthalten und kein Symlink sein. Die ausgegebenen Befehle kommen dadurch ohne Quoting aus. Ein vorhandener Ordner mit `compose.yaml`, aber ohne `shellherd-server.conf` wird nicht überschrieben.

**K6 – `--image` und `--version`** schließen sich gegenseitig aus. Bei `--image` prüft der Installer zuerst per `docker image inspect`, ob das Image lokal vorhanden ist.

**K7 – `server-image.txt` von älteren Releases.** Fehlt die Datei im Release, bricht der Installer mit einer eigenen Meldung ab (V5). Die Version in der Datei muss gleich der ermittelten Version sein.

**K8 – Ausgabe je Modus.** Der Spec-Text „1. Nur bei --origin: …“ wird nicht wörtlich ausgegeben. Jeder Modus hat einen eigenen, festen Block (V5, Schritt 9).

**K9 – `lock-enrollment`-Befehl.** Wie in `server/README.md:209-211` wird `stop server` statt `down` verwendet, damit Netz und Volume bleiben. Alle drei Teilbefehle tragen `-f <DIR>/compose.yaml`, es gibt kein `cd`.

**K10 – `-T` beim Passwortbefehl.** Bleibt, wie in der Spec vorgesehen. `server/README.md:60` wird **nicht** angepasst, das ist außerhalb des Umfangs.

**K11 – `--user` bei vorhandenem Konto.** Wird ignoriert. Ausgabe siehe V5. Der Benutzername in der Abschlussausgabe kommt aus `shellherd-server.conf`.

**K12 – `release-verify-notes.mjs`.** Der Server-Absatz steht **nach** dem bestehenden Bash-Block und **vor** den Windows-Zeilen, als eigener Bash-Block. Die bestehenden Tests (`startsWith`, `endsWith('```\n\nWindows: …')`) bleiben damit gültig. Wortlaut in V10.

**K13 – Pfadfilter.** Die Liste der Spec gilt. Nicht nötig, aber unschädlich ist `scripts/server-installer.test.mjs`. Es wird nichts weiter ergänzt.

**K14 – Node im Container-Check.** `container-check` braucht `actions/setup-node` (Node 24, wie in den anderen Jobs) und `npm ci --ignore-scripts`. Die Check-Skripte brauchen zur Laufzeit nur `noise-handshake` → `sodium-universal` → `sodium-native` (Prebuilds, ohne Install-Skript; lokal geprüft). Electron und die nativen App-Module werden nicht gebraucht.

**K15 – GHCR-Verknüpfung.** `build-push-action` setzt `labels` und `annotations` mit `org.opencontainers.image.source=https://github.com/pelmenipower/Shellherd`. Nur so verknüpft GHCR das Paket mit dem Repository und gibt dem Workflow-Token Schreibzugriff. Das Dockerfile bleibt unverändert, wie R4 verlangt.

**K16 – Provenienz.** `provenance: false` und `sbom: false` in `build-push-action`. Die einzige Provenienz ist `attest-build-provenance` in `publish`. So bleibt der Index-Digest frei von BuildKit-Attestierungsmanifesten.

**K17 – Benennung im Workflow.** Wird ein Digest per `${{ }}` weitergereicht, geht er immer über `env:` in den Step, nie direkt in `run:`.

**K18 – CI-Logs.** `check-server-installer.mjs` und `check-server-container.mjs` geben das gelesene Passwort nie aus, auch nicht in Fehlermeldungen. Assertion-Meldungen vergleichen nur Längen oder Booleans.

**K19 – Handbuch.** Der neue Unterabschnitt ist ein `###` unter `## Privates Netz und Sync-Lab (Entwicklung)`, direkt nach der Überschrift. Er hat höchstens 12 Zeilen Fließtext plus den Codeblock.

---

## 3. Entscheidungen

- **E1:** Keine `.env`. Origin, Image-Referenz und Port stehen als Literale in `compose.yaml`. Der Zustand liegt in `<DIR>/shellherd-server.conf` (B3).
- **E2:** Engine-Hauptversion ≥ 28 und Compose-Hauptversion ≥ 2 sind Pflicht, in beiden Modi (B2, B9).
- **E3:** An Docker und cosign gehen nur Digest-Referenzen (`…@sha256:<hex>`). `server-image.txt` behält das Format der Spec (`…:v<version>@sha256:<hex>`) (B5).
- **E4:** Exit-Codes: Installer 0 = Erfolg (auch `--help`), 1 = jeder Fehler. `account-init.mjs` 0/1. `server/main.mjs` 0/1. `check-server-installer.mjs` 0/1 (ungefangene Assertion).
- **E5:** Im Release gibt es die Jobs `container-check` (nur Lesen, prüft) und `container` (nur Pushen per Digest). Die Checks laufen in Dry-Run und echtem Lauf (B4).
- **E6:** Die Ports 1024–65535 sind erlaubt, der Standard ist 8787 (K4).
- **E7:** Der Compose-Projektname folgt aus dem Ordnernamen (Compose-Standard). Es gibt kein `name:` und kein `-p`. Bekanntes, akzeptiertes Risiko: `/opt/shellherd-server` (root) und `~/shellherd-server` teilen sich auf demselben Docker-Daemon den Projektnamen `shellherd-server`.
- **E8:** Im Proxy-Modus belegt das Projektnetz `172.31.87.0/24`. Läuft parallel ein Checkout-Compose (`server/compose.yaml`) auf demselben Host, scheitert `up` an der Netzüberlappung. Die Fehlermeldung nennt das Netz (V5). Das wird akzeptiert.
- **E9:** `scripts/sync-prototype/account-init.test.mjs` und `scripts/server-installer.test.mjs` sind vollständig Linux-only (`describe.runIf(process.platform === 'linux')`). Auf Modulebene darf nichts stehen, was unter Windows scheitert. Erlaubt sind nur Konstanten und `spawnSync('bash', …)`-Probes wie in `installer.test.mjs:12`.
- **E10:** `sleep` ist im Installer ein externer Aufruf (`sleep 0.5 </dev/null`), damit der Sandbox-Stub ihn ersetzen kann. Testschalter über Env gibt es im Installer keine.
- **E11:** CHANGELOG 0.34.0 vom 2026-12-08 mit genau einem Punkt je Sprache (Wortlaut in V8).
- **E12:** Ein Image-Push gibt es nur im echten Lauf des Jobs `container`. Tags, Signatur und Attestierung entstehen nur in `publish`. Dry-Runs loggen sich nie ein und pushen nie (R-SI-3 bleibt gültig).

---

## 4. Verbindlicher Vertrag

### V1 – `server/main.mjs` (T1)

Zeile 112 wird ersetzt durch:

```js
const mode = process.argv[2] ?? 'serve';
const generated = mode === 'init' && process.argv.length === 5 && process.argv[3] === '--generated';
check(generated || process.argv.length <= (mode === 'list-devices' || mode === 'revoke-device' ? 4 : 3), mode === 'init' ? 'Usage: init [--generated <username>]' : undefined);
```

Zeile 120: `spawn(process.execPath, [script, target, ...(generated ? ['--generated', process.argv[4]] : [])], { stdio: 'inherit' })`. Sonst bleibt alles unverändert. Das gilt besonders für `rotate-password`: `rotate-password --generated x` hat die Länge 5, ist aber nicht `init` und scheitert deshalb an `check`. Den Benutzernamen prüft `main.mjs` nicht, das macht das Kind.

Verhalten:
- `init` → interaktiv wie bisher.
- `init --generated <name>` → Kind im generierten Modus.
- `init --generated`, `init --generated a b`, `init x y`, `init foo` → `stderr` `Usage: init [--generated <username>]`, Exit 1, keine Datei.

### V2 – `scripts/sync-prototype/account-init.mjs` (T1)

- Kommentar in Zeile 1 wird zu: `// Account setup: interactive, or --generated <username> without a terminal. A password is never accepted through argv or environment variables.`
- Erlaubte argv-Formen: `[node, script, target]` (interaktiv, Verhalten unverändert) oder `[node, script, target, '--generated', username]`. Jede andere Form führt in den `catch` (Exit 1).
- Generierter Modus:
  - keine TTY-Prüfung, kein `readline`
  - `password = generatePassword()`
  - `createAccount(username, password)` **vor** dem `open(target, 'wx', 0o600)`. Ein ungültiger Name legt damit keine Datei an.
  - danach wie der bestehende `useGenerated`-Zweig: `writeInitialPassword`, dieselbe Zeile `Serverpasswort liegt in ${passwordFile} (nur für dich lesbar). Die Datei wird nach der ersten Geräteanmeldung gelöscht.`, `passwordPolicy: 'generated'`, Abschlusszeile `Serverkonfiguration mit Passwort-Hash erstellt. Keine Vault-Schlüssel gespeichert.`
  - Aufräumen im `finally` wie bisher.
- Fehlertext im generierten Modus (stderr, Exit 1): `Einrichtung fehlgeschlagen. Benutzernamen (1–64 Zeichen: Buchstaben, Ziffern, _ . -) und neuen Dateipfad prüfen.` Interaktiv bleibt der bisherige Text.
- In der Datei steht nirgends `process.env`.

### V3 – `scripts/sync-prototype/account-init.test.mjs` (T1, neu)

Die ganze Datei läuft unter `describe.runIf(process.platform === 'linux')`. `spawnSync` mit `stdio: ['pipe','pipe','pipe']` und `input: ''`, stdin ist also keine TTY. Die Fälle:

1. `node account-init.mjs <tmp>/server.json --generated shellherd` → Exit 0. `server.json` und `initial-password.txt` haben den Modus `0o600`. `server.json` enthält `passwordPolicy: 'generated'` und `account.username === 'shellherd'`. Das Passwort hat 24 Zeichen und passt auf `^[A-HJ-NP-Za-km-z2-9]{24}$`. Es steht weder in stdout noch in stderr.
2. Ungültiger Name (`'a b'`, `''`, 65 Zeichen) → Exit 1, der Ordner bleibt leer.
3. Zweiter Lauf auf dasselbe Ziel → Exit 1. `server.json` und `initial-password.txt` sind byte-gleich wie vorher.
4. `--generated` ohne Namen und `--generated a b` direkt am Skript → Exit 1, keine Datei.
5. `server/main.mjs` mit `SHELLHERD_SERVER_DATA=<tmp 0700>`: `init --generated op` → Exit 0. `init --generated`, `init --generated a b`, `init x y` und `rotate-password --generated x` → Exit 1, stderr enthält bei den `init`-Fällen `Usage: init [--generated <username>]`, `server.json` fehlt.
6. Der Quelltext von `account-init.mjs` enthält nicht `process.env`.

### V4 – `install-server.sh`: Konstanten, Argumente, Zustandsdatei (T2)

Die Struktur folgt `install.sh`: Shebang `#!/usr/bin/env bash`, `set -euo pipefail`, nur Funktionen, `main "$@"` und `exit` als letzte Zeilen, `trap on_exit EXIT` als erste Aktion in `main`. Jeder Aufruf von `docker`, `curl`, `cosign`, `python3` und `sleep` bekommt `</dev/null` (B8). Es gibt kein `sudo`, kein `source` und kein `eval`.

```bash
REPO_URL=https://github.com/pelmenipower/Shellherd
API_URL=https://api.github.com/repos/pelmenipower/Shellherd/releases/latest
SIGNER_IDENTITY=$REPO_URL/.github/workflows/release.yml@refs/heads/main
OIDC_ISSUER=https://token.actions.githubusercontent.com
IMAGE_NAME=ghcr.io/pelmenipower/shellherd-server
VERSION_RE='^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
ORIGIN_RE='^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:[1-9][0-9]{0,4})?$'
USER_RE='^[a-zA-Z0-9_.-]{1,64}$'
PORT_RE='^[1-9][0-9]{3,4}$'          # plus numeric check 1024..65535
DIR_RE='^/[A-Za-z0-9._/-]{1,200}$'   # plus: no "/../", no trailing "/..", not "..", not a symlink
IMAGE_REF_RE='^[a-z0-9][a-z0-9._/-]{0,200}(:[A-Za-z0-9._-]{1,128})?(@sha256:[a-f0-9]{64})?$'
SERVER_IMAGE_LINE_RE='^ghcr\.io/pelmenipower/shellherd-server:v([0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})@(sha256:[a-f0-9]{64})$'
CONF=shellherd-server.conf
```

**Argumente** (Reihenfolge beliebig, jedes höchstens einmal, ein Wert fehlt → `Wert für <arg> fehlt.`):

| Argument | Regel | Fehlertext (`fail`, Exit 1) |
| --- | --- | --- |
| `--origin URL` | Höchstens ein abschließendes `/` wird entfernt. Danach muss `ORIGIN_RE` passen, die Port-Zahl ≤ 65535 sein und der Wert nicht auf `:443` enden. | `Ungültige Origin: nur https://host[:port] in Kleinbuchstaben, ohne Pfad und ohne :443.` |
| `--local` | Schalter | – |
| `--origin` und `--local` zusammen | – | `--origin und --local können nicht kombiniert werden.` |
| `--port N` | `PORT_RE` und 1024–65535 | `Ungültiger Port: erlaubt sind 1024 bis 65535.` |
| `--user NAME` | `USER_RE` | `Ungültiger Benutzername: 1–64 Zeichen aus Buchstaben, Ziffern, _ . -` |
| `--dir PFAD` | `DIR_RE` und die Zusatzregeln | `Der Zielordner muss ein absoluter Pfad ohne Leerzeichen und ohne .. sein.` |
| `--version X` | führendes `v` wird entfernt, dann `VERSION_RE` | `Ungültige Release-Version.` |
| `--image REF` | `IMAGE_REF_RE` | `Ungültige Image-Referenz.` |
| `--image` und `--version` zusammen | – | `--image und --version können nicht kombiniert werden.` |
| `-h`, `--help` | `usage`, Exit 0 | – |
| alles andere | – | `Unbekanntes Argument: <arg>` |

`fail` gibt `Shellherd: <text>` auf stderr aus und beendet mit Exit 1, wie `install.sh:23`. `say` schreibt `printf '%s\n'` auf stdout. Alle Argumentfehler kommen vor `check_environment`, also vor jedem Docker-Aufruf.

Standardwerte: Port 8787, Benutzer `shellherd`. Als Ordner `/opt/shellherd-server`, wenn `EUID == 0`, sonst `$HOME/shellherd-server`. Passt der Standardordner nicht auf `DIR_RE`: `Der Standardordner ist ungeeignet; bitte --dir angeben.`

**`usage` (wörtlich):**

```
Shellherd-Server (Docker) installieren oder aktualisieren

  bash install-server.sh --origin https://sync.example.home   Betrieb hinter HTTPS-Proxy oder tailscale serve
  bash install-server.sh --local                              Schnelltest nur auf diesem Rechner
  bash install-server.sh                                      Vorhandene Installation aktualisieren

Optionen:
  --port N          Port auf 127.0.0.1 (Standard 8787, 1024–65535)
  --user NAME       Server-Benutzername beim ersten Lauf (Standard shellherd)
  --dir PFAD        Zielordner (Standard /opt/shellherd-server als root, sonst ~/shellherd-server)
  --version x.y.z   Bestimmtes Release statt des neuesten
  --image REF       Lokales Image ohne Download und Prüfung (nur für Tests)

Das Image wird gegen die signierten SHA256SUMS des Releases geprüft,
mit cosign zusätzlich seine Sigstore-Signatur.
Der Installer fragt nie nach einem Passwort und gibt keines aus.
```

**Zustandsdatei `<DIR>/shellherd-server.conf`** (0644, atomar geschrieben, genau diese Schlüssel in dieser Reihenfolge):

```
# Written by install-server.sh. Not read by Docker Compose.
MODE=local|proxy
ORIGIN=<origin ohne Schrägstrich>
PORT=<port>
ACCOUNT=<benutzername>
IMAGE=<referenz, die in compose.yaml steht>
VERSION=<x.y.z oder local>
```

Lesen: zeilenweise mit `while IFS= read -r line`. Leere Zeilen und Zeilen mit `#` am Anfang werden übersprungen. Jede andere Zeile muss auf `^(MODE|ORIGIN|PORT|ACCOUNT|IMAGE|VERSION)=(.*)$` passen, und jeder Wert wird gegen seine Regel aus der Tabelle oben erneut geprüft. Für `MODE` gilt `local|proxy`, `ORIGIN` bei `local` muss genau `http://127.0.0.1:<PORT>` sein, `VERSION` ist `VERSION_RE` oder `local`. Jede Abweichung führt zu `shellherd-server.conf ist beschädigt; Installer mit --origin oder --local neu ausführen.`

### V5 – `install-server.sh`: Ablauf und Ausgaben (T2)

1. `parse_args "$@"`.
2. `check_environment`:
   - `uname -s` = `Linux`, sonst `Dieser Installer unterstützt Linux.`
   - Pflichtprogramme: `curl sha256sum mktemp flock awk`. `python3` nur ohne `--version` und ohne `--image`. Fehlt eines: `Benötigtes Programm fehlt: <name>`.
   - `command -v docker`, sonst `Docker fehlt. Bitte Docker Engine ab Version 28 installieren.`
   - `docker info >/dev/null 2>&1 </dev/null`, sonst `Docker nicht erreichbar. Als root ausführen oder den Benutzer in die Gruppe docker aufnehmen.`
   - `docker version --format '{{.Server.Version}}'`: die Hauptversion muss ≥ 28 sein, sonst `Docker Engine ab Version 28 erforderlich (gefunden: <wert>). Ältere Versionen lassen Rechner im selben Netz an 127.0.0.1 vorbei auf veröffentlichte Ports zu.` (B2).
   - `docker compose version --short`: nach Entfernen eines führenden `v` muss die Hauptversion ≥ 2 sein, sonst `Docker Compose v2 oder neuer erforderlich (docker compose).` (B9).
3. Lock: `exec 9>>"${XDG_RUNTIME_DIR:-/tmp}/shellherd-server-install-$(id -u).lock"`, `flock -n 9`, sonst `Ein anderer Shellherd-Server-Installer läuft bereits.`. Danach `work_dir=$(mktemp -d -t shellherd-server-install.XXXXXXXX </dev/null)`. `on_exit` löscht `work_dir` und angelegte Temp-Dateien in `<DIR>`.
4. Modus bestimmen:
   - Gibt es `<DIR>/shellherd-server.conf`, wird sie gelesen (V4).
   - Ohne `--origin` oder `--local` und ohne Konfigurationsdatei: `Beim ersten Lauf --origin oder --local angeben.`
   - Ohne Modus-Argument werden Modus, Origin und Port aus der Datei übernommen. `--port` überschreibt den Port, im Modus `local` folgt die Origin dem Port.
   - Gibt es `<DIR>/compose.yaml` ohne Konfigurationsdatei: `<DIR> enthält eine fremde compose.yaml; anderen Ordner mit --dir wählen.`
   - Weicht die neue Origin von der gespeicherten ab: `say 'Die Origin ändert sich. Eingeschriebene Geräte sind an die alte Origin gebunden und müssen neu angemeldet werden.'`
   - Im Modus `local` ist die Origin `http://127.0.0.1:<PORT>`.
5. Image bestimmen. Alles hier geschieht vor jedem Schreiben in `<DIR>`.
   - **Mit `--image`:** `docker image inspect <ref> >/dev/null 2>&1 </dev/null`, sonst `Lokales Image nicht gefunden: <ref>`. Dann `say "Lokales Image ohne Prüfung: <ref>"`, `IMAGE=<ref>`, `VERSION=local`.
   - **Ohne `--image`:** In dieser Reihenfolge:
     1. Die Version wird wie in `install.sh:142-149` bestimmt. Fehlertext dort: `Die neueste Version konnte nicht ermittelt werden.`
     2. `fetch SHA256SUMS`, sonst `Release-Prüfsummen fehlen; Installation abgebrochen.`
     3. `verify_signature`, wörtlich wie `install.sh:166-184`, aber ohne den `from_app`-Zweig.
     4. `fetch server-image.txt`, sonst `Dieses Release enthält kein Server-Image (erst ab Shellherd 0.34.0).`
     5. `verify_asset server-image.txt`. Die Texte entsprechen `install.sh:159-164`.
     6. Die Datei muss genau eine Zeile haben und auf `SERVER_IMAGE_LINE_RE` passen. Die erfasste Version muss gleich `$version` sein, sonst `server-image.txt ist ungültig.`
     7. `IMAGE=$IMAGE_NAME@<digest>`, `VERSION=$version`.
     8. Wenn `cosign` vorhanden ist: `cosign verify --certificate-identity "$SIGNER_IDENTITY" --certificate-oidc-issuer "$OIDC_ISSUER" "$IMAGE" </dev/null >/dev/null 2>&1`, sonst `Die Signatur des Server-Images ist ungültig oder nicht abrufbar. Nichts wurde geändert.`. Bei Erfolg `say 'Image-Signatur geprüft (Sigstore)'`.
   - Downloads nur über `download()` aus `install.sh:133-136` (`--proto '=https' --proto-redir '=https'`). URLs nur `$REPO_URL/releases/download/v$version/<asset>` und `$API_URL`.
6. Schreiben:
   - `mkdir -p -- "$DIR"`. Hat der Installer den Ordner angelegt, folgt `chmod 755`. Ist `<DIR>` ein Symlink: `Der Zielordner darf kein symbolischer Link sein.`
   - `compose.yaml` (V6) und `shellherd-server.conf` werden jeweils über `mktemp "$DIR/.<name>.XXXXXX"`, `chmod 644` und `mv -f` geschrieben.
   - Hinweis bei abweichendem `--user` und vorhandenem `ACCOUNT`: `say "--user wird ignoriert: Das Serverkonto „<ACCOUNT>“ besteht bereits."` Diese Ausgabe kommt erst nach Schritt 7, wenn klar ist, dass das Konto existiert.
7. Einrichten. `C=(docker compose -f "$DIR/compose.yaml")`.
   - Ohne `--image`: `"${C[@]}" pull </dev/null`, sonst `Das Image konnte nicht geladen werden: <IMAGE>`.
   - `"${C[@]}" run --rm -T --entrypoint test server -f /data/server.json </dev/null`.
     - Exit 0 → `say 'Konfiguration vorhanden, init übersprungen.'`
     - sonst → `"${C[@]}" run --rm -T server init --generated "<ACCOUNT>" </dev/null`, bei Fehler `Die Einrichtung des Serverkontos ist fehlgeschlagen.`
8. Starten:
   - `"${C[@]}" up -d </dev/null`, sonst `docker compose up ist fehlgeschlagen (Port 127.0.0.1:<PORT> belegt? Im Proxy-Modus wird zusätzlich das Netz 172.31.87.0/24 gebraucht).`
   - Probe bis zu 60-mal:

     ```bash
     body=$(curl --fail --silent --max-time 2 --proto '=http' "http://127.0.0.1:$port/v1/info" </dev/null) || body=''
     [[ $body == *'"rendezvous":true'* && $body == *"\"origin\":\"$origin\""* ]]
     ```

     Zwischen zwei Versuchen `sleep 0.5 </dev/null`.
   - Scheitert die Probe: `"${C[@]}" logs --tail 40 server </dev/null || true`, danach `fail "Der Server antwortet nicht auf http://127.0.0.1:<PORT>/v1/info. Der Container bleibt für die Diagnose stehen."`
9. Ausgabe über `say`, wörtlich. `<…>` wird eingesetzt, Einrückung mit Leerzeichen.

**Modus `proxy`:**

```
Shellherd-Server läuft: <ORIGIN> (Ordner <DIR>, Port 127.0.0.1:<PORT>)
Serverpasswort für Benutzer „<ACCOUNT>“ lesen (die Datei verschwindet nach der ersten Einschreibung):
  docker compose -f <DIR>/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt
Nächste Schritte:
  1. 127.0.0.1:<PORT> unter <ORIGIN> per HTTPS erreichbar machen, z. B. mit tailscale serve --bg <PORT> oder Caddy (siehe server/README.md).
  2. In Shellherd (nur Entwicklungs-Build mit SHELLHERD_SYNC_LAB=1): Einstellungen → Selfhosted Sync einrichten (Entwicklung), Server-URL <ORIGIN>/ eingeben, Gerät anmelden. Der Abgleich läuft im Entwicklungsstand nur unter Linux.
  3. Danach die Einschreibung sperren:
     docker compose -f <DIR>/compose.yaml stop server && docker compose -f <DIR>/compose.yaml run --rm -T server lock-enrollment && docker compose -f <DIR>/compose.yaml up -d
Update: den Installationsbefehl erneut ausführen. Logs: docker compose -f <DIR>/compose.yaml logs server
```

**Modus `local`:**

```
Shellherd-Server läuft: http://127.0.0.1:<PORT> (Ordner <DIR>, nur auf diesem Rechner)
Serverpasswort für Benutzer „<ACCOUNT>“ lesen (die Datei verschwindet nach der ersten Einschreibung):
  docker compose -f <DIR>/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt
Nächste Schritte:
  1. In Shellherd (nur Entwicklungs-Build mit SHELLHERD_SYNC_LAB=1): Einstellungen → Selfhosted Sync einrichten (Entwicklung), Server-URL http://127.0.0.1:<PORT>/ eingeben (nicht localhost), Gerät anmelden. Der Abgleich läuft im Entwicklungsstand nur unter Linux.
  2. Danach die Einschreibung sperren:
     docker compose -f <DIR>/compose.yaml stop server && docker compose -f <DIR>/compose.yaml run --rm -T server lock-enrollment && docker compose -f <DIR>/compose.yaml up -d
Update: den Installationsbefehl erneut ausführen. Logs: docker compose -f <DIR>/compose.yaml logs server
```

Weitere `say`-Zeilen, alle wörtlich: `Signatur geprüft (Sigstore)`, `Dieses Release hat keine Sigstore-Signatur; nur Prüfsummen.` und `cosign nicht gefunden: nur Prüfsummen (siehe README, Abschnitt „Verify a download“)` (aus `install.sh`); außerdem `Image-Signatur geprüft (Sigstore)`, `Lokales Image ohne Prüfung: <ref>`, `Konfiguration vorhanden, init übersprungen.` und die Origin-Warnung aus Schritt 4.

Der Installer selbst gibt nie ein Passwort aus, liest nie `/data/initial-password.txt` und setzt keine Env-Variable für Docker-Aufrufe.

### V6 – Compose-Inhalte (T2)

**Proxy-Modus**, Byte für Byte. Eingesetzt werden nur `<IMAGE>`, `<ORIGIN>` und `<PORT>`, die bereits geprüft sind:

```yaml
# Generated by install-server.sh. Re-run the installer instead of editing this file.
services:
  server:
    image: <IMAGE>
    restart: unless-stopped
    init: true
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
    mem_limit: 512m
    cpus: 1.0
    environment:
      # Public origin as clients reach it. Proofs are bound to it.
      SHELLHERD_SERVER_ORIGIN: "<ORIGIN>"
      # Behind the host reverse proxy: the proxy reaches the container from the gateway of the fixed network below.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"
    ports:
      - "127.0.0.1:<PORT>:8787"
    volumes:
      - server-data:/data
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 20s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
volumes:
  server-data:
```

**Lokal-Modus**: wie oben mit drei Unterschieden.
1. Statt der beiden `TRUSTED_PROXY`-Zeilen (Kommentar und Wert) steht die eine Zeile `      # No SHELLHERD_SERVER_TRUSTED_PROXY: without a proxy, X-Forwarded-For must never count.`
2. Der gesamte Block `networks:` (5 Zeilen) fehlt.
3. `<ORIGIN>` ist `http://127.0.0.1:<PORT>`.

Es gibt kein `build:`, kein `${`, keine `.env` und keinen Bind an `0.0.0.0` oder eine private Adresse.

### V7 – `scripts/check-server-installer.mjs` (T5, neu, nur CI-Linux)

- `image = process.env.SHELLHERD_SERVER_IMAGE ?? 'shellherd-server:local'`. `base = mkdtemp(join(tmpdir(), 'shellherd-installer-'))`, `suffix = randomBytes(4).toString('hex')`. Die Ordner sind `join(base, 'sh-local-' + suffix)` und `join(base, 'sh-proxy-' + suffix)`. Zwei freie Ports holt `freePort` (wie in `check-server-container.mjs:26-29`).
- Die Installer-Läufe starten mit `spawn('bash', [installerPath, …], { stdio: ['ignore','pipe','pipe'] })`. `installerPath` ist `fileURLToPath(new URL('../install-server.sh', import.meta.url))`.
- Ablauf:
  1. `--local --image <image> --dir <local> --port <p>` → Exit 0. stdout enthält die Zeile `  docker compose -f <local>/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt`.
  2. Diese Zeile wird an Leerzeichen getrennt, ohne `docker` als Argumente an `spawn('docker', …)` übergeben, und stdout wird gelesen. Exit 0, das Passwort ist die getrimmte Ausgabe, Länge 24. **Nie loggen.**
  3. `docker compose -f <local>/compose.yaml config --format json`: `environment.SHELLHERD_SERVER_TRUSTED_PROXY === undefined`, `networks.default.ipam` fehlt, `read_only === true`, `ports[0].host_ip === '127.0.0.1'`.
  4. `probeSyncServer('http://127.0.0.1:<p>/', { allowLoopbackHttp: true })`, danach `new AccountStore(info).enroll(createDeviceIdentity(), { username: 'shellherd', password, name: 'synthetic-installer-device', ephemeral: false })` und `openSession`.
  5. Derselbe `cat`-Befehl → Exit ≠ 0. Damit ist S10 am echten Image belegt.
  6. `--image <image> --dir <local>` ohne Modus → Exit 0, stdout enthält `Konfiguration vorhanden, init übersprungen.`, und `probeSyncServer` liefert dieselbe `serverId`.
  7. `--origin https://shellherd.example.org --image <image> --dir <proxy> --port <p2>` → Exit 0. `fetch('http://127.0.0.1:<p2>/v1/info')` → `rendezvous === true`, `origin === 'https://shellherd.example.org'`. `config --format json`: `SHELLHERD_SERVER_TRUSTED_PROXY === networks.default.ipam.config[0].gateway === '172.31.87.1'`.
  8. Jedes `PASS:` wird mit `console.log` ausgegeben, wie im Container-Check.
- `finally`: Stores schließen, für beide Ordner `docker compose -f <dir>/compose.yaml down -v --remove-orphans` (Fehler ignorieren), dann `rm -rf base`.

### V8 – Doku-Texte (T4)

**`server/README.md`**
- Neuer Abschnitt `## Mit einem Befehl einrichten` vor Zeile 13. Er übernimmt den Text aus Spec §3.5 mit zwei Änderungen:
  - Der Satz „Den Dialog gibt es nur … der Abgleich selbst nur unter Linux (…)“ wird zu: `Den Dialog gibt es nur im Entwicklungs-Build aus dem Checkout (SHELLHERD_SYNC_LAB=1 npm run dev), nicht in der installierten App; der Abgleich läuft im Entwicklungsstand nur unter Linux (siehe Handbuch, „Privates Netz und Sync-Lab“).`
  - Der Satz zu `.env` wird zu: `… legt /opt/shellherd-server (als normaler Benutzer: ~/shellherd-server) mit compose.yaml und shellherd-server.conf an …`
  
  Zusätzlich drei Sätze:
  - `Voraussetzung: Docker Engine ab Version 28 und Docker Compose v2 oder neuer; ältere Engines lehnt der Installer ab.`
  - `Verfügbar ab Shellherd 0.34.0.`
  - `Ein Wechsel der Origin (z. B. von --local zu --origin) bindet eingeschriebene Geräte neu; sie müssen sich erneut anmelden.`
  
  Entfernen: `docker compose -f /opt/shellherd-server/compose.yaml down -v`, mit dem Hinweis, dass das Daten und Konto löscht.
- Überschrift in Zeile 13: `## Docker Compose aus dem Checkout (Betrieb hinter Reverse-Proxy)`. Achtung: Andere Stellen verweisen per Text auf „Docker Compose“. Mit `grep -n "„Docker Compose“"` suchen und anpassen.
- In Zeile 44 nach „`init` benötigt ein interaktives Terminal …“ der Satz: `Ohne Terminal (Skripte, cloud-init, der Installer) erzeugt init --generated <benutzername> das Konto mit generiertem Passwort in derselben Datei; ein eigenes Passwort ist in diesem Modus nicht möglich.`
- Unter `## Image aktualisieren` ein Absatz `**Veröffentlichtes Image.**`. Er nennt `ghcr.io/pelmenipower/shellherd-server`, die Tags `v<version>` und `latest`, den Digest in `server-image.txt` und den Befehl `cosign verify ghcr.io/pelmenipower/shellherd-server@<digest> --certificate-identity https://github.com/pelmenipower/Shellherd/.github/workflows/release.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com`. Dazu der Maintainer-Hinweis: `Nach dem ersten Release das GHCR-Paket einmalig auf „public“ stellen und mit dem Repository verknüpfen; der Workflow kann das nicht.`
- In `## Lokal ohne Container` im Codeblock zusätzlich `node server/main.mjs init --generated <benutzername>` mit dem Satz aus der Spec.

**`docs/handbuch.md`**: `### Server mit einem Befehl einrichten` direkt nach der Überschrift in Zeile 862. Inhalt: die zwei Befehle; danach Passwort lesen (der Installer nennt den Befehl), Gerät mit genau der Origin anmelden (bei `--local` `http://127.0.0.1:8787/`), `lock-enrollment` (der Installer nennt den Befehl); dazu der Satz `Der Abgleich läuft im Entwicklungsstand nur unter Linux, der Dialog nur im Entwicklungs-Build.` und ein Verweis auf `server/README.md`, „Mit einem Befehl einrichten“. Höchstens 12 Zeilen.

**`docs/manual.md`**: `### Set up the server with one command` direkt nach der Überschrift in Zeile 809, mit demselben Inhalt auf Englisch.

**`README.md`**
- Im Abschnitt „Selfhosted server (development)“ (Zeile 377 ff.) ein Satz: `From 0.34.0 on, one command sets it up on a Linux host with Docker: curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --local (or --origin https://your.host); it pulls the signed image ghcr.io/pelmenipower/shellherd-server.`
- In „Verify a download“ (Zeile 193 ff.) ein Satz: `server-image.txt names the server image by digest and is covered by SHA256SUMS; cosign verify ghcr.io/pelmenipower/shellherd-server@<digest> with the same identity and issuer checks the image signature.`

**CHANGELOG** (über dem Abschnitt 0.33.0, keine Backticks):
- `CHANGELOG.md`:
  ```
  ## [0.34.0] – 2026-12-08

  - Neu (Entwicklung): Der Storage- und Rendezvous-Server lässt sich auf einem Linux-Host mit Docker mit einem Befehl einrichten (install-server.sh, Schnelltest mit --local oder Betrieb hinter HTTPS mit --origin). Das Server-Image erscheint signiert in der GitHub Container Registry und ist über server-image.txt in den signierten Prüfsummen des Releases verankert. Neu ist außerdem init --generated für die Einrichtung ohne Terminal; das generierte Passwort liegt weiterhin nur in einer geschützten Datei.
  ```
- `CHANGELOG.en.md`:
  ```
  ## [0.34.0] – 2026-12-08

  - New (development): The storage and rendezvous server can be set up on a Linux host with Docker in one command (install-server.sh, quick test with --local or operation behind HTTPS with --origin). The server image is published signed in the GitHub Container Registry and anchored through server-image.txt in the release's signed checksums. Also new: init --generated for setup without a terminal; the generated password still lives only in a protected file.
  ```
- Die Version wird nur mit `npm run version:minor` gesetzt (→ `package.json` und `package-lock.json` auf 0.34.0).

### V9 – `.github/workflows/release.yml` (T3)

**V9.1 Pfadfilter** (an die vorhandene Liste anhängen, je eine Zeile): `install-server.sh`, `server/Dockerfile`, `.dockerignore`, `scripts/check-server-container.mjs`, `scripts/check-server-installer.mjs`, `scripts/server-installer.test.mjs`. `scripts/release-verify-notes.mjs` steht schon in der Liste.

**V9.2 Neuer Job `container-check`** (nach `build-linux`):
- `needs: version`, `if: needs.version.outputs.exists == 'false'`, `runs-on: ubuntu-latest`, `permissions: contents: read`, `timeout-minutes: 30`.
- Steps:
  1. `actions/checkout@v5` mit `persist-credentials: false`
  2. `actions/setup-node@v5` (`node-version: 24`, `cache: npm`)
  3. `npm ci --ignore-scripts`
  4. `docker build -f server/Dockerfile -t shellherd-server:local .`
  5. `node scripts/check-server-container.mjs`
  6. `node scripts/check-server-installer.mjs`
- Läuft in Dry-Run **und** echtem Lauf.

**V9.3 Neuer Job `container`:**
- `needs: [version, container-check]`, `if: needs.version.outputs.exists == 'false'`, `permissions: { contents: read, packages: write }`. **Kein `id-token`.**
- `outputs: digest: ${{ steps.build.outputs.digest }}`, `env: DRY: ${{ needs.version.outputs.dry }}`.
- Steps, alle Actions per Commit-SHA mit Versionskommentar gepinnt:
  1. `actions/checkout@v5` mit `persist-credentials: false`
  2. `docker/setup-qemu-action` (v3)
  3. `docker/setup-buildx-action` (v3)
  4. `if: env.DRY == 'false'`: `docker/login-action` (v3) mit `registry: ghcr.io`, `username: ${{ github.actor }}`, `password: ${{ github.token }}`
  5. `id: build` `docker/build-push-action` (v6) mit:
     - `context: .`, `file: server/Dockerfile`, `platforms: linux/amd64,linux/arm64`
     - `provenance: false`, `sbom: false`
     - `labels: org.opencontainers.image.source=https://github.com/pelmenipower/Shellherd`
     - `annotations: index:org.opencontainers.image.source=https://github.com/pelmenipower/Shellherd`
     - `outputs: type=image,name=ghcr.io/pelmenipower/shellherd-server,push-by-digest=true,name-canonical=true,push=${{ needs.version.outputs.dry == 'false' }}`
- Kein `npm`, kein `node`-Skript.
- SHAs ermitteln (lokal ohne `gh`): `git ls-remote --tags https://github.com/docker/<action> 'refs/tags/v3*'` bzw. `'v6*'`, höchste Version wählen, bei annotierten Tags den `^{}`-SHA nehmen.

**V9.4 Job `sign`:**
- `needs: [version, build-windows, build-linux, container]`
- Neues `env: DIGEST: ${{ needs.container.outputs.digest }}`, `DRY: ${{ needs.version.outputs.dry }}`.
- Der Step „Prepare installer and checksums“ wird zu:
  ```bash
  if [ "$DRY" = true ] && ! printf '%s' "$DIGEST" | grep -Eq '^sha256:[a-f0-9]{64}$'; then
    DIGEST="sha256:$(printf '0%.0s' $(seq 64))"
    echo "::notice::Dry-Run: kein Image-Digest, Platzhalter in server-image.txt."
  fi
  printf '%s' "$DIGEST" | grep -Eq '^sha256:[a-f0-9]{64}$' || { echo "::error::Ungültiger Image-Digest."; exit 1; }
  printf 'ghcr.io/pelmenipower/shellherd-server:%s@%s\n' "$TAG" "$DIGEST" > dist/server-image.txt
  cp install.sh install.ps1 install-server.sh dist/
  cd dist
  sha256sum *.exe *.AppImage *.deb install.sh install.ps1 install-server.sh server-image.txt > SHA256SUMS
  ```

**V9.5 Job `publish`:**
- `permissions` zusätzlich `packages: write` (danach: `contents: write`, `packages: write`, `id-token: write`, `attestations: write`). Der Kommentar in Zeile 331 lautet danach: `# Publishes the release and tags, signs and attests the image. Runs only for pushes to main, never for dry runs.`
- Steps in dieser Reihenfolge:
  1. checkout
  2. download-artifact
  3. cosign-installer (wie bisher)
  4. „Verify checksums and signature again“ (wie bisher)
  5. `attest-build-provenance` mit `subject-checksums` (wie bisher)
  6. „Stage release and upload all installers“: wie bisher, aber
     - zusätzlich `test -s dist/install-server.sh` und `test -s dist/server-image.txt`
     - `gh release upload … dist/install-server.sh dist/server-image.txt …` in derselben Zeile
     - **ohne** die letzte Zeile `gh release edit … --draft=false --latest`
  7. `id: image`, „Read server image digest“:
     ```bash
     line=$(cat dist/server-image.txt)
     printf '%s\n' "$line" | grep -Eqx "ghcr\.io/pelmenipower/shellherd-server:${TAG//./\\.}@sha256:[a-f0-9]{64}"
     [ "$(wc -l < dist/server-image.txt)" -eq 1 ]
     echo "digest=${line#*@}" >> "$GITHUB_OUTPUT"
     ```
  8. `docker/login-action`, derselbe SHA wie in `container`, `registry: ghcr.io`
  9. „Tag, sign and verify the server image“, mit `env: DIGEST: ${{ steps.image.outputs.digest }}`:
     ```bash
     ref="ghcr.io/pelmenipower/shellherd-server@${DIGEST}"
     docker buildx imagetools create -t "ghcr.io/pelmenipower/shellherd-server:${TAG}" -t ghcr.io/pelmenipower/shellherd-server:latest "$ref"
     cosign sign --yes "$ref"
     cosign verify "$ref" \
       --certificate-identity "https://github.com/${GITHUB_REPOSITORY}/.github/workflows/release.yml@${GITHUB_REF}" \
       --certificate-oidc-issuer https://token.actions.githubusercontent.com > /dev/null
     ```
  10. `actions/attest-build-provenance@e8998f949152b193b063cb0ec769d69d929409be # v2.4.0` mit `subject-name: ghcr.io/pelmenipower/shellherd-server`, `subject-digest: ${{ steps.image.outputs.digest }}`, `push-to-registry: true`
  11. „Publish release“: `gh release edit "$TAG" --draft=false --latest`
- Der Draft-Kommentar in Zeile 361-362 bleibt. Ein fehlgeschlagener Lauf lässt das Release als Draft. Image-Tags und Signatur lassen sich beim erneuten Lauf wiederholen, ohne dass sich etwas ändert.

### V10 – `scripts/release-verify-notes.mjs` (T3)

Hinter dem schließenden Bash-Block (vor `${(signed ? …)}`) folgt dieser Text, `${IDENTITY}` wird interpoliert:

````
**Server.** `server-image.txt` names the server image by digest and is listed in `SHA256SUMS`. / `server-image.txt` nennt das Server-Image per Digest und steht in `SHA256SUMS`.

```bash
cosign verify "ghcr.io/pelmenipower/shellherd-server@$(cut -d@ -f2 server-image.txt)" \
  --certificate-identity ${IDENTITY} \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com > /dev/null
```
````

Neuer Test in `release-verify-notes.test.mjs`: Der Text enthält `**Server.**` und die `cosign verify`-Zeile, und `indexOf('**Server.**')` liegt vor `indexOf('Windows:')`. Die bestehenden Tests bleiben unverändert grün.

### V11 – `scripts/check-server-container.mjs` und `ci.yml` (T5)

- Zeile 13: `const image = process.env.SHELLHERD_SERVER_IMAGE ?? 'shellherd-server:local';`
- Zeilen 53-56: Statt `password`, `config`, `bootstrap` gilt:
  - Mit `docker(['run','--rm','--network','none','--read-only', ...volumeMount(volume), image, 'init','--generated','container-test'])` muss die Ausgabe `initial-password.txt` enthalten.
  - `password = await docker(['run','--rm','--network','none','--read-only', ...volumeMount(volume), '--entrypoint','cat', image, '/data/initial-password.txt'])` liefert 24 Zeichen.
  - Die Ausgabe von `init` darf das Passwort nicht enthalten.
  - Ein zweites `init --generated container-test` wird abgelehnt (`assert.rejects`).
  - Nach dem ersten `enroll` (Zeile 64) wird das `cat` abgelehnt.
  - Alle späteren Verwendungen von `password` bleiben, auch die Marker-Prüfung in Zeile 100. `createAccount` bleibt für die Rotation importiert.
- `ci.yml`: Im Step „Check selfhosted storage and rendezvous container“ nach `node scripts/check-server-container.mjs` die Zeile `node scripts/check-server-installer.mjs`.

### V6-Tests – `scripts/server-installer.test.mjs` (T2, neu)

- `describe.runIf(process.platform === 'linux')` um alles. Die Sandbox folgt dem Muster von `installer.test.mjs:20-66`. `installer = resolve('install-server.sh')`.
- Stubs auf `PATH`:
  - **`curl`**: protokolliert jede URL (`https://*` **und** `http://*`). `api.github.com/*/releases/latest` → `{"tag_name":"v$LATEST"}`. `http://127.0.0.1:*/v1/info` → `printf '%s' "$INFO_BODY"`. Sonst Datei aus `$RELEASE_DIR`, wenn sie fehlt: Exit 22.
  - **`cosign`**: protokolliert, Exit `${COSIGN_EXIT:-0}`.
  - **`docker`**: protokolliert eine Zeile je Aufruf mit allen Argumenten, gefolgt von `cat >> "$LOGS/stdin"`.
    - `info` → 0.
    - `version --format …` → `printf '%s\n' "${ENGINE:-28.1.1}"`.
    - `compose version --short` → `printf '%s\n' "${COMPOSE:-2.29.0}"`.
    - `image inspect` → `${IMAGE_EXISTS:-0}`.
    - `compose … run … --entrypoint test …` → `[[ ${CONFIGURED:-0} == 1 ]]`.
    - sonst 0.
  - **`sleep`**: `exit 0`.
- Fälle (jeder mit `--dir <sandbox>/srv`, außer wo der Standardordner gemeint ist):
  1. `bash -n`. `--help` enthält `--origin`, `--local`, `--image` und hat Exit 0.
  2. Kein Docker-Aufruf (Docker-Log leer), Exit 1, wenn eines davon zutrifft: `--origin http://a.example`, `--origin https://Host.example`, `--origin https://a.example/x`, `--origin https://a.example:443`, `--origin` mit `--local`, `--user 'a b'`, `--port 70000`, `--port 80`, `--dir relativ`, `--dir /tmp/../x`, `--image x --version 1.2.3`, unbekanntes Argument, erster Lauf ohne Modus.
  3. `ENGINE=27.5.1` → Exit 1, stderr enthält `ab Version 28`, kein Aufruf `compose … run` oder `up`. `COMPOSE=v5.0.0` → Erfolg. `COMPOSE=1.29.2` → Exit 1.
  4. Release-Lauf `--local`, `LATEST=9.9.9`, Fixture mit `server-image.txt` = `ghcr.io/pelmenipower/shellherd-server:v9.9.9@sha256:<64×a>`:
     - Jede URL ist entweder `https://github.com/pelmenipower/Shellherd/releases/download/v9.9.9/…`, die API-URL oder `http://127.0.0.1:8787/v1/info`.
     - `cosign verify-blob` und `cosign verify` laufen mit `--certificate-identity https://github.com/pelmenipower/Shellherd/.github/workflows/release.yml@refs/heads/main`.
     - `cosign verify` bekommt `ghcr.io/pelmenipower/shellherd-server@sha256:aaaa…` (ohne Tag).
     - `compose … pull` läuft.
  5. Falsche Prüfsumme für `server-image.txt` → Exit 1, kein `pull`, `<DIR>` existiert nicht. `server-image.txt` mit `v9.9.8` → Exit 1. `server-image.txt` fehlt → Exit 1, stderr enthält `0.34.0`.
  6. `COSIGN_EXIT=1` → Exit 1, kein `pull`. Ohne Bundle → stdout enthält `keine Sigstore-Signatur`, Lauf erfolgreich.
  7. `--image shellherd-server:local` → kein curl-Download, nur die Probe-URL. `IMAGE_EXISTS=1` → Exit 1.
  8. `compose.yaml` im Lokal-Modus:
     - entspricht V6
     - enthält `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `restart: unless-stopped`, `- "127.0.0.1:8787:8787"`
     - enthält **nicht** `TRUSTED_PROXY:` (als Schlüssel), `ipam`, `networks:`, `build:`, `${`
   
   Im Proxy-Modus enthält sie `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"` und `gateway: 172.31.87.1`. **Drift-Test:** `server/compose.yaml` ohne Kommentarzeilen und ohne die drei `build`-Zeilen, mit ersetzten Zeilen `image:`, `SHELLHERD_SERVER_ORIGIN:` und `ports`, ist gleich dem erzeugten Proxy-Compose ohne Kommentarzeilen. Lokal-Compose = Proxy-Compose ohne `TRUSTED_PROXY`-Wertzeile und ohne `networks`-Block (Kommentare jeweils entfernt).
  9. `shellherd-server.conf` entspricht V4. Es gibt keine `.env`.
  10. Es gibt einen Aufruf mit `compose -f <DIR>/compose.yaml run --rm -T server init --generated shellherd`. Kein Docker-Aufruf enthält `password` oder einen 24-Zeichen-Wert aus dem Alphabet (außer im Pfad `initial-password.txt`). Mit `CONFIGURED=1` gibt es kein `init`, stdout enthält `init übersprungen`.
  11. Zweiter Lauf ohne Modus übernimmt die Origin. Ein Lauf mit `--origin https://neu.example` nach `--local` schreibt neu, und stdout enthält `Die Origin ändert sich`. Ein gehaltenes Lock (`flock` im Test, wie in `installer.test.mjs`) → Exit 1, `läuft bereits`. Eine fremde `compose.yaml` ohne conf → Exit 1.
  12. **stdin:** Lauf als `bash -s -- --local --image x --dir …` mit `input` = Skript + `\n# STDIN-MARKER\n` → Exit 0, und `$LOGS/stdin` enthält nicht `STDIN-MARKER`.
  13. Die Ausgabe enthält die Zeilen aus V5.9 für beide Modi, darunter den `cat`-Befehl und den `lock-enrollment`-Befehl. `INFO_BODY` ohne passende Origin → Exit 1, ein Docker-Aufruf `logs --tail 40 server` ist protokolliert.

---

## 5. Wellen und Tasks (bindend)

In einer Welle teilt sich keine Datei zwischen Tasks. Nach jeder Welle bleiben `npm run typecheck` und `npx vitest run` grün.

| Welle | Task | Dateien (exklusiv) | Inhalt | Grün nach der Welle, weil |
| --- | --- | --- | --- | --- |
| 1 | **T1 `init --generated`** | `server/main.mjs`, `scripts/sync-prototype/account-init.mjs`, `scripts/sync-prototype/account-init.test.mjs` (neu) | V1–V3 | Neue Tests sind Linux-only. Bestehende `server-main.test.mjs` und `account.test.mjs` werden nicht berührt, das interaktive Verhalten bleibt. |
| 1 | **T2 Installer** | `install-server.sh` (neu, LF über `.gitattributes` `*.sh`), `scripts/server-installer.test.mjs` (neu) | V4–V6, V6-Tests | Unter Windows wird die Datei übersprungen, unter Linux ist sie gegen Stubs eigenständig. |
| 1 | **T3 Release** | `.github/workflows/release.yml`, `scripts/release-verify-notes.mjs`, `scripts/release-verify-notes.test.mjs` | V9, V10 | Die Notes-Tests werden mitgezogen. Der Workflow wird von vitest nicht geparst. `check-server-installer.mjs` fehlt bis Welle 2, das betrifft nur den Dry-Run. |
| 1 | **T4 Doku und Version** | `server/README.md`, `docs/handbuch.md`, `docs/manual.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | V8, B1 | `version.test.ts`: Version und beide CHANGELOG-Köpfe sind 0.34.0, je 1 Punkt, keine Backticks. |
| 2 | **T5 CI-Integration** | `scripts/check-server-installer.mjs` (neu), `scripts/check-server-container.mjs`, `.github/workflows/ci.yml` | V7, V11 | Keine vitest-Dateien. Läuft nur in CI-Linux und im Release-Job `container-check`. |
| 2 | **T6 Prüfung** (kein Dateibesitz) | – | lokal `npm run typecheck`, `npx vitest run` (der Bericht nennt die Zahl übersprungener Linux-Tests); PR öffnen; grüner CI-Linux-Job (smoke, Container, Installer) und grüner Release-Dry-Run (Pfadfilter greift über `package.json`, `install-server.sh`, `release.yml`) | Der Bericht sagt ausdrücklich, dass lokal kein Docker und kein `gh` lief und dass `node server/smoke.mjs` nur in CI läuft (B11). |

Abhängigkeiten: T2, T3 und T4 nutzen nur die in diesem Anhang festgelegten Namen und Texte, sie brauchen keine Laufzeitergebnisse der anderen Tasks. T5 braucht T1 und T2 im Branch.

---

## 6. Sicherheitsabgleich (Zusammenfassung)

| Zusage | Stand nach Korrekturen |
| --- | --- |
| Kein Passwort über env, argv oder stdout | `init --generated` nimmt nur den Namen. `account-init` liest kein `process.env` (Test V3.6). Der Installer gibt kein Passwort aus und setzt keine Env (Test V6-10). In CI-Logs steht kein Passwort (K18). |
| Kein Proxy-Vertrauen im Lokal-Modus | Kein `TRUSTED_PROXY`, kein festes Netz (V6, Test 8 und Drift-Test, echte `config`-Prüfung in V7.3). |
| Kein Port im LAN offen | Nur `127.0.0.1`, Engine ≥ 28 Pflicht (B2). |
| Lieferkette | `SHA256SUMS` (Sigstore) → `server-image.txt` (Prüfsumme, Version = Release) → Digest-Pull. Mit cosign zusätzlich die Image-Signatur, sonst Abbruch. Kein Überschreiben per Shell-Env (B3). Kein Platzhalter im echten Lauf (B5). |
| Rechte im Release | `container-check`: nur Lesen. `container`: `packages: write` ohne `id-token`, ohne npm, ohne gespeicherte Checkout-Credentials. `publish`: Tags, Signatur, Attestierung. Dry-Runs: kein Login, kein Push. |

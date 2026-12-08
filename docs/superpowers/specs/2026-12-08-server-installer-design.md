# Design: Ein-Befehl-Installer für den Shellherd-Server

Stand 2026-12-08 · Branch `claude/feature/server-quickstart` · Status: zur Validierung

Nutzerauftrag: „ich will den shellherd server testen … ein befehl und dann wird das so installiert wie wir das brauchen“, plus Mini-Anleitung im Handbuch.

Die Recherche unten (Abschnitte R1–R7) ist Grundlage und Vertrag dieser Spec. Abweichungen und Ergänzungen der Spec stehen in Abschnitt 0 und gehen vor.

## 0. Festlegungen der Spec (gehen der Recherche vor)

- **Umfang Stufe 1** = Recherche R5 „Stufe 1“ (T1–T6). Stufe 2 bleibt draußen.
- **CHANGELOG und Version:** Abweichend von Recherche R3.5 bekommt T4 einen CHANGELOG-Eintrag (de + en) und `npm run version:minor`, weil die Pipeline das im Doku-Task verlangt und `version.test.ts` sonst bricht. Text: Installer für den Server mit einem Befehl, veröffentlichtes Server-Image (GHCR, signiert), `init --generated`.
- **Rulings R-SI-1 … R-SI-5** aus Recherche R7 gelten.
- **Aufrufform** ist `curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --local` bzw. `… -- --origin https://…`.
- **Abnahme:** `npm run typecheck`, `npx vitest run`, `node server/smoke.mjs` lokal grün; Container- und Installer-Checks gelten erst mit grünem Linux-CI-Lauf und Release-Dry-Run (lokal kein Docker).


Auftrag (präzisiert): **Ein Befehl** richtet den Server auf einem Linux-Host mit Docker komplett ein, analog zu `install.sh`/`install.ps1`: `curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash` (Origin als Argument), prüft Docker/Compose, legt `/opt/shellherd-server` mit Compose-Datei an, holt das fertige Image (GHCR, kein Checkout), führt `init` mit generiertem Passwort aus, startet, prüft `/v1/info` und nennt am Ende Adresse, Passwortbefehl und nächste Schritte. Optional lokaler Schnelltest (`http://127.0.0.1:8787`). Dazu Mini-Anleitung in `docs/handbuch.md` und oben in `server/README.md`.

Stand: 2026-12-08, Branch `claude/feature/server-quickstart`. Lokal weder `docker` noch `gh`; alle Container-Prüfungen laufen nur in CI (Linux-Job). Das prägt den Zuschnitt: nichts bauen, was CI nicht vollständig prüft.

## R1. Kurzurteil

Alles Nötige ist in Teilen vorhanden: ein gehärtetes Image (`server/Dockerfile`), ein Produktions-Compose (`server/compose.yaml`), ein `init` mit generiertem Passwort in einer 0600-Datei, ein Container-Integrationstest, ein signierter Release-Workflow mit Sigstore und ein App-Installer (`install.sh`), dessen Muster (Funktionen, `fail`/`say`, Lock, `SHA256SUMS`-Prüfung, optionales `cosign`, Sandbox-Tests mit Stubs) sich eins zu eins übernehmen lässt. Es fehlen vier Dinge, und alle vier sind in Stufe 1 machbar:

1. **Ein veröffentlichtes Image** (`ghcr.io/pelmenipower/shellherd-server`), per Digest im signierten `SHA256SUMS` verankert.
2. **Ein nicht-interaktives `init --generated <benutzername>`**, weil `curl | bash` kein Terminal für `init` hat und `</dev/tty` auf genau den Hosts versagt, für die ein Ein-Befehl-Installer gedacht ist (SSH ohne `-t`, cloud-init, Ansible, CI). Die Sicherheitsregel „kein Passwort über Env oder CLI“ bleibt vollständig: Der Modus nimmt nur einen Benutzernamen und schreibt das generierte Passwort in dieselbe 0600-Datei wie heute.
3. **`install-server.sh`** im Repo-Root neben `install.sh`, selbst-enthaltend (beide Compose-Varianten als Heredoc), mit Sandbox-Tests und einem echten CI-Lauf gegen das lokal gebaute Image.
4. **Doku**: Schnellstart ganz oben im Server-README, ein Absatz im Handbuch und im Manual, zwei Sätze im README.

Was bewusst **nicht** kommt: Caddy/TLS-Automatik, `install-server.ps1`, private Bind-Adressen (WireGuard) im Installer, Deinstallation, Aufhebung der Lab-Flags im Client.

## R2. Bestand und Lücken

| Fläche | Bestand | Lücke |
| --- | --- | --- |
| Image | `server/Dockerfile:1-19`: Digest-gepinntes `node:22-bookworm-slim`, `USER node`, `/data` 0700, Healthcheck auf `/v1/info`, `SHELLHERD_SERVER_HOST=0.0.0.0` (`:5`). Build-Kontext über `.dockerignore` auf die Serverdateien begrenzt. | Nicht veröffentlicht. `release.yml` kennt kein Image, keine `packages: write`-Berechtigung. |
| Compose | `server/compose.yaml:19` Pflicht-Origin ohne Default, `:22` `TRUSTED_PROXY: "172.31.87.1"`, `:35-39` festes Projektnetz, `:7` `restart: unless-stopped`, `:5` `image: shellherd-server:local` mit `build:`. `compose.wireguard.yaml:1-3` zeigt, warum Varianten eigenständig sein müssen (ein Override kann `TRUSTED_PROXY` und das Netz nicht sicher entfernen, `!reset` ist versionsabhängig, `check-server-container.mjs:120-121`). | Keine Variante ohne Proxy für Loopback; keine Variante mit `image:` statt `build:`. Ein Installer ohne Checkout kann `build: context: ..` nicht nutzen. |
| `init` | `server/main.mjs:115` lässt `init` nur ohne weitere Argumente zu; `:116-131` startet `scripts/sync-prototype/account-init.mjs`, das in `:10` ein TTY auf stdin **und** stdout verlangt. Generiertes Passwort (24 Zeichen aus 57-Zeichen-Alphabet, `account-auth.mjs:13-18`) geht nie nach stdout, sondern nach `initial-password.txt` 0600 (`account-init.mjs:28-31`, `account-auth.mjs:21-32`; Regel S10 in `docs/superpowers/specs/2026-11-10-holistic-hardening-design.md:39`). Der Server löscht die Datei nach der ersten Einschreibung (`scripts/sync-prototype/server.mjs:222`). Wiederholtes `init` scheitert am `wx`-Open (`account-init.mjs:26`). | Kein TTY-freier Weg. CI führt `init` nie aus: `check-server-container.mjs:50-53` schreibt `server.json` per Bootstrap direkt ins Volume. |
| App-Installer als Vorlage | `install.sh:1-4` (Funktionen, `main` zuletzt, `set -euo pipefail`), `:6-8` feste Repo-/API-URL und Signer-Identität, `:23-24` `fail`/`say`, `:128-131` Lock mit `flock`, `:133-136` `curl` nur `https` mit `</dev/null`, `:138-147` neueste Version über die API mit `python3`, `:149-162` eindeutige Prüfsumme aus `SHA256SUMS`, `:164-182` `cosign verify-blob` optional mit fester Identität, `:184-198` Übergabe an die Release-Kopie, `:255-285` `main`. Tests `scripts/installer.test.mjs:1-70` (Sandbox mit Stubs für `curl`, `cosign`, `sudo`, `apt-get`, `dpkg-deb`, `setsid`; Fixture-Release; Lock-Verzeichnis), `:73-200` Fälle, `:276-285` PTY-Helfer über `python3`. | Nichts für den Server. Muster vollständig übertragbar. |
| Release | `release.yml:9-23` Pfadfilter für Dry-Run-PRs; `:34-61` Version/Tag/Dry; `:248-290` `sign`: `SHA256SUMS` aus `*.exe *.AppImage *.deb install.sh install.ps1`, `cosign sign-blob` + `verify-blob` mit Identität `…/release.yml@${GITHUB_REF}`; `:293-333` `publish` (einziger Job mit Schreibrechten, Draft-Release, Upload, Attestierung). `scripts/release-verify-notes.mjs:17-37` erzeugt den „Verify / Prüfen“-Abschnitt. | Kein Image, kein Image-Digest im `SHA256SUMS`, `install-server.sh` nicht als Asset. |
| CI | `ci.yml:61-65`: `smoke.mjs`, `docker compose -f server/compose.yaml build`, `check-server-container.mjs`. Image-Name dort hart `shellherd-server:local` (`check-server-container.mjs:13`). | Kein Installer-Lauf. Kein Env-Override für den Image-Namen (Release-Dry-Run könnte das gebaute Image nicht prüfen). |
| Client | `src/main/sync-prototype/lab-ipc.ts:61`: Sync-Lab nur `!app.isPackaged && SHELLHERD_SYNC_LAB === '1'`; `src/main/index.ts:272,281`: Labs nur in Nicht-Release-Builds (`__SHELLHERD_LABS__`). `lab-host.ts:154`: Server-URL immer mit `loopback: true`, `private` nur mit Haken; `src/shared/sync-server-url.mjs:24-27`: `http://` nur für `127.0.0.1`/`[::1]` (kein `localhost`) und, mit Haken, private Adressen. `vault-sync.ts:256,511,563,600,668`: Abgleich Linux-only. Fernzugriff-Lab `src/main/remote/lab-ipc.ts:112-113` ohne Plattformgrenze. | Kein Code-Hindernis für `https://…` oder `http://127.0.0.1:8787/`. Produkt-Hürde: Nur ein Entwicklungs-Build aus dem Checkout spricht mit dem Server; die installierte App nicht. Unter Windows geht Einschreiben, Sitzung, Geräte, Codes; „Jetzt synchronisieren“ nicht. Das muss die Doku beim Installer sagen, sonst hält der Nutzer den Server für kaputt. |
| Doku | `server/README.md:13-27` beginnt mit dem Checkout-Compose; `:40-50` Passwortdatei; `:325-345` Tailscale `serve` als empfohlener erster Weg für andere Rechner (Port bleibt an `127.0.0.1`, Origin ist die `https://…ts.net`-Adresse); `:386-392` „Image aktualisieren“; `:394-405` lokal ohne Container. `README.md:125-136` beschreibt `curl … install.sh | bash`; `:190-204` „Verify a download“. `docs/handbuch.md:862-877`, `docs/manual.md:809-813` Lab und private Netze. | Kein Ein-Befehl-Einstieg; die Origin-Regel und die Lab-Hürde stehen weit hinten. |

## R3. Empfehlung je Fläche

### 3.1 `init --generated <benutzername>` (Server-CLI) — ★★★, kleine Main-Änderung

**Bewertung `</dev/tty` gegen nicht-interaktiven Pfad:**

- `</dev/tty >/dev/tty` funktioniert nur mit kontrollierendem Terminal. Unter `curl | bash` in einer interaktiven Shell ja; über `ssh host 'curl … | bash'` ohne `-t`, in cloud-init, Ansible, CI oder einem Container-Bootstrap nein. `docker compose run` entscheidet die TTY-Zuteilung an seinem eigenen stdin; das ist mit Umleitung beherrschbar, aber genau die Umgebung, für die ein Ein-Befehl-Installer gebaut wird, hat oft kein TTY. Dazu kommt: CI könnte den TTY-Pfad nur über einen PTY-Helfer prüfen (`installer.test.mjs:276-285`), der echte Container-Lauf bliebe ungeprüft.
- Die Sicherheitsregel (`account-init.mjs:1`, `README.md:52-53`, S10) verbietet Passwörter über argv und Env und verlangt, dass ein generiertes Passwort nie auf stdout erscheint. Ein Modus, der **nur** ein generiertes Passwort erzeugt, braucht weder argv- noch Env-Passwort und schreibt in dieselbe Datei. Er verletzt die Regel nicht; die TTY-Pflicht diente der verdeckten Eingabe eines eigenen Passworts, die es in diesem Modus nicht gibt.

**Entscheidung:** `node server/main.mjs init --generated <benutzername>` wird eingeführt. Vertrag:

- `server/main.mjs:115`: für `init` sind genau `argv.length === 3` (interaktiv wie heute) oder `argv.length === 5` mit `argv[3] === '--generated'` erlaubt; alles andere scheitert wie bisher über `check`. Der Benutzername wird unverändert an das Kind durchgereicht; `rotate-password` bleibt rein interaktiv.
- `scripts/sync-prototype/account-init.mjs`: akzeptiert `<target> --generated <benutzername>`. In diesem Modus keine TTY-Prüfung, keine Frage, Passwort immer `generatePassword()`, Benutzername über dieselbe Prüfung wie `createAccount` (`validUser`, `account-auth.mjs:10`). `server.json` weiter mit `wx` (ein zweites `init` scheitert, `:26`), `passwordPolicy: 'generated'`, Passwortdatei wie heute, dieselbe Erfolgszeile mit dem Pfad. Kein Lesen von `process.env` für irgendeinen Wert. Die Fehlermeldung bei vorhandener Konfiguration bleibt die vorhandene (Exit 1).
- Tests: neue Fälle in `scripts/sync-prototype/account-init.test.mjs` (anlegen, falls es die Datei nicht gibt): Erfolg ohne TTY (stdin ist eine Pipe), Datei-Modi 0600, Passwort nicht auf stdout/stderr, ungültiger Benutzername → Exit 1 ohne Dateien, zweites `init --generated` → Exit 1 und unveränderte `server.json`/Passwortdatei, `init --generated` ohne Namen und mit Zusatzargument → abgelehnt in `main.mjs`.
- `server/smoke.mjs` bleibt unverändert; `check-server-container.mjs` nutzt künftig `init --generated container-test` statt des Bootstraps (`:50-53`) für die erste Instanz, damit CI den echten Pfad ausführt. Das Passwort liest der Test über `docker run --rm --entrypoint cat … /data/initial-password.txt`.

### 3.2 Veröffentlichtes Image mit Digest im signierten `SHA256SUMS` — ★★★, nur `release.yml` und zwei Skripte

Kette, die der Installer prüft: `SHA256SUMS` (Sigstore-signiert, wie heute) → listet `server-image.txt` → enthält `ghcr.io/pelmenipower/shellherd-server:v<version>@sha256:<digest>` → `docker pull` prüft den Digest selbst. Ohne `cosign` ist das Image damit genauso stark an das Release gebunden wie das DEB (Prüfsumme). Mit `cosign` kommt die Image-Signatur dazu.

Aufbau in `.github/workflows/release.yml`:

- **Job `container`** (`needs: version`, `if: exists == 'false'`; Berechtigungen `contents: read`, `packages: write`, `id-token: write`): Checkout, `docker/setup-qemu-action`, `docker/setup-buildx-action`, `docker/login-action` nur bei `dry == 'false'`, `docker/build-push-action` mit `file: server/Dockerfile`, `context: .`, `platforms: linux/amd64,linux/arm64`, `outputs: type=image,name=ghcr.io/pelmenipower/shellherd-server,push-by-digest=true,name-canonical=true,push=<nicht dry>`. Push **nur per Digest, ohne Tag**: Vor `publish` wird nichts Sichtbares angelegt, derselbe Grundsatz wie der Draft-Release (`release.yml:316-317`). Job-Output `digest`. Im Dry-Run zusätzlich ein amd64-Build mit `load: true`, Tag `shellherd-server:local`, dann `node scripts/check-server-container.mjs` und `node scripts/check-server-installer.mjs` (3.4). Alle Actions per Commit-SHA mit Versionskommentar pinnen wie `release.yml:124,264`; die SHAs löst der Umsetzer zur Umsetzungszeit auf (Regel wie beim Basisimage-Digest, `security-hardening-design.md:196`).
- **Job `sign`** bekommt `needs: [version, build-windows, build-linux, container]`; schreibt `dist/server-image.txt` mit genau einer Zeile `ghcr.io/pelmenipower/shellherd-server:v${TAG#v}@${DIGEST}` und kopiert `install-server.sh` nach `dist/`; die `sha256sum`-Zeile (`:269`) nimmt `install-server.sh server-image.txt` auf. Im Dry-Run ohne Push ist der Digest der des lokalen Builds (`build-push-action` liefert ihn auch ohne Push); falls leer, schreibt der Dry-Run `sha256:` + 64 Nullen, damit der Rest des Laufs weiterprüft. Das bleibt unveröffentlicht.
- **Job `publish`** (bleibt der einzige Job, der sichtbare Artefakte anlegt) bekommt `packages: write` dazu: nach der erneuten Prüfung von `SHA256SUMS` liest er den Digest aus `server-image.txt`, `docker login ghcr.io`, `docker buildx imagetools create -t ghcr.io/…:v<version> -t ghcr.io/…:latest ghcr.io/…@<digest>`, `cosign sign --yes ghcr.io/…@<digest>`, `cosign verify` mit derselben Identität wie `:273-275`, `actions/attest-build-provenance` mit `subject-name: ghcr.io/pelmenipower/shellherd-server`, `subject-digest: <digest>`, `push-to-registry: true`. `gh release upload` nimmt `dist/install-server.sh dist/server-image.txt` auf; die `test -n`-Zeilen (`:320-323`) bekommen beide Dateien. Tags: `v<version>` und `latest`; kein gleitendes `1.x`, weil Server und Clients gemeinsam zu aktualisieren sind (`docs/handbuch.md:874`).
- **Pfadfilter** (`:9-23`): `install-server.sh`, `server/Dockerfile`, `.dockerignore`, `scripts/check-server-container.mjs`, `scripts/check-server-installer.mjs`, `scripts/server-installer.test.mjs`, `scripts/release-verify-notes.mjs`.
- **`scripts/release-verify-notes.mjs`**: ein Absatz (en/de) „Server image: `server-image.txt` names the image by digest; verify with `cosign verify ghcr.io/pelmenipower/shellherd-server@<digest> --certificate-identity … --certificate-oidc-issuer …`“. Bestehenden Test der Datei (falls vorhanden) anpassen.
- **Multi-Arch:** arm64 ist für Heimserver wichtig und bei einem reinen Node-Image billig. Voraussetzung: Der Digest in `server/Dockerfile:2` muss der Index-Digest sein; `docker buildx imagetools inspect` (README `:388-392`) liefert ihn, also wahrscheinlich erfüllt. Scheitert arm64 im Dry-Run, bleibt Stufe 1 bei amd64 (`platforms` auf eine Zeile kürzen) und die Digest-Erneuerung wird ein eigener Fix.
- **Einmaliger manueller Schritt:** Nach dem ersten Push ist das GHCR-Paket meist privat. Der Maintainer stellt es auf „public“ und verknüpft es mit dem Repo; das kann der Workflow nicht. Steht in Spec und README.

### 3.3 `install-server.sh` — ★★★, eigene Datei, Vorlage `install.sh`

Aufruf:

```sh
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --origin https://sync.example.home
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --local
```

Argumente (alle optional außer genau einem von `--origin`/`--local` beim ersten Lauf):

| Argument | Bedeutung |
| --- | --- |
| `--origin https://host[:port]` | Betrieb hinter einem Reverse-Proxy oder `tailscale serve` auf demselben Host. Nur `https`, Kleinbuchstaben, kein Pfad, kein Standardport (`:443` wird abgelehnt), Regex im Skript; endgültig prüft der Server (`main.mjs:91`). |
| `--local` | Schnelltest: Origin `http://127.0.0.1:<port>`, kein Proxy-Modus. |
| `--port N` | Veröffentlichter Port auf `127.0.0.1`, Standard 8787. Bei `--local` Teil der Origin. |
| `--user name` | Server-Benutzername für `init --generated`, Standard `shellherd`, Regel `^[a-zA-Z0-9_.-]{1,64}$` (wie `account-auth.mjs:10`). |
| `--dir pfad` | Zielordner. Standard `/opt/shellherd-server` als root, sonst `$HOME/shellherd-server`. |
| `--version x.y.z` | Bestimmtes Release statt des neuesten (Ermittlung wie `install.sh:138-147`). |
| `--image ref` | Lokales Image statt Download und Prüfung (nur für Tests und lokale Builds, wie `--package` in `install.sh`). |
| `-h`, `--help` | Hilfe, Texte deutsch wie in `install.sh:26-38`. |

Ablauf (`main`, Funktionen davor, `set -euo pipefail`, `trap on_exit`):

1. `parse_args`; `check_environment`: Linux, `curl sha256sum mktemp flock python3` (letzteres nur ohne `--version`), `docker` vorhanden, `docker info` erreichbar (sonst: „Docker nicht erreichbar. Als root ausführen oder den Benutzer in die Gruppe docker aufnehmen.“), `docker compose version` meldet v2 (v1 `docker-compose` wird abgelehnt). Der Installer **eskaliert nie selbst** (kein `sudo` im Skript); wer `/opt` will, startet ihn als root. Bei `--origin` und Engine-Hauptversion < 28 eine Warnung zu direct routing (README `:65-68`), kein Abbruch.
2. Lock `shellherd-server-install-<uid>.lock` wie `install.sh:128-131`.
3. Release-Teil (entfällt bei `--image`): Version ermitteln, `SHA256SUMS` laden, `verify_signature` wie `install.sh:164-182` (cosign optional; bei fehlendem Bundle nur Hinweis), `server-image.txt` laden und gegen `SHA256SUMS` prüfen, Zeile mit Regex `^ghcr\.io/pelmenipower/shellherd-server:v[0-9.]+@sha256:[a-f0-9]{64}$` prüfen. Mit `cosign`: zusätzlich `cosign verify <ref>` mit der Identität aus `install.sh:8`; Fehler bricht ab (nicht nur Hinweis), weil das Image die eigentliche Ware ist. Download nur `https`, nur die zwei Hosts (`github.com`, `api.github.com`), `</dev/null`. Keine Übergabe an eine Release-Kopie des Skripts (kein `--from-app`, kein Bedarf).
4. Zielordner anlegen (0755 für root, 0700 sonst reicht nicht: Compose liest `.env`, Docker den Ordner nicht; also 0755 Ordner, Dateien 0644). Schreiben von `compose.yaml` (Heredoc, je Modus eine Variante) und `.env` (`SHELLHERD_SERVER_ORIGIN=…`, `SHELLHERD_SERVER_IMAGE=<ref@digest>`, `SHELLHERD_SERVER_PORT=…`, `SHELLHERD_INSTALL_MODE=local|proxy`). Erneuter Lauf ohne `--origin`/`--local` übernimmt Modus, Origin und Port aus `.env`; mit anderem Modus oder anderer Origin schreibt er neu und warnt: „Die Origin ändert sich. Eingeschriebene Geräte sind an die alte Origin gebunden und müssen neu angemeldet werden.“ Schreiben atomar (tmp + `mv`).
5. `docker compose -f <dir>/compose.yaml pull` (bei `--image` übersprungen).
6. Konfiguration prüfen: `docker compose … run --rm -T --entrypoint test server -f /data/server.json`; Exit 0 → „Konfiguration vorhanden, init übersprungen“, sonst `docker compose … run --rm -T server init --generated <user>`. Das Volume entsteht beim ersten `run` mit den Rechten aus dem Image (README `:60-62`).
7. `docker compose … up -d`, dann bis 30 s alle 0,5 s `curl --fail http://127.0.0.1:<port>/v1/info` mit `"rendezvous":true` (Suche per `grep`, kein JSON-Parser). Scheitert das: letzte 40 Logzeilen (`docker compose … logs --tail 40`) und Abbruch mit Exit 1; der Container bleibt für die Diagnose stehen.
8. Ausgabe (deutsch, als `say`):

```
Shellherd-Server läuft: https://sync.example.home (Ordner /opt/shellherd-server, Port 127.0.0.1:8787)
Serverpasswort für Benutzer „shellherd“ lesen (Datei verschwindet nach der ersten Einschreibung):
  docker compose -f /opt/shellherd-server/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt
Nächste Schritte:
  1. Nur bei --origin: Den Port 127.0.0.1:8787 unter dieser Adresse per HTTPS erreichbar machen, z. B. `tailscale serve --bg 8787` oder Caddy (siehe server/README.md, Abschnitt „Docker Compose“).
  2. In Shellherd (Entwicklungs-Build mit SHELLHERD_SYNC_LAB=1): Einstellungen → Selfhosted Sync einrichten → Server-URL <origin>/ → Gerät anmelden.
  3. Danach die Einschreibung sperren:
     cd /opt/shellherd-server && docker compose down && docker compose run --rm -T server lock-enrollment && docker compose up -d
Update: diesen Befehl erneut ausführen. Logs: docker compose -f /opt/shellherd-server/compose.yaml logs
```

Compose-Heredocs: Proxy-Modus = `server/compose.yaml` ohne `build:`, mit `image: ${SHELLHERD_SERVER_IMAGE:?…}`, `ports: "127.0.0.1:${SHELLHERD_SERVER_PORT:?…}:8787"`, sonst identisch (Härtung, `restart: unless-stopped`, festes Netz, `TRUSTED_PROXY: "172.31.87.1"`, Logging, Volume `server-data`). Lokal-Modus = dieselbe Härtung, **kein** `TRUSTED_PROXY`, **kein** festes Netz (ohne Proxy darf `X-Forwarded-For` nie zählen, Regel S3 `holistic-hardening-design.md:32`), `restart: unless-stopped` bleibt (der Nutzer hat bewusst installiert; `down` räumt auf). Die Dopplung zu `server/compose.yaml` wird hingenommen; sie ist der Preis für ein Asset statt dreier. Ein Test (3.4) hält beide Varianten auf den Zusagen.

Was das Skript **nicht** tut: kein `sudo`, keine Caddy- oder Tailscale-Installation, keine Firewall, kein `lock-enrollment` von selbst (das erste Gerät muss erst eingeschrieben sein), keine Deinstallation (Befehl `down -v` steht im README), keine Ausgabe des Passworts, keine Passwort- oder Benutzerwerte in Env oder in der Compose-Datei.

### 3.4 CI-Test des Installers — ★★★, zwei neue Skripte, eine Zeile in `ci.yml`

**a) `scripts/server-installer.test.mjs`** (vitest, `describe.runIf(process.platform === 'linux')`, Sandbox nach dem Muster `installer.test.mjs:20-66`): Stubs für `curl` (Fixture-Release mit `SHA256SUMS`, `server-image.txt`, Bundle; `/v1/info` liefert `{"rendezvous":true}`), `cosign` (protokolliert, Exit über Env), `docker` (protokolliert alle Argumente; `info` ok, `compose version` druckt `v2.29.0`, `version --format` druckt eine Engine-Version aus Env, `run … test -f /data/server.json` Exit aus Env `CONFIGURED`, alles andere Exit 0). Fälle:

- Bash-Syntax und Hilfe; ungültige Argumente (`--origin http://…`, `--origin https://Host/`, `--origin` und `--local` zusammen, Benutzername mit Leerzeichen, Port 70000) scheitern vor jedem Docker-Aufruf (Log leer).
- Nur Release- und API-URLs werden geladen; falsche Prüfsumme von `server-image.txt` → Abbruch ohne `docker pull`; `cosign verify-blob` und `cosign verify <ref>` mit der gepinnten Identität; ungültige Signatur → Abbruch; fehlendes Bundle → nur Hinweis; `--image` lädt nichts.
- `compose.yaml` im Lokal-Modus: `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges`, `127.0.0.1:` im Port, **kein** `TRUSTED_PROXY`, **kein** `ipam`; im Proxy-Modus: `TRUSTED_PROXY: "172.31.87.1"` und `gateway: 172.31.87.1`. `.env` enthält Origin, Image-Ref mit Digest, Port.
- `init` wird als `compose -f … run --rm -T server init --generated shellherd` aufgerufen; kein Argument und keine Env-Variable eines Docker-Aufrufs enthält ein Passwort-Muster oder das Wort `password`; mit `CONFIGURED=1` kein `init`, Ausgabe nennt „übersprungen“.
- Zweiter Lauf ohne Modus-Argument übernimmt die Origin aus `.env`; Lauf mit anderer Origin schreibt neu und warnt; Lock verweigert einen parallelen Lauf; Ausgabe enthält den Passwortbefehl und den `lock-enrollment`-Befehl.

**b) `scripts/check-server-installer.mjs`** (echter Lauf im Linux-Job, nach `check-server-container.mjs`): freier Port wie `check-server-container.mjs:27-30`; Zielordner unter `mkdtemp`; `bash install-server.sh --local --image shellherd-server:local --dir <tmp> --port <p>`; Ausgabe muss den Passwortbefehl enthalten; Passwort über genau diesen Befehl lesen; `probeSyncServer('http://127.0.0.1:<p>/', { allowLoopbackHttp: true })`; Einschreibung mit `AccountStore` (`:56-60`); danach liefert der `cat`-Befehl Exit ≠ 0 (Datei gelöscht, S10 am echten Image bewiesen); zweiter Installer-Lauf ohne Argumente → Exit 0, „übersprungen“, derselbe `serverId` in `/v1/info`; dann Proxy-Modus in einen zweiten Ordner (`--origin https://shellherd.example.org --port <p2>`), `/v1/info` erreichbar (der Proxy fehlt, der Server läuft trotzdem); `finally`: beide `docker compose -f … down -v --remove-orphans`. Der Image-Name kommt aus `SHELLHERD_SERVER_IMAGE` (Standard `shellherd-server:local`), derselbe Override wandert nach `check-server-container.mjs:13`.

**c) `ci.yml:61-65`:** eine Zeile `node scripts/check-server-installer.mjs` nach dem Container-Check. `release.yml` ruft beide im Dry-Run des `container`-Jobs (3.2).

`init` im echten Container wird damit erstmals in CI ausgeführt (über den Installer **und** über den umgestellten `check-server-container.mjs`).

### 3.5 Doku — ★★★, nur Doku

- **`server/README.md`**: neuer erster Abschnitt nach der Einleitung (vor `:13`):

```markdown
## Mit einem Befehl einrichten

Auf einem Linux-Host mit Docker Engine und Compose v2. Der Installer holt das veröffentlichte Image, prüft es gegen das signierte Release, legt `/opt/shellherd-server` (als normaler Benutzer: `~/shellherd-server`) mit `compose.yaml` und `.env` an, erzeugt das Serverkonto mit generiertem Passwort und startet den Server. Er fragt nie nach einem Passwort und gibt keines aus.

```sh
# Betrieb: Adresse, unter der die Clients den Server per HTTPS erreichen (Reverse-Proxy oder tailscale serve auf diesem Host)
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --origin https://sync.example.home
# Schnelltest nur auf diesem Rechner
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --local
```

Am Ende nennt der Installer die Adresse, den Befehl zum Lesen des Serverpassworts (`/data/initial-password.txt`, verschwindet nach der ersten Einschreibung), die Schritte zum Anmelden des ersten Geräts und zum Sperren der Einschreibung. Erneut ausführen aktualisiert auf das neueste Release und behält Konto, Geräte und Daten. Weitere Optionen: `--port`, `--user`, `--dir`, `--version`, `--help`. Entfernen: `docker compose -f /opt/shellherd-server/compose.yaml down -v`.

Die App verbindet sich mit genau der Origin (bei `--local`: `http://127.0.0.1:8787/`, nicht `localhost`). Den Dialog gibt es nur im Entwicklungs-Build aus dem Checkout (`SHELLHERD_SYNC_LAB=1 npm run dev`), nicht in der installierten App; unter Windows funktionieren Einschreiben, Sitzung, Geräte und Anmeldecodes, der Abgleich selbst nur unter Linux (siehe Handbuch, „Privates Netz und Sync-Lab“). Der Installer prüft das Image über `server-image.txt` im signierten `SHA256SUMS` des Releases und, wenn `cosign` installiert ist, zusätzlich die Sigstore-Signatur des Images.
```

  Dazu: Überschrift `:13` wird „Docker Compose aus dem Checkout (Betrieb hinter Reverse-Proxy)“; in `:386-392` „Image aktualisieren“ ein Absatz „Veröffentlichtes Image“ (Name, Tags `v<version>`/`latest`, `cosign verify`-Befehl, Hinweis Paket-Sichtbarkeit); in `:394-405` die Zeile `node server/main.mjs init --generated <benutzername>` mit dem Satz, dass dieser Modus nur ein generiertes Passwort kennt.
- **`docs/handbuch.md`**: neuer Unterabschnitt „Server mit einem Befehl einrichten“ am Anfang von „Privates Netz und Sync-Lab (Entwicklung)“ (`:862`): die zwei Befehle, was danach zu tun ist (Passwort lesen, Gerät anmelden mit genau der Origin, `lock-enrollment`), die Lab-Hürde in einem Satz, Verweis auf `server/README.md`. Höchstens 12 Zeilen, keine Dopplung der Optionen.
- **`docs/manual.md`** (`:809`): derselbe Absatz auf Englisch.
- **`README.md:377-384`**: ein Satz mit dem `curl | bash`-Befehl und dem Hinweis auf das GHCR-Image; `:190-204` „Verify a download“: ein Satz zu `server-image.txt` und `cosign verify` für das Image.
- Kein `CHANGELOG`-Eintrag in diesem Branch: Die Sektion entsteht mit dem Versionssprung des nächsten Releases (`CHANGELOG.md:5`, `release-notes.mjs`). Der Installer ist erst mit diesem Release nutzbar (vorher gibt es kein Asset und kein Image); das sagt die Spec.

## R4. Regeln und Risiken

Ausdrücklich **nicht**:

- Kein Passwort über Env, argv, Compose oder `.env`; keine Passwortausgabe durch Installer oder Server. `init --generated` nimmt nur den Benutzernamen.
- Kein `sudo`/Eskalation im Installer; kein Schreiben außerhalb von `--dir`, dem Lock und dem Temp-Ordner.
- Kein Proxy-Vertrauen und kein festes Netz im Lokal-Modus; kein `0.0.0.0`-Bind in beiden Modi; keine private Bind-Adresse (WireGuard) im Installer (Stufe 2).
- Keine Caddy/TLS/Tailscale-Automatik, keine Firewall.
- Keine Änderung an `Dockerfile`, `.dockerignore`, `server/compose*.yaml`, `smoke.mjs`, `install.sh`, `install.ps1`, Electron-Jobs, Lab-Flags, Linux-Grenze des Abgleichs.
- Keine sichtbaren Image-Tags vor `publish`; kein Push im Dry-Run.
- Kein `install-server.ps1`: Der Server läuft auf einem Linux-Docker-Host; Windows-Nutzer mit Docker Desktop verwenden das Skript in WSL.
- Keine neuen Texte im App-Code; i18n-Prüfung nicht betroffen. Skripttexte deutsch wie `install.sh` (dort bereits Praxis).

| Risiko | Einschätzung | Umgang |
| --- | --- | --- |
| Lokal nicht prüfbar (kein Docker, kein gh) | Alle Container- und Release-Aufgaben werden nur durch CI und einen Dry-Run-PR bestätigt. | Spec verlangt grünen CI-Lauf und grünen Release-Dry-Run vor Merge; kein Task darf lokale Docker-Prüfungen behaupten. |
| `curl | bash` kann sich nicht selbst prüfen | Gleich wie `install.sh`. | `install-server.sh` steht in `SHA256SUMS`; README verweist auf den manuellen Weg (`:190-204`). |
| `build-push-action` liefert im Dry-Run keinen Digest | möglich | Platzhalter mit 64 Nullen nur im Dry-Run; `sign` scheitert nie daran. |
| arm64 scheitert am Plattformdigest | gering | `platforms` auf amd64 kürzen, Digest-Erneuerung als eigener Fix. |
| GHCR-Paket nach erstem Push privat | wahrscheinlich | Manueller Schritt in Spec und README. |
| Zwei Jobs mit `packages: write` | Abweichung von „nur `publish` schreibt“ (`release.yml:291`) | Ruling R-SI-3: `container` pusht nur per Digest ohne Tag; nur `publish` taggt, signiert, attestiert. |
| Drift zwischen Heredoc-Compose und `server/compose.yaml` | mittel | Sandbox-Test hält die Zusagen; Proxy-Heredoc wird aus `compose.yaml` abgeleitet, Unterschied ist nur `image:`/`ports:`-Interpolation. |
| Fester Port 8787 beim Nutzer belegt | möglich | `--port`; Fehlermeldung von `up` wird gezeigt. |
| Origin-Wechsel entwertet Einschreibungen | sicher (Proof-Bindung `device-proof.mjs:38-51`) | Warnung im Installer, Satz im README. |
| Compose-Version ohne `-T`/`--format` | gering (v2 Pflicht) | v1 wird abgelehnt; `config --format json` wird nur in Tests genutzt. |
| Nutzer erwartet, dass die installierte App den Server nutzt | hoch | Satz in Installer-Ausgabe, README, Handbuch, Manual. |

## R5. Stufe 1 gegenüber Extras

**Stufe 1 (dieser Auftrag), ergibt zusammen den Ein-Befehl-Weg:**

1. `init --generated <benutzername>` mit Tests (3.1).
2. `install-server.sh` mit Sandbox-Tests (3.3, 3.4a).
3. `release.yml`: Image per Digest, `server-image.txt` im `SHA256SUMS`, Tag/Signatur/Attestierung in `publish`, Assets, Pfadfilter; `release-verify-notes.mjs` (3.2).
4. `check-server-installer.mjs`, `check-server-container.mjs` auf `init --generated` und Env-Override, `ci.yml`-Zeile (3.4b/c).
5. Doku (3.5).

**Stufe 2 (nicht jetzt):**

- `--bind <private-adresse>` für WireGuard/Tailscale-IP ohne Proxy (entspricht `compose.wireguard.yaml`) ★★.
- `--lock-enrollment` und `--remove` als Unterbefehle des Installers ★★.
- Optionales Caddy als zweiter Container (`--with-caddy <domain>`) ★★, erst mit eigener Spec (Ports 80/443, ACME, DNS).
- `server/compose.yaml` auf `image: ${SHELLHERD_SERVER_IMAGE:-shellherd-server:local}` ★ (Checkout-Weg bleibt bauend).
- Dependabot für den Basisimage-Digest ★ (bewusst nicht eingerichtet, `security-hardening-design.md:196`).
- Labs oder Abgleich in Release-Builds, Windows-Abgleich: Produktentscheidung außerhalb dieses Auftrags.

## R6. Zerlegung in Tasks und Wellen

Innerhalb einer Welle keine gemeinsame Datei.

| Welle | Task | Dateien | Inhalt | Abhängigkeit |
| --- | --- | --- | --- | --- |
| 1 | **T1 `init --generated`** | `server/main.mjs`, `scripts/sync-prototype/account-init.mjs`, `scripts/sync-prototype/account-init.test.mjs` (neu, falls fehlend) | Vertrag aus 3.1; Tests ohne TTY; kein Env-Lesen; `rotate-password` unverändert. | – |
| 1 | **T2 Installer** | `install-server.sh` (neu), `scripts/server-installer.test.mjs` (neu) | Ablauf 3.3, Heredocs beider Compose-Varianten, Ausgabe-Texte; Sandbox-Tests 3.4a. Ruft `init --generated <user>` laut Vertrag (Spec fixiert den Befehl). | Vertrag T1 (keine Laufzeitabhängigkeit). |
| 1 | **T3 Release** | `.github/workflows/release.yml`, `scripts/release-verify-notes.mjs` (+ zugehöriger Test, falls vorhanden) | Jobs `container`/`sign`/`publish` nach 3.2, Assets `install-server.sh` und `server-image.txt`, Pfadfilter, SHA-gepinnte Actions, Dry-Run-Aufrufe der Checks. | Dateinamen aus T2/T4 (Spec). |
| 1 | **T4 Doku** | `server/README.md`, `docs/handbuch.md`, `docs/manual.md`, `README.md` | Texte aus 3.5. | Wortlaut der Installer-Ausgabe (Spec). |
| 2 | **T5 CI-Integration** | `scripts/check-server-installer.mjs` (neu), `scripts/check-server-container.mjs`, `.github/workflows/ci.yml` | 3.4b/c; Container-Check nutzt `init --generated` und `SHELLHERD_SERVER_IMAGE`. | T1, T2 gemergt (läuft gegen beide). |
| 2 | **T6 Prüfung** | – | `npm run typecheck`, `npx vitest run`, `node server/smoke.mjs`; PR öffnen; Linux-CI-Job (Container- und Installer-Check) und Release-Dry-Run (Pfadfilter) müssen grün sein. Bericht sagt ausdrücklich, dass lokal kein Docker lief. | T1–T5 |

## R7. Vorgeschlagene Rulings

- **R-SI-1:** `init --generated <benutzername>` ist der einzige nicht-interaktive `init`-Modus; er erzeugt ausschließlich ein generiertes Passwort in `initial-password.txt`, liest keine Umgebungsvariable und lässt keinen Passwortwert über argv zu. Interaktives `init` und `rotate-password` bleiben unverändert.
- **R-SI-2:** `install-server.sh` ist selbst-enthaltend (eine Release-Datei), eskaliert nie, schreibt nur in `--dir`, Lock und Temp, gibt kein Passwort aus und nutzt im Lokal-Modus weder Proxy-Vertrauen noch ein festes Netz.
- **R-SI-3:** Das Image wird im `container`-Job nur per Digest ohne Tag gepusht; nur `publish` legt die Tags `v<version>` und `latest` an, signiert keyless und attestiert. Dry-Runs pushen nie. Der Digest steht als `server-image.txt` im signierten `SHA256SUMS`; der Installer vertraut nur dieser Kette (plus optional `cosign`).
- **R-SI-4:** Lab-Flags, Release-Bündelung der Labs und die Linux-Grenze des Abgleichs bleiben unverändert; Installer-Ausgabe und Doku nennen die Grenze ausdrücklich.
- **R-SI-5:** Container- und Installer-Zusagen gelten nur mit grünem CI-Lauf und grünem Release-Dry-Run; kein Task behauptet lokale Docker-Prüfungen.

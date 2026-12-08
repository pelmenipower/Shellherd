# Review: Ein-Befehl-Installer für den Shellherd-Server

Stand 2026-12-08 · Branch `claude/feature/server-quickstart` (`580f644`) gegen `origin/staging` · Prüfer: Opus (Stufe 5)
Grundlage: `2026-12-08-server-installer-validation.md` (bindend, im Folgenden „Anhang“) und `2026-12-08-server-installer-design.md`.

**Urteil: nicht freigegeben, bereit nach Fixes.** 1 Blocker · 3 Major · 8 Minor · 2 Fix-Tasks (F1, F2) mit getrennten Dateien.

## 0. Was lokal geprüft wurde

- `npm run typecheck` grün. `npx vitest run`: 3708 passed, 369 skipped. `server-installer.test.mjs` und `account-init.test.mjs` werden unter Windows vollständig übersprungen (`describe.runIf(process.platform === 'linux')`). Auf Modulebene stehen nur Konstanten und Funktionen.
- `bash -n install-server.sh` ok. `git ls-files --eol`: `i/lf w/lf attr/text eol=lf`.
- Stub-Läufe in Git-Bash im Scratch-Ordner (Stubs für `uname`, `flock`, `docker`, `curl`, `sleep`):
  - Engine 27.5.1 wird mit dem V5-Text abgelehnt.
  - Proxy → Lokal im selben Ordner: Origin-Warnung, `init übersprungen`, conf korrekt.
  - Der Drift-Test aus `server-installer.test.mjs:337-358` wurde nachgestellt: Das erzeugte Proxy-Compose ist bis auf Kommentare gleich `server/compose.yaml`.
  - `ENGINE=''` → Exit 0 (siehe Blocker R-B1).
- Kein Docker und kein `gh` vorhanden. Alles, was Docker braucht (`check-server-installer.mjs`, `check-server-container.mjs`, Linux-vitest, `container`/`publish`), gilt erst nach einem grünen CI-Linux-Lauf und einem grünen Release-Dry-Run (T6).

## 1. Sicherheitsabgleich

| Zusage | Befund |
| --- | --- |
| Kein Passwort über env/argv/stdout | Erfüllt. `init --generated` nimmt nur den Namen (`server/main.mjs:113-114`, `:122`). `account-init.mjs` enthält kein `process.env` (Test `account-init.test.mjs:85-87`). Der Installer liest `/data/initial-password.txt` nie und setzt keine Env. Die Check-Skripte geben das Passwort nicht aus: Assertions vergleichen nur Längen und Booleans, Fehlermeldungen zeigen nur Installer-stdout/-stderr, und dort steht kein Passwort. |
| Kein Proxy-Vertrauen im Lokal-Modus | Erfüllt. Kein `TRUSTED_PROXY`, kein festes Netz (`install-server.sh:348-357`, `:372-381`). Das Image setzt die Variable nicht (`server/Dockerfile`). Ohne Variable gilt `trustedProxy = false` (`server/main.mjs:serveConfig`). Belegt durch den Test `:313-314` und `check-server-installer.mjs:55-56`. |
| Kein `${…}`/`.env` (B3) | Erfüllt. Literale in `compose.yaml`, Test `:314`. |
| Lieferkette `SHA256SUMS` → `server-image.txt` → Digest | Erfüllt. Die Kette läuft so: `sign` schreibt die Zeile mit Regex-geprüftem Digest, den Platzhalter gibt es nur bei `DRY=true` (`release.yml:371-380`). `publish` prüft die Zeile erneut gegen `$TAG` (`:458-465`) und taggt, signiert und attestiert genau diesen Digest. Der Installer prüft die Prüfsumme, genau eine Zeile, die Regex und die Version, zieht nur per `@sha256:` (`install-server.sh:310-319`) und verlangt mit cosign die Image-Signatur. Lücke beim ersten Release: R-M1. |
| Minimale Rechte, kein Push im Dry-Run | Erfüllt. `container-check` hat nur `contents: read` und `persist-credentials: false`. `container` hat `packages: write` ohne `id-token` und ohne npm, Login und Push nur bei `DRY == 'false'`. `publish` läuft nur bei `dry == 'false'`. Härtung: R-m5. |
| Publish-Reihenfolge (B6) | Erfüllt wie in V9.5: Upload in den Draft → Digest lesen → Tags, Signatur und Verify → Attestierung → `--draft=false` als letzter Step. Ausnahme: R-M1 (Paket-Sichtbarkeit). |
| `curl \| bash` | Erfüllt. Jeder Aufruf von `docker`, `curl`, `cosign`, `sleep` und `mktemp` hat `</dev/null`. `python3` liest die Pipe. Nur Funktionen, `main "$@"; exit` steht am Ende. Kein `source` und kein `eval`. `read_conf` parst strikt zeilenweise. Test `:454-462`. |

## 2. Befunde

### Blocker

**R-B1 – Linux-Test scheitert sicher in CI: `ENGINE=''` wird im Stub zu 28.1.1.**
`scripts/server-installer.test.mjs:185` erwartet Exit 1 für `ENGINE: ''`. Der Stub (`:49`) gibt aber `"${ENGINE:-28.1.1}"` aus, und `:-` setzt den Standardwert auch für einen leeren String ein. Der Installer sieht deshalb 28.1.1 und läuft durch (Exit 0, lokal per Stub-Lauf belegt). Der CI-Linux-Job wird rot.
*Fix (F1):* Im Stub `"${ENGINE-28.1.1}"` und `"${COMPOSE-2.29.0}"` (ohne Doppelpunkt), damit ein leerer Wert eine leere Ausgabe ergibt. Zusätzlich `expect(…stderr).toContain('gefunden: unbekannt')` für diesen Fall, so wie es `install-server.sh:238` liefert.

### Major

**R-M1 – Das Release wird öffentlich, obwohl das Image anonym nicht abrufbar ist (erstes Release, privates GHCR-Paket).**
`.github/workflows/release.yml:484` („Publish release“). Ein neu angelegtes GHCR-Paket ist privat. Die Doku nennt das nur als Maintainer-Hinweis (`server/README.md`, „Veröffentlichtes Image“). Der Workflow setzt `--draft=false --latest` trotzdem. Ab da liefert `releases/latest/download/install-server.sh` jedem Nutzer Folgendes: mit cosign „Die Signatur des Server-Images ist ungültig oder nicht abrufbar“, ohne cosign „Das Image konnte nicht geladen werden“, und das nach dem Schreiben der Dateien. Das widerspricht B6 („das öffentliche Release nicht ohne Image“).
*Fix (F2):* Vor „Publish release“ einen Step einfügen:
```yaml
      - name: Check anonymous access to the server image
        shell: bash
        env:
          DIGEST: ${{ steps.image.outputs.digest }}
        run: |
          ref="ghcr.io/pelmenipower/shellherd-server@${DIGEST}"
          docker logout ghcr.io
          docker buildx imagetools inspect "$ref" > /dev/null || { echo "::error::Das Server-Image ist anonym nicht abrufbar. GHCR-Paket auf public stellen und den Job publish erneut starten; das Release bleibt bis dahin Entwurf."; exit 1; }
          cosign verify "$ref" \
            --certificate-identity "https://github.com/${GITHUB_REPOSITORY}/.github/workflows/release.yml@${GITHUB_REF}" \
            --certificate-oidc-issuer https://token.actions.githubusercontent.com > /dev/null
```
Der Maintainer-Satz in `server/README.md` wird zu: `Maintainer: Nach dem ersten Release das GHCR-Paket einmalig auf „public“ stellen und mit dem Repository verknüpfen; der Workflow kann das nicht. Bis dahin bleibt das Release ein Entwurf (Step „Check anonymous access to the server image“); danach den Job publish erneut starten.`

**R-M2 – In der Handbuch-Mini-Anleitung fehlt für `--origin` der HTTPS-Schritt, und der Warnhinweis zum Sync-Lab steht erst dahinter.**
`docs/handbuch.md:873`, `docs/manual.md:820`. Die Liste „Danach: 1. Passwort … 2. Gerät mit genau dieser Origin anmelden …“ lässt Schritt 1 der Installer-Ausgabe im Proxy-Modus weg: `127.0.0.1:<PORT>` unter der Origin per HTTPS erreichbar machen (`install-server.sh:461`). Wer `--origin` nutzt und dem Handbuch folgt, meldet sich an einer Origin an, unter der nichts antwortet. Außerdem steht der neue Abschnitt vor dem Absatz „ausdrücklich ohne Sicherheitsfreigabe … Nicht für echte Vaults“. Dieser Hinweis fehlt in der Mini-Anleitung.
*Fix (F2):* `docs/handbuch.md:873` ersetzen durch:
`Danach: 1. Nur bei --origin: 127.0.0.1:8787 unter dieser Origin per HTTPS erreichbar machen (z. B. tailscale serve --bg 8787 oder ein Reverse-Proxy; der Installer nennt den Schritt). 2. Serverpasswort lesen (der Installer nennt den Befehl). 3. Das erste Gerät mit genau dieser Origin anmelden (bei --local: http://127.0.0.1:8787/, nicht localhost). 4. Die Einschreibung sperren (lock-enrollment, der Installer nennt den Befehl). Der Abgleich läuft im Entwicklungsstand nur unter Linux, der Dialog nur im Entwicklungs-Build; wie der ganze Sync-Lab ohne Sicherheitsfreigabe, nicht für echte Vaults. Einzelheiten: server/README.md, „Mit einem Befehl einrichten“.`
(Inline-Code wie bisher mit Backticks: `--origin`, `--local`, `tailscale serve --bg 8787`, `lock-enrollment`, URL.)
`docs/manual.md:820` entsprechend:
`Then: 1. Only with --origin: make 127.0.0.1:8787 reachable over HTTPS at this origin (e.g. tailscale serve --bg 8787 or a reverse proxy; the installer prints the step). 2. Read the server password (the installer prints the command). 3. Sign in the first device with exactly this origin (with --local: http://127.0.0.1:8787/, not localhost). 4. Lock enrollment (lock-enrollment, the installer prints the command). In this development stage synchronization runs on Linux only, and the dialog exists only in the development build; like the whole sync lab it has no security sign-off and is not for real vaults. Details: server/README.md, “Mit einem Befehl einrichten”.`
Die Höchstgrenze von 12 Zeilen (K19) bleibt eingehalten.

**R-M3 – Ein Origin-Wechsel führt in eine Sackgasse, und weder Warnung noch Doku nennen den Ausweg.**
`install-server.sh:214`, `server/README.md:26`. Ablauf, den die Doku selbst nahelegt („z. B. von `--local` zu `--origin`“):
1. Schnelltest mit `--local`.
2. Gerät einschreiben. Dabei wird `initial-password.txt` gelöscht.
3. `lock-enrollment`, wie angewiesen.
4. Erneuter Lauf mit `--origin`.
Danach sind alle Geräte an die alte Origin gebunden. Die Passwort-Einschreibung ist gesperrt, und die Passwortdatei gibt es nicht mehr. „Müssen neu angemeldet werden“ ist so nicht ausführbar. Ausweg nach `server/README.md:231-235`: `unlock-enrollment`, bei verlorenem Passwort `rotate-password` (interaktiv), neu einschreiben, wieder sperren.
*Fix:*
- **F1:** Nach der bestehenden Warnung in `install-server.sh:214` eine zweite Zeile ausgeben:
  `say 'Neu anmelden: unlock-enrollment ausführen, bei gelöschter Passwortdatei mit rotate-password ein neues Serverpasswort setzen, Geräte neu einschreiben, danach wieder lock-enrollment (siehe server/README.md, „Einschreibung sperren“).'`
  Im Test `server-installer.test.mjs:418` diese Zeile zusätzlich prüfen.
- **F2:** In `server/README.md:26` den Satz „Ein Wechsel der Origin … erneut anmelden.“ ersetzen durch:
  `Ein Wechsel der Origin (z. B. von --local zu --origin) bindet eingeschriebene Geräte neu: unlock-enrollment ausführen, bei gelöschter Passwortdatei mit rotate-password ein neues Serverpasswort setzen, Geräte neu einschreiben und wieder lock-enrollment. Für einen Schnelltest neben einer echten Installation eigenen Ordner und Port wählen: --local --dir ~/shellherd-test --port 8788.`

### Minor

**R-m1 – Fehlerklassifizierung in `setup_account`.**
`install-server.sh:420-432`. Jeder Fehler von `compose run … --entrypoint test` gilt als „keine Konfiguration“. Beispiele: Netz `172.31.87.0/24` belegt (E8), Daemon- oder Volume-Fehler. Der Installer versucht dann `init` und meldet „Die Einrichtung des Serverkontos ist fehlgeschlagen.“. Die Netz-Diagnose aus der `up`-Meldung erscheint nie, obwohl E8 sie verlangt. Bei abweichendem `--user` schreibt `:426-428` außerdem `ACCOUNT=<neu>` in die conf, **bevor** `init` scheitert. Steht `server.json` schon im Volume, nennt die conf danach den falschen Kontonamen.
*Fix (F1):*
- Vor dem `test`-Lauf `"${compose[@]}" up --no-start </dev/null || fail "<Text der up-Meldung aus :438>"` ausführen. Das legt Netz, Volume und Container an, ohne zu starten.
- `store "$CONF" write_conf` erst nach erfolgreichem `init` (Variable `account` vorher setzen, schreiben danach).
- Test: Docker-Stub mit `up --no-start` → Exit 1 ergibt eine stderr-Meldung mit `172.31.87.0/24` und keinen `init`-Aufruf.

**R-m2 – Das Image wird erst nach dem Schreiben gezogen.**
`install-server.sh:481` und `:418`. Scheitert `pull` bei einem Update (Netz, Rate-Limit, privates Paket), verweist `compose.yaml` schon auf das neue, nicht vorhandene Image. Der alte Container läuft weiter. Die ausgegebene Befehlskette `stop server && run … lock-enrollment && up -d` stoppt dann den Server und bricht bei `run` ab, der Server bleibt aus. Das widerspricht dem Grundsatz in V5.5: „Alles hier geschieht vor jedem Schreiben in `<DIR>`.“
*Fix (F1):* Im Release-Zweig von `resolve_image`, nach der cosign-Prüfung, `docker pull "$image" </dev/null >/dev/null || fail "Das Image konnte nicht geladen werden: $image"` aufrufen. Das `compose pull` in `setup_account` entfällt. Den Test `:206` auf `pull ghcr.io/pelmenipower/shellherd-server@sha256:aaaa…` umstellen. Außerdem gilt weiterhin: Ist `pull` fehlgeschlagen, existiert `<DIR>` beim ersten Lauf nicht (`expect(existsSync(srv)).toBe(false)`).

**R-m3 – Lock-Datei als root in `/tmp`.**
`install-server.sh:245`. Mit `sudo` ist `XDG_RUNTIME_DIR` meist leer, die Lock-Datei landet dann in `/tmp/shellherd-server-install-0.lock`. Ein anderer lokaler Benutzer kann sie vorher anlegen und mit `flock` halten. Der Installer meldet dann dauerhaft „läuft bereits“. Bei `fs.protected_regular` scheitert schon `exec 9>>` mit einem rohen Bash-Fehler.
*Fix (F1):* `if ((EUID == 0)); then lock_dir=/run/lock; else lock_dir=${XDG_RUNTIME_DIR:-/tmp}; fi`. Fehlt `/run/lock`, auf `/run` ausweichen. Der Test-Pfad (Nicht-root mit `XDG_RUNTIME_DIR`) bleibt unverändert.

**R-m4 – Modus- und Origin-Wechsel im selben Ordner ist gegen echtes Compose nicht belegt.**
`scripts/check-server-installer.mjs`. Ob `up -d` beim Wechsel `--local` → `--origin` das Projektnetz (ohne → mit fester IPAM) sauber neu anlegt, prüft nur der Stub-Test. Außerdem kreist `:77-79` bei einer Antwort mit `!response.ok` ohne Pause.
*Fix (F1):* Schritt 8 anhängen:
- `--origin https://shellherd.example.org --image <image> --dir <local>` → Exit 0.
- stdout enthält `Die Origin ändert sich`.
- `fetch` auf `/v1/info` liefert die neue Origin.
- `config --format json` hat das Gateway `172.31.87.1`.

Dafür muss das Proxy-Projekt aus Schritt 7 vorher mit `down -v` entfernt werden, sonst überlappen die Netze (E8). In der Schleife `:77-79` in jedem Fall `await pause(100)` ausführen.

**R-m5 – `container`-Job: nicht gepinnte Hilfs-Images und kein Timeout.**
`.github/workflows/release.yml:324-325`, `:309`. `setup-qemu-action` lädt `tonistiigi/binfmt` (privilegiert, führt den arm64-`RUN` aus) und `setup-buildx-action` lädt `moby/buildkit`, beide ohne Digest. Das geschieht in dem Job, der `packages: write` hält und das später signierte Image baut. Dem `container`-Job fehlt außerdem `timeout-minutes`.
*Fix (F2):*
- `with: image: tonistiigi/binfmt:<tag>@sha256:<digest>` bei qemu.
- `with: driver-opts: image=moby/buildkit:<tag>@sha256:<digest>` bei buildx. Digests per Registry-API ermitteln, mit Kommentar Tag und Datum.
- `timeout-minutes: 30`.

Optional einfacher: Der einzige `RUN` im Dockerfile (`mkdir/chown/chmod /data`) ließe sich durch eine Variante ohne `RUN` ersetzen, dann braucht der Build kein QEMU. R4 sagt aber „Dockerfile unverändert“, deshalb wird das nicht verlangt.

**R-m6 – Zwei ungenaue Aussagen in `server/README.md:26/28`.**
- (a) „Entfernen: `docker compose -f /opt/shellherd-server/compose.yaml down -v`“ gilt nur für root. Ohne root liegt die Installation in `~/shellherd-server`.
- (b) „prüft das Image über `server-image.txt` im signierten `SHA256SUMS` …, und, wenn cosign installiert ist, zusätzlich die Sigstore-Signatur des Images“ suggeriert, dass die Signatur von `SHA256SUMS` immer geprüft wird. Ohne cosign wird keine Signatur geprüft, nur Prüfsummen aus derselben Quelle.

*Fix (F2):*
- (a) `Entfernen: docker compose -f <Ordner>/compose.yaml down -v (Ordner /opt/shellherd-server oder ~/shellherd-server; das löscht Daten und Konto).`
- (b) `Der Installer prüft server-image.txt gegen SHA256SUMS des Releases und zieht das Image nur per Digest. Ist cosign installiert, prüft er zusätzlich die Sigstore-Signaturen von SHA256SUMS und Image; ohne cosign bleibt es bei den Prüfsummen.`

**R-m7 – Der eingefügte Satz trennt Einleitung und Codeblock.**
`server/README.md:67`. Aus „Lesen, solange die Datei existiert (…):“ und dem folgenden `cat`-Block wurde „…zurückbleibt). Ohne Terminal … nicht möglich.“ und dann der Codeblock. Damit gehört der Lesebefehl scheinbar zu `init --generated`.
*Fix (F2):* Den Doppelpunkt wiederherstellen und den Satz „Ohne Terminal (Skripte, cloud-init, der Installer) erzeugt …“ als eigenen Absatz **hinter** den Codeblock stellen, vor „Kein Passwort in Kommandozeile …“.

**R-m8 – Der Origin-Hinweis erscheint vor den Umgebungsprüfungen.**
`install-server.sh:476` (Umsetzer-Abweichung T2-1). Die Warnung „Die Origin ändert sich …“ kommt schon vor `check_environment`, auch wenn der Lauf danach an Docker scheitert und nichts ändert. Die conf wird außerdem ohne Lock gelesen. Die Vorverlegung selbst ist richtig, denn Test V6-2 verlangt, dass kein Docker-Aufruf vor Argument- und Modusfehlern läuft.
*Fix (F1):* `resolve_mode` setzt nur eine Variable `origin_changed=1`. Die `say`-Zeilen (Warnung aus R-M3) kommen in `main` direkt vor `write_files`, also nach Lock und Image-Prüfung.

## 3. Zusammenspiel und Spec-Abdeckung

- Installer-Ausgaben und `check-server-installer.mjs` stimmen überein: Die `cat`-Zeile (`:47` gegen `install-server.sh:458`), „Konfiguration vorhanden, init übersprungen.“ und die Proxy-Origin passen. `release.yml` `container-check` baut `shellherd-server:local` und ruft beide Checks auf. `ci.yml` baut dasselbe Tag per Compose und ruft danach beide Checks auf. Das passt.
- `check-server-container.mjs` (V11) ist umgesetzt: `init --generated`, `cat` 24 Zeichen, Passwort nicht in der `init`-Ausgabe, zweites `init` abgelehnt, `cat` nach der ersten Einschreibung abgelehnt.
- V1–V3 (T1) sind erfüllt. V4–V6 sind bis auf die Befunde oben erfüllt, die Texte wörtlich wie im Anhang. V9 und V10 sind erfüllt, die SHA-Pins tragen Versionskommentare. V8 ist dem Wortlaut nach erfüllt, inhaltlich siehe R-M2, R-M3, R-m6 und R-m7.
- Commits und Version: fünf Umsetzungs-Commits im Format `type(scope)` mit What/Why und ohne Co-Authored-By. `package.json` und `package-lock.json` stehen auf 0.34.0, `origin/staging` auf 0.33.0, `v0.33.0` ist getaggt. CHANGELOG 0.34.0 ist in beiden Sprachen, mit je einem Punkt und ohne Backticks. `version.test.ts` ist grün.

## 4. Bewertung der Umsetzer-Bedenken

| Bericht | Bedenken | Bewertung |
| --- | --- | --- |
| T1 | Windows-Erfolgspfad scheitert (fsync), `initial-password.txt` bleibt liegen | ACCEPTED. Bestand, B11. Windows ist kein Zielsystem des Servers. |
| T1 | `init --generated` ohne Namen liefert direkt am Skript den interaktiven Fehlertext | ACCEPTED. Exit 1 wie verlangt. Über `main.mjs` erscheint der Usage-Text. |
| T2-1 | `resolve_mode` vor `check_environment`/Lock | ACCEPTED, weil der Test V6-2 das verlangt. Folgekorrektur siehe R-m8. |
| T2-2 | `--local` ohne `--port` übernimmt den gespeicherten Port | ACCEPTED. Entspricht V5.4. |
| T2-3 | Neues `--user`, wenn conf vorhanden ist, das Konto aber fehlt | ACCEPTED. Schreibreihenfolge siehe R-m1. |
| T2-4 | Text „Argument doppelt angegeben“, Symlink-Prüfung in `parse_args` | ACCEPTED. |
| T2-5 | `networks`-Block hat 6 Zeilen statt 5 | ACCEPTED. Der Anhang hat sich verzählt, der Inhalt ist byte-gleich mit V6. Der Test schneidet 6 Zeilen ab, das ist richtig. |
| T2-6 | Der Info-Stub liest die Origin aus `compose.yaml` | ACCEPTED. |
| T2-7 | Lock- und Drift-Test nur in CI belegt | Offen bis T6. Der Drift-Test wurde lokal nachgestellt und ist grün. **Dabei übersehen:** R-B1. |
| T3 | Dry-Run rot bis Welle 2 | Erledigt, `check-server-installer.mjs` ist vorhanden. |
| T3 | `actions/checkout@v5` und weitere tag-gepinnt | ACCEPTED, wie im Bestand und im Vertrag. |
| T4 | keine | Siehe R-M2, R-M3, R-m6, R-m7. |
| T5 | Ohne Docker ungetestet. Proxy-Netz muss frei sein | ACCEPTED. Im CI-Step rendert der Container-Check nur `config` und belegt kein Netz. Offen bis T6. |

## 5. Fix-Tasks (getrennte Dateien, parallel möglich)

| Task | Dateien (exklusiv) | Befunde | Grün danach, weil |
| --- | --- | --- | --- |
| **F1 Installer und Tests** | `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs` | R-B1, R-M3 (Installer-Zeile + Test), R-m1, R-m2, R-m3, R-m4, R-m8 | Die vitest-Datei ist unter Windows übersprungen. `bash -n` lokal. Belegt erst durch CI-Linux. |
| **F2 Release und Doku** | `.github/workflows/release.yml`, `server/README.md`, `docs/handbuch.md`, `docs/manual.md` | R-M1, R-M2, R-M3 (README), R-m5, R-m6, R-m7 | Der Workflow wird von vitest nicht geparst. Die Doku ist nicht testrelevant. Keine Versions- oder CHANGELOG-Änderung. |

Nach beiden Fixes: lokal `npm run typecheck` und `npx vitest run`. Danach T6, also ein grüner CI-Linux-Job (smoke, Container-Check, Installer-Check, Linux-vitest inklusive `server-installer.test.mjs` und `account-init.test.mjs`) und ein grüner Release-Dry-Run. Erst dann ist der Branch freigegeben.

## 6. Nachprüfung (nach F1 `57f4dda` und F2 `b1dd071`)

Stand 2026-12-08 · Prüfer: Opus (Stufe 5) · Grundlage: `git show HEAD~1 HEAD`, Berichte `.superpowers/sdd/2026-12-08-server-quickstart/F1-report.md` und `F2-report.md`.

**Urteil: freigegeben nach T6, mit zwei kleinen Nachbesserungen vor dem Merge.** Von 12 Befunden sind 11 ADDRESSED und 1 PARTIAL (R-m3). Neu sind 3 Minor-Befunde (N-m1 bis N-m3), kein neuer Blocker und kein neuer Major.

### 6.1 Lokal geprüft

- `npm run typecheck` grün. `npx vitest run`: 226 Dateien bestanden, 20 übersprungen; 3708 Tests bestanden, 373 übersprungen. Die Linux-Dateien sind unter Windows weiterhin übersprungen.
- `bash -n install-server.sh` ok, `node --check scripts/check-server-installer.mjs` ok.
- Git-Bash-Stub-Läufe mit dem Docker-Stub aus `server-installer.test.mjs` (wörtlich nachgebaut, dazu Stubs für `uname`, `flock`, `sleep`, `cosign` und `curl`):
  - `ENGINE=''` → Exit 1 mit „gefunden: unbekannt“.
  - `PULL_EXIT=1` → Exit 1 mit „Das Image konnte nicht geladen werden: ghcr.io/…@sha256:…“. Der Zielordner existiert danach nicht.
  - `COSIGN_IMAGE_EXIT=1` → Exit 1 ohne `pull`-Aufruf.
  - Erfolgslauf, Docker-Reihenfolge: `info`, `version`, `compose version`, `pull <image>@<digest>`, `up --no-start`, `run … --entrypoint test`, `run … init --generated`, `up -d`.
  - Origin-Wechsel mit `UP_NO_START_EXIT=1` → beide Warnzeilen erst nach der Image-Prüfung, danach die Meldung mit `172.31.87.0/24`, kein `init`.
  - `--user bob` mit `INIT_EXIT=1` → conf behält `ACCOUNT=shellherd`.
  - Origin-Wechsel mit `ENGINE=27.5.1` → keine Origin-Warnung.
- Helper-Digests per Docker-Hub-Registry-API nachgeprüft (HEAD auf das Manifest):
  - `tonistiigi/binfmt:qemu-v10.2.3` → `sha256:400a4873…66f0`
  - `moby/buildkit:v0.35.1` → `sha256:baf6138e…0b4c`

  Beide stimmen mit `release.yml:328` und `:331` überein. Es sind Index-Digests (`application/vnd.oci.image.index.v1+json`), sie gelten also für jede Runner-Architektur.

### 6.2 Befunde

| Befund | Status | Beleg |
| --- | --- | --- |
| R-B1 | ADDRESSED | Stub `server-installer.test.mjs:49-50` nutzt `${ENGINE-…}`/`${COMPOSE-…}`. Test `:188-190` prüft Exit 1 und „gefunden: unbekannt“. Per Stub-Lauf belegt. |
| R-M1 | ADDRESSED | `release.yml:490-498` steht nach Tag, Signatur und Attestierung und vor „Publish release“ (`:499`). Der Step ändert keine `permissions` und bringt kein Token ein. `docker logout ghcr.io` entfernt die Anmeldung aus `login-action`. Der Job setzt nur `GH_TOKEN`, nicht `GITHUB_TOKEN`, deshalb greift auch der GitHub-Keychain von cosign nicht: `imagetools inspect` und `cosign verify` laufen anonym. Ein erneuter Lauf von `publish` ist idempotent: Der Draft wird wiederverwendet, der Upload läuft mit `--clobber`, Tag und Signatur werden wiederholt. `server/README.md:419` nennt den Ablauf wörtlich. Zur Form siehe N-m3. |
| R-M2 | ADDRESSED | `docs/handbuch.md:873` und `docs/manual.md:820` stimmen wörtlich mit dem Fix-Text überein, einschließlich HTTPS-Schritt und „nicht für echte Vaults“. |
| R-M3 | ADDRESSED | Installer `install-server.sh:490-493`, zweite Zeile wörtlich. Test `:453`. README `:26` wörtlich. Der Verweis „Einschreibung sperren“ zeigt auf den fetten Absatz `server/README.md:221`. |
| R-m1 | ADDRESSED | `up --no-start` vor dem `test`-Lauf (`install-server.sh:427`) mit gemeinsamer Meldung `up_failed`. `write_conf` erst nach erfolgreichem `init` (`:439`). Die Tests `:407-424` passen zum Stub: `*'init --generated'*` und `*'up --no-start'*` stehen vor `--entrypoint test`. Hinweis ohne Befund: Bei `--no-start` bindet Docker keine Ports, der Port-Teil der Meldung trifft dort also nie zu. Unschädlich. |
| R-m2 | ADDRESSED, Testschutz geschwächt (N-m1) | `docker pull "$image"` am Ende des Release-Zweigs (`:334`), nach der cosign-Prüfung. `compose pull` ist entfernt. Test `:217-225`: Bei Pull-Fehler entsteht kein Ordner. |
| R-m3 | PARTIAL | Siehe N-m2. Gegenüber vorher eine Verbesserung (unter Fedora/RHEL ist `/run/lock` `0755 root`), unter Debian/Ubuntu aber nicht. |
| R-m4 | ADDRESSED (CI ausstehend) | `check-server-installer.mjs:86-101`: `down -v` des Proxy-Projekts, `--origin` auf `localDir`, Warnung, `/v1/info` mit neuer Origin, Gateway `172.31.87.1`. Die Pause läuft in jeder Schleifenrunde (`:79`, `:97`). Ob Compose das Netz beim Wechsel neu anlegt, zeigt erst der CI-Linux-Lauf. |
| R-m5 | ADDRESSED | `release.yml:313` setzt `timeout-minutes: 30`. Die Pins `:328`/`:331` sind gegen die Registry geprüft (6.1), der Kommentar nennt Tag und Datum. |
| R-m6 | ADDRESSED | `server/README.md:26` (a) und `:28` (b) wörtlich. |
| R-m7 | ADDRESSED | `server/README.md:67-73`: Doppelpunkt, Codeblock, danach eigener Absatz. |
| R-m8 | ADDRESSED | `resolve_mode` setzt nur `origin_changed`. Die Ausgabe kommt in `main` nach Lock und `resolve_image` und vor `write_files`. Test `:477-484`. Dass die conf ohne Lock gelesen wird, bleibt bestehen und ist ACCEPTED: V6-2 verlangt Modusfehler vor dem ersten Docker-Aufruf, und gelesen wird nur. |

Nebenbei behoben: Die beiden alten `init`-Fehlertests nutzten einen eigenen Docker-Stub ohne Engine-Version. Sie wären am Engine-28-Check gescheitert und nie bis `init` gekommen. F1 hat sie auf `INIT_EXIT` umgestellt (`:426-433`). Das war ein zweiter latenter CI-Fehler neben R-B1.

### 6.3 Neue Befunde im Fix-Diff

**N-m1 (Minor) – Fünf Schutz-Assertions sind seit R-m2 wirkungslos.**
`scripts/server-installer.test.mjs:247`, `:259`, `:280`, `:284`, `:306` prüfen `not.toContain(' pull')`. Der Stub schreibt `$*` zeilenweise. Früher lautete die Zeile `compose -f … pull`, jetzt beginnt sie mit `pull ghcr.io/…`, ohne Leerzeichen davor. Im Stub-Lauf ergibt `grep -c ' pull'` auch nach einem erfolgreichen Pull 0.
*Fehlerszenario:* Ein späterer Umbau zieht das Image vor `verify_asset` oder vor `cosign verify`. Die Tests „checksum wrong“, „wrong format“ und „invalid signature“ bleiben trotzdem grün, obwohl sie genau die Reihenfolge „erst prüfen, dann ziehen“ absichern sollen.
*Fix:* An allen fünf Stellen `expect(log('docker')).not.toMatch(/^pull /m)`.

**N-m2 (Minor) – `/run/lock` ist unter Debian/Ubuntu ebenfalls für alle beschreibbar (R-m3 nur teilweise behoben).**
`install-server.sh:249`. Unter Debian und Ubuntu, den üblichen Docker-Hosts, ist `/run/lock` ein tmpfs mit Modus `1777`, eine Debian-Anpassung für Legacy-Lockfiles. Ein lokaler Benutzer kann dort `shellherd-server-install-0.lock` anlegen und mit `flock` halten. Mit `fs.protected_regular` (systemd-Standard) scheitert für root schon `exec 9>>`. Der Fix folgt wörtlich meiner Vorgabe in R-m3. Die Vorgabe war an dieser Stelle falsch.
*Fehlerszenario:* Ein beliebiger lokaler Benutzer blockiert `sudo`-Installationen und Updates dauerhaft, entweder mit „läuft bereits“ oder mit einem rohen Bash-Fehler. Nur die Verfügbarkeit ist betroffen, Daten und Secrets nicht.
*Fix:* Für root `lock_dir=/run` (auf allen systemd-Systemen `0755 root`), die Prüfung auf `/run/lock` entfällt. Der Testpfad (Nicht-root mit `XDG_RUNTIME_DIR`) bleibt unverändert.

**N-m3 (Minor, nur Form) – Zeilenfortsetzungen im neuen Workflow-Step zusammengezogen.**
`.github/workflows/release.yml:498`. Die drei `cosign verify`-Zeilen aus dem Fix-Text stehen auf einer Zeile, die Backslashes sind durch Leerzeichenblöcke ersetzt. Das ist gültiges Bash und funktional gleich, aber schwer lesbar und anders als die Schwester-Steps (`:482-484`).
*Fix:* Mit `\` auf drei Zeilen umbrechen wie in `:482-484`.

Darüber hinaus keine neuen Fehler. Geprüft wurden:
- Reihenfolge im Installer: prüfen, `pull`, Warnung, Schreiben, `up --no-start`, `init`, `up -d`.
- Sicherheitszusagen aus Abschnitt 1: unverändert, also kein Passwort in env, argv oder stdout und jeder neue Docker-Aufruf mit `</dev/null`.
- Workflow-Rechte: keine neuen.
- Doku und Installer-Ausgabe: konsistent.

### 6.4 Bis zur Freigabe

1. N-m1 und N-m2 beheben, zusammen etwa sechs Zeilen in `scripts/server-installer.test.mjs` und `install-server.sh` in einem Commit. N-m3 optional im selben Durchgang.
2. T6:
   - Ein grüner CI-Linux-Lauf belegt R-B1, die neuen Stub-Tests und Schritt 8 von `check-server-installer.mjs` gegen echtes Compose.
   - Ein grüner Release-Dry-Run belegt die gepinnten Helper-Images im `container`-Job.
   - Der Step „Check anonymous access“ läuft erst im echten `publish`. Beim ersten Release bleibt er absichtlich rot, bis das Paket auf public steht.

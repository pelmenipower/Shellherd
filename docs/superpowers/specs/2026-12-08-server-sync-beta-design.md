# Design: Vault-Sync mit eigenem Server als Beta

Stand 2026-12-08 · Branch `claude/feature/server-sync-beta` · Status: zur Validierung

Nutzerauftrag: „Warum Entwicklungsbuild? Das sollte in der UI einstellbar sein, nicht über Env-Variable. Ich will keinen Tunnel machen, sondern den Server auf einem Server ausrollen, gegebenenfalls Firewalls freimachen (mit in die Anleitung), und dann in der UI zwischen lokal und Server wechseln.“

Die Recherche unten (Abschnitte R1–R7) ist Grundlage und Vertrag dieser Spec. Abschnitt 0 geht vor.

## 0. Festlegungen der Spec (gehen der Recherche vor)

- **Nutzerentscheidungen (bindend):** HTTPS mit Caddy vom Installer (Let's Encrypt bei DNS-Namen, sonst internes Zertifikat mit einmaliger Bestätigung im Client); Firewall-Anleitung (443, für ACME auch 80); Beta-Option in der gepackten App, Standard aus, Hinweis „ohne unabhängigen Sicherheitsreview“, kein Env-Flag; pro Vault „nur lokal“ oder „mit Server synchronisieren“, die lokale Datei bleibt immer erhalten und ist offline nutzbar (Fallback).
- **Umfang Stufe 1** = Recherche R5 „Stufe 1“, Zerlegung R6 (T1–T8). Stufe 2 bleibt draußen.
- **Rulings R-SB-1 … R-SB-10** aus R7 gelten.
- **Version:** T7 hebt per `npm run version:minor` (0.34.0 → 0.35.0) und schreibt CHANGELOG de/en ohne Backticks.
- **Design und Texte:** Alle neuen Flächen folgen `docs/design-system.md` (nur Tokens aus `tokens.css`); alle Texte über `t()`/`useT()`, Keys in de-DE und en-US; Zahlen/Daten über `src/shared/format.ts`.
- **Abnahme:** `npm run typecheck`, `npx vitest run` lokal grün (Sync-Tests laufen jetzt auch unter Windows); sichtbare Änderungen per Skill `run-app` mit Screenshots (Einstellungen-Beta-Block, Vault-Block, Zertifikats-Schritt, Chip). Container/Caddy nur mit grünem Linux-CI und Release-Dry-Run.


Stand 2026-12-08 · Branch `claude/feature/server-sync-beta` (Basis `staging`, enthält `install-server.sh` mit `--local`/`--origin`, GHCR-Image, `init --generated`) · Konzept-Agent

Nutzerauftrag: „Warum Entwicklungsbuild? Das sollte in der UI einstellbar sein, nicht über Env-Variable. Ich will keinen Tunnel machen, sondern den Server auf einem Server ausrollen, gegebenenfalls Firewalls freimachen (mit in die Anleitung), und dann in der UI zwischen lokal und Server wechseln.“

Verbindliche Nutzerentscheidungen: (1) HTTPS mit Caddy, vom Installer eingerichtet; Let's Encrypt bei DNS-Namen, sonst internes Zertifikat, das der Client einmal bestätigt; Firewall-Anleitung für 443 (+80). (2) Beta-Option in der gepackten App, in den Einstellungen sichtbar, „ohne unabhängigen Sicherheitsreview“, lokal bleibt Standard, kein Env-Flag. (3) Pro Vault „nur lokal“ oder „mit Server synchronisieren“; ein Server-Vault behält immer die lokale Kopie als Offline-Fallback. (4) Windows und Linux; macOS falls ohne Mehraufwand.

Lokale Grenzen wie im Vorgänger (`2026-12-08-server-installer-validation.md`): kein Docker, kein `gh`; Container- und Caddy-Prüfungen gelten erst mit grünem Linux-CI-Lauf.

## R1. Kurzurteil

Der ganze Sync-Stapel ist vorhanden und gehärtet (Geräteschlüssel, Epochen, Roster-Pins, Anmeldecodes, Konfliktpfad). Er ist nur an vier Stellen künstlich eingesperrt, und alle vier lassen sich in einem Auftrag lösen:

1. **Env- und Dev-Pflicht:** `src/main/sync-prototype/lab-ipc.ts:61` (`!app.isPackaged && SHELLHERD_SYNC_LAB === '1'`) und der dynamische Import der Transportmodule aus dem Checkout (`:64-67`). Die Transportmodule hängen nur von `node:crypto` und `fetch` ab (keine `libsodium`/`noise`-Kette), also sind sie direkt bündelbar.
2. **Linux-Grenze:** fünf `ensure(process.platform === 'linux', 'platform')` in `vault-sync.ts:256,511,563,600,668`. Der Grund sind POSIX-Annahmen in `vault-sync-state.ts` (Modus-Bits `:62`, Verzeichnis-fsync `:88-89,:97`, `O_NOFOLLOW` `:24`, `/proc/...boot_id` `:18`) und `storage.ts:24,70-73`. Nichts davon ist kryptografisch; es sind Dateisystem-Details, die unter Windows plattformbedingt werden müssen. Die Sync-Tests laufen heute nur unter Linux (`vault-sync.test.ts:20`, `vault-sync-state.test.ts:10`).
3. **Vertrauen in interne Zertifikate:** der Transport nutzt das globale Node-`fetch` (`scripts/sync-prototype/http-common.mjs:5`), das nur die Node-Wurzelliste kennt. Für Let's Encrypt reicht das; für ein internes Caddy-Zertifikat gibt es heute keinen Weg außer „TLS global aus“, und der ist verboten (`server/README.md:104-105`).
4. **UX:** der Dialog ist ein Lab-Werkzeug ohne Vault-Bezug im Rest der App: keine Verknüpfung „dieser Vault ↔ dieser Server“, kein Zustand im Hauptfenster, keine Automatik, Texte „(Entwicklung)“.

Serverseitig fehlt nur ein Installer-Modus `--https <host>`, der Caddy als zweiten Container mitbringt, und die Firewall-Anleitung.

**Empfohlener erster Umfang (Stufe 1):** Server per `install-server.sh --https sync.example.org` (Let's Encrypt) oder `--https 192.168.1.20` (internes Zertifikat, Fingerabdruck in der Ausgabe); Windows-Release-App schaltet in Einstellungen → Allgemein die Beta ein, verknüpft in Einstellungen → Vault den offenen Vault mit dem Server (bestehender Dialog, neuer Zertifikats-Schritt), gleicht beim Entsperren und nach Änderungen automatisch ab, zeigt den Zustand als Chip in der Kopfzeile und arbeitet offline einfach mit der lokalen Datei weiter.

## R2. Bestand und Lücken

| Fläche | Bestand | Lücke |
| --- | --- | --- |
| Freischaltung | `lab-ipc.ts:59-70`: Host nur mit Env und nur ungepackt; `index.ts:281-283` registriert Labs über `labs.ts:12-18` hinter `__SHELLHERD_LABS__` (`electron.vite.config.ts:10-17`); Preload-Flag `--shellherd-sync-lab` (`index.ts:151`, `preload/index.ts:22`); Renderer zeigt den Knopf nur bei `syncLabEnabled` (`App.tsx:909`, `SettingsDialog.tsx:141`). Paketprüfungen verbieten die Marker `SyncLabHost`/`SHELLHERD_SYNC_LAB` im Release (`scripts/check-win-package.mjs:11`, `scripts/smoke-linux.mjs:18,39-40`). | Kein Beta-Schalter in `app-settings.ts:17` (Felder: language, theme, mainWindow, update, recentVaults). Release-Bundle enthält den Sync nicht. |
| Transport | `http-common.mjs:3-15` `boundedJson` (Größen-/Zeitlimit, `redirect: 'error'`, `credentials: 'omit'`, JSON-only), `:16-24` `probeSyncServer` prüft `/v1/info` inkl. Origin-Gleichheit; `account-transport.mjs` (Einschreibung, Sitzung, Geräte, Objekte) nur `node:crypto`. URL-Regeln `src/shared/sync-server-url.mjs:24-27`: `https` immer, `http` nur `127.0.0.1`/`[::1]` oder mit Haken private Adressen. `index.ts:482` nutzt bereits `net.fetch` (Chromium-Stack) für den Update-Check. | Globales `fetch` nicht injizierbar; keine Zertifikats-Pins; kein Fehlercode „Zertifikat“ (`lab-host.ts:175` macht alles zu `connection`). Keine `.d.mts` für `http-common.mjs`/`account-transport.mjs` (Vorbild `src/shared/sync-server-url.d.mts`). |
| Plattform | `vault-sync-state.ts`: Lock per `wx` (`:40`), Übernahme verwaister Locks über pid/boot (`:28-37`), Modus-Prüfung `(stat.mode & 0o077) === 0` (`:62`), Verzeichnis-fsync nach `rename` (`:88-89`) und nach `unlink` (`:97`); `storage.ts:70-73` `durable`-Option mit Verzeichnis-fsync. `vault-sync.test.ts:947-953` testet den Linux-Zwang (A2). `storage.test.ts:103,156` gatet nur die POSIX-Fälle. | Unter Windows meldet Node Modus `0o666` → `limit`; `open(dir,'r')`+`sync()` scheitert; `constants.O_NOFOLLOW` ist `undefined`. Tests laufen auf Windows gar nicht. |
| Host/Dialog | `lab-host.ts` eine Verbindung je Zeit (`#connection`), Besitzer = `webContents.id` + `clientId` (`:82-84`); `connect` (`:151-177`), `signIn`, `signInWithInvite`, `openSession`, `devices`, `performSync` (`:323-407`) mit Codes `syncCodes` (`:52-54`); Identität/Einschreibungen in `remote/identity.ts` (max. 16 Server, `:55`), Roster-Pins. Dialog `SyncLabDialog.tsx` (349 Zeilen), Texte `syncLab.json` („Selfhosted Sync einrichten (Entwicklung)“, Badge „Entwicklung · Server-Anbindung“). | Keine Verbindung ohne Dialog (Automatik unmöglich); kein Vault-Server-Link; Zustand lebt nur im Dialog; `App.tsx:902` behandelt `vaultChanged` nur beim Dialog-Rücklauf. |
| Vault-Speicher | Sync arbeitet immer auf der lokalen `.term`-Datei: `captureForSync` (`session.ts:169-205`) nimmt Lease, `commit` schreibt per Sicherung + atomarem Rename; `.sync-state` liegt verschlüsselt neben der Datei und ist an Server-ID gebunden (`vault-sync-state.ts:76-79`, Code `otherServer`). Zuletzt-Liste in `app-settings.ts:14-16`, Schlüssel `recentKey` (`recent-vaults.ts:15-19`). | „Lokale Kopie“ ist damit bereits Architektur, nicht Option. Es fehlt nur ein lokaler Eintrag „Vault X ↔ Server Y“ und ein Zustand. |
| Installer | `install-server.sh:104-148` Argumente, `:185-218` Moduswahl aus `shellherd-server.conf`, `:337-395` Compose-Heredoc (Proxy-Modus: `TRUSTED_PROXY: "172.31.87.1"`, Netz `172.31.87.0/24`, Port nur `127.0.0.1`), `:459-480` Zusammenfassung mit „nur Entwicklungs-Build“. Caddy-Vorlage `server/Caddyfile.example:1-33` (Timeouts, 1 MiB, nur `/v1/*`, `header -Server`), Socket-Variante `compose.socket.yaml`. Server akzeptiert Proxy-Listen als IP/CIDR (`rate-limit.mjs:34`), lauscht im Container auf `0.0.0.0:8787` (`Dockerfile:5`). | Kein Modus mit Caddy-Container; kein TLS; keine Firewall-Anleitung (`README.md:102-105` sagt nur „Firewall für HTTPS konfigurieren“); Ausgabe verweist auf Dev-Build und Linux. |
| Doku | `docs/handbuch.md:862-875` „Privates Netz und Sync-Lab (Entwicklung)“ beschreibt Dev-Build, Linux-Grenze; `:128-166` Einstellungen; `server/README.md:13-28` Schnellstart, `:344-370` Tailscale/WireGuard. | Alles auf „Lab“ geschrieben; Beta, Zertifikatsbestätigung, Firewall, Chip-Zustände fehlen. |
| CI/Paket | `ci.yml:61-65` Container-/Installer-Check, `:66-74` Release-Build + `smoke-linux.mjs`; `release.yml:99` `check-win-package.mjs`; Szenen `sync-scene.mjs:146-147` verlangen `syncLabEnabled`. | Marker-Listen und Szenen brechen, sobald der Sync im Release liegt und hinter einem Settings-Schalter steht. |

## R3. Empfehlung je Fläche

### 3.1 Installer `--https <host>` mit Caddy-Container — ★★★, nur `install-server.sh` + Tests + Server-README

**Aufruf:**

```sh
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https sync.example.org
curl -fsSL … | bash -s -- --https 192.168.1.20          # internes Zertifikat
curl -fsSL … | bash -s -- --https syncbox.home.arpa --tls internal
```

**Argumente (zusätzlich zu den bestehenden):** `--https <host>` schließt `--origin`/`--local` aus; `<host>` = DNS-Name (Kleinbuchstaben, RFC-1123-Labels) oder IPv4-Literal, kein Port, kein Pfad. `--tls acme|internal` (optional). Automatik ohne `--tls`: `internal` bei IPv4-Literal, Namen ohne Punkt, oder Endung `.local`, `.localhost`, `.lan`, `.internal`, `.home.arpa`; sonst `acme`. `--email <adresse>` (optional, nur ACME; Caddy-`email`-Direktive). `--port` ist im HTTPS-Modus unzulässig (der Server veröffentlicht keinen Port). Konfigurationsdatei: `MODE=https`, zusätzlich `TLS=acme|internal`, `HOST=…`; `ORIGIN=https://<host>`.

**Compose im HTTPS-Modus** (eigener Heredoc, Muster `:337-395`):

- `server`: wie Proxy-Modus, aber **ohne `ports:`** (Caddy erreicht `server:8787` über das Projektnetz), `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.2"`.
- `caddy`: `image: caddy:2.<minor>@sha256:<digest>` (Digest löst der Umsetzer wie beim Basisimage, `security-hardening-design.md:196`), `ports: ["80:80", "443:443", "443:443/udp"]`, `volumes: caddy-data:/data, caddy-config:/config, ./Caddyfile:/etc/caddy/Caddyfile:ro`, `restart: unless-stopped`, `read_only: true`, `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]`, `security_opt: no-new-privileges`, `pids_limit`, `mem_limit: 256m`, Logging wie `server`, `networks: default: ipv4_address: 172.31.87.2`.
- `networks.default.ipam` wie Proxy-Modus (`172.31.87.0/24`, Gateway `.1`).
- `volumes: server-data, caddy-data, caddy-config`.

**Caddyfile** (Heredoc, nur der geprüfte Host wird eingesetzt; Basis `Caddyfile.example`):

```
{
    admin off
    servers { timeouts { read_header 5s  read_body 10s  write 30s  idle 60s } }
}
<host> {
    # nur im internen Modus:
    tls { issuer internal { lifetime 26280h } }
    request_body { max_size 1MiB }
    @api path /v1/*
    handle @api { reverse_proxy server:8787 { transport http { dial_timeout 2s  response_header_timeout 20s } } }
    handle { respond 404 }
    header -Server
}
```

Caddy setzt `X-Forwarded-For` selbst; mit `TRUSTED_PROXY=172.31.87.2` zählen die Limits je Client (`rate-limit.mjs:71`). Zeilen bleiben einzeilig pro Direktive im echten Heredoc (oben verkürzt). `lifetime 26280h` (3 Jahre) macht das interne Leaf-Zertifikat pin-fähig (Standard wären 12 h). Der Umsetzer prüft die Direktive in CI mit `docker run --rm -v Caddyfile:/etc/caddy/Caddyfile:ro <caddy-image> caddy validate --config /etc/caddy/Caddyfile`; wird `lifetime` nicht akzeptiert, bleibt der interne Modus in Stufe 1 ein benannter Fehler des Installers („internes Zertifikat zurzeit nicht verfügbar, ACME mit DNS-Namen nutzen“), nicht ein stiller Wechsel auf 12-h-Zertifikate.

**Ablauf im HTTPS-Modus** (Schritte 1–6 wie heute, `:481`): Zielordner, `compose.yaml`, `Caddyfile`, Konf; `pull` holt beide Images (Caddy per Digest aus dem Heredoc, nicht aus dem Release-`SHA256SUMS`; Begründung in R4); `init --generated`; `up -d`; Warten bis `docker compose ps --format json` für `server` `Health=healthy` meldet (Healthcheck `Dockerfile:14-15`, ≤ 60 s); danach eine HTTPS-Sonde `curl -sS --max-time 5 --resolve <host>:443:127.0.0.1 https://<host>/v1/info` — im ACME-Modus mit normaler Prüfung (bis 120 s wiederholt, weil Let's Encrypt Sekunden bis Minuten braucht), im internen Modus mit `--insecure` ausschließlich für diese Bereitschaftssonde auf `127.0.0.1` (kein Geheimnis fließt). Scheitert sie: `docker compose logs caddy --tail 40`, Abbruch mit Hinweisen (DNS zeigt nicht hierher, Port 80/443 nicht erreichbar, Firewall).

**Fingerabdruck (interner Modus):** nach der Sonde liest der Installer das Leaf-Zertifikat aus dem Caddy-Volume mit dem Server-Image (Node) und gibt SHA-256 aus:

```sh
docker compose -f "$dir/compose.yaml" run --rm -T --no-deps -v caddy-data:/caddy:ro --entrypoint node server -e \
  'const {X509Certificate}=require("node:crypto");const {readFileSync}=require("node:fs");const h=process.argv[1];console.log(new X509Certificate(readFileSync(`/caddy/caddy/certificates/local/${h}/${h}.crt`)).fingerprint256)' "$host"
```

(Pfad des offiziellen Caddy-Images: `XDG_DATA_HOME=/data` → `/data/caddy/certificates/local/<host>/<host>.crt`.) Der Host ist vorher per Regex geprüft, deshalb darf er in den Pfad.

**Zusammenfassung (deutsch, `say`):**

```
Shellherd-Server läuft: https://sync.example.org (Ordner /opt/shellherd-server, Caddy auf Port 80 und 443)
Zertifikat: Let's Encrypt, automatisch erneuert.
  | Zertifikat: intern, Fingerabdruck SHA-256: AB:12:…:EF
  |   Shellherd zeigt diesen Fingerabdruck beim ersten Verbinden. Bestätige ihn nur, wenn er genau übereinstimmt.
Firewall: eingehend TCP 80 und 443 öffnen (80 nur für die Zertifikatsausstellung), z. B.
  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp        (Details: server/README.md, Abschnitt „Firewall und Netz“)
Serverpasswort für Benutzer „shellherd“ lesen (die Datei verschwindet nach der ersten Einschreibung):
  docker compose -f /opt/shellherd-server/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt
Nächste Schritte:
  1. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.
  2. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL https://sync.example.org/ eingeben, Gerät anmelden, „Jetzt synchronisieren“. Den Wiederherstellungscode notieren.
  3. Danach die Einschreibung sperren:
     docker compose -f … stop server && docker compose -f … run --rm -T server lock-enrollment && docker compose -f … up -d
Update: den Installationsbefehl erneut ausführen. Logs: docker compose -f … logs server caddy
```

Die Ausgaben für `--local`/`--origin` (`:470-474`) verlieren die Sätze „nur Entwicklungs-Build“ und „nur unter Linux“ und bekommen die Schritte 1–2 oben.

**Tests `scripts/server-installer.test.mjs`** (bestehende Sandbox): `--https` mit Port → Abbruch; `--https Sync.Example.org` (Großbuchstaben), `--https host:8443`, `--https 10.0.0.1/x` → Abbruch vor Docker; Automatik `--tls` (IP, `.local`, `.home.arpa`, ohne Punkt → `internal`; `sync.example.org` → `acme`); Compose enthält `caddy`-Dienst, `ipv4_address: 172.31.87.2`, `TRUSTED_PROXY: "172.31.87.2"`, **kein** `ports:` beim `server`, `cap_add: [NET_BIND_SERVICE]` nur bei Caddy; Caddyfile enthält `tls { issuer internal` genau im internen Modus, `reverse_proxy server:8787`, `respond 404`, `admin off`; Ausgabe nennt Fingerabdruck-Zeile nur im internen Modus und die Firewall-Zeile immer; zweiter Lauf ohne Argumente übernimmt Modus/Host/TLS; Wechsel `--https` → `--origin` warnt wie Origin-Wechsel. Docker-Stub: `ps --format json` liefert `Health` aus Env; `run … --entrypoint node` liefert einen Fixture-Fingerabdruck. `scripts/check-server-installer.mjs` (echter CI-Lauf) bekommt **keinen** HTTPS-Lauf (80/443 auf Runnern sind nicht garantiert frei; ACME unmöglich); stattdessen `caddy validate` gegen die erzeugte Caddyfile und `docker compose -f … config` für die HTTPS-Compose, beides im Linux-Job.

### 3.2 Firewall- und Netz-Anleitung — ★★★, nur Doku

Neuer Abschnitt `server/README.md` „Firewall und Netz“ direkt nach „Mit einem Befehl einrichten“, und ein Absatz im Handbuch:

- Vorher: DNS-A/AAAA-Record auf den Host (ACME) **oder** feste LAN-IP (intern). Heimnetz: Port-Weiterleitung 80/443 am Router nur, wenn der Server aus dem Internet erreichbar sein soll; sonst reicht das LAN.
- Öffnen: `ufw`: `sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw status`; `firewalld`: `sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload`; Cloud-Security-Group (Hetzner/AWS/Azure/GCP): eingehend TCP 80, 443 von `0.0.0.0/0` bzw. `::/0`; optional UDP 443 (HTTP/3), nicht nötig. Port 80 bleibt offen: Caddy braucht ihn für Ausstellung **und** Erneuerung (HTTP-01) und leitet sonst nur auf HTTPS um.
- Nicht öffnen: 8787. Im HTTPS-Modus veröffentlicht der Server keinen Host-Port; im `--origin`-Modus bleibt er an `127.0.0.1`.
- Docker-Falle: veröffentlichte Docker-Ports umgehen `ufw`-Regeln (Docker schreibt eigene iptables-Ketten). Deshalb veröffentlicht nur Caddy 80/443, und `ufw` ist hier kein Schutz für Container-Ports, sondern nur für Host-Dienste.
- Prüfen: `curl -sS https://<host>/v1/info` von einem anderen Rechner; bei internem Zertifikat `curl --insecure` nur für diesen Test.
- Bei ACME-Fehlern: `docker compose logs caddy`, typische Ursachen (DNS zeigt woanders hin, 80 geschlossen, Rate-Limit von Let's Encrypt nach vielen Fehlversuchen).

### 3.3 Transport ins Paket, Zertifikatsvertrauen — ★★★, kleine Main-Änderung

**Bündelung:** neue Datei `src/main/sync-prototype/transport.ts` importiert **statisch** `../../../scripts/sync-prototype/http-common.mjs` und `account-transport.mjs`; electron-vite bündelt relative ESM-Importe in `out/main` (nur `node_modules` werden externalisiert, `electron.vite.config.ts:16`). Dazu `scripts/sync-prototype/http-common.d.mts` und `account-transport.d.mts` mit den Typen aus `lab-ipc.ts:26-27` (`TransportModule`, `AccountModule`), Vorbild `src/shared/sync-server-url.d.mts`. `tsconfig.node.json:14-19` nimmt `.d.mts` neben der importierten Datei automatisch auf. Der Dockerfile-`COPY` (`Dockerfile:9`) ist davon unberührt (Server-Dateien). `lab-ipc.ts:59-70` verliert Env-Prüfung und dynamischen Import; `registerSyncLabIpc` wird immer verdrahtet.

**Fetch-Injektion:** `boundedJson(url, options, maxBytes, timeoutMs, fetchImpl = globalThis.fetch)`; `probeSyncServer(serverUrl, { allowLoopbackHttp, allowPrivateHttp, signal, fetch })`; `new AccountStore(info, { signal, fetch })` reicht es an alle `boundedJson`-Aufrufe weiter. Standard bleibt das globale `fetch`, damit `check-server-installer.mjs`, Szenen und Server-Tests unverändert laufen.

**Session und Zertifikatsprüfung (`src/main/sync-prototype/transport-trust.ts`, neu):**

- Eigene Partition `session.fromPartition('shellherd-sync', { cache: false })`, Requests über `ses.fetch(url, init)` (Electron 44, `electron.d.ts:13225`): WHATWG-`Response`, `redirect: 'error'` und `signal` wie heute. Der Umsetzer belegt mit einem Test gegen einen lokalen `http.Server`, dass eine 302 wirklich als Fehler endet; wenn nicht, ist `net.request({ redirect: 'error', session })` die Pflicht-Alternative, nicht ein Nachlesen des `Location`-Headers.
- `ses.setCertificateVerifyProc((request, callback) => …)` (`electron.d.ts:13426`) mit genau drei Ausgängen:
  1. `request.verificationResult === 'OK' && request.isIssuedByKnownRoot` → `callback(0)` (öffentliche Wurzel, z. B. Let's Encrypt; Chromium nutzt unter Windows den Systemspeicher).
  2. sonst, wenn für `request.hostname` ein Pin gespeichert ist und `sha256(DER(request.certificate.data))` (Node `X509Certificate.fingerprint256`) gleich ist → `callback(0)`.
  3. sonst `callback(-2)` und Merken von `lastRejected = { hostname, fingerprint, subject, validTo, reason }` (nur im Hauptprozess, eine Instanz, überschreibend).
  Damit wird ein lokal installiertes MITM-Wurzelzertifikat (Firmenproxy, `isIssuedByKnownRoot === false`) wie ein unbekanntes Zertifikat behandelt und muss bewusst bestätigt werden. TLS wird nie global abgeschaltet; `app.commandLine`-Schalter und `certificate-error`-Events bleiben unangetastet.
- Pins: Datei `sync-trust.json` im `userData` (`{ version: 1, servers: [{ host, fingerprint, confirmedAt }] }`, max. 16, atomar wie `identity.ts:171-182`). Pins sind nicht geheim; wer `userData` schreiben kann, kann auch die App ersetzen. Trotzdem strikt per Zod lesen, defekte Datei = keine Pins.
- Fehlerweg: `probe`/`AccountStore` scheitern mit `TypeError` aus `fetch`; der Host-`connect` (`lab-host.ts:172-176`) prüft `lastRejected` (Hostname der Ziel-URL, jünger als der Verbindungsstart) und antwortet `{ ok: false, code: 'certificate', certificate: { hostname, fingerprint, validTo } }`. Neues Request-Kind `trustCertificate { clientId, fingerprint }`: akzeptiert nur, wenn `fingerprint` exakt dem gemerkten `lastRejected` für diesen Host entspricht (der Renderer kann keinen beliebigen Wert pinnen), speichert den Pin, löscht `lastRejected`; der Dialog verbindet danach erneut. Ein **geänderter** Pin (Host bekannt, Fingerabdruck anders) kommt als `certificateChanged` mit beiden Werten; Bestätigen ersetzt den Pin. Das deckt die Caddy-Erneuerung nach ~2 Jahren ab.
- URL-Regeln bleiben (`sync-server-url.mjs`); `https://<IPv4>/` ist bereits erlaubt. Die Platzhalter-Texte im Dialog nennen weiter HTTPS.

**Warum nicht Node-`https` mit `ca`:** ein Leaf-Pin erfordert `rejectUnauthorized:false` plus Handarbeit und kennt den Windows-Systemspeicher nicht; der Chromium-Stack liefert beides fertig. Warum nicht Root-CA-Pin: Caddy sendet die Wurzel seines internen CA nicht mit; der Leaf-Pin mit langer Laufzeit ist der ehrliche SSH-artige Weg und entspricht dem vorhandenen Muster „Server-Schlüssel“ der App.

### 3.4 Windows-Fähigkeit des Abgleichs — ★★★, kleine Main-Änderung

Alle Änderungen sind plattformbedingte Zweige, keine Lockerung unter Linux:

- `vault-sync-state.ts`: Hilfsfunktion `syncDirectory(path)`: unter `win32` No-op, sonst wie heute `:88-89,:97`. Modus-Prüfung `:62` nur außerhalb `win32` (NTFS-ACLs erben vom Benutzerordner; die App schreibt mit `wx` wie `storage.ts:60`). `O_NOFOLLOW` → `constants.O_NOFOLLOW ?? 0` (Windows: Reparse-Points werden nicht gesondert geprüft; Kommentar). `bootId()` liefert unter Windows `''` → Übernahme verwaister Locks nur über pid und Alter (vorhandener Pfad `:33-36`).
- `storage.ts:70-73`: `durable` flusht das Verzeichnis nur außerhalb `win32`; Kommentar `:24` anpassen.
- `vault-sync.ts`: die fünf Guards entfallen (`:256,511,563,600,668`). Code `platform` in `sync-core.ts:4`, `syncCodes` (`lab-host.ts:54`), `SyncLabErrorCode` und `errors.syncPlatform` bleiben erhalten (unbenutzt, aber referenziert; Entfernen würde fünf Dateien und beide Kataloge berühren — nicht in diesem Auftrag).
- Tests: `vault-sync.test.ts:20` und `vault-sync-state.test.ts:10` verlieren `runIf(linux)`; der A2-Test `:947-953` entfällt; reine POSIX-Fälle (Modus-Bits, Verzeichnis-fsync, Symlink-Lock) bleiben mit `it.runIf(process.platform !== 'win32')`. Ziel: Sync-Tests laufen auf dem Windows-Runner (`ci.yml`) und beim Nutzer lokal.
- Windows-Eigenheit `rename` über eine gerade gescannte Datei (Defender, `EPERM`): der Vault-Speicherpfad macht dasselbe seit jeher (`storage.ts:69`); der Sync endet in diesem Fall mit `recovery`/`changed` und wird beim nächsten Lauf wiederholt. Keine Wiederholschleife im Code.
- macOS: ohne Guard lauffähig (POSIX-Pfade gelten); nicht geprüft, Doku sagt das.

### 3.5 Beta-Schalter und Einstellungen — ★★★, Renderer + kleine Main-Änderung

- `app-settings.ts`: `beta?: { serverSync: boolean }` (Standard `false`, nur explizites `true` schaltet ein) und `vaultSync?: { filePath: string; serverUrl: string }[]` (max. `MAX_RECENT_VAULTS`, Schlüssel `recentKey`, nur absolute Pfade, `serverUrl` muss `normalizeSyncServerUrl(…, { loopback: true, private: true })` bestehen). Feld-für-Feld-Lesen wie `readUpdate`.
- IPC (`src/shared/ipc.ts`, `preload/index.ts`): `sync:status` (invoke → `SyncStatus`), `sync:set-beta` (boolean), `sync:unlink` (offener Vault), Ereignis `sync:status-changed` (push). Typ in neuer Datei `src/shared/sync-status.ts`:

```ts
export type SyncVaultStatus = { mode: 'local' }
  | { mode: 'server'; serverUrl: string; phase: 'idle' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'attention'; syncedAt?: number; code?: SyncLabErrorCode };
export interface SyncStatus { beta: boolean; available: boolean; vault?: SyncVaultStatus }
```

  `available` = Host verdrahtet und Identitätsspeicher ladbar (`safeStorage`; unter Windows DPAPI). Das Preload-Flag `--shellherd-sync-lab` bleibt als `syncLabEnabled` (jetzt in Release `1`); der Renderer zeigt Sync-Flächen nur bei `beta && available`.
- Einstellungen → Allgemein (`SettingsDialog.tsx:138-143`): nach `UpdateSetting` ein Block „Beta“: Checkbox **`Vault-Sync mit eigenem Server (Beta)`**, Hinweis darunter: **`Ohne unabhängigen Sicherheitsreview. Ein Server-Vault behält immer eine lokale Kopie; ohne Server arbeitest du offline weiter. Standard ist „nur lokal“.`** Der bisherige Lab-Knopf entfällt dort. Der Remote-Lab-Knopf bleibt unverändert.
- Einstellungen → Vault (nur entsperrt, nur bei Beta an): Unterblock „Synchronisierung“. Nicht verknüpft: Satz `Dieser Vault ist nur lokal.` + Knopf **`Mit Server synchronisieren …`** (öffnet den Dialog). Verknüpft: `Server: https://…` + Zustand + Knopf **`Jetzt synchronisieren`** (öffnet den Dialog, der sofort verbindet und abgleicht) + Knopf **`Nur lokal verwenden`** mit Bestätigung (`ConfirmDialog`): `Der Vault bleibt als lokale Datei erhalten. Die Serverkopie und die Anmeldung dieses Geräts bleiben bestehen; andere Geräte synchronisieren weiter. Du kannst den Vault jederzeit wieder verbinden.`
- Der Dialog (`SyncLabDialog.tsx`) bleibt die einzige Fläche für Einschreiben, Codes, Geräte, Konflikte, Rotation. Änderungen: Server-URL aus dem Vault-Link vorbelegt und bei Link automatisch `connect` → `openSession` → `synchronize`; Badge `Beta · ohne unabhängigen Sicherheitsreview`; Titel `Vault mit deinem Server synchronisieren`; neuer Block `CertificateConfirm` bei `certificate`/`certificateChanged`: `Das Zertifikat von {{host}} ist nicht öffentlich beglaubigt. Vergleiche den Fingerabdruck mit der Ausgabe des Installers:` + `<code>` Fingerabdruck in Zweiergruppen + Checkbox `Der Fingerabdruck stimmt überein` + Knopf `Zertifikat vertrauen`; bei Änderung zusätzlich `Achtung: Der Fingerabdruck hat sich geändert. Bestätige nur, wenn du den Server selbst erneuert hast.` Kein Kopieren-Knopf (wie beim Wiederherstellungscode).

### 3.6 Zustände pro Vault, Chip, Automatik — ★★★, Renderer + kleine Main-Änderung

**Koordinator (`src/main/sync-prototype/coordinator.ts`, neu):** besitzt pro offenem Vault den Zustand aus 3.5, kennt Host, Sessions, Settings, Broadcast. Läuft nur, wenn `beta.serverSync` und ein Link für `session.filePath` existiert.

- Auslöser: nach `unlockVault` (`vault/ipc.ts:205`), 20 s nach dem letzten erfolgreichen `saveCurrentVault` (`:262`, entprellt, zusammengefasst), manuell aus Dialog/Einstellungen. Nicht beim Sperren (der Schlüssel wird gelöscht; ein Sync würde die Sperre verzögern).
- Lauf: `host.connect(OWNER_MAIN, { clientId, serverUrl })` → ohne `enrolled` → `attention('notEnrolled')`; `openSession` → `performSync({ kind: 'synchronize' })`. Ergebnis: `synced` → `synced` + `syncedAt`, `vaultChanged` → `onSynced` (vorhandener Pfad `index.ts:281`); `conflict`/`bindings` → `conflict`; Fehler `connection`/`limit`/`syncLimit`/`certificate*` → `offline`; alles andere (`authentication`, `syncKey`, `syncRecoveryCode`, `syncRotated`, `syncRoster`, `syncOtherServer`, `enrolledElsewhere`, …) → `attention(code)`. Nach dem Lauf `close`. `OWNER_MAIN = -1`, eigener `clientId`; `closeOwner(webContents.id)` bleibt unberührt.
- Nie automatisch: Bootstrap (Wiederherstellungscode muss gezeigt werden), Import, Rotation, Entfernen fremder Objekte, `keepLocal`. Deshalb entsteht der Link erst nach einem **erfolgreichen manuellen** Abgleich im Dialog (`performSync` mit `status: 'synced'` bei offenem Vault): der Koordinator trägt `{ filePath, serverUrl }` ein.
- Nebenläufigkeit: Host hat eine Verbindung; `syncLabAction connect` wartet auf einen laufenden Koordinator-Lauf (≤ 30 s), der Koordinator überspringt, solange der Dialog eine Verbindung hält (`host` bekommt `get active(): boolean`). Ein `changed`-Fehler (Speichern während des Laufs, `session.ts:170`) wird einmal nach der Entprellzeit wiederholt.
- Beta aus → Koordinator stoppt, Links bleiben, Chip verschwindet.

**Chip in der Kopfzeile (`SyncBadge.tsx`, neu, zwischen `header-vault` und `WorkspaceControls`, `App.tsx:934`):** nur bei `mode: 'server'`. Statuspunkt (`--size-dot`) + Text: `Sync: aktuell` (Titel: `Zuletzt {{time}}`, `formatDateTime`), `Sync läuft …`, `Sync: offline – lokale Kopie`, `Sync: Konflikt`, `Sync: Aktion nötig`. Farben nur über Tokens: grün `--color-ok`, gelb `--color-warn` (offline, läuft), rot `--color-danger` (Konflikt, Aktion). Kein Spinner, keine Transition (Motion-Gate; der Chip wechselt wie die Schritt-Punkte ohne Übergang). Klick öffnet den Dialog. Pille mit `--radius-pill`, Fläche `--color-bg-active` wie Badges (`design-system.md:38`).

**Startbildschirm:** Extra (★): `RecentVaults.tsx` zeigt `Server`-Badge für verknüpfte Vaults (`recentVaults`-IPC um `synced: boolean` erweitern). Nicht Stufe 1.

**Umschalten:** lokal → Server: Einstellungen → Vault → „Mit Server synchronisieren …“ → Dialog (Server, Zertifikat, Einschreiben, erster Abgleich mit Code) → Link. Server → lokal: „Nur lokal verwenden“ → Link weg; `.sync-state` bleibt neben der Datei (Wiederverbinden mit demselben Server ohne Doppelwurzel, `handbuch.md:922`); Gerät bleibt eingeschrieben (Entfernen in der Geräteliste). Anderer Server: Dialog meldet weiter `syncOtherServer` mit dem `.sync-state`-Hinweis — unverändert.

**Offline:** nichts Neues nötig: Entsperren liest die lokale Datei; der Koordinator endet in `offline`; Änderungen werden lokal gespeichert und beim nächsten Erfolg zusammengeführt (Merge/Konflikt wie heute).

### 3.7 Verdrahtung, Paket, Szenen, Doku — ★★★, kleine Main-Änderung + Doku

- `index.ts`: Identitätsspeicher und `registerSyncLabIpc` immer; `labs.ts` behält nur Remote (bekommt den Speicher übergeben). `additionalArguments` (`:151`) unverändert, Wert ist jetzt im Release `1`.
- `check-win-package.mjs:11` und `smoke-linux.mjs:18`: Marker `SyncLabHost`, `SHELLHERD_SYNC_LAB` entfallen; `smoke-linux.mjs:40` erwartet `{ sync: true, remote: false }`. `electron.vite.config.ts` unverändert (Flag gilt nur noch für Remote/Media).
- `lab-ipc.test.ts:13-26`: Env-Fälle entfallen; neuer Fall „immer verdrahtet, Transport injiziert“.
- Szenen `sync-scene.mjs`/`ci-sync-scene.mjs`: Schritt „Beta einschalten“ (Einstellungen → Checkbox) vor dem Dialog; Knopftexte anpassen; `SHELLHERD_SYNC_LAB=1` im Treiber bleibt harmlos.
- Handbuch: Abschnitt `:862` wird „Vault-Sync mit eigenem Server (Beta)“ mit Unterabschnitten „Server einrichten“ (zwei Befehle, Firewall-Kurzform, Fingerabdruck), „Beta einschalten und Vault verbinden“, „Zustände“ (Chip-Texte), „Offline und Konflikte“, „Nur lokal verwenden“; Sätze „Entwicklungs-Build“/„nur unter Linux“ entfallen, „Privates Netz“ bleibt als Unterabschnitt. `docs/manual.md` gleich auf Englisch. `README.md:386` ein Satz. `CHANGELOG.md`/`CHANGELOG.en.md` + `npm run version:minor` (0.34.0 → 0.35.0; Regeln `version.test.ts`: je ein Punkt, keine Backticks).

## R4. Regeln und Risiken

Ausdrücklich **nicht**:

- Kein globales Abschalten der Zertifikatsprüfung (kein `ignore-certificate-errors`, kein `certificate-error`-Handler, kein `rejectUnauthorized:false`). Vertrauen nur über die Partition `shellherd-sync` und explizit bestätigte Pins je Host.
- Kein Pin ohne sichtbaren Fingerabdruck und Haken; kein automatisches Übernehmen bei Änderung.
- Keine Automatik für Bootstrap, Import, Rotation, fremde Objekte, `keepLocal`; nie ein Wiederherstellungs- oder Anmeldecode außerhalb des Dialogs.
- Kein Env-Flag für den Sync; der Schalter ist nur die Einstellung. Keine Standard-Aktivierung.
- Kein Entfernen der POSIX-Prüfungen unter Linux; nur Plattformzweige.
- Keine Firewall-Änderung durch den Installer; kein `sudo`; kein `0.0.0.0`-Bind des Servers; Server im HTTPS-Modus ohne Host-Port.
- Kein Umbenennen von `sync-prototype`, `SyncLabHost`, `syncLab:`-Keys, `sync-lab:action`. Nur Nutzertexte ändern sich.
- Keine Änderung an Protokoll, Hüllen, Nachweisen, Server-API, Dockerfile, `server/compose*.yaml`.
- Keine macOS-Prüfung in diesem Auftrag.

| Risiko | Einschätzung | Umgang |
| --- | --- | --- |
| Beta ohne Review in echter App | bewusst (Nutzerentscheidung) | Wortlaut „Beta · ohne unabhängigen Sicherheitsreview“ an vier Stellen (Einstellungen, Dialog, Handbuch, Installer-Ausgabe). Standard aus. Sicherheitsmodell bleibt: Server sieht nur verschlüsselte Objekte; Vault-Passwort nie über die Leitung; Serverpasswort einmal je Gerät über TLS. |
| Internes Zertifikat = TOFU | SSH-artig; MITM beim allerersten Verbinden möglich, wenn der Nutzer den Fingerabdruck nicht vergleicht | Installer druckt ihn; Dialog verlangt den Haken; Handbuch sagt, was vergleichen heißt. Alternative ACME ist Standard bei DNS-Namen. |
| Caddy `lifetime` nicht wie erwartet | möglich | `caddy validate` in CI; sonst interner Modus als benannter Installer-Fehler (3.1), kein stiller Rückfall. |
| `ses.fetch` und `redirect: 'error'` | unsicher | Pflicht-Test gegen lokalen Server; Alternative `net.request`. |
| Windows-Dateisystem (Defender, Rename) | gelegentliche `recovery`/`changed` | Nächster Lauf wiederholt; Sync-Tests laufen jetzt auf Windows-Runner. |
| Auto-Sync nach Speichern kollidiert mit Speichern | gering (`captureForSync` verweigert bei `saving`) | Eine Wiederholung nach Entprellzeit; sonst `offline`/`attention`, nie Datenverlust (lokale Datei ist Wahrheit, Server-Merge nur per Transaktion). |
| Host-Einzelverbindung vs. Dialog | Designgrenze | Warten/Überspringen (3.6); kein zweiter Host. |
| Caddy-Image nicht in `SHA256SUMS` | Lieferkette schwächer als beim Server-Image | Digest-Pin im Installer-Heredoc (Teil der signierten `install-server.sh`); Aktualisierung = neues Release. |
| Firmenproxy mit eigener Wurzel | erkannt (`isIssuedByKnownRoot`) | Behandlung wie internes Zertifikat; Nutzer sieht Fingerabdruck. |
| GitHub-Runner-Ports 80/443 | nicht garantiert | Kein echter HTTPS-Lauf in CI, nur `validate`/`config`. |

## R5. Stufe 1 gegenüber Extras

**Stufe 1 (dieser Auftrag), erfüllt „Server mit einem Befehl per HTTPS, Windows-Release-App verbindet sich per UI, Vault synchronisiert, offline weiter nutzbar“:**

1. Windows-Fähigkeit (3.4).
2. Transport im Bundle, Session mit Verify-Proc, Pins, Fehlercodes `certificate`/`certificateChanged`, `trustCertificate` (3.3).
3. Settings-Felder, IPC, Koordinator, Link-Speicher (3.5, 3.6).
4. Renderer: Beta-Block, Vault-Block, Dialog-Anpassungen inkl. Zertifikat, Chip (3.5, 3.6).
5. Installer `--https` mit Caddy, Tests, `validate` in CI, Firewall-Doku (3.1, 3.2).
6. Verdrahtung, Paketprüfungen, Szenen, Handbuch/Manual/README/CHANGELOG/Version (3.7).

**Stufe 2 (nicht jetzt):**

- `Server`-Badge im Startbildschirm ★; Sync-Zustand im Sperrbildschirm ★.
- Zyklischer Hintergrund-Abgleich (alle N Minuten) ★★; erst nach Erfahrung mit der Entprell-Automatik.
- `--https` mit IPv6-Literal, Unix-Socket zwischen Caddy und Server (`compose.socket.yaml`) ★.
- `--lock-enrollment`/`--remove` als Installer-Unterbefehle ★★ (aus Vorgänger-Spec).
- Entfernen des toten Codes `platform`/`syncPlatform` ★.
- macOS-Prüfung, `install-server.ps1` ★.

## R6. Zerlegung in Tasks und Wellen

Innerhalb einer Welle keine gemeinsame Datei. Die Spec fixiert Namen, Typen und Texte, damit Welle 2 gegen Welle 1 programmiert.

| Welle | Task | Dateien (exklusiv) | Inhalt | Abhängigkeit |
| --- | --- | --- | --- | --- |
| 1 | **T1 Windows-Sync** | `src/main/sync-prototype/vault-sync-state.ts`, `vault-sync.ts`, `vault-sync.test.ts`, `vault-sync-state.test.ts`, `src/main/vault/storage.ts`, `storage.test.ts` | 3.4: Plattformzweige, Guards weg, Tests auf Windows. | – |
| 1 | **T2 Transport + Vertrauen** | `scripts/sync-prototype/http-common.mjs`, `account-transport.mjs`, `http-common.d.mts` (neu), `account-transport.d.mts` (neu), `src/main/sync-prototype/transport.ts` (neu), `transport-trust.ts` (neu), `sync-trust-store.ts` (neu) + Tests, `lab-host.ts`, `lab-host.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts`, `src/shared/sync-lab.ts` | 3.3: Fetch-Injektion, Session/Verify-Proc, Pins, Codes `certificate`/`certificateChanged`, Kind `trustCertificate`, `get active()`, Env-Gate weg. | Vertrag der Spec |
| 1 | **T3 Settings, IPC, Koordinator** | `src/main/app-settings.ts`, `app-settings.test.ts`, `src/shared/sync-status.ts` (neu), `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/sync-prototype/coordinator.ts` (neu), `coordinator.test.ts` (neu) | 3.5 Felder, Kanäle, `SyncStatus`; 3.6 Koordinator gegen ein Host-Interface (Fake im Test). | Vertrag der Spec |
| 1 | **T4 Installer + Server-Doku** | `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs`, `.github/workflows/ci.yml`, `server/README.md`, `server/Caddyfile.example` | 3.1, 3.2; `caddy validate` + `compose config` im Linux-Job. | – |
| 2 | **T5 Renderer** | `src/renderer/src/components/SettingsDialog.tsx`, `SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `SyncBadge.tsx` (neu), `SyncBadge.test.ts` (neu), `sync-lab-view.ts`, `src/renderer/src/App.tsx`, `sync-lab.css`, `settings-ui.css`, `src/shared/locales/de-DE/*.json`, `en-US/*.json` | 3.5, 3.6 Flächen und Texte; Tokens nur aus `tokens.css`. | T2, T3 |
| 2 | **T6 Main-Verdrahtung + Paket + Szenen** | `src/main/index.ts`, `src/main/labs.ts`, `scripts/check-win-package.mjs`, `scripts/smoke-linux.mjs`, `.claude/skills/run-app/sync-scene.mjs`, `ci-sync-scene.mjs`, `SKILL.md` | 3.7 ohne Doku. | T2, T3 |
| 2 | **T7 App-Doku + Version** | `docs/handbuch.md`, `docs/manual.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | 3.7 Doku, 0.35.0. | Texte der Spec |
| 3 | **T8 Prüfung** | – | `npm run typecheck`, `npx vitest run` (Sync-Tests laufen unter Windows), `run-app` Sync-Szene, Screenshot Einstellungen/Chip/Zertifikat-Block; PR; grüner Linux-CI (Smoke mit `sync: true`, Installer-Tests, `caddy validate`), grüner Release-Dry-Run (`check-win-package`). Bericht nennt: lokal kein Docker, kein echter HTTPS/ACME-Lauf. | T1–T7 |

## R7. Vorgeschlagene Rulings

- **R-SB-1 Freischaltung:** Der Sync liegt im Release-Bundle. Einziger Schalter ist `beta.serverSync` in `settings.json` (Standard aus). Env-Variablen und `app.isPackaged` entscheiden nichts mehr. `__SHELLHERD_LABS__` gilt nur noch für Fernzugriff/Medienfenster.
- **R-SB-2 Transport:** Alle Sync-Requests laufen über die Electron-Session `shellherd-sync` mit Verify-Proc. Akzeptiert wird nur (a) eine gültige Kette einer bekannten öffentlichen Wurzel oder (b) ein für den Hostnamen gepinnter Leaf-Fingerabdruck. `redirect: 'error'`, JSON-only, Größen- und Zeitlimits bleiben. TLS wird nie global geschwächt.
- **R-SB-3 Pins:** Pin = SHA-256 des Serverzertifikats je Hostname, bestätigt im Dialog mit sichtbarem Fingerabdruck und Haken; nur der vom Hauptprozess gemerkte Wert ist pinnbar. Änderung verlangt erneute Bestätigung mit Warnung. Speicher `sync-trust.json`, höchstens 16 Einträge.
- **R-SB-4 Automatik:** Nur für verknüpfte Vaults, nur beim Entsperren, 20 s nach dem letzten Speichern und auf Klick. Nie automatisch: Bootstrap, Import, Rotation, fremde Objekte, `keepLocal`. Konflikte und Hinweise löst der Nutzer im Dialog. Die lokale Datei ist die Wahrheit; der Server wird nur über die bestehende Merge-Transaktion geschrieben.
- **R-SB-5 Verknüpfung:** `vaultSync` in `settings.json` entsteht nur nach einem erfolgreichen manuellen Abgleich im Dialog und wird durch „Nur lokal verwenden“ entfernt. `.sync-state`, Serverkopie und Einschreibung bleiben dabei bestehen.
- **R-SB-6 Plattform:** POSIX-Prüfungen werden Plattformzweige (`win32`-No-op), nicht entfernt. Sync-Tests laufen unter Windows und Linux. macOS läuft ohne Guard und ohne Prüfung; die Doku sagt „ungeprüft“.
- **R-SB-7 Installer HTTPS:** `--https <host>` startet Caddy als zweiten Container mit festen Adressen; der Server veröffentlicht keinen Host-Port, `TRUSTED_PROXY` ist die Caddy-Adresse. ACME bei öffentlichem DNS-Namen, sonst internes Zertifikat mit `lifetime 26280h`; der Installer gibt den Fingerabdruck aus. Caddy-Image per Digest im Skript. Keine Firewall-Änderung durch das Skript, nur Anleitung. Scheitert `caddy validate` an `lifetime`, ist der interne Modus ein benannter Fehler, kein 12-h-Rückfall.
- **R-SB-8 Beta-Wortlaut:** „Beta · ohne unabhängigen Sicherheitsreview“ steht in Einstellungen, Dialog-Badge, Handbuch und Installer-Ausgabe. Es gibt keine Formulierung, die den Sync als geprüft darstellt.
- **R-SB-9 Namen:** Interne Namen (`sync-prototype`, `SyncLabHost`, `syncLab:`-Keys, `sync-lab:action`, `--shellherd-sync-lab`) bleiben; nur Nutzertexte ändern sich.
- **R-SB-10 Prüfung:** Container-, Caddy- und Paketzusagen gelten nur mit grünem Linux-CI und grünem Release-Dry-Run; kein Task behauptet lokale Docker- oder ACME-Prüfungen.

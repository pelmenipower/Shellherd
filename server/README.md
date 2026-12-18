# Shellherd Storage- und Rendezvous-Server

Separater Node-Server ohne Electron oder npm-Laufzeitabhängigkeiten. Er speichert
die Konto-Hashes mehrerer Benutzer und deren verschlüsselte Vault-Versionen (je Benutzer ein eigener Speicherbereich) dauerhaft und vermittelt
explizit freigegebene Sitzungen mit verschlüsselten Signalisierungsnachrichten.
Der Vault-Sync der Desktop-App (Beta, ohne unabhängigen Sicherheitsreview) kann denselben Server verwenden.
Mehrere Benutzer pro Server gibt es ab Shellherd 0.41 (siehe „Mehrere Benutzer“).

Die Desktop-Fernsteuerung ist noch nicht implementiert: Dieser Server erfasst
keine Bildschirme und führt keine Tastatur-/Mauseingaben aus. Der Referenzclient
demonstriert die Vermittlung. Eine Integration in Windows-/Linux-Agenten und
ein unabhängiges Review des E2EE-Sitzungsprotokolls stehen noch aus.

## Mit einem Befehl einrichten

Auf einem Linux-Host mit Docker Engine und Compose v2. Der Installer holt das veröffentlichte Image, prüft es gegen das signierte Release, legt `/opt/shellherd-server` (als normaler Benutzer: `~/shellherd-server`) mit `compose.yaml` und `shellherd-server.conf` an, erzeugt beim ersten Lauf einen **einmaligen Einrichtungscode** (24 Stunden gültig, genau einmal verwendbar) und startet den Server. Er fragt nie nach einem Passwort und gibt keines aus. Das erste Konto legst du anschließend in Shellherd an („Neuen Zugang anlegen“, Einrichtungscode eingeben; die App schlägt das Passwort vor). Dieses erste Konto ist Admin.

```sh
# Empfohlen: HTTPS mit Caddy als zweitem Container. DNS-Name: Let's Encrypt, automatisch erneuert
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https sync.example.org
# IPv4-Adresse oder lokaler Name: internes Zertifikat, der Installer druckt den Fingerabdruck
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --https 192.168.1.20
# Betrieb: Adresse, unter der die Clients den Server per HTTPS erreichen (Reverse-Proxy oder tailscale serve auf diesem Host)
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --origin https://sync.example.home
# Schnelltest nur auf diesem Rechner
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --local
```

Voraussetzung: Docker Engine ab Version 28 und Docker Compose v2 oder neuer; ältere Engines lehnt der Installer ab. Verfügbar ab Shellherd 0.34.0.

Am Ende nennt der Installer die Adresse, den Einrichtungscode (`Einrichtungscode (24 Stunden gültig, genau einmal): …`; er steht in keiner Datei und in keinem Prozessargument) und die nächsten Schritte: Sync in der App einschalten, mit „Neuen Zugang anlegen“ den ersten Zugang (Admin) anlegen, danach unter Einstellungen → Team einen Einladungslink für Kollegen erzeugen. Ist der Code abgelaufen oder verbraucht, erzeugt ein Befehl einen neuen (Server stoppen, weil der Befehl direkt auf den Daten arbeitet):

```sh
docker compose -f <Ordner>/compose.yaml stop server && docker compose -f <Ordner>/compose.yaml run --rm -T server setup-code && docker compose -f <Ordner>/compose.yaml up -d
```

Bei einer vorhandenen Installation nennt der Installer immer diesen `setup-code`-Befehl statt einer Passwortdatei. Erneut ausführen aktualisiert auf das neueste Release und behält Konten, Geräte und Daten; ein vorhandenes Einzelkonto wird beim ersten Start des neuen Servers zum Admin (siehe „Mehrere Benutzer“, Migration). Ein Wechsel der Origin (z. B. von `--local` zu `--origin`) bindet eingeschriebene Geräte neu: Jeder Zugang meldet seine Geräte mit Benutzername und Passwort neu an (bei gesperrter Einschreibung vorher `unlock-enrollment`, danach wieder `lock-enrollment`). Vergessene Passwörter setzt `rotate-password <benutzer>` bei gestopptem Server neu. Für einen Schnelltest neben einer echten Installation eigenen Ordner und Port wählen: `--local --dir ~/shellherd-test --port 8788`. Weitere Optionen: `--port`, `--dir`, `--version`, `--help`. `--user` wird noch angenommen, aber ignoriert (`--user wird nicht mehr gebraucht und ignoriert: Zugänge legst du in Shellherd an (Einrichtungscode).`), damit gespeicherte Befehle weiter laufen. Entfernen: `docker compose -f <Ordner>/compose.yaml down -v` (Ordner `/opt/shellherd-server` oder `~/shellherd-server`; das löscht Daten und alle Konten).

Die App verbindet sich mit genau der Origin (bei `--local`: `http://127.0.0.1:8787/`, nicht `localhost`). Der Sync ist eine Beta ohne unabhängigen Sicherheitsreview und in den Einstellungen der App einschaltbar (Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“). Der Installer prüft `server-image.txt` gegen `SHA256SUMS` des Releases und zieht das Image nur per Digest. Ist `cosign` installiert, prüft er zusätzlich die Sigstore-Signaturen von `SHA256SUMS` und Image; ohne `cosign` bleibt es bei den Prüfsummen.

### HTTPS mit Caddy (`--https`)

`--https <host>` startet neben dem Server einen zweiten Container mit Caddy (Image per Digest im Skript gepinnt, Ports 443 und bei Let's Encrypt zusätzlich 80). Der Server selbst veröffentlicht **keinen** Host-Port; Caddy erreicht ihn im Projektnetz `172.31.87.0/24` (Caddy `172.31.87.2`, Server `172.31.87.3`). `--https` lässt sich nicht mit `--origin`, `--local` oder `--port` kombinieren. Der Installer ändert keine Firewall und braucht kein `sudo`.

- **Zertifikat:** `--tls acme` (Let's Encrypt, nur für DNS-Namen) oder `--tls internal` (Caddy-eigene Zertifizierungsstelle). Ohne `--tls` gilt `internal` bei IPv4-Adressen, bei Namen ohne Punkt und bei den Endungen `.local`, `.lan`, `.internal`, `.home.arpa`, sonst `acme`. `--email <adresse>` (nur mit ACME) setzt den Kontakt bei Let's Encrypt.
- **Internes Zertifikat:** Das Zertifikat läuft 3 Jahre und wird von der Caddy-Wurzel signiert. Der Installer liest es nach dem Start aus dem laufenden Caddy und druckt bei **jedem** Lauf den SHA-256-Fingerabdruck. Shellherd zeigt ihn beim ersten Verbinden; bestätige ihn nur, wenn er genau übereinstimmt. Nach einer Erneuerung (etwa alle 3 Jahre) fragt Shellherd mit einer Warnung erneut. Ist die Laufzeit kürzer als erwartet, bricht der Installer ab.
- **Moduswechsel:** Beim Wechsel zwischen `--local`, `--origin` und `--https` ersetzt der Installer die bisherigen Container (ohne `-v`, Daten bleiben). Eingeschriebene Geräte sind an die Origin gebunden (siehe oben).
- **Beta:** Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.

## Firewall und Netz

Der Installer ändert nie die Firewall. Im HTTPS-Modus gilt:

1. **Vorher:** DNS-A/AAAA-Record auf den Host (Let's Encrypt) oder eine feste LAN-IP (internes Zertifikat). Eine Port-Weiterleitung am Router (80/443) brauchst du nur, wenn der Server aus dem Internet erreichbar sein soll; für Geräte im selben Netz reicht das LAN.
2. **Öffnen** (eingehend TCP; bei Let's Encrypt 80 und 443, beim internen Zertifikat nur 443; kein UDP):

   ```sh
   # ufw
   sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw status
   # firewalld
   sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload
   ```

   Cloud-Security-Group (Hetzner, AWS, Azure, GCP): eingehend TCP 80 und 443 von `0.0.0.0/0` bzw. `::/0` erlauben. Port 80 bleibt bei Let's Encrypt offen: Caddy braucht ihn für Ausstellung und Erneuerung (HTTP-01) und leitet sonst nur auf HTTPS um.
3. **Nicht öffnen:** 8787. Im HTTPS-Modus veröffentlicht der Server keinen Host-Port, im `--origin`-Modus bleibt er an `127.0.0.1`.
4. **Docker-Falle:** Von Docker veröffentlichte Ports umgehen `ufw`-Regeln, weil Docker eigene iptables-Ketten schreibt. Deshalb veröffentlicht nur Caddy 80/443. `ufw` schützt hier Host-Dienste, nicht die Ports von Containern. Wer 80/443 sperren will, tut das in der Security Group oder mit Regeln in der `DOCKER-USER`-Kette.
5. **IPv6:** Docker leitet IPv6-Clients ohne ip6tables-Unterstützung über den Userland-Proxy weiter. Alle IPv6-Clients erscheinen dann mit der Gateway-Adresse bei Caddy und teilen sich ein Limit pro Quelle.
6. **Prüfen:** Von einem anderen Rechner `curl -sS https://<host>/v1/info`. Beim internen Zertifikat `curl --insecure` nur für diesen Test, und nie mit einem Geheimnis.
7. **Zertifikat pro Host:** Shellherd merkt sich bestätigte Fingerabdrücke pro Hostname ohne Port (höchstens 16, der älteste fällt weg). Zwei Server mit unterschiedlichen internen Zertifikaten auf derselben IP und verschiedenen Ports ersetzen sich gegenseitig; Shellherd warnt dann bei jedem Wechsel.
8. **Bei ACME-Fehlern:** `docker compose -f <Ordner>/compose.yaml logs caddy`. Typische Ursachen: der DNS-Name zeigt woanders hin, Port 80 ist geschlossen, oder Let's Encrypt hat nach vielen Fehlversuchen ein Rate-Limit gesetzt.

## Docker Compose aus dem Checkout (Betrieb hinter Reverse-Proxy)

Aus dem Repository-Verzeichnis, mit Docker Engine und Compose v2:

```sh
export SHELLHERD_SERVER_ORIGIN=https://sync.example.home   # öffentliche Origin, siehe unten
docker compose -f server/compose.yaml build
docker compose -f server/compose.yaml run --rm server init
docker compose -f server/compose.yaml up -d
docker compose -f server/compose.yaml ps
curl --fail http://127.0.0.1:8787/v1/info
```

**`SHELLHERD_SERVER_ORIGIN` ist Pflicht** (Schema und Host, ohne Pfad, in
Kleinschreibung und ohne Standardport, mit oder ohne abschließenden Schrägstrich,
z. B. `https://sync.example.home`). Es ist die Adresse, unter der die Clients den
Server erreichen. Einschreibung, Sitzung und Widerruf sind an genau diese Origin
gebunden; der Server nimmt nie den Host-Header. Ohne den Wert startet `serve`
nicht, und Compose bricht schon beim Parsen ab (auch bei `build`). Die frühere
Variable `SHELLHERD_SERVER_PUBLIC_URL` wird abgelehnt. Klartext-`http://` ist nur
für Loopback und private Adressen zulässig (siehe „Privates Netz“).

**Einrichtungsreihenfolge (empfohlen):** (1) `init` (druckt genau eine Zeile: den
einmaligen Einrichtungscode), (2) `up -d`, (3) in Shellherd mit „Neuen Zugang anlegen“
und dem Einrichtungscode den ersten Zugang anlegen (Admin), (4) unter Einstellungen → Team
einen Einladungslink für weitere Personen erzeugen. Jede Person legt damit ihren eigenen
Zugang an; Anmeldecodes vom eigenen Gerät schreiben später weitere Geräte desselben Zugangs
ein. Bei Bedarf sperrt **`lock-enrollment`** die Einschreibung mit Passwort (Server kurz
stoppen, siehe „Einschreibung sperren“); Zugänge legt man dann weiter per Einrichtungscode
bzw. Einladungslink an. Solange mindestens ein Gerät eingeschrieben und die Einschreibung noch
mit Passwort offen ist, schreibt `serve` beim Start die Warnung `Warning: password enrollment
is open although devices are enrolled; run lock-enrollment to accept new devices only with
an enrollment code.`

`init` (gleichbedeutend `init --setup`) braucht kein Terminal und fragt nichts ab. Es legt
`users.json` und `server.json` an und gibt auf stdout genau eine Zeile aus, den
Einrichtungscode (`xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx`, 8 Gruppen aus 4 Hexzeichen). Der Code
gilt 24 Stunden und genau einmal; der Server speichert nur seinen SHA-256-Digest. Das
Passwort des ersten Zugangs wählt die App (sie schlägt eines mit 24 Zeichen vor, **mindestens
20 Zeichen**); es geht nie über die Kommandozeile und liegt auf dem Server nur als
scrypt-Hash. Ein erneutes `init` überschreibt keine bestehende Konfiguration.
Ein neuer Code, falls er abgelaufen ist (bei gestopptem Server):

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm -T server setup-code
docker compose -f server/compose.yaml up -d
```

Ausgabe: `Setup code (valid for 24 hours, single use): <code>`. Ein neuer Code ersetzt den
bisherigen. Das Vault-Passwort bleibt ein separates, ausschließlich lokal verwendetes
Geheimnis; kein Passwort steht in Kommandozeile, Compose-Datei oder Umgebungsvariable.

Das benannte Volume `server-data` enthält `/data/server.json` (Modus 0600 mit
Server-ID, Namespace und Einschreibemodus), `/data/users.json` (0600, Benutzer mit
gesalzenem scrypt-Hash, Rolle, Einladungslinks und Einrichtungscode als Digest) und
`/data/users/<namespace>/` (0700 je Benutzer, mit den verschlüsselten unveränderlichen Objekten
und `devices.json`, dem Geräteverzeichnis des Benutzers, siehe „Geräte“). Sitzungen
und Sitzungstoken sowie temporäre Geräte bleiben im RAM. Neustart verwirft
diese; Konto-Hashes, Vault-Versionen und persistente Geräte bleiben erhalten.

Der Container läuft als UID/GID 1000 ohne zusätzliche Capabilities, mit
schreibgeschütztem Root-Dateisystem und Ressourcenlimits. Neue benannte Volumes
übernehmen die vorbereiteten Verzeichnisrechte aus dem Image. Bei Bind-Mounts
müssen Besitzer UID 1000 und Verzeichnismodus 0700 vorher passen. Genau eine
Serverinstanz pro Datenvolume betreiben; keine horizontalen Replikate.

Voraussetzung ist Docker Engine ab Version 28 (direct routing: Pakete anderer
Rechner erreichen veröffentlichte Ports nicht an `127.0.0.1` vorbei). Lokale
Prozesse auf dem Host erreichen `127.0.0.1:8787` über das Gateway des Projektnetzes
und gelten damit als Proxy-Quelle (siehe „Limits pro Quelle“).

Der Host-Port ist auf `127.0.0.1` begrenzt. Für andere Rechner HTTPS über einen
Reverse-Proxy einrichten, etwa mit [Caddyfile.example](Caddyfile.example) und
einem eigenen Domainnamen. Den Proxy auf demselben Host betreiben, DNS und
Firewall für HTTPS konfigurieren. Der Serverport bleibt intern. Keine
öffentliche Klartext-Anmeldung, keine deaktivierte Zertifikatsprüfung.
Zugriffslogs sind im Beispiel ausgeschaltet; externe Proxy-/Monitoringdienste
dürfen keine Authorization-Header oder Request-Inhalte protokollieren.

`Caddyfile.example` setzt `read_body 10s`. Das setzt eine Mindestrate von etwa
100 KB/s für einen 1-MiB-Body voraus; langsamere Clients werden getrennt.

Podman: Das Dockerfile ist ein normales OCI-Buildrezept. Mit einer vorhandenen
Compose-Implementierung können dieselben Dateien verwendet werden. Eine
Podman-Freigabe muss gesondert mit der jeweiligen Installation geprüft werden.

## Hinter einem vorhandenen nginx

Läuft auf dem Host schon ein nginx (auch als Container mit Host-Netz) auf 80/443, bekommt Shellherd einen eigenen Port, hier 8443, und ein eigenes Zertifikat. Das Beispiel stammt aus einem echten Aufbau: ein nginx-Container mit Host-Netz, Server im `--origin`-Modus, selbstsigniertes Zertifikat. Vorlage: [nginx.example.conf](nginx.example.conf).

**1. Server im `--origin`-Modus.** Die Origin enthält den Port und ist genau die Adresse, die die Clients eintippen:

```sh
curl -fsSL https://github.com/pelmenipower/Shellherd/releases/latest/download/install-server.sh | bash -s -- --origin https://192.168.1.20:8443
```

Der Server lauscht dann nur auf `127.0.0.1:8787`. Der Installer gibt den Einrichtungscode aus.

**2. Zertifikat.** Ein selbstsigniertes Zertifikat braucht `subjectAltName` (Namen und IP-Adresse), sonst lehnen moderne Clients es ab. Zielverzeichnis ist das, das der nginx-Container unter `/etc/nginx/certs` sieht (Pfad anpassen):

```sh
umask 077
openssl req -x509 -newkey rsa:3072 -nodes -days 1095 -keyout shellherd.key -out shellherd.crt \
  -subj "/CN=sync.example.org" -addext "subjectAltName=DNS:sync.example.org,IP:192.168.1.20"
openssl x509 -in shellherd.crt -noout -fingerprint -sha256
```

Den Fingerabdruck notieren: Shellherd zeigt ihn beim ersten Verbinden, und du bestätigst ihn nur, wenn er genau übereinstimmt. Ein Zertifikat einer eigenen CA oder von Let's Encrypt geht ebenso; dann entfällt die Bestätigung.

**3. Block einbinden.** `nginx.example.conf` anpassen (`server_name`, Zertifikatspfade) und per `include` in der `http`-Ebene einbinden, nicht in einen fremden `server`-Block. Die Beispieldatei enthält:

- `gzip off;` **ist Pflicht.** Viele nginx-Installationen haben `gzip on;` global. Shellherd lehnt Antworten mit `Content-Encoding` ab und meldet dann, dass der Server nicht bestätigt werden konnte, bzw. den Fehlertext zu komprimierten Antworten. Hat dein nginx das Brotli-Modul, ergänze `brotli off;` (die Zeile im Beispiel ist auskommentiert, weil die Direktive ohne Modul unbekannt ist).
- Nur `location /v1/` wird weitergereicht, alles andere ergibt 404. `client_max_body_size 2m;` (Marge über dem 1-MiB-Objekt; der Server prüft selbst), Timeouts, `proxy_buffering off;`, `access_log off;` (keine Authorization-Header oder Pfade im Log).
- `proxy_set_header X-Forwarded-For $remote_addr;` setzt nur die Clientadresse und hängt nichts an. Das passt zu `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"`, das der Proxy-Modus setzt (siehe „Limits pro Quelle“). Kein `http2 on;`: Der Client spricht HTTP/1.1, und die Direktive braucht nginx ab 1.25.1.

**4. Konfiguration ändern, prüfen, neu laden.** Immer mit Sicherung, `nginx -t` vor dem Reload und Rückfall bei einem Fehler. **Ist `nginx.conf` als einzelne Datei in den Container eingehängt, bearbeite sie nicht mit `sed -i`:** `sed -i` legt eine neue Datei (neuer Inode) an, und der Container sieht weiter die alte. Schreibe stattdessen in dieselbe Datei zurück:

```sh
cd /pfad/zur/nginx-konfiguration
cp -p nginx.conf nginx.conf.bak
cp nginx.conf nginx.conf.new
# in nginx.conf.new im http { … }-Block eintragen:  include /etc/nginx/shellherd.conf;
# (ist nur nginx.conf eingehängt und kein Verzeichnis für Zusatzdateien, den Block aus der
#  Beispieldatei direkt in den http-Block kopieren; ein neuer Mount würde den Container ersetzen)
cat nginx.conf.new > nginx.conf
docker exec <nginx-container> nginx -t \
  && docker exec <nginx-container> nginx -s reload \
  || { cat nginx.conf.bak > nginx.conf; echo 'Fehler: Sicherung zurückgespielt, nginx unverändert'; }
```

Gilt dein nginx `conf.d/*.conf` schon als eingebunden, genügt es, die angepasste Datei dort abzulegen. Nach dem Rückfall `nginx -t` noch einmal ausführen, bevor du es erneut versuchst.

**5. Firewall.** Der Port 8443 muss eingehend offen sein. Ein nginx mit Host-Netz unterliegt den Host-Regeln, `ufw` greift also:

```sh
sudo ufw allow 8443/tcp && sudo ufw status
```

Cloud-Security-Group: TCP 8443 erlauben. 8787 bleibt zu.

**6. Prüfen.** Von einem anderen Rechner (`--insecure` nur für diesen Test, nie mit einem Geheimnis):

```sh
curl -sSI --insecure -H 'Accept-Encoding: gzip, br' https://192.168.1.20:8443/v1/info
```

Die Antwort muss `200` sein und darf **keinen** `content-encoding`-Header haben. Danach in Shellherd die Server-URL `https://192.168.1.20:8443/` eintragen, den Fingerabdruck vergleichen und den Einrichtungscode verwenden. Shellherd merkt sich Fingerabdrücke pro Hostname ohne Port (siehe „Firewall und Netz“, Punkt 7).

## Mehrere Benutzer

Ab Shellherd 0.41 hat ein Server mehrere Benutzer. Jeder Benutzer hat einen eigenen, getrennten Speicherbereich mit eigenen Objekten, eigenem Geräteverzeichnis, eigenen Anmeldecodes und eigenem Rendezvous; der Server sieht weiter nur verschlüsselte Daten. Die Trennung setzt der Server über die Sitzung durch (ein Gerät kann nur in genau einem Benutzer aktiv sein). Wer nur einen Zugang braucht, merkt von alledem nichts.

- **Rollen:** `admin` und `member`. Der erste Zugang (Einrichtungscode) und ein migriertes Konto sind Admin. Admins verwalten in Shellherd unter Einstellungen → Team Benutzer und Einladungslinks. Der Server prüft die Rolle bei jeder Admin-Anfrage mit einer signierten Anfrage; die App-Oberfläche ist nur Komfort.
- **Zugang anlegen:** Der Einrichtungscode legt genau einen Zugang an (den ersten, Admin). Weitere Personen legen ihren Zugang über einen **Einladungslink** an, den ein Admin erzeugt. Der Benutzername folgt `^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$` und ist ohne Beachtung der Groß-/Kleinschreibung eindeutig. Das Passwort hat 20 bis 1024 Zeichen; die App schlägt eines vor.
- **Einladungslink:** `shellherd://join?server=<origin>&code=<32 Hex>[&cert=<Fingerabdruck>]`. Er gilt 1 bis 30 Tage (Standard 7), optional mit Höchstzahl 1 bis 100 Beitritten, ist widerrufbar, und der Admin sieht, wer beigetreten ist. Das Geheimnis (128 Bit) speichert der Server nur als SHA-256-Digest. Es geht nur im JSON-Body von `POST /v1/users` an den Server, nie in einen Pfad, eine Query oder ein Log. Der Link ist ein Teilformat, keine HTTP-URL; teile ihn nur intern, denn wer ihn besitzt, kann Zugänge anlegen, solange er gilt. Der enthaltene Fingerabdruck ersetzt nur den Vergleich beim ersten Verbinden; bestätigt wird in Shellherd weiterhin per Klick.
- **Sperren und Entfernen:** Ein gesperrter Zugang verliert sofort alle Sitzungen, offene Anmeldecodes und die Einladungslinks (bei Admins). `POST /v1/session` antwortet 403, Passwort und Anmeldecode 401; Geräte und Daten bleiben und kommen mit dem Entsperren zurück. Beim Entfernen wird der Speicherbereich gelöscht. Der letzte aktive Admin und der eigene Zugang lassen sich nicht sperren oder entfernen.
- **Limits je Benutzer:** 100 Objekte, 32 MiB, 16 aktive persistente Geräte (plus 8 temporäre). Je Server höchstens 100 Benutzer, 8 offene Einladungslinks (höchstens 32 insgesamt, ältere geschlossene fallen weg), 100 Beitritte je Link. Das Fenster für falsche Passwörter gilt je angegebenem Benutzernamen (10 je 10 Minuten, auch für unbekannte Namen, damit sich nicht ablesen lässt, welche Namen existieren) und global 60 je 10 Minuten (siehe „Limits pro Quelle“).

### Migration vom Einzelkonto

Ein Server vor 0.41 mit einem Konto wird beim ersten Start des neuen Images automatisch migriert; es ist nichts zu tun, außer eine Sicherung des Volumes anzulegen. Das alte Konto wird Admin, behält Benutzernamen und Passwort, Geräte und Daten. Es gibt keine neue Einschreibung, und alte Clients arbeiten für diesen Zugang unverändert.

Ablauf (jeder Schritt prüft seinen Vorzustand und ist wiederholbar, ein Abbruch mittendrin heilt beim nächsten Start):

1. `users.json` wird aus dem `account` der alten `server.json` angelegt (Rolle `admin`, `createdVia: migrated`).
2. `objects/` wird zu `users/<namespace>/` verschoben (ein `rename`, byte-gleiche Dateien, `devices.json` bleibt gültig).
3. `server.json.pre-users` wird als Kopie der alten `server.json` geschrieben (0600, wird nie automatisch gelöscht), danach verliert `server.json` die Schlüssel `account` und `passwordPolicy`.

Der Server **bricht den Start ab**, statt zu raten, wenn `objects/` und `users/<namespace>/` beide existieren (ein älterer Server lief nach der Migration: `objects/` in eine Sicherung verschieben und neu starten) oder wenn `users.json` fehlt und `server.json` kein `account` hat (Sicherung zurückspielen oder `init` ausführen). Hatte das Konto ein Passwort aus der Zeit vor H3.1 (ohne `passwordPolicy`), warnt der Start je Konto: `Warning: account "<u>" predates the H3.1 password policy; its password may be shorter than 20 characters. Run rotate-password <u>.` Die Datei `initial-password.txt` einer Altinstallation löscht der Server weiter nach der ersten Geräteeinschreibung des migrierten Admins; der Installer gibt keinen Befehl zum Lesen mehr aus (bei Bedarf `setup-code`).

**Rückweg** (nur sinnvoll, solange keine weiteren Benutzer angelegt wurden; deren Daten kennt der alte Server nicht). Server stoppen, Volume sichern, dann in einem Einmal-Container:

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm --entrypoint sh server -c \
  'cd /data && cp server.json.pre-users server.json && mv users/* objects && rmdir users && rm users.json'
```

`users/*` ist dann der einzige Benutzerordner (der Namespace des Altkontos); passt das nicht, den Ordner einzeln mit `mv users/<namespace> objects` verschieben. Danach das alte Image starten. Es gilt wieder das Passwort aus der Sicherung `server.json.pre-users`; ein danach mit `rotate-password` gesetztes Passwort ist weg.

### Kompatibilität

Allgemeine Regeln (Server bleibt rückwärts offen, Fähigkeiten über `/v1/info`, Bruchverfahren): [docs/compatibility.md](../docs/compatibility.md).

- **Clients ab 0.41** werden für alle neuen Zugänge, den Einrichtungscode und den Einladungslink gebraucht. Ältere Clients funktionieren weiter für den migrierten Admin (und für Konten, die vor der Migration bestanden). Ein gesperrter Zugang erscheint dort als Verbindungsfehler.
- **Neuer Client, alter Server:** Fehlt `users` in `/v1/info`, blendet Shellherd „Neuen Zugang anlegen“ und den Tab „Team“ aus; die Anmeldung mit Benutzername und Passwort bleibt.
- `GET /v1/devices` und `/v1/info` haben nur zusätzliche Felder (`users`, `setupOpen`); bestehende Schlüssel sind unverändert.
- **Ab 0.46:** `/v1/info` hat zusätzlich `clientVersion: true` und, falls gesetzt, `minClient`; die Sitzungsantwort (`POST /v1/session`) hat `serverVersion`. Die App sendet bei jeder Anfrage außer `GET /v1/info` den Header `X-Shellherd-Client: x.y.z`. Der Proxy reicht ihn unverändert durch (keine Konfiguration nötig). Eine neue App meldet einen Server, dem eine Fähigkeit fehlt, mit der nötigen Image-Version (ab 0.34.0 gibt es alle vier Fähigkeiten), und zwar vor jeder Kontoanfrage.

### Mindestversion der App

Ein Server kann verlangen, dass die App mindestens eine Version hat, etwa nach der Ankündigung eines Bruchs im Team. Setze `SHELLHERD_SERVER_MIN_CLIENT=0.46.0` in eine Datei `.env` neben `compose.yaml` und starte den Server neu (`docker compose up -d`). Die Datei `shellherd-server.conf` nimmt diese Variable nicht auf. Die Compose-Dateien geben den Wert aus der `.env` an den Container weiter; der Installer schreibt `compose.yaml` bei jedem Lauf neu, die `.env` bleibt dabei unberührt. Ein leerer Wert gilt als nicht gesetzt. Beim Start nennt der Server die Zeile „Clients older than 0.46.0 are refused (426).“

Ältere Apps erhalten dann die Antwort 426 und melden „Dieser Server verlangt Shellherd 0.46.0 oder neuer“. Apps vor 0.46 senden keine Version und gelten als 0.45.0; sie sehen nur einen Verbindungsfehler. Ein Wert unter 0.46.0 wirkt auf sie nicht. Nur `GET /v1/info` und `GET /v1/challenge` sind von der Prüfung ausgenommen; die Ablehnung kostet nur die bereits genommenen Rate-Limit-Budgets (je Quelle und global), zählt nie als Fehlversuch und löst keinen Backoff aus. Die Antwort 426 nennt nur die verlangte Mindestversion, nie die Version des Servers.

Der Header `X-Shellherd-Client` wird vom Proxy unverändert durchgereicht; Shellherd und die mitgelieferten Proxy-Beispiele protokollieren ihn nicht. Er ist nicht signiert und keine Sicherheitsgrenze, sondern nur eine Hilfe für eine verständliche Meldung.

## Limits pro Quelle

Der Server begrenzt Anfragen, Einschreibungen, Sitzungen und Verbindungen pro
Quelladresse (IPv6 je /64) und bremst fehlgeschlagene Passwort- und
Signaturprüfungen mit wachsendem Backoff (Antwort 429 mit `retry-after`).
Einzelne Budgets pro Minute und Quelle: `challenge` 30 (`GET /v1/challenge`),
`enroll` wie `login` (`POST /v1/devices` und `POST /v1/users`), `session` 20 (`POST /v1/session`).
Zusätzlich gilt `deviceWrites` 60 pro Minute und Gerät für `PUT` und `DELETE`
(auch der Widerruf `DELETE /v1/devices/<id>`) auf Vault-Objekten und Geräten.

- **Sitzungs-Backoff:** Die ersten 10 fehlgeschlagenen Sitzungs- oder
  Widerrufsnachweise einer Quelle sind frei, danach wächst die Sperre bis 60
  Sekunden. Er ist vom Passwort-Backoff getrennt.
- **Passwort-Backoff je Quelle:** Ab dem dritten Fehlschlag in Folge 1, 2, 4 … bis
  60 Sekunden.
- **Passwortsperre je Benutzername:** Höchstens 10 falsche Passwörter je
  angegebenem Benutzernamen und festem Fenster von 10 Minuten, danach 429 bis
  zum Fensterende. Sie gilt für **jeden** übergebenen Namen, ob er existiert
  oder nicht, damit sich an der Antwort nicht ablesen lässt, welche Namen es gibt.
  Auch unbekannte und gesperrte Zugänge kosten genau eine scrypt-Rechnung und
  antworten identisch mit 401.
- **Globale Passwortsperre:** Höchstens 60 falsche Passwörter (nur echte
  Fehlvergleiche, keine fehlerhaften Requests) je festem Fenster von 10 Minuten.
  Danach antwortet der Server **allen** Quellen mit 429 bis zum Fensterende,
  bevor er scrypt rechnet. Der Zähler liegt nur im RAM: Ein Neustart hebt die
  Sperre auf. Das heißt auch, dass jemand mit 60 Requests je 10 Minuten andere an
  der Neueinschreibung mit Passwort hindern kann. Bereits eingeschriebene Geräte
  sind nicht betroffen. Die Reihenfolge vor scrypt: Backoff je Quelle, Fenster je
  Name, globales Fenster, höchstens ein scrypt gleichzeitig (sonst 429 mit
  `retry-after: 1`).
- **Einrichtungscode und Einladungslink** (`POST /v1/users`) rechnen scrypt erst
  nach einem gültigen Geheimnis. Fehlversuche zählen für Budget und Sitzungs-Backoff
  der Quelle, nie für die Passwortsperre.
- **Challenges** sind zustandslos: Die Nonce enthält Zeitstempel und eine
  HMAC-Signatur mit einem Schlüssel, der nur im RAM des Prozesses liegt. Sie gilt
  30 Sekunden und genau einmal. Verbrauchte Nonces merkt sich der Server bis zum
  Ablauf (höchstens 4096; ist die Menge voll und noch gültig, antwortet der
  einlösende Request mit 429, es wird nie eine verbrauchte Nonce verdrängt). Es
  gibt keine Deckel für ausgegebene Challenges mehr.
- **Sitzungen:** höchstens 4 je Gerät (die älteste fällt weg), 16 je Benutzer und 512 insgesamt (sonst 429).
- **Verbindungen und Nebenläufigkeit:** höchstens 256 gleichzeitige Verbindungen,
  Header-Frist 5 s, Request-Frist 15 s, Header höchstens 8 KiB. Bodies von
  `POST /v1/devices` und `POST /v1/session` müssen binnen 3 Sekunden vollständig
  sein, sonst wird die Verbindung geschlossen (zählt als Fehlversuch). Je Quelle
  laufen höchstens 4 Anfragen gleichzeitig (`concurrentPerSource`, sonst 429 mit
  `retry-after: 1`). Das gilt auch hinter dem Proxy. Direkt (ohne Proxy) gilt
  zusätzlich höchstens 8 offene Verbindungen je Adresse (`connectionsPerSource`).

**Proxy.** Hinter dem Proxy auf dem Host erscheinen Clients im Container als
Adresse des Docker-Gateways (nicht `127.0.0.1`), also als eine einzige Quelle.
`compose.yaml` legt deshalb ein festes Projektnetz `172.31.87.0/24` mit dem
Gateway `172.31.87.1` an und setzt `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"`.
Die Variable nimmt eine kommagetrennte Liste von IPv4-/IPv6-Adressen mit optionalem
`/Präfix`. Der Server wertet das letzte Element von `X-Forwarded-For` nur aus,
wenn die Socket-Adresse des Gegenübers in der Liste liegt (IPv4-mapped-Adressen
zählen als IPv4). Von anderen Gegenübern ignoriert er den Header und schreibt
einmal `Ignoring X-Forwarded-For from untrusted peer <adresse>` nach stderr (Hinweis
auf eine falsche Konfiguration). Abgelehnt werden `1`, `true`, leere Einträge,
Zonen-IDs, Präfix 0, zu lange Präfixe und gesetzte Host-Bits. Der alte Wert `1`
führt zu einem Startfehler mit Hinweis. Das ist nur sicher, solange der Port wie
vorgegeben auf `127.0.0.1` gebunden ist und ausschließlich der Proxy ihn erreicht.
Die Variable entfernen, wenn der Server direkt ohne Proxy betrieben wird (etwa nur
im WireGuard-Netz, siehe „Privates Netz“); sonst könnten Clients ihre Quelle per
Header fälschen. Ohne lokalen TCP-Port (Unix-Socket, siehe „Unix-Socket hinter Caddy“)
können nur noch Prozesse mit Zugriff auf den Socket (Gruppe des Proxys, root) den Header setzen.

Optional und außerhalb dieses Repos kann fail2ban wiederholte 429-Antworten oder
Fehlanmeldungen auf Firewall-Ebene sperren. Gegen verteilte Floods hilft nur ein
privates Netz (Tailscale/WireGuard), siehe nächster Abschnitt.

## Geräte

Seit Härtung H3 meldet sich kein Client mehr mit dem Serverpasswort an. Das
Passwort dient nur noch der **Einschreibung** eines Geräts und geht genau einmal
je Gerät über die Leitung (TLS oder Tunnel). Danach weist sich das Gerät mit
seinem Ed25519-Schlüssel aus. `POST /v1/login` gibt es nicht mehr (404).
`/v1/info` meldet `authentication: "enrolled-device"`, `deviceSessions: true`,
`objectFormat: "sync-object"` und seit H4 `invites: true`, `objectEpochs: true` sowie
`enrollment`. Clients und Server der Vorstufe H2 lehnen sich
gegenseitig sichtbar ab (`unavailable`); es gibt keinen Rückfall. Alle Geräte
und der Server werden gemeinsam aktualisiert.

**Geräte gehören zu einem Benutzer (ab 0.41).** Jeder Benutzer hat sein eigenes Geräteverzeichnis (`users/<namespace>/devices.json`). Eine Geräte-ID ist serverweit in höchstens einem Benutzer aktiv: Dasselbe Gerät kann nicht in einem zweiten Zugang stehen (`POST /v1/devices` ergibt 409, `POST /v1/users` 412). `GET /v1/devices` zeigt nur die eigenen Geräte, `DELETE /v1/devices/<id>` auf ein fremdes Gerät ergibt 404, Anmeldecodes und Rendezvous gelten je Benutzer. Die Sitzung findet ihren Benutzer über die aktive Geräte-ID. Alles Weitere in diesem Abschnitt gilt unverändert je Benutzer.

**Einschreiben mit Passwort.** `POST /v1/devices` mit Benutzername, Passwort und einem
selbstsignierten Einschreibedokument. Es bindet Signaturschlüssel, Noise-Schlüssel
(X25519) und Gerätenamen an die Geräte-ID (SHA-256 des X25519-Schlüssels) und
wird nur mit korrektem Serverpasswort angenommen. Die Antwort enthält keinen
Token. Dieselbe Einschreibung ist idempotent und hebt einen Widerruf auf. Dieselbe
ID mit anderen Schlüsseln ergibt immer 409. Das Dokument beweist den Besitz des
Signaturschlüssels, nicht des X25519-Schlüssels; ein Passwortbesitzer kann also
eine fremde, noch nicht eingeschriebene ID belegen (sichtbar in der Liste, das
echte Gerät erhält dann 409).

**Einschreiben mit Anmeldecode (H4).** Ein bereits eingeschriebenes Gerät erzeugt
einen Anmeldecode (16 Zufallsbytes, 32 Hex-Zeichen). Aus ihm leitet es per HKDF zwei
getrennte Werte ab: das `enrollSecret` für den Server (gebunden an Server-ID,
Namespace und Origin) und den Schlüssel einer Einladungs-Keybox mit dem aktuellen
Sync-Schlüssel. Der Server sieht nur das `enrollSecret` und kann die Keybox nicht
öffnen. `POST /v1/invites` (mit Token **und** signierten `x-shellherd-*`-Headern über
den Body-Digest, Body `{secret, object}`, höchstens 4 KiB) legt eine Einladung an:
Der Server hält nur `sha256(secret)`, den Aussteller und die ID der Keybox **im RAM**.
Sie gilt zehn Minuten und genau einmal (`201 {expiresAt}`); höchstens 4 offene je
Aussteller und 16 insgesamt (sonst 429), Budget 10 je Minute und Gerät. `object`
muss eine `keybox`-Hülle sein, die zum Zeitpunkt des Requests im Konto liegt (sonst
400). Das neue Gerät schreibt sich mit `POST /v1/devices` und dem Body
`{enrollment, invite[, ephemeral]}` ein (`invite` ist das `enrollSecret`); die Antwort
enthält zusätzlich den Kontonamen (`{device, username}`). Der Server vergleicht
`sha256(invite)` in konstanter Zeit mit allen offenen Einladungen. Ein Treffer ist
**immer verbraucht**, auch wenn das Einschreiben danach scheitert (409, 429). Ein
Fehlschlag zählt als fehlgeschlagene Sitzungsanmeldung (Backoff), nie für die
Passwortsperre. Der Roster-Eintrag trägt `enrolledBy` (Aussteller, `null` bei
Passwort), und die App zeigt es in der Geräteliste. Wird ein Aussteller widerrufen,
verfallen seine offenen Einladungen und ihre Keyboxen werden gelöscht. Eine
Einladungs-Keybox löscht der Server spätestens zu `max(Ablauf, Verbrauch + 10 min)`;
nach einem Neustart vergisst er die Löschpflicht, dann räumt der Aussteller beim
nächsten Abgleich (nach 20 Minuten) oder die Rotation auf.

**Einschreibung sperren (`lock-enrollment`).** Mit `server.json` `enrollment:
"invite-only"` lehnt der Server eine Einschreibung mit Passwort mit **403** ab,
**bevor** das Passwort geprüft wird (kein scrypt, keine Zählung, keine Sperre); die
Einschreibung per Anmeldecode läuft weiter. Gesetzt wird der Schalter nur offline
und nur bei gestopptem Server:

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm server lock-enrollment
docker compose -f server/compose.yaml up -d
```

`unlock-enrollment` stellt `"password"` wieder her. `init` setzt den Schalter nicht,
`rotate-password` ändert ihn nicht. `/v1/info`
meldet `enrollment: "password" | "invite-only"`. Die Sperre betrifft nur die Passwortform
von `POST /v1/devices` (zusätzliche Geräte eines Zugangs); neue Zugänge entstehen weiter
über Einrichtungscode oder Einladungslink. Wer **alle** Geräte seines Zugangs verliert, ruft
`unlock-enrollment` auf, schreibt ein Gerät mit dem Passwort ein und sperrt wieder;
für den Inhalt braucht er weiter den Wiederherstellungscode.

**Origin-Bindung.** Einschreibedokument (`shellherd-device-enrollment-v2`, 8
Elemente), Sitzungsnachweis (`shellherd-device-session-v2`) und Widerrufs- und Einladungsnachweis
(`shellherd-device-request-v4`, zusätzlich mit dem SHA-256 des Request-Bodys) enthalten die Origin des Servers. Der Server
vergleicht nur mit `SHELLHERD_SERVER_ORIGIN`. Ein Nachweis, den ein Gerät für
einen anderen Server mit gleicher Server-ID und gleichem Namespace signiert hat,
wird abgelehnt. `/v1/info` meldet die Origin im Feld `origin`; Clients brechen ab,
wenn sie nicht der Adresse entspricht, unter der sie den Server erreicht haben.

**Gerätenamen.** 1 bis 64 Zeichen (Codepoints, NFC): Buchstaben, Ziffern,
Leerzeichen und `- _ . , ( ) '`. Keine Folge von 8 oder mehr Zeichen aus 0–9 und
a–f, auch nicht durch Leerzeichen oder Trennzeichen getrennt, in Vollbreite oder mit
kyrillischen/griechischen Lookalikes, denn sie sähe wie ein Prüfcode aus.

**Signierte Sitzung.** `GET /v1/challenge` liefert eine einmalige Nonce (30
Sekunden). `POST /v1/session` mit `{device, nonce, signature}` prüft die
Signatur gegen das Geräteverzeichnis und gibt einen Token zurück, der wie bisher
15 Minuten gilt (`POST /v1/refresh` bis 12 Stunden). Die Nonce ist nach dem
Versuch verbraucht, auch bei falscher Signatur. Ein Fehlschlag zählt als
fehlgeschlagene Anmeldung (Backoff). Der Token gehört zu genau einem Gerät;
jeder Request prüft, ob das Gerät noch aktiv ist. Ein Token ist weiterhin ein
Inhaberausweis für seine Laufzeit.

**Liste und Widerruf.** `GET /v1/devices` (mit Token) liefert alle Einträge
(Id, Name, Signaturschlüssel, `enrolledAt`, `enrolledBy`, `revokedAt`, `ephemeral`) und
markiert das eigene Gerät mit `self`. `DELETE /v1/devices/<id>` widerruft ein
Gerät. Der Request trägt zusätzlich zum Token eine Gerätesignatur über Methode,
Pfad, frische Nonce und den Digest des (leeren) Bodys (Header `x-shellherd-device`, `x-shellherd-nonce`,
`x-shellherd-signature`), damit ein gestohlener Token niemanden aussperren kann.
Der Widerruf löscht sofort alle Sitzungen und die Rendezvous-Präsenz des Geräts.
Der Eintrag bleibt als widerrufen erhalten, damit alte Versionen zuordenbar
bleiben. Eine bestehende direkte WebRTC-Verbindung zwischen zwei Geräten läuft
nach einem Widerruf weiter. Ein widerrufenes Gerät behält den Sync-Schlüssel und
seine lokalen Daten; der Widerruf verhindert neue Downloads und Uploads, kein
Lesen bereits geladener Daten. Neue Daten schützt erst **„Sync-Schlüssel erneuern“**
in der App (Schlüsselepoche, siehe unten): Danach liest das entfernte Gerät nichts
Neues mehr.

**Temporäre Geräte.** Ohne OS-Schlüsselablage hält der Client seine Identität nur
im RAM und schreibt sich mit `ephemeral: true` ein. Der Server hält solche Geräte
ausschließlich im RAM. Sie erscheinen in der Liste als temporär, verfallen 12
Stunden nach der letzten Sitzung und sind nach einem Neustart weg. Sind alle 8
Plätze belegt, verdrängt eine neue temporäre Einschreibung das temporäre Gerät
mit der ältesten Sitzung ohne aktive Sitzung; gibt es keines, antwortet der
Server mit 429.

**Grenzen.** Höchstens 16 aktive persistente Geräte (sonst 429) und höchstens 64
Einträge in `devices.json` einschließlich widerrufener. Bei vollem Verzeichnis
fällt der am längsten widerrufene Eintrag weg, gibt es keinen, kommt 429. Dazu
höchstens 8 temporäre Geräte im RAM. `devices.json` ist höchstens 64 KiB groß.

**Roster v3.** `devices.json` trägt seit H4 `version: 3` und je Eintrag `enrolledBy`.
Eine v2-Datei liest der Server, setzt `enrolledBy: null` und legt sie beim nächsten
Schreiben als v3 ab; Geräte müssen sich nicht neu einschreiben.

**Passwortwechsel ist kein Widerruf.** `rotate-password <benutzer>` ändert nur, wer sich
in diesem Zugang einschreiben darf. Bereits eingeschriebene Geräte und ihre Sitzungen bleiben
unberührt; ein Widerruf ist eine eigene Aktion. Wer das Passwort eines Zugangs kennt,
kann ein neues Gerät einschreiben und danach alle anderen Geräte dieses Zugangs widerrufen.
Ausweg: `rotate-password` ausführen und die rechtmäßigen Geräte neu einschreiben.

**Alte H2-Objekte.** Vault-Objekte im Format `terminus-encrypted-vault` bleiben
auf der Platte lesbar, der Server startet damit. Ein `PUT` in diesem Format wird
mit 400 abgelehnt, ein `GET` liefert sie weiter. Neue Clients behandeln sie als
fremd. Vor dem Umstieg das Konto leeren oder danach einmal im Sync-Dialog
„Fremde Objekte entfernen“ ausführen. Der erste Abgleich legt eine
Wiederherstellungs-Keybox und neue Versionen im Format `shellherd-sync-object`
an; ein alter lokaler Sync-Zustand (`.sync-state` v1) muss gelöscht werden.

**Objekte und Schlüsselepochen (H4).** Die Hülle ist `shellherd-sync-object` in
**Version 2** mit dem Feld `epoch` (ganze Zahl 1 bis 1 000 000; Schlüssel in der Reihenfolge
`format, version, kind, epoch, cipher, payload`). Objekte der Hülle Version 1 bleiben auf
der Platte lesbar (der Server startet, `GET` liefert sie), ein `PUT` gibt 400, und der Client
zählt sie als Altformat. Die Epoche zählt Schlüsselwechsel: „Sync-Schlüssel erneuern“
legt einen neuen Schlüssel an, lädt Wurzel und Keybox der Epoche `e + 1` hoch und entfernt
die Objekte der alten Epoche. Der Server sieht die Epochenzahl, sonst bleibt er „dumm“:
Er prüft nur die Hülle, nie den Inhalt. Eine alte Serverkopie samt altem Code liest die
**alten** Daten weiter (unvermeidbar); neue Daten liest sie nicht.

## Unix-Socket hinter Caddy

Mit `SHELLHERD_SERVER_SOCKET=/run/shellherd/server.sock` lauscht der Server nicht auf TCP,
sondern auf einem Unix-Socket (Modus 0660). Dann erreicht kein beliebiger lokaler Prozess den Server über
`127.0.0.1:8787`; `X-Forwarded-For` setzen können nur Prozesse mit Zugriff auf den
Socket (Gruppe des Proxys, root).
Hinter dem Socket ist jede Verbindung der Proxy: Der Header zählt immer, das
Verbindungslimit je Quelle entfällt. `SHELLHERD_SERVER_PORT`, `_HOST` und
`_TRUSTED_PROXY` werden dabei **ignoriert** (das Image setzt sie fest); der Server schreibt
eine Hinweiszeile statt eines Startfehlers. Der Healthcheck des Images prüft Socket und
TCP. Ein altes, verwaistes Socket-File ersetzt der Start.

Der Standard bleibt TCP auf `127.0.0.1:8787`. Der Socket-Betrieb ist ein Override mit
Caddy auf dem Host:

```sh
sudo install -d -o 1000 -g caddy -m 2750 /run/shellherd
export SHELLHERD_SERVER_ORIGIN=https://sync.example.home
docker compose -f server/compose.yaml -f server/compose.socket.yaml up -d
```

`compose.socket.yaml` setzt die Variable, entfernt die Port-Veröffentlichung und bindet
`/run/shellherd` ein. Im Caddyfile steht statt `reverse_proxy 127.0.0.1:8787` die Zeile
`reverse_proxy unix//run/shellherd/server.sock` (Alternative in
[Caddyfile.example](Caddyfile.example)); Caddy läuft als Gruppe `caddy` und liest den Socket
über die Gruppenrechte. Lokal ohne Container genügt `SHELLHERD_SERVER_SOCKET` in der Umgebung.

## Privates Netz

Ein privates Netz nimmt den Server aus dem öffentlichen Internet. Dann erreichen
nur Mitglieder des Netzes den Port. Zwei Wege, in dieser Reihenfolge empfohlen:

### Tailscale `serve` (zuerst)

Der Port bleibt wie in `compose.yaml` an `127.0.0.1` gebunden, `TRUSTED_PROXY`
(Gateway des Projektnetzes) bleibt gesetzt, `SHELLHERD_SERVER_ORIGIN` ist die
`https://<host>.<tailnet>.ts.net`-Adresse. `tailscale serve` übernimmt TLS (Tailnet-Zertifikat) und leitet
lokal weiter:

```sh
tailscale serve --bg 8787
```

Die Server-URL für die Clients ist dann `https://<host>.<tailnet>.ts.net/`; die
Option „Privates Netz“ ist dafür nicht nötig. Annahme, noch im Lab einmal real
zu prüfen: `tailscale serve` setzt `X-Forwarded-For`, so dass die Limits pro
Quelle je Tailnet-Gerät greifen. Ohne diesen Header erscheinen alle Clients als
eine Quelle. Kein `tailscale funnel`, denn das würde den Server öffentlich machen.

### WireGuard

Der Server lauscht ausschließlich auf der WireGuard-Adresse des Hosts und
verwendet kein TLS. Verschlüsselung und Peer-Authentifizierung übernimmt der
Tunnel. Dafür dient die eigenständige Datei `compose.wireguard.yaml`. Sie ist
keine Override-Datei, denn Compose hängt `ports` nur an und behielte
`127.0.0.1` und den Proxy-Modus. Sie enthält dieselben Härtungen wie
`compose.yaml` (schreibgeschütztes Root-Dateisystem, `cap_drop: [ALL]`,
`no-new-privileges`, Limits, Volume), aber **kein** `TRUSTED_PROXY`:

```sh
export SHELLHERD_BIND_ADDR=10.8.0.1   # WireGuard-Adresse des Hosts
export SHELLHERD_SERVER_ORIGIN=http://10.8.0.1:8787   # so erreichen die Clients den Server
docker compose -f server/compose.wireguard.yaml build
docker compose -f server/compose.wireguard.yaml run --rm server init
docker compose -f server/compose.wireguard.yaml up -d
curl --fail http://10.8.0.1:8787/v1/info
```

`SHELLHERD_BIND_ADDR` und `SHELLHERD_SERVER_ORIGIN` sind Pflicht; ohne Wert bricht
Compose ab. Beide Dateien
verwenden denselben Projektnamen und damit dasselbe Volume `server-data`. Nicht
beide Varianten gleichzeitig starten (genau eine Instanz pro Datenvolume).
Hinweise:

- Das WireGuard-Interface muss vor Docker aktiv sein, sonst scheitert der Start
  mit `cannot assign requested address`. Unter systemd `wg-quick@…` vor
  `docker.service` ordnen; `restart: unless-stopped` ersetzt das nicht sicher.
- Die Quelladresse bleibt mit iptables-DNAT erhalten, die Limits pro Quelle
  greifen dann je Tunnel-IP. Mit dem Userland-Proxy von Docker ist das nicht
  der Fall und alle Clients wären eine Quelle. Im Lab prüfen.
- Kein `TRUSTED_PROXY`, kein Reverse-Proxy davor.
- Im Desktop-Client die Option „Privates Netz“ aktivieren. Nur dann akzeptiert
  er `http://` zu einer numerischen privaten Adresse (`10/8`, `172.16/12`,
  `192.168/16`, `100.64/10`, IPv6 `fc00::/7`). Namen, `169.254/16`, Link-Local
  und öffentliche Adressen bleiben abgelehnt.
- Klartext-HTTP im Tunnel ist nur so vertrauenswürdig wie der Tunnel. Die
  Fernsteuerungskanäle sind zusätzlich Ende-zu-Ende verschlüsselt.

## Image aktualisieren

Das Dockerfile pinnt das Basisimage per Digest. Zum Erneuern den Digest des
Tags `node:22-bookworm-slim` auflösen (`docker buildx imagetools inspect
node:22-bookworm-slim`), in der `FROM`-Zeile und im Kommentar darüber (Tag,
Datum) ersetzen, neu bauen und `node scripts/check-server-container.mjs`
ausführen. Danach `docker compose -f server/compose.yaml up -d --build`.

Ab 0.46 gehören `src/shared/version-compare.mjs` und `package.json` (Server-Version für die Sitzungsantwort) zum Image; das Dockerfile kopiert beide. Eine gesetzte Mindestversion der App (Abschnitt „Mindestversion der App“) bleibt beim Aktualisieren erhalten, weil sie in der `.env` steht. Meldet eine neue App „Dieser Server ist zu alt“, erneuere das Image mit `install-server.sh` oder wie oben.

**Veröffentlichtes Image.** Jedes Release veröffentlicht das Image `ghcr.io/pelmenipower/shellherd-server` mit den Tags `v<version>` und `latest`. Den Digest nennt `server-image.txt` im Release. Prüfen:

```sh
cosign verify ghcr.io/pelmenipower/shellherd-server@<digest> --certificate-identity https://github.com/pelmenipower/Shellherd/.github/workflows/release.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Maintainer: Nach dem ersten Release das GHCR-Paket einmalig auf „public“ stellen und mit dem Repository verknüpfen; der Workflow kann das nicht. Bis dahin bleibt das Release ein Entwurf (Step „Check anonymous access to the server image“); danach den Job `publish` erneut starten.

## Lokal ohne Container

```sh
node server/main.mjs init          # druckt den einmaligen Einrichtungscode
node server/main.mjs serve
```

`init` fragt nichts ab und nimmt nie ein Passwort entgegen; das erste Konto entsteht in Shellherd mit dem Einrichtungscode.

Standard: privates `./server-data`, Listener `127.0.0.1:8787`. Umgebungsvariablen:

| Variable | Bedeutung |
| --- | --- |
| `SHELLHERD_SERVER_ORIGIN` | **Pflicht** für `serve`: öffentliche Origin (siehe oben) |
| `SHELLHERD_SERVER_TRUSTED_PROXY` | Optional: Adresse(n)/CIDR des Proxys (siehe „Limits pro Quelle“) |
| `SHELLHERD_SERVER_DATA` | Datenverzeichnis, Standard `./server-data` |
| `SHELLHERD_SERVER_PORT` | Port, Standard 8787 |
| `SHELLHERD_SERVER_HOST` | Listener-Adresse (`127.0.0.1` oder `0.0.0.0`) |
| `SHELLHERD_SERVER_SOCKET` | Optional: absoluter Pfad eines Unix-Sockets statt TCP (siehe „Unix-Socket hinter Caddy“) |

`SHELLHERD_SERVER_PUBLIC_URL` gibt es nicht mehr (Startfehler mit Hinweis).
Fehler in der Konfiguration meldet der Server mit einem konkreten Hinweis.
Im Image ist der Listener `0.0.0.0`, damit das Container-Portmapping funktioniert.

Funktionsnachweis mit zwei synthetischen Clients und simulierter Zustimmung:

```sh
node server/smoke.mjs
npx vitest run scripts/sync-prototype --maxWorkers=2
```

Der Smoke-Test startet einen echten lokalen Server, verwendet eine temporäre
private Konfiguration und löscht seine Testdaten anschließend. Er ersetzt keinen
Test der Fernsteuerung oder einen Sicherheitstest durch unabhängige Prüfer.

## Geräte offline verwalten

Diese Befehle arbeiten direkt auf `users/<namespace>/devices.json` (`list-devices`,
`revoke-device`), `server.json` (`lock-enrollment`, `unlock-enrollment`) und `users.json`
(`setup-code`, `rotate-password`). **Nur bei
gestopptem Server** ausführen. Sie nutzen denselben atomaren Schreibpfad wie der Server.
Läuft der Server trotzdem, bemerkt er beim nächsten Schreiben die fremde Änderung,
überschreibt sie nie und antwortet 503, bis er neu gestartet wird.

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm server list-devices
docker compose -f server/compose.yaml run --rm server revoke-device <64 Hex-Zeichen>
docker compose -f server/compose.yaml up -d
```

`list-devices` gibt je Gerät eine tabulatorgetrennte Zeile aus: Benutzername, Id, Name,
`enrolledAt` (ISO), `revokedAt` (ISO oder `-`), Einschreibeart (`password` oder
`invite:<Id des Ausstellers>`) und bei temporären Geräten `ephemeral`. `revoke-device <id>`
findet den Benutzer über die Id; eine unbekannte Id bricht mit Exit-Code 1 ab
(Ausgabe bei Erfolg: `Device revoked.`). `lock-enrollment` schreibt `enrollment: "invite-only"`
in `server.json`, `unlock-enrollment` stellt `"password"` her (atomar);
beide wirken nach dem nächsten Start.

`setup-code` erzeugt einen neuen Einrichtungscode (`Setup code (valid for 24 hours, single use): <code>`) und
ersetzt den bisherigen. `rotate-password [benutzer]` fragt nur **interaktiv** (Terminal, zweimal stumm)
nach einem neuen Passwort mit mindestens 20 Zeichen und ersetzt den Hash dieses Zugangs;
bei genau einem Benutzer darf der Name fehlen, sonst `Usage: rotate-password <username>`. Ohne Terminal
bricht der Befehl mit `Interactive terminal required` ab. Es gibt keinen generierten Modus und keine
Passwortdatei. Ausgabe: `Password replaced. Start the server; enrolled devices keep working.`

### Nach einem Passwortleck

1. Server stoppen.
2. `rotate-password <benutzer>` für den betroffenen Zugang ausführen (neues Passwort, ab 20 Zeichen,
   interaktiv). Ist der Einrichtungscode oder ein Einladungslink geleakt, stattdessen den Link in
   Einstellungen → Team widerrufen bzw. mit `setup-code` einen neuen Code erzeugen (der alte ist dann ungültig)
   und `list-devices` auf unbekannte Zugänge prüfen; fremde Zugänge entfernt ein Admin in Einstellungen → Team.
3. `list-devices`: unbekannte Geräte erkennen (Spalte Einschreibeart: `password` bei
   Einschreibung mit dem Passwort; erste Spalte ist der Benutzer).
4. Unbekannte Geräte mit `revoke-device <id>` widerrufen.
5. `lock-enrollment` ausführen, damit das Passwort keine neuen Geräte mehr einschreiben
   kann. Server starten und die rechtmäßigen Geräte prüfen.
6. **In der App auf einem rechtmäßigen Gerät „Sync-Schlüssel erneuern“** (Sync-Dialog) und
   den neuen Wiederherstellungscode notieren; vorher auf allen Geräten abgleichen. Erst
   die Rotation sperrt entfernte Geräte, den alten Code und alte Serverkopien für **neue**
   Daten aus. Die anderen Geräte geben beim nächsten Abgleich den neuen Code ein. Ohne
   diesen Schritt kennt ein eingeschlichenes Gerät den Sync-Schlüssel weiter.

### Upgrade auf H4

Geräte schreiben sich **nicht** neu ein: Einschreibedokumente, Geräte-IDs und
Sitzungsnachweise bleiben, `devices.json` v2 wird beim nächsten Schreiben zu v3. Neu sind
die Hülle Version 2 mit Epoche und der Widerrufsnachweis v4 (Body-Digest). Server und
alle Clients gemeinsam aktualisieren: Ein Client vor H4 bekommt 400 beim `PUT` und 401
beim Widerruf, ein Client ab H4 meldet bei einem Server vor H4 `unavailable` (die
Felder `invites` und `objectEpochs` fehlen). Der lokale Sync-Zustand (`.sync-state`)
und die Serverobjekte wechseln das Format: Vorher auf allen Geräten abgleichen, dann auf
dem ersten Gerät `.sync-state` löschen und neu abgleichen (Epoche 1, neuer
Wiederherstellungscode), auf jedem weiteren Gerät den Vault neu vom Server laden. Objekte
der Hülle Version 1 entfernt „Fremde Objekte entfernen“ ohne Opt-in. Danach
`lock-enrollment` ausführen (siehe „Einrichtungsreihenfolge“).

### Upgrade auf H3.1

Das Nachweisformat ändert sich (Origin-Bindung). Alle Geräte schreiben sich neu
ein. Eine `devices.json` der Vorstufe (`version: 1`) führt zu einem Startfehler mit
dem Hinweis, den Server zu stoppen, `objects/devices.json` wegzuverschieben und
alle Geräte neu einzuschreiben. Danach `SHELLHERD_SERVER_ORIGIN` setzen (siehe oben).
Alte Konten ohne `passwordPolicy` werden bis zur nächsten `rotate-password` mit einer
Warnung gestartet.

### Upgrade auf Mehrbenutzer (0.41)

Automatische Migration beim ersten Start, siehe „Mehrere Benutzer“. Einige Befehle haben sich
geändert: `init --generated <benutzername>` und die Passwortdatei `initial-password.txt` für neue Installationen entfallen,
`init` gibt stattdessen einen Einrichtungscode aus, und `list-devices` hat die Benutzerspalte vorn.
`rotate-password` bleibt (interaktiv, optional mit Benutzername). Nach dem Upgrade ist ein
Zurückspielen des alten Image nur über den Rückweg in „Migration vom Einzelkonto“ möglich.

## Passwort wechseln

Server stoppen, vollständiges Backup anlegen, interaktiv ein neues Passwort für den Zugang
setzen und wieder starten:

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm server rotate-password <benutzer>
docker compose -f server/compose.yaml up -d
```

Bei genau einem Benutzer darf `<benutzer>` fehlen. Die Rotation widerruft keine Geräte (siehe „Geräte“). Sie ersetzt nur den Passwort-Hash
dieses Zugangs in `users.json` atomar und erhält Namespace, Objekte und Geräte. Erst
beim folgenden Start gilt das neue Passwort. Alte RAM-Sitzungen sind durch den
Stop verworfen. Auch lokal `rotate-password` ausschließlich bei gestopptem
Server ausführen. Ein Mitglied mit vergessenem Passwort kann sich an einem eingeschriebenen
Gerät weiter anmelden (das Passwort braucht nur die Einschreibung neuer Geräte). Ohne Zugriff auf das Host-Volume gibt es kein Passwort-Reset.
Eine Kontoänderung ändert oder entschlüsselt keinen Vault und widerruft keine
bereits heruntergeladenen Daten.

## Backup und Wiederherstellung

Server stoppen und das **gesamte** Datenvolume mit privaten Dateirechten sichern.
Die Sicherung enthält `users.json` (Konto-Hashes, Rollen, Digests der Einladungslinks), je Benutzer das Geräteverzeichnis
`users/<namespace>/devices.json`
(öffentliche Schlüssel, Namen, Widerrufsstände, keine privaten Schlüssel) und
verschlüsselte Vaults, nach einer Migration außerdem `server.json.pre-users`; sie bleibt schutzbedürftig. Temporäre Geräte stehen nicht
darin. Nach einer Wiederherstellung gelten Einschreibungen und Widerrufe des
Sicherungsstands: Ein inzwischen widerrufenes Gerät ist dann wieder aktiv, bis
der Widerruf wiederholt wird. Beispiel aus einem Container in dasselbe benannte Volume:

```sh
docker compose -f server/compose.yaml stop server
docker compose -f server/compose.yaml run --rm -T --entrypoint tar server -C /data -czf - . > shellherd-server-backup.tgz
docker compose -f server/compose.yaml up -d
```

Die Host-Datei vorab mit `umask 077` schützen. Wiederherstellung in ein **leeres**
Volume mit derselben Compose-Projektidentität, bei gestopptem Server:

```sh
docker compose -f server/compose.yaml run --rm -T --entrypoint tar server -C /data -xzf - < shellherd-server-backup.tgz
docker compose -f server/compose.yaml up -d
```

Danach Anmeldung und Abruf eines bekannten Vault-Objekts prüfen. Kein
`docker compose down -v` auf einem erhaltenswerten Datenbestand. Ohne lokale
Vault-Schlüssel oder Vault-Passwort kann auch der Server das Backup nicht öffnen.
Ein alter Serverbackupstand beweist gegenüber Clients keinen neuesten Stand.

## Vermittlungsablauf und API

`POST /v1/login` entfällt (404). Die Anmeldung läuft über Einschreibung und
signierte Sitzung (siehe „Geräte“). `/v1/info` meldet zusätzlich `rendezvous: true` und `rendezvousNoise: true` (Noise-Frames,
siehe unten). Clients lehnen Server ohne `rendezvousNoise` ab; es gibt keinen
Rückfall auf ein älteres Protokoll. `/v1/info` meldet bei Datei-Register zusätzlich `users: true` und `setupOpen`. `DELETE /v1/vaults/<namespace>/objects/<id>`
(64 Hex-Zeichen) entfernt ein Vault-Objekt mit einer Gerätesitzung (im alten
Gerätemodus 405); Antwort `{removed: true}`, unbekannte ID 404. Objekte haben die
Hülle `shellherd-sync-object` (Version 2 mit `epoch`, `kind` `version` oder `keybox`,
AES-256-GCM, kanonisches JSON, höchstens 1 MiB); `PUT` im Altformat oder in der Hülle Version 1
gibt 400. Alle Endpunkte
außer den ersten drei Zeilen verlangen `Authorization: Bearer …` aus einer Sitzung:

| Methode und Pfad | Funktion |
| --- | --- |
| `GET /v1/challenge` | Ohne Token; zustandslose einmalige Nonce (64 Hex-Zeichen), 30 Sekunden gültig |
| `POST /v1/users` | Ohne Token; Geheimnis im Body: `{setup \| team: <32 Hex>, username, password, enrollment, ephemeral?}` legt einen Zugang samt erstem Gerät an; Antwort `{username, namespace, role, device}`, 201 neu, 200 idempotent (dasselbe Gerät, schon angelegt), 401 Geheimnis falsch, abgelaufen, widerrufen oder aufgebraucht, 409 Name vergeben, 412 Gerät in anderem Zugang aktiv, 429 Limit |
| `POST /v1/devices` | Ohne Token; `{username, password, enrollment, ephemeral?}` oder (H4) `{invite, enrollment, ephemeral?}` schreibt ein Gerät ein, Antwort 201 (neu) oder 200 (bekannt), ohne Token; beide Formen antworten zusätzlich mit `username`, `namespace` und `role`. Unter `invite-only` ergibt die Passwortform 403; 409, wenn die Geräte-ID in einem anderen Zugang aktiv ist |
| `POST /v1/invites` | Token und signierte `x-shellherd-*`-Header (Body-Digest); `{secret, object}`, Antwort `201 {expiresAt}`; zehn Minuten, einmal gültig, nur im RAM |
| `POST /v1/session` | Ohne Token; `{device, nonce, signature}`, Antwort `{token, expiresAt, device, username, namespace, role}`; gesperrter Zugang: 403 |
| `POST /v1/logout` | Beendet die eigene Sitzung |
| `GET /v1/devices` | Geräteliste mit `self` |
| `DELETE /v1/devices/<id>` | Gerät widerrufen; zusätzlich signierte `x-shellherd-*`-Header, Body leer; Antwort `{revoked: true}`, unbekannt 404 |
| `POST /v1/refresh` | Leerer Body; verlängert die Anmeldung um 15 Minuten, höchstens 12 Stunden ab Sitzungsbeginn. Token bleibt gleich. |
| `PUT /v1/rendezvous/devices` | `{name, publicKey}` registrieren/Präsenz erneuern; `publicKey` muss der eingeschriebene Noise-Schlüssel des Sitzungsgeräts sein (sonst 403) |
| `GET /v1/rendezvous/devices` | Aktive Geräte des eigenen Zugangs |
| `GET /v1/admin/users` | Nur Admin; Benutzer mit Rolle, Geräteanzahl und Belegung, ohne Gerätenamen oder Inhalte |
| `POST /v1/admin/users/action` | Nur Admin, signiert (v4); `{username, action: disable \| enable \| remove}` (der Name steht im Body, nie im Pfad); 404 unbekannt, 409 selbst oder letzter Admin |
| `GET /v1/admin/team-links` | Nur Admin; Einladungslinks ohne Digest, mit Beitritten |
| `POST /v1/admin/team-links` | Nur Admin, signiert (v4); `{expiresInDays: 1…30, maxUses: null \| 1…100}`, Antwort `{id, secret, expiresAt}` einmalig; 429 bei 8 offenen |
| `DELETE /v1/admin/team-links/<16 Hex>` | Nur Admin, signiert (v4, Body leer); `{revoked: true}` |
| `DELETE /v1/rendezvous/devices` | Eigenes Gerät und dessen Sitzungen entfernen |
| `POST /v1/rendezvous/sessions` | `{target, scope, nonce}`; `view` oder `control` anfragen, frische 256-Bit-Client-Nonce als Hex |
| `GET /v1/rendezvous/sessions` | Nur eigene eingehende/ausgehende Anfragen |
| `GET /v1/rendezvous/sessions/:id` | Eigene Sitzung abrufen |
| `POST /v1/rendezvous/sessions/:id/accept` | `{}`; ausschließlich am Ziel annehmen |
| `DELETE /v1/rendezvous/sessions/:id` | Ablehnen oder beenden, beide Teilnehmer |
| `POST /v1/rendezvous/sessions/:id/messages` | `{sequence, frame}` einstellen; `frame` ist ein Base64-Noise-Frame (1 bis 8208 Byte) |
| `GET /v1/rendezvous/sessions/:id/messages?after=N` | Nicht quittierte Frames lesen |
| `POST /v1/rendezvous/sessions/:id/ack` | `{through: N}` quittieren |

Ein Gerät pro Sitzung, maximal 32 Geräte. Präsenz spätestens alle 30 Sekunden
erneuern, Lease 60 Sekunden. Ausloggen, Ablauf des Tokens (15 Minuten, ohne `POST /v1/refresh`) oder der
Präsenz entfernen auch die betreffenden Sitzungen beim nächsten Request.
Anfragen laufen nach 60 Sekunden ab, angenommene Sitzungen nach fünf Minuten.
Danach neu anfragen und lokal freigeben. Maximal vier Sitzungen pro Gerät und
64 insgesamt. Kein automatischer Zugriff nach Wiederanmeldung.

Nachrichten enthalten ausschließlich `{sequence, frame}`. `frame` ist ein
Base64-kodierter Noise-Frame von 1 bis 8208 Byte (8 KiB Nutzlast plus
Handshake-/Tag-Overhead), `sequence` höchstens 4294967295. Maximal 32 offene Frames pro Richtung.
Reihenfolge ist streng; exakte Retries der letzten 32 Frames sind idempotent, auch nach
Quittierung. Quittierung erfolgt erst nach erfolgreicher Entschlüsselung. Es
gibt keine unbegrenzten Warteschlangen oder freien Proxyziele. Globales
Requestlimit: 600/Minute, daher mit mindestens fünf Sekunden Pollingintervall
und wenigen aktiven Geräten beginnen. Das ist ein Signalisierungsrelay, kein
für Video oder Massendaten freigegebener Relaydienst.

## Kompaktierung der Vault-Historie

Jede Synchronisation legt eine neue unveränderliche Version an. Damit der Server
nicht unbegrenzt wächst, kompaktiert der Desktop-Client die **eigene** Historie
nach erfolgreichem Sync:

- Es bleiben die 16 jüngsten Generationen ab dem einzigen Kopf (`SYNC_RETAIN = 16`).
  Die Kompaktierung beginnt erst bei mehr als 32 vorhandenen Versionen
  (`SYNC_COMPACT_AT = 32`), nur bei genau einem Kopf und ohne offene lokale Änderung.
- Der Client schreibt eine neue Version, die in `compacts` kumulativ die IDs aller
  entfernten Versionen nennt (höchstens 256 Einträge), lädt sie hoch und löscht
  die älteren Objekte per `DELETE …/objects/:id`. Andere Geräte erkennen anhand
  von `compacts`, dass fehlende Vorgänger gewollt fehlen, und löschen übrig
  gebliebene Objekte bei ihrem nächsten Sync nach. Ein Abbruch mittendrin ist
  folgenlos: der nächste Lauf setzt fort.
- Ein Zugang enthält genau einen Vault. Der Client löscht nie Objekte, die er
  als Teil derselben Historie lesen kann, außer durch diese Kompaktierung.
  Objekte, die sich mit dem Sync-Schlüssel nicht öffnen lassen
  (anderer Vault im selben Konto, auch Objekte im Altformat von H2), löscht er nur auf ausdrücklichen Auftrag des
  Kontoinhabers im Sync-Dialog („Fremde Objekte entfernen“), nach erneutem
  Lesen und nur wenn sie tatsächlich unlesbar sind.
- Löschen verlangt eine Gerätesitzung (60 Schreibzugriffe pro Minute und Gerät).
  Im alten Gerätemodus erhält das Gerät 405.
- **Vor der ersten Kompaktierung alle Geräte mit Sync-Lab gemeinsam auf denselben
  Stand der App aktualisieren.** Ein altes Gerät kennt `compacts` nicht, würde
  fehlende Vorgänger als Historienbruch werten und den Sync verweigern.
- Kompaktierung ersetzt kein Backup: gelöschte Versionen sind nicht
  wiederherstellbar, außer aus einer Serversicherung (siehe „Backup und Wiederherstellung“).

## Ende-zu-Ende-Prüfung im Referenzclient

`scripts/sync-prototype/rendezvous-client.mjs` exportiert `RendezvousPeer` und
`createRendezvousIdentity`. Ein Peer verwendet einen angemeldeten `AccountStore`.
Die Identität bleibt lokal. Das Beispiel erzeugt sie neu im RAM; dauerhafte
Agentidentitäten benötigen später einen geschützten lokalen Schlüsselspeicher.
Das Paket `noise-handshake` (mit `sodium-*`) wird nur vom Client geladen; der
Server und sein Image enthalten keine Kryptobibliothek und sehen nur Frames.

Der Kanal ist ein Noise-XX-Handshake (`Noise_XX_25519_ChaChaPoly_BLAKE2b`,
Prolog `shellherd-rendezvous-noise-v1`) über die Server-Nachrichten. Die
statischen Schlüssel beider Seiten sind die X25519-Geräteschlüssel. Danach
laufen die Nutzdaten verschlüsselt mit den Transportschlüsseln des Handshakes.
Nach dem Handshake wird die Sitzung durch eine authentisierte, verschlüsselte
Annahme des Ziels bestätigt.

`peer.channel(session, expectedFingerprint, scope)` übernimmt den Schlüssel der
Gegenseite nicht aus der Geräteliste. Er entsteht erst im Handshake; `channel`
vergleicht den daraus abgeleiteten Fingerprint mit `expectedFingerprint` und
bricht bei Abweichung mit `code: 'mismatch'` ab. Der erwartete Wert muss daher
**unabhängig** (anderer Kanal, Mensch zu Mensch) beschafft werden, **nicht**
automatisch aus der Server-Geräteliste. Gerätenamen und Online-Status sind keine
Identitätsnachweise. In der App genügt der Vergleich der ersten 16 Hex-Zeichen
(zwei Gruppen) des Fingerabdrucks; der Client prüft dann gegen den vollständigen
Wert aus dem Handshake. Ein Konto-Inhaber kann Anfragen erzeugen und öffentliche
Gerätemetadaten sehen; Kontoanmeldung allein autorisiert keine Fernsteuerung.

Das Ziel ruft `channel.accept()` erst nach bewusster lokaler Zustimmung auf.
Beide Seiten treiben den Handshake mit `channel.receive()` voran (typisch zwei
Runden), bis `channel.ready` gilt. Erst danach ist `channel.send(value)` erlaubt.
Ein vom Server gefälschter Status reicht nicht. Frames einer anderen Sitzung
oder Richtung, Wiederholungen und Umordnung scheitern an Sequenz und Noise-Zustand.
Ein Verarbeitungsfehler vergiftet den Kanal; weitere `receive()`-Aufrufe werfen
sofort. `retry()` wiederholt einen fehlgeschlagenen Sendeversuch mit demselben
Frame. `receive()` kann nach verlorener Quittierungsantwort ohne doppelte
Auslieferung wiederholt werden. `close()` beendet die Sitzung, `dispose()`
verwirft lokal die abgeleiteten Schlüssel.

Noise XX liefert Forward Secrecy: Ein späterer Verlust des statischen
Geräteschlüssels entschlüsselt aufgezeichneten Verkehr früherer Sitzungen nicht.
Der Handshake ist ein begrenztes Referenzprotokoll ohne unabhängigen Review.
Der Server kann Verbindungen verhindern, Nachrichten zurückhalten und Metadaten
sehen. Er kann mit lokal geprüften Gegenstellenschlüsseln keine gültigen
Nachrichten oder Zustimmung erzeugen. `view`/`control` werden an die Sitzung
gebunden; erst der spätere Agent muss die erlaubten OS-Aktionen durchsetzen.
Weder unbeaufsichtigter Zugriff noch Bildschirm-/Eingabedaten produktiver
Systeme werden durch diesen Referenzclient freigegeben.

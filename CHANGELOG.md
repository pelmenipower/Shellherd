# Changelog

Alle nennenswerten Änderungen an Shellherd (bis 0.9.0 unter dem Namen Terminus). Die Versionsnummer folgt [Semantic Versioning](https://semver.org/lang/de/):
MAJOR für inkompatible Änderungen (z. B. am Vault-Format), MINOR für neue Funktionen, PATCH für Fehlerbehebungen.
Jede Version braucht hier einen Abschnitt `## [x.y.z] – JJJJ-MM-TT`; der Build bricht sonst ab.
Ein harter Kompatibilitätsbruch steht als erster Punkt einer Version mit **Bruch:** (Mindestversionen, Update-Reihenfolge, Rückweg), eine Ankündigung mit Veraltet:; Regeln in [docs/compatibility.md](docs/compatibility.md).

## [0.46.0] – 2026-12-18

- Neu: App und Server nennen ihre Mindestversion. Ein Server kann eine Mindestversion der App verlangen (`SHELLHERD_SERVER_MIN_CLIENT`); eine zu alte App meldet dann „Dieser Server verlangt Shellherd x.y.z oder neuer“. Eine neue App meldet einen zu alten Server mit der nötigen Image-Version. Speichert ein anderes Gerät einen Stand, den diese Version nicht lesen kann, nennt der Abgleich die nötige Version statt „nicht lesbare Objekte“; ebenso beim Öffnen eines neueren Vaults. Nach der Anmeldung zeigt der Sync-Dialog die Server-Version.
- Hinweis zum Sync: Geräte mit Shellherd 0.45 oder älter senden keine Version; verlangt ein Server 0.46.0 oder neuer, sehen sie einen Verbindungsfehler. Ein Bruch ist diese Version selbst nicht: Sie sperrt niemanden aus, den 0.45 bedient hat.
- Veraltet: Eine der nächsten Versionen ändert den Sync und bricht damit ältere Clients. Geplant sind (A) die Passwort-Einschreibung je Benutzer schließt sich nach dem ersten Gerät, und gelöschte Objekte kommen in einen Papierkorb; (B) übernommen werden nur noch Stände bekannter, bestätigter Geräte; (C) „Gerät entfernen“ erneuert den Sync-Schlüssel und verteilt ihn je Gerät. Ältere Clients brauchen dann eine Mindestversion, und Server und Geräte vor 0.46 werden nicht mehr bedient. Bring vorher alle Geräte und das Server-Image auf 0.46; ab dann sagt jede Seite, welche Version fehlt.

## [0.45.0] – 2026-12-18

- Geändert: Der Vault-Sync übernimmt Stände mit Feldern, die diese Version nicht kennt, und bewahrt sie unverändert beim Zusammenführen, beim Speichern und beim Hochladen. Neue optionale Vault-Felder späterer Versionen brechen den Sync dann nicht mehr.
- Hinweis zum Sync: Geräte mit Shellherd 0.44 oder älter lehnen Stände mit unbekannten Feldern weiterhin ab. Bring alle Geräte auf 0.45, bevor eine spätere Version neue Vault-Felder mitbringt.

## [0.44.0] – 2026-12-17

- Neu: Rechtsklick auf eine Ansicht → „Ansicht mit Verbindungen schließen“ schließt alle Tabs der Ansicht und beendet ihre Sitzungen. Es kommt höchstens eine Nachfrage für die ganze Ansicht, sie nennt die Zahl der laufenden Verbindungen. „Ansicht schließen“ verschiebt die Tabs weiter in die Nachbaransicht.
- Geändert: „Vor dem Schließen laufender Verbindungen nachfragen“ steht jetzt unter Einstellungen → Verbindungen statt unter Vault. Ist die Einstellung aus, schließen Tabs, Ansichten, Fenster und Workspace-Wechsel ohne Nachfrage.
- Hinweis: Die Einstellung hieß bisher „Vor dem Trennen laufender Sitzungen nachfragen“; ihr Wert bleibt erhalten.

## [0.43.0] – 2026-12-17

- Neu: Der Workspace-Umschalter in der Kopfzeile zeigt den aktiven Workspace oder „Kein Workspace“ und markiert Änderungen mit „geändert“. Das Menü bietet Speichern, „Als neuen Workspace speichern …“, Schließen, „Wechseln zu“ und „Workspaces verwalten …“. Workspace-Namen sind höchstens 60 Zeichen lang und ohne Rücksicht auf Groß- und Kleinschreibung eindeutig; ein vorhandener Name lässt sich gezielt überschreiben.
- Neu: Beim Wechseln und Schließen schützt ein Dialog mit drei Knöpfen („Abbrechen“, „Ohne Speichern …“, „Speichern und …“) vor verlorenen Änderungen. Scheitert das Speichern, wechselt Shellherd nicht.
- Neu: „Workspaces verwalten …“ zum Umbenennen, Duplizieren (ohne Fenster), Öffnen und Löschen. Gleich benannte Workspaces aus älteren Vaults sind mit „doppelt“ markiert und mit einem Hinweis versehen.
- Neu: Die Willkommensseite zeigt unter „Workspaces“ zuerst „Zuletzt benutzt“ (bis zu drei, lokal je Gerät und Vault, nur als IDs) und danach „Alle Workspaces“. Nichts öffnet sich ohne Klick.
- Neu: Strg+Umschalt+S speichert den aktiven Workspace; ohne aktiven öffnet es „Als neuen Workspace speichern …“.
- Neu: Workspaces haben eine eigene Farbe. Unter „Workspaces verwalten …“ wählst du sie je Workspace mit dem Farbwähler oder setzt sie mit „Standardfarbe“ zurück. Ein farbiger Punkt steht dann vor dem Namen im Umschalter, unter „Wechseln zu“ und auf der Willkommensseite. Duplizieren übernimmt die Farbe.
- Neu: Jede Zeile unter „Workspaces verwalten …“ zeigt die Verbindungen des Workspace in der Reihenfolge seiner Tabs, gelöschte als „gelöschte Verbindung“. Ab sieben Namen kürzt „+ N weitere“ die Liste; ein Klick klappt sie auf.
- Hinweis zum Sync: Sobald ein Workspace eine eigene Farbe hat, übernehmen Geräte mit Shellherd 0.42 oder älter keine neuen Stände mehr. Sie melden übersprungene, nicht lesbare Objekte und später einen Fehler zur verschlüsselten Historie. Bring alle Geräte auf 0.43.

## [0.42.0] – 2026-12-16

- Neu: Ordner haben ein eigenes Symbol und eine eigene Farbe. Unter Rechtsklick → „Bearbeiten…“ zeigt der Ordner-Editor den Block „Symbol und Farbe“ mit 20 Symbolen (alle Verbindungssymbole und zwölf weitere wie Firma, Stern oder Archiv) und dem Farbwähler. Die Farbe färbt nur das Ordnersymbol im Baum; Verbindungen im Ordner behalten ihr eigenes Aussehen.
- Hinweis zum Sync: Sobald ein Ordner ein eigenes Symbol oder eine eigene Farbe hat, übernehmen Geräte mit Shellherd 0.41 oder älter keine neuen Stände mehr. Sie melden übersprungene, nicht lesbare Objekte und später einen Fehler zur verschlüsselten Historie. Bring alle Geräte auf 0.42.
- Behoben: Im Editor heißt der Verbindungsknopf bei PowerShell, CMD, Bash, Zsh und Fish jetzt „Verbinden“ statt „Shell starten“, wie im Kontextmenü.
- Behoben: In einem leeren Bereich steht das „+“ direkt neben „Leerer Bereich“ statt in der Mitte der Kopfzeile.
- Behoben: Beim Verbinden einer lokalen Shell (PowerShell, CMD, Bash, Zsh, Fish), eines KI-Agenten oder einer Container- bzw. Cluster-Shell zeigt die Karte keine Schrittliste mit dem einzelnen Schritt „Shell öffnen“ mehr, nur noch Name, Zeit und „Abbrechen“.

## [0.41.0] – 2026-12-16

- Neu: Ein Sync-Server hat mehrere Benutzer (Firmennetz). Jeder Benutzer hat einen eigenen, getrennten Speicherbereich mit eigenem Vault, eigenen Geräten und eigenem Wiederherstellungscode; der Server sieht weiter nur verschlüsselte Daten.
- Neu: Der Installer gibt am Ende einen Einrichtungscode aus (24 Stunden gültig, genau einmal) statt eines Passworts. Im Sync-Dialog legst du damit unter „Neuen Zugang anlegen“ den ersten Zugang an; er ist Admin. Das Passwort schlägt Shellherd vor und zeigt es nur dort.
- Neu: Admins verwalten unter Einstellungen → Team Benutzer (sperren, entsperren, entfernen) und erzeugen Einladungslinks (1 bis 30 Tage, optional mit Höchstzahl). Wer einen Link in das Adressfeld des Sync-Dialogs einfügt, legt seinen eigenen Zugang an; der Fingerabdruck im Link ersetzt den Vergleich beim ersten Verbinden.
- Neu: Ein bestehender Server mit einem Konto wird beim ersten Start des neuen Images automatisch zum Mehrbenutzer-Server migriert; das alte Konto wird Admin, und die Anmeldung mit Benutzername und Passwort bleibt für alle Geräte unverändert.

## [0.40.1] – 2026-12-16

- Behoben: Schaltest du eine Verbindung im Baum aus und wieder ein, deren Tab nie zurückgehalten war, zeigt der Tab keinen falschen Hinweis „Verbindung wurde geändert – neu verbinden“ mehr. Nach einem Sync zurückgehaltene Verbindungen zeigen ihn beim Freigeben weiterhin.
- Behoben: Einstellungen, Hostschlüssel, Windows-Hello-Daten, Sync-Vertrauen und Remote-Identität schreiben unter Windows auch dann, wenn ein Virenscanner die Datei kurz sperrt.

## [0.40.0] – 2026-12-15

- Neu: Der Editor für Verbindungen und Cluster ist in Tabs gegliedert: Verbindung, Sitzung, Weiterleitungen, Cluster und Allgemein, je Typ nur die passenden. Der Name steht über den Tabs, Pfeiltasten, Pos1 und Ende wechseln den Tab, und ein Fehler beim Speichern oder Testen springt zum Feld im passenden Tab.
- Neu: „Löschen…“ steht im Verbindungs- und im Ordner-Editor direkt links in der Leiste. Die Aufklapper „Weitere Angaben“, „Verbindung verwalten“ und „Ordner verwalten“ sind entfallen.

## [0.39.0] – 2026-12-15

- Neu: Baumzeilen haben keine Knöpfe mehr. Alles läuft über das Kontextmenü (Rechtsklick, Menütaste oder Umschalt+F10) und gilt immer für die angeklickte Zeile.
- Neu: Das Rechtsklickmenü ist in Gruppen gegliedert (Kopf, Leiste, Öffnen, erkannte Dienste, Hostfunktionen, Verwaltung, Einstellungen, Löschen). Die Einträge zum Anlegen sind entfallen; Verbindungen und Ordner legst du über „Neu“ an, im Ordner der Auswahl.
- Neu: Einstellungen → Verbindungen → „Doppelklick und Kontextmenü…“ bzw. Rechtsklick → „Einstellungen…“ legt in Tabs je Verbindungstyp fest, was der Doppelklick tut und welche Aktionen die Leiste im Kontextmenü hat, mit Vorschau, Ziehen oder Alt+Pfeil zum Sortieren und „Standard wiederherstellen“. Die Wahl gilt für den ganzen Vault und wandert mit dem Sync. Enter, F2 und Entf bleiben unverändert.
- Neu: Im Verbindungseditor wählst du die Farbe nur noch mit dem Farbwähler; der Wert steht lesbar daneben.

## [0.38.1] – 2026-12-11

- Neu: Verbindungen und Ordner lassen sich direkt im Baum löschen, per Rechtsklick → „Löschen“ oder mit Entf. Ein Dialog fragt vorher nach, bei Sprunghosts mit Hinweis auf die betroffenen Verbindungen. Das geht auch, ohne den Editor zu öffnen.

## [0.38.0] – 2026-12-09

- Behoben: Ein Abgleich mit dem Server schloss offene Sitzungen und Nebenfenster, setzte Ansicht und Layout zurück und verwarf Toolbar-Befehle, Workspace-Fenster, Startbefehle, Weiterleitungen und Auto-Upload. Der Abgleich lässt jetzt alles offen und behält diese lokalen Teile.
- Neu: Eingehende Änderungen werden ohne Neustart übernommen. Tabs betroffener Verbindungen tragen einen Marker; im Terminal erscheint die Leiste „Verbindung wurde geändert – neu verbinden“. Bei gelöschten Verbindungen markiert der Tab das, die Sitzung läuft weiter.
- Neu: Ändert ein anderes Gerät das Ziel einer Verbindung (Host, Port, Benutzer, Sprunghost, Anmeldeart), bleibt sie deaktiviert, bis du sie per Rechtsklick „Aktivieren“ freigibst. Deaktivierte Verbindungen öffnen im Hauptprozess keine Sitzung mehr.
- Neu: Der Upload startet etwa 5 Sekunden nach dem Speichern, das Abholen folgt einem Intervall (Einstellungen → Vault, Standard 5 Minuten). Speichern auf einem veralteten Stand wird abgelehnt, statt Änderungen zu überschreiben.
- Neu: „Lokale Teile aus Sicherung wiederherstellen …“ holt Toolbar, Fenster und gerätelokale Verbindungsdaten aus einer Sicherung „<vault>.sync-backup-….term“ neben der Vault-Datei zurück.

## [0.37.0] – 2026-12-09

- Neu: SFTP öffnet im aktuellen Ordner des Terminals, wenn ein verbundenes SSH-Terminal derselben Verbindung aktiv ist (nur Linux-Server). Bei mehreren Bereichen zählt das Terminal des Bereichs, dessen Knopf du drückst. Ohne Terminal startet SFTP wie bisher im Home-Ordner.
- Neu: Die Einstellungen sind in Tabs gegliedert (Allgemein, Vault, Verbindungen, Terminal, Ansichten, KI-Assistent); der zuletzt gewählte Tab bleibt beim nächsten Öffnen erhalten.
- Neu: Im Tab „Ansichten“ lässt sich je Ansichtsart (Terminal, SFTP, Container, Kubernetes, Remotedesktop) eine Farbe wählen. Sie erscheint als Kante an Tab und Baum-Untereintrag; Vorgabe: SFTP rot, Container blau, Kubernetes gelb. Die Wahl gilt für den ganzen Vault.
- Geändert: Der Baum ist kompakter. Die Untereinträge heißen „SFTP“, „Docker“ und „Podman“, „KI-CLI“ heißt jetzt „KI-Agent“, und der Leer-Hinweis bei Containern erscheint nur noch für Proxmox.

## [0.36.0] – 2026-12-09

- Neu (Beta): Vault-Sync mit eigenem Server in der Release-App: in den Einstellungen einschaltbar, pro Vault nur lokal oder mit Server, Zustand in der Kopfzeile, ohne unabhängigen Sicherheitsreview.
- Neu: Server-Installer mit HTTPS über Caddy (Let's Encrypt oder internes Zertifikat mit Fingerabdruck) und Firewall-Anleitung.
- Neu: Der Abgleich läuft jetzt auch unter Windows.

## [0.35.0] – 2026-12-08

- Neu: Der mRemoteNG-Import liest jetzt auch verschlüsselte Dateien (Ganzdatei-Verschlüsselung, AES-GCM und ältere Versionen). Shellherd probiert zuerst das Standardpasswort und fragt sonst nach dem Master-Passwort. Benutzer, Passwort, Domäne, Port und Protokoll werden aus den Ordnern übernommen, die Beschreibung wird zum Kommentar. Serpent, Twofish, die Modi CCM, EAX und OCB sowie eine Schlüsselableitung über 50 000 Durchläufe werden nicht unterstützt und mit Hinweis gemeldet.
- Neu: Das Häkchen „Passwörter mit importieren“ (standardmäßig aus) übernimmt die Passwörter aus mRemoteNG verschlüsselt in den Vault. Passwörter von OpenSSH, PuTTY und WinSCP werden weiterhin nie importiert.

## [0.34.0] – 2026-12-08

- Neu (Entwicklung): Der Storage- und Rendezvous-Server lässt sich auf einem Linux-Host mit Docker mit einem Befehl einrichten (install-server.sh, Schnelltest mit --local oder Betrieb hinter HTTPS mit --origin). Das Server-Image erscheint signiert in der GitHub Container Registry und ist über server-image.txt in den signierten Prüfsummen des Releases verankert. Neu ist außerdem init --generated für die Einrichtung ohne Terminal; das generierte Passwort liegt weiterhin nur in einer geschützten Datei.

## [0.33.0] – 2026-11-16

- Neu: Suche in Container- und Pod-Logs mit Trefferzahl („1 von 100“), Groß-/Kleinschreibung, regulären Ausdrücken und ganzen Wörtern, hervorgehobenen Treffern und Strg+F. Ein Schalter „Automatisch scrollen“ hält die Ansicht am Ende oder lässt sie stehen.
- Neu: Jeder SSH-Host in der Seitenleiste hat den Eintrag „Dateiansicht (SFTP)“, der die Dateiansicht ohne Terminalsitzung öffnet; der Weg über das Host-Menü bleibt. Die Container-Shell lässt sich im Dock direkt als Tab öffnen.
- Behoben: Der Log-Bereich wächst mit, wenn das Dock größer gezogen wird; der Hinweis zum Loslassen einer .term-Datei verschwindet nach einem Drop auf die Dateiansicht oder den Vault-Baum; ein über das Zeilenmenü geöffneter Shell- oder Log-Tab bleibt im Vordergrund; Dateien-Tabs zeigen das Dateien-Symbol.
- Sicherheit: Content Security Policy und standardmäßig verweigerte Berechtigungen für alle Fenster; privilegierte IPC-Aufrufe nimmt der Main-Prozess nur noch von registrierten Fenstern an.
- Neu (Entwicklung): Sync- und Fernzugriff-Lab gehärtet: Geräte melden sich mit Ed25519-Schlüsseln und Einladungscodes an, Vault-Schlüssel rotieren in Epochen, der Sitzungskanal läuft über Noise XX, der Server begrenzt Anfragen je Quelle. Die Bildschirmfreigabe läuft in einem abgeschotteten Fenster ohne Zugriff auf Vault, SSH und Kubernetes, erst nach getipptem Fingerabdruck und nativer Zustimmung; Shellherd- und RDP-Fenster werden unter Windows nicht aufgenommen. Weiterhin nur in ungepackten Entwicklungs-Builds.

## [0.32.0] – 2026-11-07

- Neu: Kubernetes-Cluster lassen sich ohne SSH einrichten: Zugang „Direkt“ mit eingefügter kubeconfig (verschlüsselt im Vault) oder einer Datei auf diesem Rechner, mit Context-Liste und sichtbarer Freigabe für Login-Programme (`exec`) aus eingefügten kubeconfigs. Ältere Versionen öffnen einen Vault mit direktem Cluster-Eintrag nicht.
- Sicherheit: `token-file` in kubeconfigs wird jetzt für jeden Zugang abgelehnt, auch über SSH. Für den direkten Zugang werden außerdem `auth-provider`, `proxy-url`, `insecure-skip-tls-verify` sowie UNC- und Gerätepfade abgelehnt; der KI-Assistent maskiert Token, Passwörter und Client-Schlüssel eingefügter kubeconfigs.
- Neu (Entwicklung): Selbst betreibbarer Storage- und Rendezvous-Server als gehärteter Docker-Container (nicht privilegiert, schreibgeschütztes Root-Dateisystem) mit Einrichtung, Passwortwechsel, Backup und Wiederherstellung. Er speichert nur einen Passwort-Hash und verschlüsselte Vault-Versionen; Anmeldungen lassen sich bis zu 12 Stunden verlängern. Anleitung in server/README.md.
- Neu (Entwicklung): Erster Meilenstein des Fernzugriffs: Bildschirm eines anderen Shellherd-Geräts im selben Netz ansehen, direkt und verschlüsselt per WebRTC, nur nach Fingerabdruck-Vergleich und Zustimmung am Zielgerät, mit dauerhafter Freigabeleiste. Nur in ungepackten Entwicklungs-Builds mit SHELLHERD_REMOTE_LAB=1, getrennt vom Sync-Lab; ohne Steuerung und ohne unabhängigen Sicherheitsreview. Gepackte Releases enthalten diese Oberflächen nicht.

## [0.31.0] – 2026-10-30

- Neu: Linux x86_64 mit DEB für Ubuntu/Debian und portablem AppImage. Windows erhält weiterhin Setup und portable EXE. Die Pakete werden auf Windows und Linux gebaut und getestet; Linux-Pakete enthalten Electron und die nativen Module.
- Neu: Lokale Bash-, Zsh- und Fish-Terminals unter Linux, SSH-Agent über SSH_AUTH_SOCK, Desktop-Integration und Bearbeiten entfernter Textdateien mit einem installierten grafischen Editor. Eingebettetes RDP und Windows Hello bleiben Windows-Funktionen; übertragene Vaults lassen sich mit ihrem Passwort öffnen.
- Neu: Konfigurierbare Toolbar in SSH-Terminals statt der bisherigen Workflow-Palette. Befehlsbuttons und dynamische Anzeigen gelten für eine Verbindung oder alle SSH-Verbindungen. Einfügen oder Ausführen, optionale Rückfrage, Symbole, Farben, Reihenfolge und JSON-Wertzuordnungen werden verschlüsselt im Vault gespeichert. Die bisherigen Workflow-Daten bleiben im Vault erhalten, werden aber nicht automatisch zu Toolbar-Elementen.
- Neu: Hintergrundbefehle liefern dynamische Anzeigen als JSON, auf Klick oder in einem Intervall. Skripte lassen sich über die entfernte Dateiauswahl wählen; Tab ergänzt Befehlspfade. CPU- und RAM-Beispielskripte samt Einrichtung liegen unter examples/toolbar und in der README.
- Neu: Installations- und Update-Skripte für Linux und Windows prüfen Downloads anhand von SHA256SUMS. Ein Release enthält beide Windows-EXEs, AppImage, DEB, install.sh, install.ps1 und Prüfsummen; veröffentlicht wird erst nach erfolgreichen Builds beider Plattformen.
- Doku: README für 0.31.0 mit neuen Screenshots aus der echten App, Plattformgrenzen, Installation, Updates und einer Release-Anleitung über eigenen Branch → staging → main. Eine bereits veröffentlichte Versionsnummer erzeugt weiterhin kein zweites Release.

## [0.30.0] – 2026-10-25

- Neu: Argo CD und Harbor im Cluster-Tab. Mit der Argo-CD- und der Harbor-Adresse im Cluster-Eintrag öffnen `In Argo CD öffnen` und `In Harbor öffnen` die App bzw. das Image im Browser, bei Pods das laufende Artefakt. Argo-verwaltete Objekte erkennt Shellherd an der Tracking-Annotation oder am Label `argocd.argoproj.io/instance`.
- Neu: Skalieren, Anhalten, Fortsetzen und Job löschen an Argo-verwalteten Objekten sagen im Bestätigungsdialog, ob Argo CD die Änderung per Self-Heal zurücksetzt, mit Sync- und Health-Stand der App.
- Sicherheit: Shellherd liest dafür nur (`get` auf die Application) und löst in Argo CD und Harbor nichts aus. Links gehen nur an die hinterlegten https-Adressen; Labels, Annotationen und Image-Namen aus dem Cluster bestimmen nie den Host.

## [0.29.0] – 2026-10-25

- Neu: KI-Analyse im Cluster-Tab. Rechtsklick auf einen Pod, Workload, Job oder ein Event → `Mit KI analysieren`; bei Pod-Problemen auch `Analysieren` in der roten Leiste. Shellherd sammelt Status, Events, die letzten Logzeilen (auch des vorherigen Containers) und die Spezifikation und zeigt vor dem Senden, was hinausgeht. Der KI-Assistent erklärt dann die wahrscheinliche Ursache.
- Sicherheit: Die Analyse liest nur und führt nichts aus. Vorgeschlagene Befehle haben keinen Knopf, ändernde sind als solche markiert. Secrets liest Shellherd nie, Verweise darauf bleiben Verweise, und die Maskierung ist für Analysen immer an.

## [0.28.0] – 2026-10-25

- Neu: Logs aller Pods. Rechtsklick auf ein Deployment, StatefulSet, DaemonSet, einen Job oder Service → `Logs aller Pods` zeigt die Logs aller zugehörigen Container zusammen im unteren Bereich, nach Zeit sortiert und mit farbigem `pod/container`-Präfix. Mit `Filtern`, Container-Chips zum Ausblenden und `Folgen`; neue Pods eines Rollouts kommen von selbst dazu.
- Neu: Rechte-Vorabprüfung. Aktionen, die das Kubernetes-Konto nicht darf (Neustart, Skalieren, Löschen, cordon, Shell, Logs, Port-Weiterleitung und weitere), sind im Kontextmenü vorab gesperrt und nennen das fehlende Recht. Shellherd fragt dafür je Namespace die Rechte ab, ohne etwas im Cluster zu ändern; kann der Cluster das nicht beantworten, bleibt alles wie bisher.

## [0.27.0] – 2026-10-25

- Neu: Port-Weiterleitung zu Pods und Services. Rechtsklick im Cluster-Tab → `Port weiterleiten…` wählt den Port und den lokalen Port. Die Leiste „Weiterleitungen“ unten im Cluster-Tab zeigt die Weiterleitungen mit `Im Browser öffnen`, `Adresse kopieren` und `Stoppen`. Ein Service geht an einen bereiten Pod und findet nach einem Rollout von selbst den nächsten.
- Sicherheit: Weiterleitungen lauschen nur auf 127.0.0.1, leben nur so lange wie ihr Cluster-Tab und werden nicht gespeichert. Shellherd ändert dafür nichts im Cluster, auch „Nur lesen“ erlaubt sie. Nötig ist das Recht `create` auf `pods/portforward`.

## [0.26.0] – 2026-10-25

- Neu: Windows Hello. Einstellungen → Vault → `Mit Windows Hello entsperren (PIN, Gesicht oder Fingerabdruck)` schaltet es je Vault und Gerät ein. Danach entsperrt `Mit Windows Hello entsperren` den Sperrbildschirm, auch nach der automatischen Sperre, und `Mit Windows Hello öffnen` öffnet die Datei in `Vault öffnen`, auch nach einem Neustart. Das Passwort funktioniert immer weiter.
- Sicherheit: Shellherd speichert dafür nie das Passwort, sondern den Vault-Schlüssel, verschlüsselt mit einem Schlüssel, den nur eine Windows-Hello-Signatur erzeugt (mit TPM im Sicherheitschip). Eine ersetzte Vault-Datei oder ein neu eingerichtetes Windows Hello macht ihn ungültig; `×` unter `Zuletzt benutzt` löscht ihn.

## [0.25.0] – 2026-10-25

- Sicherheit: Der KI-Assistent maskiert Geheimnisse, bevor etwas an den Anbieter geht: Passwörter, Passphrasen und API-Schlüssel aus dem Vault, private Schlüssel, `password=`- und `secret:`-Werte, Passwörter in Adressen, Bearer- und Basic-Header, Schlüssel von AWS, GitHub, GitLab, Slack, Stripe, npm, OpenAI, Anthropic, Google und Azure, Passwörter in `.netrc` und `ConvertTo-SecureString`, JWTs und die Daten von Kubernetes-Secrets. Derselbe Wert behält im Verlauf denselben Platzhalter (`[SECRET_1]`), echte Werte setzt Shellherd nie zurück in Antworten oder Befehle.
- Neu: Unter der Frage steht, wie viele vertrauliche Werte maskiert wurden. Befehle mit Platzhalter tragen einen Hinweis. Die Maskierung ist für jeden Anbieter an, auch für lokale Modelle, und lässt sich je Anbieter abschalten.
- Behoben: Der Assistent liest umbrochene Terminalzeilen als eine Zeile und kürzt lange Ausgaben nur an Zeilengrenzen.

## [0.24.0] – 2026-10-25

- Neu: Einstellungen → Verbindungen → `Server-Schlüssel verwalten` listet alle bestätigten und importierten Server-Schlüssel mit SHA-256-Fingerprint, mit Suche und `Entfernen`. Ein gewollter Schlüsselwechsel lässt sich so annehmen.
- Neu: Import aus OpenSSH `known_hosts`, auch mit gehashten Namen, `[host]:port` und mehreren Schlüsseltypen. `@revoked` wird beachtet, `@cert-authority` und Muster werden übersprungen. In Shellherd bestätigte Schlüssel ändert der Import nie.
- Sicherheit: Während der Sperre sind alle Shellherd-Fenster aus Bildschirmaufnahmen und -freigaben herausgenommen.
- Sicherheit: Shellherd öffnet Vault-Dateien nur aus dem Dateidialog, dem Explorer, `Zuletzt benutzt` oder per Ziehen von einem lokalen Laufwerk. Netzwerkpfade aus anderen Quellen werden abgelehnt.

## [0.23.0] – 2026-10-25

- Neu: Pfadfeld in der Dateiansicht mit `Strg+L`, auch über ⚙ → `Gehe zu …`; der Doppelklick geht wie bisher. Es versteht `~`, Pfade ab dem aktuellen Ordner und lokal `/` statt `\`. Fehler wie „Die Datei oder der Ordner wurde nicht gefunden.“ oder „Das ist kein Ordner.“ stehen am Feld, der bisherige Ordner bleibt.
- Neu: Filter nach Name mit `Strg+F` in der Dateiliste, je Seite. Er prüft „enthält“, ohne Groß- und Kleinschreibung, und endet beim Ordnerwechsel. Kopieren, Verschieben, Löschen und `Strg+A` wirken nur auf sichtbare Einträge.
- Neu: ⚙ → `Versteckte Dateien ausblenden/anzeigen`, je Seite, für Namen mit Punkt am Anfang. Standard bleibt: alles anzeigen. Die Fußzeile zählt die ausgeblendeten Einträge.
- Sicherheit: Die lokale Dateiansicht öffnet keine Gerätepfade (`\\?\`, `\\.\`) mehr.

## [0.22.0] – 2026-10-25

- Neu: `Vault öffnen` zeigt die bis zu acht zuletzt benutzten Vault-Dateien mit Datum und Ordner. Ein Klick wählt eine Datei aus; fehlende Dateien sind markiert und lassen sich mit `×` aus der Liste nehmen. Gespeichert werden nur Pfade und Zeitpunkte in `settings.json`, nie Inhalte.
- Neu: Helles Theme. Einstellungen → Allgemein → `Darstellung` bietet `System`, `Dunkel` und `Hell`, Standard bleibt `Dunkel`. Der Wechsel gilt sofort in allen Fenstern, auch für Fensterrahmen und Windows-Dialoge; im hellen Terminal hebt Shellherd zu blasse Farben auf lesbaren Kontrast an.
- Doku: Kapitel „Workflows“ im Handbuch (Palette, Platzhalter, Verwalten, Übernahme aus dem Assistenten).

## [0.21.0] – 2026-10-24

- Neu: Verbindungen importieren aus OpenSSH (`~/.ssh/config`, Datei wählen), PuTTY und WinSCP (Sitzungen aus der Windows-Registry, nicht aus einer portablen `WinSCP.ini`) und mRemoteNG (`confCons.xml`, Datei wählen). Zu finden unter `Neu` → `Importieren` und auf der Willkommensseite. Eine Vorschau zeigt alle gefundenen Verbindungen mit Häkchen, bevor etwas gespeichert wird. Bestehende Verbindungen bleiben unverändert. Das Lesen läuft getrennt vom Rest der App und bricht nach 5 Sekunden ab, damit eine beschädigte Datei Shellherd nicht blockiert.
- Neu: Übernommen werden Host, Port, Benutzer, Schlüsselpfad, Weiterleitungen sowie die Ordner aus WinSCP und mRemoteNG. Nicht übernommen werden Passwörter, Passphrasen und Schlüsselinhalte: Schlüsseldateien werden nie geöffnet, nur ihr Pfad wird gespeichert. Das Passwort tippst du einmal im Formular ein. WinSCP-Sitzungen mit SCP kommen als SFTP, Sitzungen anderer Protokolle (etwa FTP, Telnet oder VNC) bleiben außen vor. PuTTY-Schlüssel (`.ppk`) bekommen einen Hinweis, weil Shellherd nur Format 2 mit RSA lesen kann. RDP-Verbindungen aus mRemoteNG kommen als Remotedesktop-Verbindung mit Domain an, ohne Passwort.
- Neu: Duplikate, also Verbindungen mit gleichem Host, Port und Benutzer wie eine vorhandene SSH- oder SFTP-Verbindung (RDP wird mit RDP verglichen), sind markiert und vorab abgewählt. Ein Sprunghost wird nur übernommen, wenn er genau ein Hop zu einem anderen Eintrag derselben Quelle ist und mit ausgewählt ist; bei WinSCP und mRemoteNG entfällt er. Weiterleitungen starten nach dem Import nicht automatisch, sondern nur per Klick.
- Neu: Zielordner ist standardmäßig ein neuer Ordner „OpenSSH-Import“, „PuTTY-Import“, „WinSCP-Import“ oder „mRemoteNG-Import“ auf oberster Ebene. Wahlweise geht es in einen vorhandenen Ordner oder auf die oberste Ebene. Ein neuer Importordner lässt sich mit einem Löschvorgang zurücknehmen.
- Neu: Update-Hinweis. Höchstens einmal am Tag fragt Shellherd nach dem Entsperren bei GitHub nach der neuesten Version und zeigt sie in der Statusleiste. Dort öffnest du die Release-Notes oder überspringst diese Version. Der Hinweis ist standardmäßig an und lässt sich unter Einstellungen → Allgemein abschalten. Gesendet wird nur die Anfrage an GitHub mit deiner IP-Adresse und der Shellherd-Version, nichts aus dem Vault. Ein Auto-Update gibt es nicht; installieren musst du selbst.

## [0.20.0] – 2026-10-24

- Neu: Suche im Terminal mit `Strg+Umschalt+F`. `Enter` sucht weiter, `Umschalt+Enter` zurück, `Esc` schließt die Suche. Groß- und Kleinschreibung spielen keine Rolle. Treffer werden über die Auswahl markiert und nicht in die Zwischenablage kopiert. In den Terminals der Container- und Cluster-Docks gibt es keine Suche; dort geht `Strg+Umschalt+F` an das Terminal.
- Neu: Links im Terminal öffnen sich mit `Strg+Klick` im Browser. Erlaubt sind nur `http`- und `https`-Adressen bis 2048 Zeichen, ohne Benutzername und Passwort. Alles andere bleibt Text. Beim Überfahren zeigt das Terminal einen Hinweis.
- Neu: Tab-Kürzel im fokussierten Bereich: `Strg+Tab` und `Strg+Umschalt+Tab` wechseln den Tab, `Strg+Umschalt+T` öffnet die Verbindungsauswahl, `Strg+Umschalt+W` schließt den aktiven Tab mit der üblichen Rückfrage. `Strg+F`, `Strg+T` und `Strg+W` bleiben der Shell (ein Zeichen vor, Zeichen tauschen, Wort löschen), deshalb die Umschalt-Varianten.
- Neu: Einstellungen → Terminal (nach dem Entsperren) für Schriftart, Schriftgröße (8 bis 32 Pixel, Standard 14), Verlauf (1.000 bis 50.000 Zeilen, Standard 5.000), Cursorform und Blinken. Die Werte gelten sofort für alle offenen Terminals des Vaults; ein kleinerer Verlauf kürzt offene Terminals.
- Neu: Das Hauptfenster merkt sich beim Schließen Größe, Position und Maximierung in `settings.json`, nicht im Vault. Beim nächsten Start öffnet es dort, wenn der Platz noch sichtbar ist. Minimiert geschlossen bleibt die gespeicherte Position.
- Neu: Ein Tab, dessen Terminal nicht sichtbar ist, zeigt mit neuer Ausgabe einen Ring nach dem Namen; der Name wird hell und fett. Sobald der Tab sichtbar wird, verschwindet die Markierung.
- Neu: Eingabe an alle Bereiche, im Menü des Bereichskopfs (ab zwei Bereichen). Was du tippst, geht an alle verbundenen SSH- und lokalen Terminals der angezeigten Ansicht. Container, Pods, RDP, SFTP, Cluster und die Willkommensseite bleiben aus. Die Bereiche zeigen eine Warnlinie und den Knopf „An alle“, der die Eingabe beendet. Beim Ansichtswechsel endet sie, ebenso unter zwei Terminals.
- Hinweis: Ältere Shellherd-Versionen entfernen die Terminal-Einstellungen beim Speichern.

## [0.19.0] – 2026-10-24

- Neu: Server, die bei der Anmeldung nachfragen (Einmalcode, PIN, zweites Passwort, 2FA), öffnen einen Dialog „Anmeldung bei …“. Fragt der Server nur nach dem Passwort, setzt Shellherd das gespeicherte Passwort einmal automatisch ein. Antworten werden nie gespeichert.
- Neu: Sprunghost für SSH- und SFTP-Verbindungen (genau ein Hop). Shellherd verbindet erst mit dem Sprunghost und von dort weiter, im Terminal, in der Dateiansicht, bei Containern, Clustern und im Verbindungstest. Die Auswahl steht unter „Weitere Angaben“.
- Neu: Port-Weiterleitungen an SSH-Verbindungen: lokal (-L), entfernt (-R) und SOCKS-Proxy (-D). Lokal und SOCKS hören nur auf 127.0.0.1. Die Leiste „Weiterleitungen“ unter dem Terminal startet und stoppt sie; eine Weiterleitung läuft app-weit nur in einem Tab. Änderungen gelten ab der nächsten Verbindung.
- Ältere Shellherd-Versionen entfernen Sprunghost und Weiterleitungen beim Speichern.

## [0.18.1] – 2026-10-22

- Der Installer ist rund 14 MB kleiner. Im Paket liegen nur noch die Chromium-Sprachpakete für Deutsch und Englisch, keine Sourcemaps, TypeScript-Quellen und doppelten Oberflächen-Bibliotheken mehr.

## [0.18.0] – 2026-10-21

- Neu: Abgebrochene oder fehlgeschlagene Übertragungen lassen sich mit Fortsetzen an der Stelle wieder aufnehmen, an der sie stehen geblieben sind, auch nach Neu verbinden. Eine liegen gebliebene Teildatei wird beim erneuten Übertragen derselben Datei weiterverwendet, wenn sie zur Quelle passt.
- Abbrechen behält jetzt die Teildatei, Teildatei verwerfen löscht sie (lokal in den Papierkorb). Auto-Upload räumt seine Teildateien weiterhin selbst auf.
- Übertragungen schicken jetzt viele Anfragen gleichzeitig statt einer nach der anderen und kopieren bei Ordnern bis zu vier Dateien parallel. Über das Internet sind sie dadurch um ein Vielfaches schneller.
- Neu: Prüfen vergleicht nach einer fortgesetzten Übertragung die SHA-256-Prüfsumme jeder Datei lokal und auf dem Server.
- Neu: Rechtsklick auf einen Tab bietet Umbenennen. Der Name gilt nur für den Tab, nicht für die gespeicherte Verbindung.
- Entfernt: Ohne Startbefehle verbinden im Tab-Menü.

## [0.17.0] – 2026-10-21

- Neu: In der Dateiansicht springt ein getippter Buchstabe zum nächsten Eintrag mit diesem Anfang. Schnell weitergetippt wird daraus ein Namensanfang, derselbe Buchstabe mehrmals geht zum nächsten Treffer. Das gilt für die lokale und die Server-Seite.
- Neu: Übertragungen zeigen nach der ersten Sekunde ihre Geschwindigkeit (etwa 12 MB/s) hinter dem Fortschritt.

## [0.16.0] – 2026-10-21

- Neu: SSH-Verbindungen können nach dem Anmelden root werden (sudo -i). Bei Passwort-Anmeldung beantwortet Shellherd die sudo-Abfrage einmal mit dem gespeicherten Passwort; bei Schlüssel oder Agent fragt sudo im Terminal, falls kein NOPASSWD eingerichtet ist.
- Neu: Startbefehle je SSH-Verbindung, eine Zeile je Befehl. Sie werden nach dem Anmelden eingetippt, sichtbar und in der Shell-History.
- Neu: Rechtsklick auf einen SSH-Tab bietet Ohne Startbefehle verbinden. Das verbindet einmal ohne Root-Shell und ohne Startbefehle.
- Ältere Shellherd-Versionen entfernen diese Einstellungen beim Speichern.

## [0.15.0] – 2026-10-21

- Neu: Sperren trennt nicht mehr. Ein Sperrbildschirm deckt das Fenster ab; Sitzungen und Tabs laufen weiter und sind nach dem Entsperren wieder da. Neue Verbindungen und Neu verbinden gehen erst nach dem Entsperren. Die Zugangsdaten offener Sitzungen bleiben dabei im Speicher.
- Neu: Nebenfenster sperren mit und zeigen einen eigenen Sperrbildschirm; entsperrt wird im Hauptfenster. Die automatische Sperre schließt keine Nebenfenster mehr.
- Neu: Im Sperrbildschirm wechselt Andere Vault-Datei nach Rückfrage die Datei und trennt dabei alle Sitzungen.
- Der Sperrknopf sperrt ohne Rückfrage.
- Neu: Die Willkommensseite ist ein Tab. Sie erscheint beim Öffnen eines Vaults, ist über das +-Menü (Willkommensseite) wieder erreichbar und lässt sich nur schließen.
- Ohne Tabs zeigt die Bühne den leeren Bereich statt der Willkommensseite.
- Die lokale Eingabeaufforderung heißt jetzt cmd (lokal).

## [0.14.0] – 2026-10-21

- Neu: Der Vault sperrt sich automatisch. `Automatisch sperren nach … Minuten ohne Eingabe` unter Einstellungen → Vault zählt Maus und Tastatur in allen Shellherd-Fenstern; Terminal-Ausgabe zählt nicht. Alle Sitzungen werden getrennt, Nebenfenster geschlossen, die Startkarte nennt den Grund. Ungespeicherte Eingaben im Verbindungsformular gehen dabei verloren.
- Bestehende Vaults sperren ab jetzt nach 15 Minuten ohne Eingabe (der Wert war schon gespeichert, wirkte aber nicht). `0` schaltet die Sperre ab.
- Bei verbundener RDP-Sitzung zählt jede Eingabe am Rechner, weil das RDP-Fenster an Shellherd vorbeigeht.
- Neu: Einstellungen → Verbindungen mit Leerlauf-Trennung (Standard: nie), Keepalive-Intervall und -Fehlversuchen und Verbindungs-Timeout. Die Werte gelten für SSH und SFTP, auch für Container und Cluster über SSH, ab der nächsten Verbindung.
- Neu: Unter `Weitere Angaben` einer SSH- oder SFTP-Verbindung lassen sich die vier Werte einzeln überschreiben.
- Neu: Nach Leerlauf zeigt die Getrennt-Leiste „wegen Leerlauf getrennt“. Lokale Shells, RDP und Cluster-Ansichten haben keinen Leerlauf; eine Dateiansicht mit Transfer, Auto-Upload oder offener Bearbeitung trennt sich nicht.
- Hinweis: Der Verbindungs-Timeout läuft auch während der Server-Schlüssel-Rückfrage; bei kurzem Wert neue Schlüssel über `Verbindung testen` annehmen. Ein älteres Shellherd entfernt die neuen Werte beim Speichern des Vaults.

## [0.13.0] – 2026-10-20

- Neu: Auto-Upload in der Dateiansicht. Ein lokaler Ordner wird in einen Server-Ordner gespiegelt, solange die Dateiansicht offen ist; eingerichtet über das Zahnrad ⚙ im lokalen Bereich (`Auto-Upload`). Die Bindung wird im Vault gemerkt und startet von selbst.
- Auto-Upload lädt nur lokal → Server hoch und löscht auf dem Server nie. Ist eine Datei dort neuer, wird sie übersprungen; `Trotzdem überschreiben` ersetzt sie.
- Ausschlüsse sind Muster wie bei `.gitignore` (z. B. `node_modules/`, `*.log`, `/build/`), beim Einrichten festlegbar und später änderbar. Die Vorgaben schließen `.env` und Schlüssel nicht aus.
- Nach einem Verbindungsabbruch holt `Neu verbinden` verpasste Änderungen nach; Einrichten und Bearbeiten gehen nur im Hauptfenster.

## [0.12.1] – 2026-10-20

- Behoben: Downloads aus der Dateiansicht landen nur im gewählten Zielordner; Namen, die Windows nicht speichern kann (`\`, `:`, Gerätenamen, Punkt oder Leerzeichen am Ende), werden übersprungen oder mit Hinweis abgelehnt.
- Behoben: Beim Überschreiben bleibt die alte Datei erhalten, bis die neue vollständig angekommen ist.
- Behoben: Hochgeladene Dateien behalten beim Überschreiben ihre Rechte; neue Dateien bekommen 0644 statt 0666.
- Geändert: `Bearbeiten` öffnet nur Text-, Konfigurations- und Quelltextdateien im Standardprogramm; Skripte und alles andere in Notepad, auch lokal.
- Geändert: Der KI-Assistent tippt Befehle nicht mehr selbst ein; `Eintippen` schreibt den Vorschlag in die Eingabezeile.
- Behoben: Die Vault-Datei wird vor dem Umbenennen auf die Platte geschrieben; Speichern während des Sperrens liefert kein falsches Ergebnis; nach dem Anhängen von `.term` merkt sich Shellherd den neuen Pfad.
- Behoben: Fehlgeschlagene RDP-Verbindungen zeigen den Fehler statt dauerhaft „Verbindet“.
- Behoben: Verschieben einer Ansicht in ein anderes Fenster lässt keine Sitzung zurück, wenn eine davon gerade endete.
- Behoben: Cluster-Ansicht zeigt nur die Ereignisse des gewählten Objekts; Kubeconfig-Suche funktioniert trotz Login-Banner; das Pod-Terminal nennt die Ursache.
- Behoben: Der Verbindungstest wartet, solange der Server-Schlüssel-Dialog offen ist; die Spracheinstellung meldet, wenn sie nicht gespeichert werden kann.
- Behoben: Zahlen in Meldungen folgen der Sprache (z. B. „1.000 übersprungen“); die Drag-Vorschau in anderen Fenstern verschwindet auch, wenn die Ansicht während des Ziehens geschlossen wird.

## [0.12.0] – 2026-10-19

- Shellherd gibt es jetzt auf Deutsch und Englisch. Standard ist die Windows-Anzeigesprache; unter Einstellungen (Zahnrad in der Kopfzeile, `Strg+,`, auch auf der Startkarte) stellt „Sprache“ auf System, Deutsch oder English um. Der Wechsel gilt sofort in allen Fenstern, offene Sitzungen laufen weiter.
- Neuer Dialog „Einstellungen“: Sprache, die Dateiverknüpfung mit `.term`, die Nachfrage vor dem Trennen laufender Sitzungen (pro Vault, bisher ohne Schalter) und der Einstieg zu den KI-Anbietern an einem Ort.
- Fehlermeldungen, Dialoge, Fenstertitel und der KI-Assistent folgen der eingestellten Sprache; der Assistent antwortet in dieser Sprache.
- Datum, Zahlen, Dateigrößen, Sortierung und Suche richten sich nach der Sprache. Die Ausgabe von „Beschreiben“ in der Cluster-Ansicht nutzt jetzt die englischen Feldnamen wie `kubectl describe`.
- Der Installer zeigt seine Texte auf Deutsch oder Englisch, passend zur Windows-Sprache. Release-Notes und Handbuch gibt es in beiden Sprachen (`docs/manual.md`).

## [0.11.0] – 2026-10-19

- Neue Farbwelt „Berner Kupfer“: Der Akzent ist jetzt Kupfer statt Cyan, passend zum Shellherd-Zeichen. Flächen und Text sind einen Hauch wärmer; Kupfer steht nur für Fokus, Auswahl und Aktionen, Gelb, Grün und Rot nur für Zustände.
- Verbindungsaufbau mit Schritten: Dauert das Verbinden länger als 0,4 Sekunden, zeigt das Terminal „Server erreichen“, „Server-Schlüssel prüfen“, „Anmelden“ und „Shell öffnen“ mit der Zeit je Schritt und einem Hinweis bei langsamer Antwort. `Esc` bricht ab.
- Verständliche Verbindungsfehler: Eine Karte im Terminal nennt Ursache und nächsten Schritt (Anmeldung abgelehnt, Server antwortet nicht, Server-Schlüssel geändert und weitere) und bietet `Verbindung bearbeiten`, `Erneut verbinden` oder `Fingerprint kopieren`; `Details` zeigt den Rohtext.
- Getrennte Sitzungen: Die Ausgabe bleibt stehen, eine Leiste zeigt, wie lange die Trennung her ist, und `Neu verbinden` (`Enter`) startet neu. Das gilt auch für RDP und die Dateiansicht.
- Meldungen unten rechts gibt es in drei Stufen: Fehler bleiben, bis man sie schließt, Hinweise und Erfolge verschwinden nach 5 bzw. 3 Sekunden (Balken zeigt die Restzeit). Fehlermeldungen stehen direkt am Feld oder im Bereich statt nur oben im Fenster.
- Speichern-Knöpfe zeigen „Speichert …“ und „Gespeichert“, ohne die Breite zu ändern. Schreibfehler der Vault-Datei nennen den Grund (schreibgeschützt, gesperrt, Ordner fehlt, Laufwerk voll).
- Cluster-Ansicht: Beim Neuverbinden bleibt die Tabelle lesbar. Eine Statusleiste zeigt „Live“ mit dem Alter der Daten, beim Neuverbinden den Host und den Versuch und danach „Wieder verbunden über …“. Aktionen sind bis dahin gesperrt.
- Container-Ansicht: Läuft eine Aktion, zeigt die Status-Zelle den Zielzustand („stoppt“, „startet neu“) statt die Zeile auszublassen.
- Einheitliche Texte: Aufforderungen ohne „Bitte“, „…“ als ein Zeichen, ein Statuswörterbuch für Tabs, Terminal, RDP und Dateiansicht. Statuspunkte haben überall dieselbe Größe, Pfeile an Bannern und Docks sind Symbole statt Textzeichen.
- Wartet der Verbindungsaufbau auf die Bestätigung des Server-Schlüssels, sagt die Karte das, statt vor einer langsamen Verbindung zu warnen.
- Behoben: Release-Notes zeigen `Tasten` und Knöpfe als Code statt mit rohen Backticks; der Punkt in Meldungen steht auf Höhe des Titels; „Details“ in der Fehlerkarte ändert die Breite nicht mehr; Checkboxen und Optionsfelder in Formularen haben wieder ihre normale Größe.

## [0.10.0] – 2026-10-19

- Erste öffentliche Version auf GitHub: Installer (`Shellherd-Setup-0.10.0.exe`) und portable Version (`Shellherd-Portable-0.10.0.exe`) für Windows x64, Lizenz MIT.
- Terminus heißt jetzt Shellherd: neues Programmsymbol in Fenster, Taskleiste, Kopfzeile und Startkarte, neuer Name in allen Texten. Vault-Dateien (`.term`, ältere `.terminus`) und ihr Format bleiben unverändert.
- Einstellungen ziehen beim ersten Start automatisch um: bekannte SSH-Hostschlüssel und die zuletzt geöffnete Vault-Datei werden aus dem alten Terminus-Ordner übernommen; der alte Ordner bleibt bestehen.
- Dateiverknüpfung: „Mit Shellherd öffnen“ ersetzt beim nächsten Verknüpfen den alten Eintrag; `.term` zeigt im Explorer das Shellherd-Symbol.
- Der RDP-Helfer heißt `Shellherd.RdpHost.exe`; die Entwickler-Schalter heißen `SHELLHERD_RDP_DEBUG`, `SHELLHERD_RDP_MODE` und `SHELLHERD_RDP_SMARTSIZE`.
- Lokale Oberflächen-Vorlieben (gewählter KI-Anbieter, Assistent offen, gesehene Release-Notes) starten nach dem Umzug einmal neu.

## [0.9.0] – 2026-10-18

- Container-Ansicht für Docker und Podman, pro SSH-Verbindung und für „Dieser Computer“: Rechtsklick → „Container-Ansicht öffnen“ (lokal „Lokale Container-Ansicht öffnen“). Reiter Container, Images, Volumes und Netzwerke mit Spaltenfiltern, Chips, Gruppierung, Sortierung, Kontextmenüs und Tastenkürzeln; Filter und Gruppierung gelten je Reiter. Die Liste aktualisiert sich alle 10 Sekunden, solange der Tab sichtbar ist, und mit `F5`.
- Dock mit Logs, Shell und Inspect; Inspect maskiert Env-Werte mit sensiblen Namen. Starten läuft ohne Nachfrage, Stoppen, Neu starten und Entfernen fragen vorher nach, beim Entfernen muss man den Namen eintippen.
- Container-Ansichten von SSH-Hosts werden in Workspaces gespeichert.
- Seitenleiste: Unter SSH-Verbindungen und „Dieser Computer“ erscheinen statt Container-Listen die Einträge „Docker-Ansicht“ und „Podman-Ansicht“ (nur für installierte Laufzeiten). Ein Klick öffnet die Ansicht oder fokussiert den offenen Tab; „Docker-Ansicht öffnen“ im Kontextmenü öffnet einen weiteren. Die Tabs sind fest auf ihre Laufzeit gesetzt und werden mit ihr im Workspace gespeichert. Proxmox-Gäste bleiben unverändert.
- Container-Ansicht: Mit `sudo` im Passwortmodus meldet sich jeder Poll nur noch einmal an, die vier Listen laufen in einem Befehl. Ein fester Docker- oder Podman-Tab zeigt bei fehlender Laufzeit einen Fehler, statt im Hintergrund die andere Laufzeit abzufragen. Inspect maskiert in nicht parsbarer Ausgabe auch Geheimnisse hinter anderen Einträgen derselben Zeile.
- Einheitliches Erscheinungsbild: Farben, Schatten und Ebenen kommen aus einem gemeinsamen Designsystem. Dialoge, der Verbindungs-Picker sowie das Workspace- und das Layout-Menü blenden kurz ein, Buttons geben beim Klicken leicht nach. Sind die Windows-Animationseffekte ausgeschaltet, bleibt nur das Einblenden. Die Hilfe in Cluster- und Container-Ansicht liegt jetzt über der Kopfzeile.
- Fehlermeldungen erscheinen als Hinweis unten rechts und verschieben das Terminal nicht mehr. Leisten, Knöpfe, Schriftgrößen und Abstände folgen einer festen Skala; Chip-Leiste und Panelköpfe sind kompakter.

## [0.8.0] – 2026-10-18

- Kubernetes-Tabelle mit Spaltenfiltern: Text (enthält), Auswahl für Namespace, Status, Typ, Node und Rollen, Zahlen (`>3`, `<=5`, `3`) und Alter (`<10m`, `>1h`, `<2d`). `/` springt in den Namensfilter (Events: Meldung), `F` setzt alle Filter des Reiters zurück.
- „Gruppieren nach“ (z. B. Namespace, Node, Status, Owner) mit auf- und zuklappbaren Gruppen; Filter und Gruppierung bleiben je Reiter und im Workspace erhalten.
- Die Befehlszeile oben rechts (`/`-Suche und `:`-Befehle wie `:ns`, `:filter`, `:status`) entfällt. Namespaces ohne Pods erreicht man über „alle“ und den Namespace-Filter. Textfilter aus dem Kontextmenü (z. B. `app=api`) erscheinen als Chip „Filter: …“.
- Zuletzt geöffnete Vault-Datei wird beim Start vorausgewählt.
- Cluster-Tab startet ohne konfigurierten Namespace mit allen Namespaces.

## [0.7.0] – 2026-10-18

- Kubernetes-Suche: mehrere Begriffe (UND), `"Phrase"`, `!Ausschluss`, `key=value` und `key!=value` für Labels, `feld:wert`-Qualifier sowie Zahlenvergleiche (`restarts>3`, `count>=5`); die Hilfe (`?`) listet Syntax und Qualifier je Reiter.
- Chip-Leiste mit Status-Filtern und Zählern je Reiter; `w` zeigt nur Auffälliges, `F` setzt Suche und Chips zurück, `:filter` und `:status` setzen sie per Befehl, im Kontextmenü gibt es „Nur … anzeigen“. Suche und Chips bleiben pro Reiter erhalten.
- Jobs zeigen ihren Status, Pods auch Evicted und Unknown, Nodes einen Hinweis bei Druck.
- Events sind standardmäßig nach „Zuletzt“ absteigend sortiert.

## [0.6.0] – 2026-10-16

- Kubernetes-Kontextmenüs: Rechtsklick und `Shift+F10` auf Zeilen, Container, Node-Kacheln, Probleme, Spaltenköpfe, den unteren Bereich und den Hintergrund des Cluster-Tabs.
- Kopieren (Name, Namespace, `kubectl`-Befehle, YAML, Describe) und Sprünge zu Besitzer, Node, Namespace und beteiligtem Objekt; „SSH-Verbindung öffnen“ findet die passende Vault-Verbindung zur Node.
- Neue Aktionen mit Bestätigung: CronJob fortsetzen, anhalten und jetzt ausführen, Node sperren (cordon) und freigeben (uncordon); `drain` nur als kopierbarer Befehl.

## [0.5.0] – 2026-10-16

- Kubernetes-Cluster (Stufe 1): Einrichtung aus einer SSH-Verbindung („Als Kubernetes-Cluster einrichten…“), Zugang über SSH-Tunnel mit Failover über weitere Zugangs-Hosts; Cluster-Tab mit Live-Tabelle für Nodes, Workloads, Pods und Events, Drill-down, Logs, Shell, YAML, Describe, Restart, Scale und Löschen mit Bestätigung; Produktions- und Nur-lesen-Modus.

## [0.4.0] – 2026-10-15

- Verbindungen deaktivieren (Rechtsklick → „Deaktivieren“): ausgegraut, lassen sich nicht öffnen und werden bei „Alle verbinden“ und in Workspaces übersprungen; Zugangsdaten bleiben erhalten.

## [0.3.0] – 2026-10-14

- Container und VMs unter SSH-Verbindungen: Docker, Podman und Proxmox (LXC/VMs) werden beim Aufklappen erkannt; auf dem Server muss nichts installiert werden.
- Shell in Container und LXC per Doppelklick, Logs folgen, Starten/Stoppen/Neu starten; serielle Konsole für Proxmox-VMs.
- Lokales Docker Desktop oder Podman unter „Dieser Computer“.
- Option „Container-Befehle mit sudo ausführen“ (sudo -n) pro SSH-Verbindung.

## [0.2.0] – 2026-10-14

- Remotedesktop (RDP) direkt im Tab, ohne zusätzliche Installation, mit Tastenkombinationen wie Strg+Alt+Entf.
- Lokale PowerShell und Eingabeaufforderung als Verbindungsart.
- SFTP-Dateibrowser im WinSCP-Stil: links dieser Computer, rechts der Server, Warteschlange und Nachfrage bei vorhandenen Dateien.
- Serverdateien bearbeiten (Standardprogramm oder Notepad); jedes Speichern lädt automatisch hoch.
- Neue Dateien und Ordner anlegen, Rechte ändern (chmod), Dateien einer SSH-Verbindung öffnen.
- Tabs und ganze Ansichten in eigene Fenster abdocken und wieder andocken.
- Ansichten bündeln mehrere Bereiche; Workspaces speichern alle Ansichten und Fenster.
- KI-Assistent neben SSH-, PowerShell- und CMD-Tabs (Strg+Umschalt+K): liest das Terminal, erklärt, tippt Befehle in die Eingabezeile ohne sie auszuführen und deutet danach die Ausgabe.
- KI-Anbieter frei wählbar: OpenAI-kompatibel (auch Ollama, LM Studio, interne Gateways), Azure AI Foundry, Anthropic und Google Gemini; Schlüssel verschlüsselt im Vault.
- Workflows: gespeicherte Befehle mit Platzhaltern, per Palette (Strg+Umschalt+Leertaste) suchen und eintippen, ohne sie auszuführen.
- KI-CLIs als Tab: Claude Code, Codex CLI, Gemini CLI oder ein eigener Befehl, gestartet im gewählten Projektordner.
- Verbindung testen, bevor sie gespeichert wird.
- Verbindungen und Ordner per Drag & Drop verschieben; Rechtsklick auf einen Ordner → „Alle verbinden“.
- Willkommensseite statt leerem Formular beim Start.
- Vault-Dateien heißen jetzt `.term` und lassen sich in Windows per Doppelklick öffnen; `.terminus`-Dateien funktionieren weiter.
- Abgedockte Fenster trennen beim Schließen ihre Verbindungen.
- Vault-Format 2 mit automatischer Migration und verschlüsselter Sicherung der alten Datei.

## [0.0.1] – 2026-09-18

- Erste Version: verschlüsselter Vault, SSH-Terminals, Ordner, geteilte Bereiche und Workspaces.

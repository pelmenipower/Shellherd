# Vorgabe des Nutzers (bindend): Verbindungsbaum und Kontextmenü, Variante C

Eingefügt vom Nutzer am 2026-12-15, unverändert übernommen.

## Auftrag an den Coding-Agenten
Setze Variante C in der bestehenden Electron-Anwendung um. Ziel ist, häufige Aktionen direkt am Host auszuführen und die übrigen Funktionen im Rechtsklickmenü logisch zu gruppieren. Schnellzugriffe und Doppelklick sollen sich über dasselbe Einstellungsfenster unabhängig voneinander konfigurieren lassen.

Arbeite im vorhandenen Projekt. Prüfe zuerst Verbindungsbaum, Kontextmenüs, Aktionshandler, Diensterkennung und Einstellungsspeicher. Nutze das vorhandene UI-Framework, die Icons, Farben, Übersetzungen und Electron-Schnittstellen. Der Auftrag betrifft die Bedienung des Verbindungsbaums. Behalte das übrige Fenster und die Verbindungslogik bei.

## So soll es sich bedienen lassen
Ich wähle einen SSH-Host aus. Rechts in seiner Zeile sehe ich meine Schnellzugriffe. Ein Klick auf das Ordnersymbol öffnet SFTP für genau diesen Host. Über Rechtsklick → Einstellungen … ändere ich den Doppelklick auf SFTP öffnen und ziehe SSH verbinden an die erste Position der Schnellzugriffe. Nach dem Speichern öffnet ein Doppelklick auf den Host direkt SFTP. SSH bleibt mit einem Klick erreichbar. Nach einem Neustart bleibt meine Auswahl erhalten.

## 1. Verbindungsbaum
- Zeige Schnellzugriffe rechtsbündig bei Hover, Tastaturfokus oder Auswahl. Der Name bleibt links neben dem Verbindungssymbol. Halte die Zeilenhöhe stabil. Bei Platzmangel kürze den Namen mit Auslassungspunkten und zeige ihn vollständig im Tooltip.
- Verwende kompakte Icon-Buttons mit Tooltip, zugänglichem Namen und sichtbarem Fokus. Der feste Button … öffnet dasselbe Menü wie ein Rechtsklick. Er bleibt erreichbar, auch wenn alle Schnellzugriffe entfernt wurden.
- Ein Klick auf die Zeile wählt aus. Der Pfeil klappt den Knoten auf oder zu. Ein Doppelklick auf den Namen oder die freie Zeilenfläche führt genau einmal die gewählte Aktion aus. Klicks auf Pfeil, Schnellzugriffe und … dürfen keine zusätzliche Zeilenaktion auslösen.
- Rechtsklick und Schnellzugriffe beziehen sich immer auf den angeklickten Eintrag, auch wenn ein anderer Host ausgewählt ist. Verwende die stabile ID des Eintrags.
- Zeige erkannte Dienste wie Docker, Podman und Kubernetes als direkt aufrufbare Untereinträge des SSH-Hosts. Öffne die zugehörige vorhandene Mini-UI. Erhalte bestehende Kindknoten und vermeide Duplikate.
- Nutze die bestehende automatische Erkennung und deren Auslöser. Hover oder Menüöffnung sollen keine zusätzlichen SSH-Verbindungen starten. Unterscheide unbekannt, laufende Prüfung, erkannt, nicht vorhanden und Fehler, soweit das Datenmodell diese Zustände liefert.

## 2. Rechtsklick auf einen SSH-Host
Orientiere dich an dieser Reihenfolge. Die erste Zeile enthält die konfigurierten Schnellzugriffe als beschriftete Icons. Halte die übrigen Aktionen flach und trenne Gruppen optisch. Verwende kein zusätzliches Infrastruktur-Untermenü.

| Bereich | Inhalt |
|---|---|
| Kopf | Hostname und Verbindungstyp |
| Schnellzugriffe | Konfigurierbare Icon-Leiste, zum Einstieg SSH, SFTP und Bearbeiten |
| Öffnen | Verfügbare Standardaktionen, die aus der Icon-Leiste entfernt wurden |
| Erkannte Dienste | Docker, Podman, Kubernetes jeweils nur bei passender Erkennung |
| Weitere Hostfunktionen | Laufzeiten anzeigen, Container-Ansicht öffnen, Als Kubernetes-Cluster einrichten … gemäß bestehender Verfügbarkeit |
| Verwaltung | Bearbeiten …, Umbenennen (F2), Deaktivieren bzw. Aktivieren |
| Bedienung | Einstellungen … |
| Getrennt am Ende | Löschen … (Entf) mit bestehender Bestätigung |

Zeige dieselbe Aktion innerhalb des Menüs nur einmal. Entfernte Schnellzugriffe bleiben als normale Menübefehle erreichbar. Blende leere Gruppen aus. Prüfe anhand der Handler, ob eine Dienstansicht und die Container-Ansicht tatsächlich dasselbe Ziel öffnen. Erhalte unterschiedliche Funktionen. Das Öffnen einer Kubernetes-Ansicht und das Einrichten eines Clusters sind getrennte Vorgänge.

Entferne den gesamten Block Neue Verbindung daneben, den geplanten FTP-Eintrag und Neuer Ordner aus dem Hostmenü. Verwende den vorhandenen Neu-Button. Stelle sicher, dass darüber Verbindungen und Ordner weiterhin im gewünschten Zielordner angelegt werden können. Erhalte vorhandene Ordneraktionen und die Möglichkeit, am selben Ort wie der ausgewählte Host anzulegen.

## 3. Rechtsklick → Einstellungen …
Öffne direkt den Bereich für die Bedienung des Verbindungsbaums. Bearbeiten … bleibt für die Verbindungsdaten zuständig. Zeige deutlich an, für welche Einträge die Änderung gilt.

| Bedienelement | Verhalten |
|---|---|
| Doppelklick | Auswahlfeld mit genau einer Aktion, unabhängig von den Schnellzugriffen |
| Schnellzugriffe | Aktionen hinzufügen, entfernen und sortieren, per Drag-and-drop und Tastatur oder Pfeiltasten |
| Vorschau | Zeige die resultierende Hostzeile und die Icon-Leiste des Menüs vor dem Speichern |
| Standard wiederherstellen | Setze den Entwurf auf die Standardbelegung zurück |
| Speichern | Übernimm beide Einstellungen sofort und dauerhaft |
| Abbrechen | Verwirf Änderungen einschließlich eines noch ungespeicherten Zurücksetzens |

Beispiel für einen SSH-Host mit erkanntem Docker-Dienst:

| Einstellung | Beispielwert |
|---|---|
| Doppelklick | SFTP öffnen |
| Schnellzugriff 1 | SSH verbinden |
| Schnellzugriff 2 | Docker öffnen |
| Schnellzugriff 3 | Bearbeiten … |

Biete nur geeignete Aktionen des jeweiligen Verbindungstyps an. Für SSH gehören mindestens SSH verbinden und SFTP öffnen zur Doppelklickauswahl. Weitere sinnvolle Optionen sind Auf-/Zuklappen, Bearbeiten …, Keine Aktion und verfügbare Dienstansichten. Löschen und Deaktivieren bleiben bewusste Menüaktionen. Erhalte bisherige Tastenkürzel, insbesondere Enter, F2 und Entf, unabhängig von der Doppelklickauswahl.

## 4. Technische Umsetzung
- Verwende gemeinsame Aktionsdefinitionen für Baum, Menü und Einstellungen. Nutze stabile Aktions-IDs, übersetzte Labels, Icons, Verfügbarkeitsprüfung und vorhandene Handler. Speichere nur die geordnete Liste der IDs und die Doppelklick-ID im bestehenden Einstellungssystem.
- Ohne gespeicherte Konfiguration bleibt der bisherige Doppelklick erhalten. Für SSH ist das Verbinden. Übernimm für andere Verbindungstypen deren bisheriges Verhalten.
- Prüfe vor Ausführung den aktuellen Zustand des Zieleintrags. Deaktivierte Einträge, gesperrte Vaults und bestehende Schutzabfragen müssen weiterhin berücksichtigt werden.
- Ist eine konfigurierte Dienstaktion vorübergehend nicht verfügbar, behalte die Einstellung. Zeige beim Ausführungsversuch einen kurzen Hinweis. Öffne keine andere Sitzung als Ersatz.
- Behandle unbekannte IDs und ältere Einstellungen robust. Vermeide doppelte Aktionen und aktualisiere die Ansicht nach Änderungen der erkannten Dienste.
- Prüfe das Layout bei etwa 240 px Seitenleistenbreite, langen Namen, verschachtelten Ordnern und am Bildschirmrand. Bei Platzmangel bleiben weitere Aktionen über … erreichbar.

## 5. Vor der Umsetzung gezielt klären
Prüfe zuerst, welche Entscheidungen bereits durch das Projekt beantwortet sind. Stelle verbleibende Produktfragen gebündelt, bevor du die betroffenen Teile festlegst. Unabhängige Arbeiten können weiterlaufen.
1. Gelten Schnellzugriffe und Doppelklick für alle Verbindungen eines Typs, pro einzelner Verbindung oder mit typweitem Standard und individuellen Ausnahmen? Empfehlung für den ersten Schritt ist eine Belegung pro Verbindungstyp.
2. Sollen Baum und Kontextmenü dieselbe sortierte Liste nutzen? Empfehlung ist eine gemeinsame Liste mit den ersten zwei passenden Aktionen in der schmalen Baumzeile und der übrigen Auswahl im Menü. Die sichtbare Anzahl ist ein Gestaltungsvorschlag.
3. Welche Kindknoten gibt es bereits und wann läuft die Erkennung? Falls vorhandene Knoten oder Aktionen mit den Dienstansichten kollidieren, beschreibe den konkreten Konflikt vor einer Änderung.

## 6. Abnahme
- [ ] Bei einer bestehenden SSH-Verbindung ohne neue Einstellungen öffnet Doppelklick genau eine SSH-Sitzung.
- [ ] Nach Umstellung auf SFTP öffnet Doppelklick genau eine SFTP-Ansicht. SSH bleibt per Schnellzugriff erreichbar. Enter behält seine bisherige Funktion.
- [ ] Aktionen lassen sich hinzufügen, entfernen und umsortieren. Speichern übersteht einen Neustart. Abbrechen verändert nichts. Zurücksetzen stellt die Standardbelegung wieder her.
- [ ] Auch ohne Schnellzugriffe bleiben alle erlaubten Funktionen über das Kontextmenü erreichbar.
- [ ] Bei ausgewähltem Host A führen Rechtsklick und Schnellzugriffe auf Host B ausschließlich Aktionen für B aus.
- [ ] Ein Klick auf den Pfeil öffnet keine Sitzung. Doppelklicks auf Bedienelemente lösen keine zusätzliche Hostaktion aus.
- [ ] Hosts mit Docker, Podman, Kubernetes, mehreren Diensten und ohne erkannte Dienste zeigen jeweils passende Einträge. Fehler und ausstehende Erkennung führen zu keiner unbeabsichtigten Verbindung.
- [ ] Das Hostmenü enthält keine Erstellungsliste. Anlegen über Neu im richtigen Ordner funktioniert weiterhin.
- [ ] Umbenennen, Aktivieren, Deaktivieren, Löschbestätigung und vorhandene Warnungen bei abhängigen Verbindungen bleiben funktionsfähig.
- [ ] Andere Verbindungstypen wie RDP, lokale Terminals und SFTP behalten ihre typabhängigen Funktionen und erhalten keine unpassenden SSH-Aktionen.

Implementiere die Änderungen, ergänze passende Tests und führe die im Projekt vorhandenen Prüfungen aus. Liefere anschließend eine kurze Zusammenfassung der Änderungen, Testergebnisse und offenen Punkte sowie Screenshots von Hostzeile, geöffnetem Rechtsklickmenü und Einstellungen mit Beispieldaten.

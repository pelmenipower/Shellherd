# Shellherd-Designsystem

Alle Farben, Maße, Ebenen, Schatten und Bewegungswerte stehen in `src/renderer/src/tokens.css`. Jede andere Stylesheet-Datei nutzt nur `var(--…)`. Die Pipeline-Unterlagen sind `docs/superpowers/specs/2026-10-19-design-system-design.md`, die Validierung `…-validation.md` und der Plan unter `docs/superpowers/plans/`. Stufe 2: `docs/superpowers/specs/2026-10-19-design-system-stage2-design.md`, Validierung `docs/superpowers/specs/2026-10-19-design-system-stage2-validation.md`.

## Roter Faden

**Shellherd ist ein dichtes, dunkles Ops-Werkzeug. Es bewegt sich fast nichts, was leuchtet, ist Kupfer, und was gefärbt ist, ist ein Zustand.**

Dunkel ist der Standard. Das helle Theme tauscht nur Werte, nie Rollen: dieselben Tokens, dieselben Regeln.

1. **Drei Flächenstufen, eine Linie.** Bühne `#0b1018` (Terminal, Code, Manifest), App-Grund `#0e141e` (Hintergrund, View-Leiste), Panel `#151d2a` (Leisten, Seitenleiste, Dialoge, Menüs), erhöht `#1c2635` (Controls, Zeilen-Hover), Hover `#253043`. Eine Linienfarbe `#2e3a4c`, eine stärkere `#4d5b70` für Hover-Ränder und aktive Tabs.
2. **Kupfer ist das einzige Signal.** `#e8935a` steht für Fokus, aktive Tabs, Links, Auswahl-Rand, Fortschritt und Primärbutton. Ausgewählt (dauerhaft, Zeilen) ist **ein** opakes dunkles Kupfer `#2e2620`. Aktiv in View-Tabs, Menüfokus und Badges ist **eine** Tönung `rgb(232 147 90 / 14%)`. Hover auf Buttons, Tabs und Chips ist `--color-bg-hover`. Ein einzelnes Drop-Ziel bekommt 22 %, eine ganze Ablagefläche 6 %. Mehr Stufen gibt es nicht.
3. **Ampel nur für Zustände.** Ein Grün `#4ade80`, ein Gelb `#facc15`, ein Rot `#fb7185` für Punkte und Icons. Gefahr-Text ist `#fda4af`, die Gefahr-Fläche `#341c25`, der Gefahr-Rand `#713442`. Nie dekorativ. **Kupfer ist nie ein Zustand, Gelb ist nie ein Akzent**: Kupfer bedeutet „hier bist du oder hier kannst du handeln“, Gelb bedeutet „Achtung, Zustand“. Ein Zustand steht nie auf einer Kupferfläche (Kontrast); deshalb behält der Punkt im „Gespeichert“-Label `currentColor`, und der Text trägt den Zustand. Zustandsflächen: Warnung `--color-warn-bg` `#2a2614`, Erfolg `--color-ok-bg` `#16261f`. Einzige Ausnahme sind die vier Quellenfarben `--color-source-1` bis `-4`: Sie unterscheiden nur die Herkunft einer Logzeile in „Logs aller Pods“ und sind nie Zustand, Fläche oder Rand. Zweite Ausnahme sind die Ansichtsfarben `--color-view-*`: nur 3-px-Kante an Baum-Untereintrag und Tab sowie das Farbfeld in Einstellungen → Ansichten; nie Text, Zustand oder andere Fläche. Rot und Gelb sind dort Kategorie, kein Zustand (Nutzerentscheidung), und haben eigene Werte.
4. **Zwei Textstufen.** Text `#ebe7e2`, gedämpft `#aeb3bc`, dazu Code-Text `#e6e2dc`. Dunklere Grautöne gibt es nicht.
5. **Vier Control-Höhen.** 24 in Tabellen und Chip-Leisten, 28 in Leisten und Menüs, 32 Standard, 36 für Formulareingaben und Suche, 32 für die Inline-Eingaben im Datei-Prompt und im Rechte-Dialog. Die Umbenennen-Eingabe der View-Tabs und die Pfad-Eingabe im Dateibrowser sind 24 hoch. Leisten sind 32 hoch (Pane, View, Datei, Dock, Transfer, Editor- und Assistent-Kopf), der App-Kopf 44, die Statusleiste 24.
6. **Drei Radien.** 4 innen (Tabs, Zeilen, Menüeinträge, Icon-Knöpfe in Leisten), 5 Standard (Buttons, Eingaben, Popover, Menüs), 8 für Dialoge und Karten. Pillen nutzen `999px` (Chips, Badges). Ausnahme: Das Layout-Menü hat 4.
7. **Motion ist Ausnahme.** Druck (120 ms), Dialog (200 ms), Popover (160 ms), Hinweis (180 ms), Fehlerhinweis (220 ms ein, 150 ms aus), Puls (1 s), Meldungen und Fehlerkarte (180–220 ms), Getrennt-Leiste (220 ms). Die Verbindungskarte erscheint erst nach 400 ms und ohne Übergang; Cluster-Leiste und Schritt-Punkte wechseln ohne Übergang. Alles, was per Tastatur erreichbar ist, alle Listen, Tabs, Chips und die Terminalausgabe reagieren sofort. Hover-Farbwechsel haben keine Transition.

## Marke

Das Shellherd-Zeichen (`resources/mark-64.png`) ist das einzige Rasterbild der Oberfläche: 24 px im App-Kopf (`.brand-icon`), 36 px auf der Startkarte (`.brand-mark`). Keine CSS-Radien, Filter oder Schatten darauf; die runden Ecken stecken im Asset. Der Akzent `#e8935a` ist aus dem Kupfer der Wangen im Zeichen abgeleitet (Berner Kupfer); Zeichen und Oberfläche sprechen dieselbe Farbe. Das Zeichen selbst bleibt Bildinhalt. Erzeugung: `npm run icons` aus `resources/brand/shellherd-master.png` (48–256 px, Kopf- und Startzeichen) und den vereinfachten Kleinvarianten `resources/brand/shellherd-small-32.png` (24, 32 px) und `resources/brand/shellherd-small-16.png` (16 px).

## Tokens

Maße stehen seit Stufe 2 nur noch als Token im CSS. Erlaubte Literale: 0, 1 px, negative Werte, Dekorgeometrie bis 16 px, Flächen ab 48 px, Werte in `calc()`/`min()`/`max()`/`clamp()`.

### Farben (`--color-*`)

| Name | Rolle | Wert | Beispiel |
|---|---|---|---|
| `--color-bg-stage` | Terminal, Code, Manifest | `#0b1018` | `.terminal-panel` |
| `--color-bg-app` | Fensterhintergrund, View-Leiste (hell `#f1eee9`) | `#0e141e` | `body` |
| `--color-bg-panel` | Leisten, Seitenleiste, Dialoge, Menüs | `#151d2a` | `.confirm-dialog` |
| `--color-bg-raised` | Controls, Zeilen-Hover | `#1c2635` | `button` |
| `--color-bg-hover` | Button-, Tab-Hover, „an“-Chips | `#253043` | `button:hover` |
| `--color-bg-input` | Eingabefelder | `#0f1520` | `input` |
| `--color-bg-selected` | dauerhafte Auswahl, `aria-pressed` | `#2e2620` | `.root-row[aria-pressed='true']` |
| `--color-bg-active` | aktiver View-Tab, Menüfokus, Badges | `rgb(232 147 90 / 14%)` | `[role='menuitem']:hover` |
| `--color-bg-drop` | einzelnes Drop-Ziel | `rgb(232 147 90 / 22%)` | `.dock-preview` |
| `--color-bg-tint` | weiche Hervorhebung, ganze Ablagefläche | `rgb(232 147 90 / 6%)` | Release-Box |
| `--color-overlay` | neutraler Hover auf dichten Zeilen | `rgb(255 255 255 / 8%)` | Dateizeile |
| `--color-backdrop` | Hintergrund hinter Dialogen | `rgb(5 8 13 / 72%)` | `.confirm-dialog::backdrop` |
| `--color-border` | Standardlinie | `#2e3a4c` | Leistenränder |
| `--color-border-strong` | Hover-Rand, aktiver Tab | `#4d5b70` | `button:hover` |
| `--color-border-control` | Rand von Eingaben, mindestens 3:1 auf Eingabe und Panel | `#637389` | `input`, `select`, `textarea` |
| `--color-text` | Text | `#ebe7e2` | Fließtext |
| `--color-text-muted` | gedämpfter Text | `#aeb3bc` | Beschriftungen |
| `--color-text-code` | Code-Text | `#e6e2dc` | Manifest |
| `--color-accent` | Signalfarbe | `#e8935a` | Fokusring |
| `--color-accent-hover` | Akzent beim Hover | `#f0a673` | Links |
| `--color-on-accent` | Text auf Akzentfläche | `#2a1406` | `.primary-button` |
| `--color-selection-bg` | Textauswahl | `#3f2e22` | `::selection` |
| `--color-selection-text` | Text der Auswahl | `#fbf5ef` | `::selection` |
| `--color-match-bg` | alle Suchtreffer (Terminal-Decoration, `mark.is-match`) | `#4a3f12` | Suche in Logs |
| `--color-match-current-bg` | aktueller Suchtreffer in der Liste „Logs aller Pods“ (im Terminal liegt die Auswahl `--color-selection-bg` darüber) | `#7a5c08` | Suche in Logs |
| `--color-match-current-border` | Rand des aktuellen Treffers (xterm `activeMatchBorder`, `outline` der Liste) | `#facc15` | Suche in Logs |
| `--color-ok` | Zustand gut | `#4ade80` | Status-Punkt |
| `--color-warn` | Zustand Warnung (auch Badge „doppelt“) | `#facc15` | Status-Punkt, `.workspace-badge-duplicate` |
| `--color-warn-border` | Rand einer Warnung | `#6b5a12` | Banner |
| `--color-warn-bg` | Warn-Fläche (Cluster-Leiste beim Neuverbinden, Duplikat-Hinweis der Workspaces) | `#2a2614` | `.kube-connbar-warn`, `.workspace-duplicate-hint` |
| `--color-ok-bg` | Erfolgs-Fläche (Cluster-Leiste „Wieder verbunden“) | `#16261f` | `.kube-connbar-ok` |
| `--color-danger` | Gefahr (Text) | `#fda4af` | Fehlertext |
| `--color-danger-strong` | Gefahr (Punkte, Icons) | `#fb7185` | Status-Punkt |
| `--color-danger-text` | Text auf Gefahr-Fläche | `#fecdd3` | Gefahr-Button |
| `--color-danger-bg` | Gefahr-Fläche | `#341c25` | Gefahr-Button |
| `--color-danger-bg-hover` | Gefahr-Fläche beim Hover | `#512333` | Gefahr-Button |
| `--color-danger-border` | Gefahr-Rand | `#713442` | Gefahr-Button |
| `--color-source-1` | Herkunft einer Logzeile (nur Text): Blau | `#7cb7ff` | `.kube-logs-src-0` |
| `--color-source-2` | Herkunft einer Logzeile (nur Text): Violett | `#c4a5ff` | `.kube-logs-src-1` |
| `--color-source-3` | Herkunft einer Logzeile (nur Text): Türkis | `#5fd4d4` | `.kube-logs-src-2` |
| `--color-source-4` | Herkunft einer Logzeile (nur Text): Magenta | `#e59af0` | `.kube-logs-src-3` |
| `--color-view-red` | Ansichtsfarbe Rot (nur 3-px-Kante, Farbfeld) | `#f05252` | `[data-view-color='red']` |
| `--color-view-orange` | Ansichtsfarbe Orange (nur 3-px-Kante, Farbfeld) | `#f97316` | `[data-view-color='orange']` |
| `--color-view-yellow` | Ansichtsfarbe Gelb (nur 3-px-Kante, Farbfeld) | `#e9c46a` | `[data-view-color='yellow']` |
| `--color-view-green` | Ansichtsfarbe Grün (nur 3-px-Kante, Farbfeld) | `#5fcf8a` | `[data-view-color='green']` |
| `--color-view-blue` | Ansichtsfarbe Blau (nur 3-px-Kante, Farbfeld) | `#60a5fa` | `[data-view-color='blue']` |
| `--color-view-violet` | Ansichtsfarbe Violett (nur 3-px-Kante, Farbfeld) | `#b39afc` | `[data-view-color='violet']` |

### Helles Theme

Main setzt `nativeTheme.themeSource` aus `settings.json`. Der Renderer liest das über `prefers-color-scheme`; der Block `@media (prefers-color-scheme: light)` in `tokens.css` setzt die hellen Werte, dunkel bleibt der Standard in `:root`. Die Tabelle nennt jeden hellen Wert mit seiner Begründung. Kontraste sind nach WCAG 2.x berechnet, gemischte Tönungen über `--color-bg-panel`. AA heißt 4,5:1 für Text und 3:1 für Punkte, Fokusring und Ränder von Controls. Hinweis: Das helle Orange `--color-view-orange` (`#b85000`) und der helle Akzent `#94461a` sind verwandt. Sie bleiben unterscheidbar, weil die Ansichtskante links sitzt und die Akzentkante unten.

| Name | hell | Kontrast |
|---|---|---|
| `--color-bg-stage` | `#ffffff` | Bühne hell (R-B4); Code-Text 16,6, Text 17,5 |
| `--color-bg-app` | `#f1eee9` | warmes Grau, Basis; Text 15,1, gedämpft 6,5 |
| `--color-bg-panel` | `#f8f6f3` | Leisten/Dialoge heben sich hell vom App-Grund ab; Text 16,2, gedämpft 7,0, Akzent 6,2 |
| `--color-bg-raised` | `#ebe7e1` | Controls/Zeilen-Hover eine Stufe dunkler als Panel; Text 14,2, gedämpft 6,2, Akzent 5,4, ok 5,4, Gefahr 5,3, warn 5,2 |
| `--color-bg-hover` | `#e4dfd8` | Hover und „an“-Chips; Text 13,2, gedämpft 5,7, Akzenttext 5,0, ok 5,0, Gefahr 4,96, warn 4,8 |
| `--color-bg-input` | `#ffffff` | Eingaben weiß wie die Bühne; Text 17,5 |
| `--color-bg-selected` | `#f5dfcc` | ein opakes helles Kupfer; Text 13,6, gedämpft 5,9, Akzent 5,2 |
| `--color-bg-active` | `rgb(148 70 26 / 12%)` | Tönung aus hellem Akzent, auf Panel ≈ `#ece1d9`; Text 13,6, Akzent 5,2 |
| `--color-bg-drop` | `rgb(148 70 26 / 20%)` | ≈ `#e4d3c8`; Text 12,0, Akzent 4,6 |
| `--color-bg-tint` | `rgb(148 70 26 / 6%)` | ≈ `#f2ebe6`; Text 16,0 |
| `--color-overlay` | `rgb(0 0 0 / 5%)` | neutraler Hover nach dunkel statt nach hell; Text 14,6, gedämpft 6,3 |
| `--color-backdrop` | `rgb(29 25 21 / 40%)` | dimmt, ohne den Dialog zu erschlagen; Sperrbildschirm nutzt opakes `--color-bg-app` (unberührt) |
| `--color-border` | `#d6cfc6` | Haarlinie, Kontrast 1,43 auf Panel wie dunkel (1,47): Rolle „Linie“, kein alleiniger Control-Rand |
| `--color-border-strong` | `#8a7f73` | Hover-Rand/aktiver Tab; 3,6 auf Panel, 3,2 auf erhöht (≥ 3:1, besser als dunkel 2,45) |
| `--color-border-control` | `#857a6d` | Rand von Eingaben; 4,2 auf Weiß, 3,9 auf Panel (≥ 3:1) |
| `--color-text` | `#1d1915` | warmes Fast-Schwarz; ≥ 11,9 auf jeder Fläche |
| `--color-text-muted` | `#5a534b` | ≥ 5,2 auf jeder Fläche (kleinster Wert auf Drop-Tönung und Textauswahl), auf Hover 5,7 |
| `--color-text-code` | `#221e1a` | 16,6 auf Bühne |
| `--color-accent` | `#94461a` | Berner Kupfer, abgedunkelt: `#e8935a` hätte auf Weiß nur 2,4. Ton bleibt Kupfer (≈ 22°); Link/Text ≥ 5,0 auf Panel, erhöht und Hover, auf Drop-Tönung 4,6 (Panel) bzw. 4,3 (App-Grund), auf Textauswahl 4,6; Fokusring ≥ 3 überall |
| `--color-accent-hover` | `#7a3a12` | hell wird Hover dunkler (mehr Gewicht); 8,0 auf Panel |
| `--color-on-accent` | `#ffffff` | Text auf Primärknopf: 6,7 auf Akzent, 8,6 auf Akzent-Hover |
| `--color-selection-bg` | `#f2cfb3` | Textauswahl und xterm-Auswahl, helles Kupfer |
| `--color-selection-text` | `#1d1915` | 11,9 auf Auswahl |
| `--color-match-bg` | `#fcd34d` | alle Suchtreffer; Text `--color-text-code` 11,48, gegen Bühne 1,44 (kräftiges Bernstein statt Blassgelb: die Fläche muss auf Weiß über die Farbsättigung auffallen; die Information tragen zusätzlich Zähler und Rand) |
| `--color-match-current-bg` | `#f59e0b` | aktueller Treffer (Liste); Text 7,71, gegen übrigen Treffer 1,49 |
| `--color-match-current-border` | `#5c4500` | Rand des aktuellen Treffers: 4,24 gegen dessen Fläche, 9,11 gegen Bühne, gegen die Terminal-Auswahl `--color-selection-bg` ≥ 3:1 |
| `--color-ok` | `#116b34` | Text und Punkt; 6,1 Panel, 5,4 erhöht, 5,0 Hover |
| `--color-warn` | `#765c00` | Oliv-Gelb (≈ 47°), bewusst weg vom Kupfer, damit „Gelb ist nie Akzent“ erkennbar bleibt; 5,9 Panel, 4,8 Hover, 5,7 auf Warn-Fläche |
| `--color-warn-border` | `#d4b34a` | Rand einer Warnung, dekorativ wie dunkel |
| `--color-warn-bg` | `#fbf3d5` | Warn-Fläche; Text 15,7 |
| `--color-ok-bg` | `#e3f3e8` | Erfolgs-Fläche; Text 15,2, ok 5,75 |
| `--color-danger` | `#b42318` | Gefahr-Text und Produktionslinie; 6,1 Panel, 5,3 erhöht, 5,75 auf Gefahr-Fläche |
| `--color-danger-strong` | `#d92d20` | Punkte und Icons (3:1 genügt): 4,5 Panel, 3,65 Hover |
| `--color-danger-text` | `#7a1a12` | Text auf Gefahr-Fläche 9,3, auf Hover 8,1 |
| `--color-danger-bg` | `#fdeceb` | Gefahr-Fläche (Banner, Produktions-Chip); Text 15,3 |
| `--color-danger-bg-hover` | `#fadad7` | Gefahr-Knopf beim Hover |
| `--color-danger-border` | `#e59a93` | Gefahr-Rand, dekorativ wie dunkel |
| `--color-source-1` | `#1d5fb8` | Herkunft (nur Text): 6,21 Bühne, 5,76 Panel, 5,04 erhöht (Chip); dunkel 9,15 / 8,12 / 7,31 |
| `--color-source-2` | `#6b3fb8` | Herkunft (nur Text): 6,93 Bühne, 6,43 Panel, 5,63 erhöht; dunkel 9,24 / 8,20 / 7,38 |
| `--color-source-3` | `#0f6f73` | Herkunft (nur Text): 5,93 Bühne, 5,50 Panel, 4,81 erhöht; dunkel 10,76 / 9,55 / 8,60 |
| `--color-source-4` | `#9a2f8f` | Herkunft (nur Text): 6,61 Bühne, 6,13 Panel, 5,37 erhöht; dunkel 9,27 / 8,23 / 7,41 |
| `--color-view-red` | `#c1272d` | Ansichtskante: 5,41 Panel, 4,74 erhöht, 4,41 Hover, 5,84 Bühne; dunkel `#f05252`: 4,86 / 4,38 / 3,81 / 5,48 |
| `--color-view-orange` | `#b85000` | Ansichtskante: 4,65 Panel, 4,07 erhöht, 3,79 Hover, 5,02 Bühne; dunkel `#f97316`: 6,04 / 5,44 / 4,73 / 6,80 |
| `--color-view-yellow` | `#8a6a00` | Ansichtskante: 4,70 Panel, 4,12 erhöht, 3,83 Hover, 5,07 Bühne; dunkel `#e9c46a`: 10,13 / 9,12 / 7,94 / 11,41 |
| `--color-view-green` | `#1a7a3e` | Ansichtskante: 5,00 Panel, 4,37 erhöht, 4,07 Hover, 5,39 Bühne; dunkel `#5fcf8a`: 8,69 / 7,82 / 6,81 / 9,79 |
| `--color-view-blue` | `#1d63c4` | Ansichtskante: 5,36 Panel, 4,69 erhöht, 4,36 Hover, 5,78 Bühne; dunkel `#60a5fa`: 6,66 / 5,99 / 5,22 / 7,50 |
| `--color-view-violet` | `#6e43c2` | Ansichtskante: 6,00 Panel, 5,25 erhöht, 4,88 Hover, 6,47 Bühne; dunkel `#b39afc`: 7,21 / 6,49 / 5,65 / 8,12 |
| `--shadow-overlay` | `0 10px 28px rgb(40 30 20 / 18%)` | 45 % Schwarz wäre auf Hell ein Fleck |

### Abstände (`--space-*`)

| Name | Wert |
|---|---|
| `--space-2` | `2px` |
| `--space-4` | `4px` |
| `--space-6` | `6px` |
| `--space-8` | `8px` |
| `--space-10` | `10px` |
| `--space-12` | `12px` |
| `--space-16` | `16px` |
| `--space-20` | `20px` |
| `--space-24` | `24px` |
| `--space-32` | `32px` |

### Statuspunkt und Meldungsdauer (`--size-dot`, `--notice-ttl-*`)

| Name | Rolle | Wert | Beispiel |
|---|---|---|---|
| `--size-dot` | das eine Statuspunkt-Maß | `8px` | `.toast-dot`, `.connect-error-dot`, `.kube-dot`, Terminal-Tab-Punkt, `.workspace-dot` |
| `--toast-text-min` | Mindestbreite des Meldungstexts, bevor die Knöpfe in eine zweite Zeile rücken | `200px` | `.toast-text` |
| `--input-number` | Breite kurzer Zahlenfelder in den Einstellungen | `calc(6ch + 2 * var(--space-8) + 2px)` | `.settings-number input` |
| `--notice-ttl-info` | Anzeigedauer einer Info-Meldung (Ablaufbalken) | `5000ms` | `.toast[data-tone='info'] .toast-bar` |
| `--notice-ttl-ok` | Anzeigedauer einer Erfolgs-Meldung | `3000ms` | `.toast[data-tone='ok'] .toast-bar` |

Die Meldungsdauern heißen bewusst nicht `--dur-*`, denn R4 begrenzt jedes `--dur-*` auf 300 ms; sie sind keine Bewegung, sondern Anzeigezeit. Fehler bleiben stehen, bis man sie schließt.

### Radien (`--radius-*`)

| Name | Rolle | Wert | Beispiel |
|---|---|---|---|
| `--radius-sm` | innen | `4px` | Tabs, Zeilen, Menüeinträge |
| `--radius-md` | Standard | `5px` | Buttons, Eingaben, Popover |
| `--radius-lg` | groß | `8px` | Dialoge, Karten |
| `--radius-pill` | Pille | `999px` | Chips, Badges |

### Schrift (`--font-*`, `--fs-*`)

| Name | Wert |
|---|---|
| `--font-ui` | `'Inter Variable', system-ui, sans-serif` |
| `--font-mono` | `ui-monospace, 'Cascadia Mono', Consolas, monospace` |
| `--fs-xs` | `11px` |
| `--fs-sm` | `12px` |
| `--fs-md` | `13px` |
| `--fs-lg` | `14px` |
| `--fs-xl` | `18px` |
| `--fs-2xl` | `22px` |

### Controls und Leisten (`--control-*`, `--bar-*`)

| Name | Wert |
|---|---|
| `--control-xs` | `24px` |
| `--control-sm` | `28px` |
| `--control-md` | `32px` |
| `--control-lg` | `36px` |
| `--bar-sm` | `24px` |
| `--bar-md` | `32px` |
| `--bar-lg` | `44px` |
| `--width-search-status` | `12ch` (Breite des Trefferzählers der Suchleiste, kein Farbwert, deshalb nicht im hellen Block) |
| `--width-confirm-wide` | `560px` (Bestätigungsdialog mit drittem Knopf, alle Knöpfe in einer Reihe; kein Farbwert, deshalb nicht im hellen Block) |
| `--import-list-max` | `320px` (Höhe der Vorschauliste im Import, danach scrollt sie) |
| `--import-name-min` | `200px` (Basisbreite der Namensspalte in einer Import-Zeile, darunter bricht die Zeile um) |

### Kopplungen

Diese Werte stehen zusätzlich als Zahl im TSX. Wer einen ändert, ändert die TSX-Stelle mit; R17 schlägt sonst an.

| Token | Wert | gekoppelt an |
|---|---|---|
| `--bar-md` | `32px` | Pane-Kopf in `SplitTerminalArea.tsx` (Drop-Zonen, Panel-Rechteck `calc(… + 32px)`) |
| `--control-xs` | `24px` | `ROW_HEIGHT` in `ResourceTable.tsx` und `ContainerTable.tsx` (Fensterung) |
| `--bar-lg`, `--bar-sm` | `44px`, `24px` | schmale Seitenleiste (`top`/`bottom` in `styles.css`), Abstand des Fehlerhinweises |

### Ebenen (`--layer-*`)

Die Reihenfolge `header < popover < menu < modal < toast` ist verbindlich.

| Name | Wert | Rolle |
|---|---|---|
| `--layer-sticky` | `1` | klebende Tabellenköpfe |
| `--layer-handle` | `10` | Griffe |
| `--layer-chrome` | `25` | Pane-Chrome, Layout-Menü (+5) |
| `--layer-drag` | `45` | Drag-Vorschau, Marker (+1), schmale Seitenleiste |
| `--layer-header` | `60` | App-Kopf |
| `--layer-popover` | `70` | Workspace-Menü und andere DOM-Popover (native `popover` liegt im Top-Layer) |
| `--layer-menu` | `80` | Menüs |
| `--layer-modal` | `90` | Dialoge und Hilfe |
| `--layer-toast` | `100` | Hinweise |

Der Sperrbildschirm ist ein modaler `<dialog>` im Top-Layer und liegt über allen Ebenen, auch über `--layer-toast`. Öffnet während der Sperre ein anderer modaler Dialog, hebt der Sperrbildschirm sich sofort wieder an die Spitze des Top-Layers.

Beispiel: `z-index: var(--layer-modal)` oder `z-index: calc(var(--layer-chrome) + 5)`.

### Schatten und Fokus (`--shadow-*`, `--focus-*`)

| Name | Wert | Beispiel |
|---|---|---|
| `--shadow-overlay` | `0 10px 28px rgb(0 0 0 / 45%)` | Menüs, Popover |
| `--focus-outline` | `2px solid var(--color-accent)` | `outline: var(--focus-outline)` |
| `--focus-offset` | `2px` | `outline-offset: var(--focus-offset)` |
| `--focus-inset` | `inset 0 0 0 1px var(--color-accent)` | Listenfokus, Cursorzeile |

### Bewegung (`--ease-*`, `--dur-*`)

| Name | Rolle | Wert | Beispiel |
|---|---|---|---|
| `--ease-out` | Standard fürs Einblenden | `cubic-bezier(0.23, 1, 0.32, 1)` | Dialog, Popover |
| `--ease-in-out` | Bewegung im Bild | `cubic-bezier(0.77, 0, 0.175, 1)` | `tm-pulse` |
| `--ease-drawer` | Schubladen | `cubic-bezier(0.32, 0.72, 0, 1)` | reserviert |
| `--dur-press` | Druck-Feedback | `120ms` | `button:active` |
| `--dur-fade` | kurzes Einblenden, Fortschritt | `150ms` | `progress` |
| `--dur-popover` | Popover und Menüs | `160ms` | Picker, Layout-Menü |
| `--dur-hint` | Hinweise | `180ms` | `.file-drop-hint` |
| `--dur-modal` | Dialoge | `200ms` | `.confirm-dialog` |
| `--dur-toast` | Meldung (Eintritt; Austritt mit `--dur-fade`), Getrennt-Leiste | `220ms` | `.toast` |
| `--dur-pulse` | Puls (einzige Dauer über 300 ms) | `1000ms` | `tm-pulse` |

### Aliase

Aliase: entfernt in Stufe 2; die Namen `--ui-*`, `--surface*`, `--border`, `--text`, `--text-muted`, `--accent`, `--ui-radius`, `--ui-control-height`, `--ui-input-height` dürfen weder deklariert noch genutzt werden (R9, R12).

## Zustände

| Zustand | Regel in Stufe 1 |
|---|---|
| Hover Button (alle, auch Tabs, Chips und Picker-Option) | `--color-bg-hover` plus `--color-border-strong`, ohne Transition |
| Hover Menüeintrag `[role=menuitem]` | `--color-bg-active` |
| Hover Zeile | Baum und Kube-Tabelle `--color-bg-raised`, Dateizeile `--color-overlay` |
| Aktiv/an | View-Tab `--color-bg-active`. Kube-Art, Chip und Dock-Tab `--color-bg-hover` + `--color-border-strong` + Akzenttext. Terminal-Tab `--color-bg-stage` + `--color-border-strong` + Akzent-Unterkante |
| Einstellungs-Tab und Editor-Tab | `--color-bg-hover` + `--color-border-strong` + Akzenttext (wie Dock-Tab) |
| Ausgewählt (dauerhaft) | `--color-bg-selected`, Cursor `box-shadow: var(--focus-inset)` |
| Gedrückt (`aria-pressed`) | Icon-Wahl: Rand `--color-accent` + `--color-bg-selected`. `.assistant-toggle` bekommt zusätzlich `background: var(--color-bg-selected)`. `.root-row` hat nur `--color-bg-selected`. Der Dock-Format-Umschalter behält `--color-accent` + `--color-on-accent`. Quellen-Chip (`.kube-logs-chip`): an = Quellenfarbe, aus = `--color-text-muted` und durchgestrichen. Suchoptionen `.terminal-search-option`: Rand `--color-accent` + `--color-bg-selected`. Farbfeld `.view-swatch`: Rand `--color-accent` plus `inset 0 0 0 1px var(--color-accent)`. |
| Suchtreffer | Gelb ist hier Zustand („gefunden“, „aktuell“), nie Akzent; Kupfer bleibt bei Fokus, gedrückten Optionen und Auswahl. Alle Treffer: `--color-match-bg`. Aktueller Treffer: `--color-match-current-bg` plus Rand `--color-match-current-border`; Text bleibt `--color-text-code`. Im Terminal liegt beim aktuellen Treffer die xterm-Auswahl (`--color-selection-bg`) über der Fläche, weil das Addon den Treffer per `select()` auswählt; erkennbar ist er dort am Rand (Kontrast Rand gegen Auswahl dunkel ≈ 8,4, hell ≈ 6,2). `--color-match-current-bg` sieht man nur in der Liste „Logs aller Pods“. Kontrast dunkel / hell: Text auf alle Treffer 8,09 / 11,48, Text auf aktuellen Treffer 4,84 / 7,71, Rand gegen aktuellen Treffer 4,08 / 4,24, Rand gegen Bühne 12,45 / 9,11, alle Treffer gegen Bühne 1,83 / 1,44, aktueller gegen übrigen Treffer 1,67 / 1,49. Den aktuellen Treffer unterscheidet der Rand (≥ 3:1), die Fläche ist zusätzlich. Neue Farben greifen bei der nächsten Suchaktion, es gibt kein Live-Umfärben. |
| Drop-Ziel | einzelnes Ziel (Zeile, Tab, Pane-Vorschau, Ordner) `--color-bg-drop`, ganze Fläche (Dateiliste) `--color-bg-tint` + Akzent-Inset |
| Disabled | `.45` global, Menüeintrag und deaktivierte Baumzeile `.5` |
| Fokus | `outline: var(--focus-outline); outline-offset: var(--focus-offset)`, Listen `var(--focus-inset)`, Split-Griff und View-Drop `outline-offset: -2px`, Controls in den Köpfen von Editor und Assistent `outline-offset: calc(-1 * var(--focus-offset))` |
| Druck | `scale(.97)` über 120 ms, siehe Motion-Gate |

## Motion-Gate

Werkzeug ist immer CSS (Transition, `@starting-style` oder Keyframes), nie eine Bibliothek. Electron 44 kennt `@starting-style` und `:not()` mit Selektorliste. Jede Regel mit `transform` steht hinter `@media (prefers-reduced-motion: no-preference)` und liefert bei `reduce` nur Opazität. Hover-Transformationen gibt es nicht.

Neue Bewegung braucht einen Eintrag in dieser Tabelle. Maßstab sind Häufigkeit und Tastaturbedienung: Was oft oder per Tastatur ausgelöst wird, bewegt sich nicht.

| Kandidat | Häufigkeit | Entscheidung | Zweck | Eigenschaften, Kurve, Dauer, Origin | Reduced motion |
|---|---|---|---|---|---|
| Button `:active` (alle außer Ausnahmeliste) | zig/Tag | animieren, minimal | Feedback | `transform: scale(.97)`, `--ease-out`, `--dur-press` | kein Druck |
| Flache Druckelemente (siehe Ausnahmeliste unten) | 100+/Tag, teils Tastatur | nicht | Breite Flächen skalieren sichtbar, Listen- und Tabnavigation | eine `:not()`-Liste in `styles.css` | – |
| Übrige Dialoge: Bestätigungs-, KI-, Konflikt-, Release-Notes-Dialog (`.confirm-dialog`), Auto-Upload-Dialog (`.file-sync-dialog`) | gelegentlich | animieren | harten Wechsel vermeiden | `opacity 0→1`, `scale(.97)→1`, `--ease-out`, `--dur-modal`, `::backdrop` nur `opacity`, Origin `center`, kein Exit | nur `opacity` |
| Bestätigungen, die eine Taste auslösen kann (Kube-/Container-Aktionen `.kube-confirm`, Datei-Löschen `[data-instant]`) | Tastatur, Entf | nicht, erscheinen sofort | Tastatur-Aktionen werden nie animiert, ein Element hat ein Verhalten | die Ausnahme steht in den `:not(.kube-confirm):not([data-instant])` der Dialog-Regeln in `styles.css` | – |
| Einstellungen-Dialog (`.settings-dialog`) | gelegentlich, Klick oder `Strg+,` | per Klick animieren wie `.confirm-dialog`; per `Strg+,` und beim Zurück aus den KI-Anbietern sofort (`data-instant`) | harten Wechsel vermeiden, Tastatur bewegt nicht | keine eigene Regel: greift über `.confirm-dialog` und die Ausnahme `:not([data-instant])` in `styles.css` | nur `opacity` |
| Workflow-Palette (`.workflow-palette`) | Strg+Umschalt+Leertaste, 100+/Tag | nicht | Tastatur, Command-Palette | hat nicht die Klasse `.confirm-dialog` | – |
| Hilfe-Overlay Kube/Container (`.kube-modal`) | Taste `?` | nicht | Tastatur | liegt auf `--layer-modal`, über dem App-Kopf | – |
| Kontextmenü (`.context-menu`) | zig/Tag, Shift+F10 und Menütaste | nicht | Tastatur-erreichbar, hoher Takt | Schatten `--shadow-overlay` | – |
| Verbindungs-Picker (`.connection-picker`) | gelegentlich, nur Klick | animieren, nur Enter | Herkunft zeigen | `@starting-style` mit `opacity` und `scale(.97)`, `--ease-out`, `--dur-popover`. Der Origin ist der Auslöser: Mitte des „+“-Knopfes auf der zugewandten Kante, nach unten `top`, nach oben `bottom`. Kein Exit, kein `overlay`, kein `display`-Übergang (K3, K4). Das native RDP-Fenster würde den Fade-out abschneiden | nur `opacity` |
| Workspace-Menü (`.workspace-menu-content`) | gelegentlich, Klick | animieren | harten Wechsel vermeiden | Keyframes `workspace-menu-in` (`opacity`, `translateY(-4px)`), `--ease-out`, `--dur-popover`. Der Inhalt bleibt im `<details>` gemountet, deshalb startet ein Keyframe bei jedem `[open]` verlässlich, `@starting-style` nicht (B1). Kein Exit. `role="menu"` sitzt im Inhalt, der Umschalter bleibt `<details>` | Keyframe `workspace-menu-fade`, nur `opacity` |
| Layout-Menü (`.pane-layout-menu`) | gelegentlich, Button | animieren | wie oben | `@starting-style` mit `opacity` und `scale(.97)`, `--ease-out`, `--dur-popover`, Origin `top right` | nur `opacity` |
| Datei-Drop-Hinweis (`.file-drop-hint`) | selten | animieren | harten Wechsel vermeiden | `@starting-style` mit `opacity` und `translate(-50%, -8px)`, `--ease-out`, `--dur-hint` | nur `opacity` |
| Meldung ein/aus (`.toast`, alle drei Stufen) | gelegentlich, Ereignisse, nie per Taste | animieren, Herkunft von unten | `opacity`, `translateY(100%)→0`, `--ease-out`, Eintritt per `@starting-style` mit `--dur-toast` (220 ms), Austritt über `.is-closing` mit `--dur-fade` (150 ms) | nur `opacity` |
| Ablaufbalken (`.toast-bar`) | laufend bei Hinweis und Erfolg | behalten, Zustand | Keyframe `toast-bar` (`translateX(-100%)`, `linear`, Dauer `--notice-ttl-info` bzw. `--notice-ttl-ok`; `scaleX(0)` wäre R5), `.toast` schneidet per `overflow: hidden` ab. Hover und `document.hidden` pausieren über `.toast-stack.is-held` (`animation-play-state`) | Keyframe `toast-bar-width` (`width`, geduldet wie `progress`), gleiche Dauer |
| Vierte Meldung | selten | animieren | die älteste geht über `.is-closing` | nur `opacity` |
| Fehlerkarte (`.connect-error`) | gelegentlich, Ereignis | animieren, harter Wechsel | `opacity 0→1`, `scale(.97)→1`, `--ease-out`, `--dur-modal`, Origin Mitte | nur `opacity` |
| Getrennt-Leiste (`.connect-closed`) | gelegentlich, Ereignis | animieren bei Server- und Leerlauf-Trennung, sofort nach Abbrechen/Esc (`data-instant`) | `opacity`, `translateY(100%)→0`, `--ease-out`, `--dur-toast` | nur `opacity` |
| Verbindungskarte (`.connect-card`) | Enter | Warteanzeige, **nicht animiert**: erscheint nach 400 ms (`WAIT_MS`, im TSX) | – | – |
| Schritt-Punkte (`.connect-ring`) | 4× je Verbindung | nicht | Farbe springt; ein Farbübergang wurde abgelehnt | – |
| Cluster-Leiste (`.kube-connbar`) | Ereignis | nicht | Platz reserviert (`min-height: var(--control-sm)`), kein Farbübergang | – |
| „Gespeichert“-Label (`.busy-button`) | gelegentlich | animieren, Zustand | `.busy-face.is-fresh`: `opacity .4→1`, `--dur-fade`, `--ease-out`, nur nach dem ersten Zustandswechsel; Punkt `tm-pulse` während busy | Einblenden bleibt, der Puls steht |
| Statustext unten | häufig | nicht | Textwechsel, keine Bewegung | – | – |
| Sperrbildschirm (`.lock-screen`) | Timer oder Klick, Entsperren per Enter | nicht | Sicherheitsfläche erscheint sofort, Tastatur schließt sie | – | – |
| Willkommens-Tab (`.welcome-panel`) | Tab | nicht | wie Tabs | – | – |
| Einstellungs-Tabs, Tabs im Dialog „Bedienung des Verbindungsbaums“ und Tabs im Verbindungseditor: Wechsel | gelegentlich, Tastatur | nicht | Tastatur bewegt nicht | – | – |
| Ansichtskanten (Baum, Tab) | ständig | nicht | Kategorie, kein Ereignis | – | – |
| Tabs: Wechsel, Hinzufügen, Schließen | 100+/Tag, Tastatur | nicht | Tastatur, Layout-Eigenschaften | – | – |
| Tab-Drag: `.dock-preview`, `.tab-drop-marker`, `.is-dragging-tab` | Geste | nicht | folgt dem Zeiger | – | – |
| Dock auf/zu (`.kube-dock`) | Strg+J | nicht | Tastatur, Höhe ist Layout, xterm fittet neu | – | – |
| Seitenleiste auf/zu | mehrmals/Tag | nicht | Breite ist Layout, jedes Zwischenbild löst xterm-Resize aus | – | – |
| Baum auf/zu | zig/Tag, Tastatur | nicht | Listennavigation | – | – |
| Leiste im Kontextmenü (`.context-menu-bar`) | zig/Tag, Tastatur | nicht | wie Kontextmenü | – | – |
| Bedienung des Verbindungsbaums (`.tree-actions-dialog`) | gelegentlich, auch aus dem per Tastatur bedienbaren Kontextmenü | nicht, erscheint sofort (`data-instant`) | Tastatur bewegt nicht, ein Element hat ein Verhalten | greift über die Ausnahme `:not([data-instant])` in `styles.css` | – |
| Drag-Markierungen im Dialog (`.is-dragging`, `.is-drop-before`, `.is-drop-after`) | Geste | nicht | folgt dem Zeiger | – | – |
| Zeilenauswahl, Cursor (Baum, Datei, Kube) | 100+/Tag | nicht | Tastatur | – | – |
| Chips, Filter, Gruppieren | zig/Tag, Tasten `w`, `F` | nicht | Tastatur | – | – |
| Hover-Farbwechsel (alle) | zig/Tag | nicht | sofortiger Wechsel passt zu einem Terminal-Werkzeug | keine `transition` auf `background` oder `color` | – |
| „Beschäftigt“-Punkt, Tipp-Indikator | laufend | behalten, vereinheitlicht | Zustandsanzeige | `tm-pulse`, `--dur-pulse`, `--ease-in-out`, `infinite` | `animation: none` |
| Fortschrittsbalken (`progress`) | laufend | behalten | konstante Bewegung | `width`, `linear`, `--dur-fade`, geduldete Layout-Eigenschaft | `transition: none` |
| `.ctr-busy` | gelegentlich | nicht | Zustand, kein Übergang nötig; die Status-Zelle nennt den Zielzustand („stoppt“) statt Blässe | – | – |
| Tooltips | – | nicht | nur natives `title=` | – | – |
| Welcome-Liste, Release-Box | bei jedem leeren Workspace | nicht | kein Delight-Budget | – | – |
| „Logs aller Pods“: neue Zeilen, Sprung ans Ende (`.kube-logs-lines`) | laufend, bis 4×/s | nicht | Ausgabe wie Terminal; „Automatisch scrollen“ setzt `scrollTop` ohne `smooth` | – | – |
| Treffer-Sprung (xterm-Scroll, `scrollIntoView`) | per Tastatur, laufend | nicht | Tastatur; ohne `smooth` | – | – |
| Spinner, Skelette | – | nicht einführen | Warteanzeigen sind Text und Punkt nach 400 ms | – | – |
| Terminalausgabe, xterm-Cursor | – | nie | Terminal | xterm-Theme unangetastet | – |
| Theme-Wechsel | selten, Einstellung oder Windows | nicht | Farbwechsel ist Zustand, kein Ereignis | – | – |
| Liste ‚Zuletzt benutzt‘ (`.recent-vaults`) | beim Öffnen | nicht | Liste, Tastatur | – | – |

### Ausnahmeliste für das Druck-Feedback

Das Druck-Feedback steht als eine einzige Regel am Ende von `styles.css`. Sie nimmt diese flachen Elemente per `:not()` aus: `:disabled`, `[role='tab']` (Terminal-Tab, View-Tab, Kube-Art, Dock-Tab), `[role='menuitem']`, `.tree-toggle`, `.tree-node-button`, `.root-row`, `.welcome-list button`, `.kube-crumb`, `.kube-link`, `.kube-filter-chip`, `.kube-logs-chip`, `.kube-node`, `.kube-dock-format button`, `.link-button`, `.version-button`, `.update-button`, `.connection-picker-option`, `.pane-layout-menu button`, `.file-row-head button` , `.file-path nav button` und `.recent-vault-open`. Es gibt keine Override-Regel und damit keinen Spezifitätswettlauf, denn `styles.css` steht im Bundle zuletzt. Neue flache Druckelemente kommen in diese Liste.

## Meldungen

Drei Muster, je nach Ort der Ursache.

| Muster | Wann | Bausteine |
|---|---|---|
| **Feld** | Eine Eingabe ist falsch | `.field-error` unter dem Feld, `aria-invalid` am Feld, Fokus zum Feld. Text im Du-Imperativ ohne „Bitte“ („Gib einen Namen ein.“) |
| **Bereich** | Ein Bereich (Seitenleiste, Menü, Terminal) kann etwas nicht | `.area-error` mit Gefahr-Fläche, Satz und Knopf; im Terminal die Fehlerkarte `.connect-error` mit Ursache, nächstem Schritt, Primär- und Sekundärknopf und aufklappbaren Details. `.tree-error` bleibt nur als Zeilenhinweis in den Container-Kindern |
| **Global** | Ein Hintergrundereignis ohne Ort | Meldung (`.toast`) unten rechts in drei Stufen: Fehler (bleibt, bis man sie schließt), Info (`--notice-ttl-info`), Erfolg (`--notice-ttl-ok`). Höchstens drei sichtbar, Titel plus Ursache, optional ein Knopf |

Jede Meldung beantwortet Was, Warum und Was jetzt. Der Verbindungszustand liegt im Bereich: Verbindungskarte mit Schritten (`.connect-card`, nach 400 ms), Fehlerkarte (`.connect-error`) und Getrennt-Leiste (`.connect-closed`) mit „Neu verbinden“. Der Cluster zeigt das Neuverbinden in der Leiste `.kube-connbar` statt durch Ausgrauen.

Die Leiste „Weiterleitungen“ (`.forward-bar`) steht unter der Ausgabe einer verbundenen SSH-Sitzung, mindestens `var(--control-sm)` hoch, ohne Bewegung.

Die Suchleiste (`.terminal-search`) sitzt oben im Terminal-Panel, auch in Dock-Terminals mit Logs und in „Logs aller Pods“, und hat keine Bewegung. Am Anfang steht eine dekorative Lupe (`.terminal-search-icon`, `aria-hidden`, `--color-text-muted`), damit die Suche in „Logs aller Pods“ vom Filterfeld darüber zu unterscheiden ist. Sie hat die Optionen `Aa`, `.*` und `ab` (`.terminal-search-option`) und einen Trefferzähler mit `min-width: var(--width-search-status)`. Der Link-Hinweis (`.terminal-link-hint`) erscheint unten rechts im Terminal, solange die Maus über einem Link steht, ohne Bewegung. Der Aktivitäts-Ring (`.tab-activity`) steht nach dem Namen eines nicht sichtbaren Tabs mit neuer Ausgabe, neutral in `--color-text` und mit fettem Namen, ohne Animation. „An alle“ (`.broadcast-chip`) und die Warn-Linie (`.pane-chrome.is-broadcast`) zeigen, dass die Eingabe an mehrere Bereiche geht. Gelb ist hier Zustand, nie Kupfer.

## Regeln für neues CSS

- Jede Fläche hat ihre Datei mit eigenem Präfix (`.kube-`, `.ctr-`, `.file-`, `.assistant-`, `.workflow-`, `.tree-`/`.vault-`, `.pane-`/`.view-`).
- Es gilt nur `var(--…)` aus `tokens.css`. Keine Hex-, `rgb()`-, `hsl()`-Literale, kein `var(--x, #fallback)`, keine literalen `ms`, kein `cubic-bezier`, keine `z-index`-Zahlen und keine eigenen Custom Properties.
- Höhen, Schriftgrößen und Abstände nur als Token (R14–R16).
- Die Aliase sind entfernt; ihre Namen sind weder als Deklaration noch als `var()` erlaubt (R9, R12).
- Neue Motion braucht einen Eintrag in der Gate-Tabelle und `prefers-reduced-motion` in derselben Datei. Bewegung mit `transform` steht hinter `@media (prefers-reduced-motion: no-preference)`, `:hover`-Bewegung hinter `@media (hover: hover)`.
- Kein `transition: all`, keine Keyword-Easings außer `linear`.
- Inline-`style` gibt es nur für berechnete Geometrie (Einrückung, Breite, Position), nie für Farbe.
- Die Bühnenflächen `.terminal-panel`, `.terminal-container`, `.split-terminal-stage`, `.rdp-surface` und `.kube-dock-terminal` bekommen weder `transform` noch `transition`, `animation`, `filter` oder `will-change`.
- Warteanzeigen erscheinen erst nach 400 ms; was schneller fertig ist, flackert nicht.
- Kupfer ist nie ein Zustand, Gelb ist nie ein Akzent.
- Ein Statuspunkt-Maß: `--size-dot`. Punkte sind Kreise aus `currentColor` oder einer Zustandsfarbe, nie ein Textglyph „●“. Einzige Ausnahme ist der Workspace-Punkt (`.workspace-dot`): Schmuck in der Nutzerfarbe, nie Zustand; ohne Farbe hält `.workspace-dot.is-empty` den Platz (`visibility: hidden`), damit Namen fluchten.
- Chevrons sind SVG (`<path d="m5 9 7 7 7-7"/>`, 12 px, `aria-hidden`); die Richtung kippt die Klasse `.chevron.is-up` (`rotate(180deg)`) ohne Transition. Sortier- und Gruppen-Glyphen in Tabellen bleiben Text.
- Erlaubte Farbausnahmen außerhalb von CSS:
  - `ConnectionIcon.tsx`, `FolderIcon.tsx`, `WorkspaceDot.tsx`: die vom Nutzer gewählte Verbindungs-, Ordner- bzw. Workspace-Farbe (Daten, nur gültiges `#RRGGBB` bei Ordnern und Workspaces; der Workspace-Punkt bekommt sie als `color` und malt mit `currentColor`).
  - `ColorField.tsx` (`APPEARANCE_PICKER_FALLBACK`, von `AppearanceFields.tsx` weiter exportiert): der Startwert `#aeb3bc` für `input[type=color]`, der Hex braucht und `--color-text-muted` entspricht.
  - `terminal-theme.ts`: die xterm-Farben kommen aus den Tokens; die Fallbacks sind die Tokenwerte und werden vom Test geprüft.
  - `src/main/index.ts`: `backgroundColor` des Fensters vor dem ersten Frame (`#0e141e` dunkel = `--color-bg-app`, `#f1eee9` hell).
- Benannte Farben (`red`, `white` und so weiter) prüft der Lint nicht, sie sind trotzdem verboten.

## Prüfung

Der Test `src/renderer/src/design-tokens.test.ts` liest alle CSS-Dateien unter `src/renderer/src` und meldet Verstöße als `<Datei> <Regel> <Selektor> { <Eigenschaft>: <Wert> }`.

- **R0:** Der Test findet mindestens die zwölf bekannten Stylesheets.
- **R1:** Außerhalb von `tokens.css` steht in keinem Wert ein Hex- oder Farbfunktionsliteral und kein `var(--x, Fallback)`.
- **R2:** `transition` und `transition-property` enthalten kein `all`.
- **R3:** Bewegungswerte nutzen keine Keyword-Easings, und außerhalb von `tokens.css` steht weder `cubic-bezier(` noch `steps(`.
- **R4:** Außerhalb von `tokens.css` steht in Bewegungswerten keine literale Dauer, und in `tokens.css` ist jedes `--dur-*` höchstens 300 ms, außer `--dur-pulse`.
- **R5:** Kein Wert enthält `scale(0)`.
- **R6:** `z-index` ist nur `auto`, `var(--layer-*)` oder `calc(var(--layer-*) ± n)`, ein `!important` wird vorher abgetrennt.
- **R7:** Eine Datei mit Bewegung enthält einen Block unter einer `prefers-reduced-motion`-At-Rule (Kommentare zählen nicht).
- **R7b:** `transform`-Bewegung in `@starting-style`, bei `:active` oder in einem Transition-Wert liegt hinter `prefers-reduced-motion: no-preference`. Das gilt auch für `animation`/`animation-name` mit einem Keyframe, dessen Schritte `transform`, `translate`, `scale` oder `rotate` setzen. Bewegte Keyframes werden über alle Dateien gesammelt.
- **R8:** `:hover`-Regeln mit Bewegung liegen in `@media (hover: hover)`.
- **R9:** `tokens.css` deklariert die drei Kurven wörtlich, alle `--color-*`-Namen und `@keyframes tm-pulse`, keinen Alias, und die Ebenen sind nach `header < popover < menu < modal < toast` geordnet.
- **R10:** `styles.css` beginnt mit `@import './tokens.css';`, und keine andere Datei enthält `@import`.
- **R11:** Außerhalb von `tokens.css` deklariert keine Regel eine Custom Property.
- **R12:** Kein Wert nutzt einen Alias, auch nicht in `tokens.css`.
- **R13:** Bühnenflächen deklarieren kein `transform`, `translate`, `scale`, `rotate`, `transition*`, `animation*`, `filter` und `will-change`.
- **R14:** `height` und `min-height` enthalten kein Literal zwischen 17 und 47 px.
- **R15:** `font-size` und die Größe in `font` sind nie ein px-Literal.
- **R16:** `padding*`, `margin*` und `gap` enthalten als Literal nur 0, 1 px, negative Werte oder ab 48 px.
- **R17:** `tokens.css` hält `--control-xs`, `--bar-sm`, `--bar-md`, `--bar-lg`, die zehn `--space-*` und `--dur-toast` auf ihren Werten und deklariert keine weiteren `--space-*`. Für `.app-status`, `.app-header` und `.view-bar` muss der Basisteil von `flex` bzw. `flex-basis` ein `var(--bar-*)` sein.
- **R18:** Jeder `var(--name)` in einer Datei, die kein Token-File ist, muss in `tokens.css` deklariert sein. Ausnahmen sind in derselben Datei deklarierte Variablen und die Erlaubnisliste `INLINE_VARS` im Test für Variablen, die TSX per Inline-Style setzt (heute leer).
- **R19:** Der helle Block in `tokens.css` deklariert jedes `--color-*` aus R9, dazu nur `color-scheme` und `--shadow-overlay`.

Der Selbsttest `flags every rule` lintet eine Fixture mit je einem Verstoß, eine Negativ-Fixture muss 0 Treffer liefern.

**Feel-Check** vor dem Merge, im DevTools-Animations-Panel bei fünffacher Dauer: Der Dialog skaliert aus der Mitte, der Picker wächst aus dem „+“-Knopf, das Layout-Menü wächst von oben rechts, das Workspace-Menü gleitet bei jedem Öffnen 4 px herab und der Drop-Hinweis kommt von oben. `.icon-button` (32 px) und `.primary-button` geben sichtbar, aber nicht wackelig nach. Mit emuliertem `prefers-reduced-motion: reduce` blenden alle nur ein, Buttons drücken nicht, und der Puls steht. Der Fehlerhinweis kommt von unten und geht auf demselben Weg schneller zurück.

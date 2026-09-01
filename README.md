# Minecraft im Browser — ohne WebGL

Ein spielbarer Minecraft-Klon, der ausschließlich mit HTML, CSS und
JavaScript (ES5) läuft. Kein WebGL, keine Bilddateien, keine Bibliotheken,
kein Build-Schritt. Dadurch startet das Spiel auch im NetFront-Browser des
**Nintendo 2DS / 3DS**.

---

## Starten

Einfach `index.html` öffnen — oder, falls der Browser bei `file://`
zickt, einen kleinen Server nehmen:

```bash
python3 -m http.server 8123
```

Dann `http://<rechner-ip>:8123/` aufrufen. Auf dem 2DS führt
`2ds.html` zur passend vorkonfigurierten Fassung.

### Aufrufparameter

| Parameter | Wirkung |
|---|---|
| `?preset=nintendo` | kleinste Welt, 16 Blöcke Sicht, sehr grobe Auflösung |
| `?preset=low` \| `medium` \| `high` | größere Welten und Sichtweiten |
| `?new=1` | vorhandenen Speicherstand ignorieren |

Ohne `?preset=` erkennt das Spiel die Plattform selbst. Wird eine Vorgabe
ausdrücklich verlangt, überschreibt sie gespeicherte Qualitätseinstellungen.

---

## Steuerung

**Tastatur und Maus**

| Taste | Wirkung |
|---|---|
| `W` `A` `S` `D` / Pfeiltasten | laufen |
| Maus | umsehen (Klick ins Bild fängt den Zeiger ein) |
| Linke Maustaste | abbauen (halten) |
| Rechte Maustaste | setzen / Werkbank und Ofen öffnen |
| `Leertaste` | springen, im Wasser auftauchen, beim Fliegen steigen |
| `Umschalt` | schleichen (schützt vor dem Herunterfallen), beim Fliegen sinken |
| `Strg` | sprinten |
| `1`–`9`, Mausrad | Schnellzugriff wählen |
| `E` | Inventar |
| `F` | Fliegen an/aus |
| `G` | Kreativ- / Überlebensmodus |
| `Q` | gehaltenen Gegenstand wegwerfen |
| `R` | wiederbeleben |
| `F3` | Debug-Anzeige |
| `F5` | speichern |
| `Esc` | Menü |

**Touch und Stylus** (2DS, Smartphone, Tablet)

Über das Bild ziehen zum Umsehen, Steuerkreuz unten links zum Laufen,
Tasten rechts für Springen/Abbauen/Setzen/Inventar/Menü. Ein kurzer Tipp
auf einen Block baut ihn ab. Im Inventar nimmt ein kurzer Tipp den ganzen
Stapel, langes Drücken die Hälfte.

Auf dem 2DS zeigt der Browser die Seite zunächst oben. Unten auf
**Bildschirm tauschen** gehen, damit das Spielbild auf dem Touchscreen
liegt und der Stylus funktioniert.

---

## Was drin ist

* **Weltgenerierung** — Perlin-Rauschen mit Grundrelief, Feinstruktur und
  Gebirgsmaske; vier Biome (Ebene, Wald, Wüste, Schnee), Strände, Seen und
  Ozeane, Bäume in zwei Holzarten, Kakteen, röhrenförmige Höhlensysteme,
  Erzadern nach Tiefe, Lava in den untersten Schichten.
* **Beleuchtung** — getrenntes Sonnen- und Blocklicht (je 4 Bit), Flood-Fill
  über Eimerwarteschlangen, Tag-Nacht-Wechsel über 10 Minuten, Nachführung
  nur im betroffenen Umkreis.
* **Bauen** — 55 Blockarten, Abbauzeiten nach Härte und Werkzeug,
  Abbaurisse, Auswahlrahmen, Beute ins Inventar.
* **Handwerk** — 36 Rezepte, 2×2 im Inventar und 3×3 an der Werkbank,
  form- und formfreie Rezepte, 16 Werkzeuge in vier Stufen.
* **Ofen** — Verhüttung mit Brennstoffverbrauch und Fortschrittsanzeige,
  läuft auch bei geschlossenem Fenster weiter.
* **Überleben** — Leben, Nahrung, Luft; Fall-, Ertrinkens-, Lava- und
  Kaktusschaden; Regeneration; Essen; Tod und Wiederbelebung.
* **Kreativmodus** — Fliegen, sofortiger Abbau, Palette aller Blöcke.
* **Speichern** — kompletter Weltzustand lauflängenkodiert im
  `localStorage` (52 kB bis 410 kB je nach Weltgröße).

Bewusst **nicht** enthalten: Kreaturen, Mehrspieler, Redstone-Schaltungen,
Ackerbau, Zaubertische, unendliche Welten. Die Welt ist endlich, wie in
Minecraft Classic.

---

## Wie es funktioniert

### Der Renderer

Ohne WebGL bleibt nur Software-Rasterung. Statt Dreiecke zu füllen,
schickt `js/render.js` **pro Bildpunkt einen Strahl** durch das Voxelgitter
(3D-DDA nach Amanatides/Woo) und schattiert den ersten getroffenen Block.

Das hat einen entscheidenden Vorteil für so unterschiedliche Geräte: die
Kosten hängen fast ausschließlich an der Zahl der Strahlen. Die Szene wird
intern klein gerendert und danach hart hochskaliert — ein 2DS rechnet
64×48 Strahlen, ein Desktop 320×200, bei identischem Code.

Optimierungen im heißen Pfad:

* Richtungsvektoren bleiben **unnormiert**, die Strecke ergibt sich am Ende
  aus `t · |dir|`. Dadurch ist `dy` pro Bildzeile konstant und die gesamte
  Y-Vorbereitung der DDA lässt sich aus der inneren Schleife ziehen.
* Helligkeit über eine `32×256`-Tabelle statt Gleitkommarechnung.
* Alle Blockeigenschaften liegen flach in typisierten Arrays, nicht in
  Objekten.
* Durchsichtige Blöcke (Wasser, Glas, Eis) unterbrechen den Strahl nicht,
  sondern färben ihn ein — daraus ergibt sich der Unterwasserblick von
  selbst.

Ausgabe läuft über `ImageData` mit `Uint32`-Sicht. Fehlt beides, greift ein
`fillRect`-Pfad, der gleichfarbige Nachbarn einer Zeile zu einem Rechteck
zusammenfasst.

### Warum das Strahlenbudget statt eines festen Faktors

Ein fester Skalierungsfaktor („1:2") bedeutet auf einem 400×240-Handheld
etwas völlig anderes als auf einem 2560×1440-Monitor. Jede Qualitätsvorgabe
nennt deshalb ein **Strahlenbudget**; der Faktor ergibt sich aus Budget und
tatsächlicher Fenstergröße. Zusätzlich misst `adapt()` die Rechenzeit pro
Bild und hält sie zwischen 13 und 42 ms.

### Texturen ohne Bilddateien

`js/blocks.js` zeichnet alle 60 Texturen beim Start aus einem seedbaren
PRNG — Bruchstein aus überlappenden Kreisen, Ziegel aus versetzten Reihen,
Baumstämme aus Jahresringen. Die Symbole im Inventar entstehen in
`js/icons.js` als isometrische Würfel aus denselben Texturen. Das Spiel
kommt damit ohne einen einzigen Netzwerkzugriff aus.

---

## Grenzen und ehrliche Einschätzung

**Zur 2DS-Tauglichkeit:** Die Fassung ist konsequent auf den 3DS-Browser
ausgelegt — durchgehend ES5, keine Pfeilfunktionen, keine Klassen, kein
`let`/`const`, Rückfallebenen für fehlende Typed Arrays, fehlendes
`requestAnimationFrame`, fehlendes `ImageData` und fehlendes
`localStorage`; Mauseingaben statt Touch-Events, weil NetFront beim
Stylus-Kontakt gewöhnliche Mausereignisse erzeugt; das Layout ist auf
320×240 ausgelegt.

Getestet wurde jedoch auf einem Desktop-Browser bei 320×240, **nicht auf
echter Hardware** — ich habe kein Gerät. Die Rechenleistung eines 2DS
(268-MHz-ARM11, JavaScript-Interpreter ohne JIT) liegt grob zwei
Größenordnungen unter der eines heutigen Rechners. Bei 4800 Strahlen
kostet ein Bild hier 1,4 ms; auf dem Gerät sind einstellige Bildraten zu
erwarten. Die automatische Anpassung reagiert darauf und senkt die
Auflösung selbständig weiter. Die Weltgenerierung dauert hier 44 ms und
dürfte dort um zehn Sekunden liegen — sie läuft in Zeitscheiben mit
Fortschrittsbalken, blockiert den Browser also nicht.

Sollte es auf dem Gerät klemmen, sind die wahrscheinlichsten Ursachen
Arbeitsspeicher (die Welt belegt ~590 kB in typisierten Arrays) oder eine
fehlende Canvas-Funktion. Der `fillRect`-Pfad fängt Letzteres ab.

**Weitere Grenzen**

* Endliche Welt, kein Nachladen von Gebieten.
* Wasser und Lava fließen nicht; sie sind statische Blöcke.
* Sand und Kies fallen nicht herunter.
* Keine Kreaturen, daher auch keine Kämpfe — Schwerter sind derzeit nur
  Sammelstücke.
* Die inkrementelle Lichtnachführung ist im Umkreis exakt (gegen die
  vollständige Neuberechnung geprüft: null Abweichung); bei sehr großen
  Bauwerken in einem Zug kann der Rand kurz veralten.

---

## Aufbau

```
index.html      Spielseite, lädt die Skripte in fester Reihenfolge
2ds.html        Startseite für Nintendo 2DS/3DS
css/game.css    Layout, HUD, Fenster; Media Queries bis hinab auf 320x240
js/compat.js    Feature-Erkennung und Rückfallebenen
js/noise.js     Perlin-Rauschen (2D/3D) und seedbarer PRNG
js/blocks.js    Block- und Item-Register, prozedurale Texturen
js/world.js     Voxelspeicher, Terrain, Licht, Speicherstand
js/render.js    Raycaster und Zielerfassung
js/player.js    Physik, Kollision, Leben und Nahrung
js/inventory.js Inventar, Rezepte, Ofenlogik
js/icons.js     Symbole für Inventar und Schnellzugriff
js/input.js     Tastatur, Maus, Touch/Stylus
js/ui.js        HUD und alle Bildschirme
js/game.js      Spielschleife, Abbau/Setzen, Einstellungen
```

Die Skripte hängen nur in dieser Reihenfolge voneinander ab und
kommunizieren über globale Konstruktoren — bewusst keine Module, damit
kein Bundler nötig ist und alte Browser nichts umschreiben müssen.

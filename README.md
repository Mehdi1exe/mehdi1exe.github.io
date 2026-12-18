# chess.de – Version 12

Eine browserbasierte Schachplattform mit Computergegnern, Spielerprofilen,
Freundesliste, Online-Herausforderungen, Brettdesigns und auswählbaren Figuren.

## Veröffentlichung auf GitHub Pages

1. ZIP entpacken.
2. Alle Dateien in die oberste Ebene des Repositorys `Mehdi1exe/mehdi1exe.github.io` hochladen und vorhandene Dateien überschreiben.
3. Den Ordner `pieces/sahne` kannst du mit hochladen; das Sahne-Set ist zusätzlich direkt in `app.js` eingebettet und benötigt den Ordner zum Anzeigen nicht.
4. Unter **Settings → Pages** Branch `main` und Ordner `/ (root)` prüfen.
5. Website danach mit `Strg+F5` (PC) oder vollständig neu laden (Handy).

## Supabase (für Konten und Synchronisierung)

`config.js` enthält absichtlich leere Werte. Trage dort deine eigene **Project URL** und den öffentlichen **anon/publishable Key** ein. Bei einem neuen Projekt `supabase-setup.sql` vollständig ausführen. Wenn dein bisheriges Projekt bereits mit Version 10 eingerichtet wurde, reicht `supabase-v11-update.sql`.

In Supabase unter **Authentication → URL Configuration** die GitHub-Pages-Adresse als Site URL sowie als Redirect URL eintragen.

**Wichtig:** Niemals einen `service_role`- oder Secret-Key in `config.js` eintragen oder öffentlich hochladen. Der Browser darf nur den öffentlichen anon/publishable Key verwenden.

## Version 12

- Sahne-Figuren liegen direkt als SVG-Daten in `app.js`, sodass fehlende Unterordner keine leeren Felder mehr verursachen.
- Touchgeräte nutzen Tippen auf Figur und Zielfeld. Am PC bleibt Ziehen möglich.
- Figuren werden auf die Feldgröße begrenzt und zentriert.
- Weichere Zug- und Rückbewegungsanimationen sowie Rücksicht auf reduzierte Bewegung.
- Supabase-Designspeicherung akzeptiert jetzt auch das Sahne-Figuren-Set.

Die Dateien wurden auf JavaScript-Syntax, die eingebetteten SVGs und die ZIP-Struktur geprüft. Ein echter Mehrgeräte-Test ist erst mit deinen Supabase-Projektdaten möglich.


## Version 12
Das Layout der Spielzentrale wurde mit eigener Navigation und Spiel-Tabs überarbeitet. SVG-Figuren aus Data-URIs werden jetzt direkt gecacht.
\n\nVERSION 13 – UNTERSEITEN & PARTIEANALYSE\n- Navigation öffnet eigene Seiten für Partien, Spieler, Design und Analyse.\n- Partien-Seite zeigt die Zugliste.\n- Analyse-Seite bündelt Bewertungsverlauf, Zugklassifikation und Engine-Genauigkeit.\n- Analyse kann direkt über die Brett-Aktion oder über die Navigation gestartet werden.\n
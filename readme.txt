chess.de – Version 12
====================

WAS IST NEU?
------------
- Selbst enthaltene Sahne-Figuren (12 SVG-Dateien in app.js).
- Keine Abhängigkeit mehr vom Upload eines zusätzlichen Figuren-Ordners,
  damit am PC keine leeren/kaputten Figuren angezeigt werden.
- Touchgeräte: Figur antippen, danach Zielfeld antippen.
- PC: Ziehen und Klicken bleibt möglich.
- Figuren passen sich der Feldgröße an.
- Weichere Zug- und Rückbewegungsanimationen.
- Supabase-Skript akzeptiert auch das Sahne-Figuren-Set.

VERÖFFENTLICHEN
---------------
1. ZIP entpacken.
2. Alle enthaltenen Dateien in die oberste Ebene dieses Repositories laden:
   https://github.com/Mehdi1exe/mehdi1exe.github.io
3. Vorhandene Dateien überschreiben.
4. Unter Settings > Pages Branch "main" und Ordner "/ (root)" prüfen.
5. Website vollständig neu laden. Unten muss "Version 12" stehen.

SUPABASE
--------
1. Eigenes Supabase-Projekt erstellen.
2. Project Settings > API öffnen und Project URL sowie den öffentlichen
   anon/public bzw. publishable Key kopieren.
3. Beide Werte in config.js eintragen:
   SUPABASE_URL und SUPABASE_ANON_KEY.
4. Bei einem bereits eingerichteten älteren Projekt supabase-v11-update.sql ausführen. Bei einem ganz neuen Projekt stattdessen supabase-setup.sql vollständig ausführen.
5. Auth > URL Configuration öffnen. Die GitHub-Pages-Adresse als Site URL
   und als Redirect URL hinterlegen.
6. Website neu laden, anmelden und Design ändern. Das Design wird danach im
   Spielerprofil gespeichert und kann auf anderen Geräten geladen werden.

SICHERHEIT
----------
- Nur den öffentlichen anon/publishable Key in config.js verwenden.
- Niemals service_role- oder Secret-Keys im Browser hinterlegen oder hochladen.
- Die Supabase-RPC speichert nur das Design des angemeldeten Kontos.
- Das Supabase-Projekt in deinem persönlichen Konto kann ich nicht selbst
  anlegen. SQL und Website-Anbindung sind vorbereitet; Project URL und
  öffentlicher Key müssen aus deinem Konto eingesetzt werden.

PRÜFUNGEN
---------
JavaScript-Syntax: geprüft.
12 SVG-Daten im app.js eingebettet: geprüft.
Supabase-Designvalidierung für "sahne": geprüft.
ZIP-Archiv: wird vor Ausgabe getestet.
Ein echter Mehrgeräte- und Gerätetest hängt von deinem Supabase-Projekt und
deinem PC/Handy ab.
\n\nVERSION 13 – UNTERSEITEN & PARTIEANALYSE\n- Navigation öffnet eigene Seiten für Partien, Spieler, Design und Analyse.\n- Partien-Seite zeigt die Zugliste.\n- Analyse-Seite bündelt Bewertungsverlauf, Zugklassifikation und Engine-Genauigkeit.\n- Analyse kann direkt über die Brett-Aktion oder über die Navigation gestartet werden.\n
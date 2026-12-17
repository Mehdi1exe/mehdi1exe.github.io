chess.de – Version 10.1
====================

Was ist neu?
------------
- Modernisierte, responsive Oberfläche mit Spielerleisten, Profilanzeige und Schachuhr.
- 12 auswählbare Computergegner mit verschiedenen Stärken.
- Mehrere CDN-Fallbacks für chess.js: Wenn jsDelivr nicht erreichbar ist, werden weitere Quellen probiert.
- Überarbeitete Kontoansicht mit Passwort-Wiederholung.
- Partienanalyse mit Bewertungsverlauf und Zugklassifizierung.
- Private Freundesräume per Raumcode (PeerJS).
- Automatische Online-Gegnersuche über Supabase mit ähnlicher Wertung und gleicher Bedenkzeit.
- Supabase-RPCs speichern Ergebnisse und Online-Züge mit Zugriffskontrolle.

WICHTIG: So veröffentlichst du die neue Version
------------------------------------------------
1. Öffne dein Repository: https://github.com/bulanikmehdi-sudo/chessboard
2. Lade die Dateien aus dieser ZIP in die oberste Ebene des Repositories:
   index.html, style.css, app.js, config.js, chessboard.js,
   stockfish-worker.js und fallback-engine.js.
3. Überschreibe die alten Dateien. Alte Dateien, die nicht mehr benötigt werden, kannst du entfernen.
4. Öffne Settings > Pages und prüfe, ob Branch "main" und Ordner "/ (root)" gewählt sind.
5. Warte, bis GitHub Pages die neue Version veröffentlicht hat, dann öffne die Website mit Strg+F5.
6. Unten auf der Seite muss "Version 10.1" stehen.

Konten und automatische Online-Gegnersuche einrichten (Supabase)
-----------------------------------------------------------------
Die Website kann lokal ohne Backend geöffnet werden. In diesem Modus sind Konten nur in diesem Browser gespeichert.
Für echte Konten auf mehreren Geräten und automatische Online-Gegnersuche brauchst du ein Supabase-Projekt:

1. Erstelle unter https://supabase.com ein neues Projekt.
2. Öffne im Supabase-Projekt den SQL Editor.
3. Füge den gesamten Inhalt von "supabase-setup.sql" ein und führe ihn aus.
4. Öffne Authentication > Providers > Email und aktiviere E-Mail-Anmeldungen.
5. Aktiviere die Bestätigung von E-Mail-Adressen. Öffne Authentication > Email Templates > Confirm signup und verwende im Nachrichtentext den Platzhalter <code>{{ .Token }}</code>, damit Supabase einen Zahlencode statt nur eines Bestätigungslinks versendet.
6. Unter Authentication > URL Configuration trägst du deine Website-Adresse als Site URL ein:
   https://bulanikmehdi-sudo.github.io/chessboard/
   Füge dieselbe Adresse auch zu den erlaubten Redirect URLs hinzu.
7. Öffne Project Settings > API. Kopiere die Project URL und den anon/public Key.
8. Trage beide Werte in config.js ein:
   SUPABASE_URL: 'https://DEIN-PROJEKT.supabase.co'
   SUPABASE_ANON_KEY: 'DEIN_PUBLIC_ANON_KEY'
9. Lade config.js erneut in das Repository hoch und aktualisiere die Website mit Strg+F5.
10. Teste Registrierung, E-Mail-Code, Abmeldung, erneute Anmeldung und anschließend die automatische Gegnersuche mit zwei verschiedenen Konten.

E-Mail-Zustellung
-----------------
Der eingebaute Supabase-Mailversand ist für echte Nutzung begrenzt. Für zuverlässige Zustellung kann im Supabase-Projekt ein eigener SMTP-Dienst eingerichtet werden.
Der E-Mail-Code wird vom Supabase-Auth-System verschickt.

Sicherheit
----------
- Nur den öffentlichen anon/publishable Key in config.js verwenden.
- NIEMALS den Supabase service_role Key, Passwörter oder private Zugangsdaten veröffentlichen.
- Das SQL aktiviert Row Level Security und begrenzt Partien und Züge auf die beiden beteiligten Konten.
- Die Elo-Änderung für Bot-Partien läuft über eine Datenbankfunktion, nicht über ein direktes Browser-Update.
- Die Online-Züge werden im Browser mit chess.js auf Legalität geprüft. Die SQL-Funktion prüft Spieler, Zugreihenfolge und Partiezugehörigkeit. Für Turniere oder Geldpreise müsste die vollständige Schachregelvalidierung zusätzlich serverseitig erfolgen.

Stockfish
---------
Die Engine wird zuerst über mehrere CDN-Adressen geladen. Falls alle blockiert werden, startet die Notfall-Engine.
Die Notfall-Engine ist deutlich schwächer als Stockfish; die Partieanalyse ist dann nur eine grobe Einschätzung.
Für eine lokale Stockfish-Datei:
1. Lade die beiden in der Seitenleiste verlinkten Dateien herunter.
2. Benenne sie in stockfish.js und stockfish.wasm um.
3. Lege sie in einen Ordner "engine" und lade den Ordner in dein Repository.

GitHub: Repository privat, Website öffentlich?
------------------------------------------------
GitHub Pages kann unter GitHub Free nur aus einem öffentlichen Repository veröffentlicht werden.
Mit GitHub Pro/Team/Enterprise kann die Quelle in einem privaten Repository liegen, während die veröffentlichte Pages-Website weiterhin öffentlich ist.
Wichtig: Auch bei privatem Repository kann jeder Besucher die an den Browser ausgelieferten HTML-, CSS- und JavaScript-Dateien ansehen bzw. herunterladen. Nur der Repository-Verlauf und andere nicht veröffentlichte Dateien bleiben privat.
Deshalb gehören keine Passwörter, Service-Role-Schlüssel oder geheimen Serverdaten in die Website-Dateien.

Lokaler Testserver (optional)
-----------------------------
Mit installiertem Node.js im Projektordner:
   node server.js
Dann im Browser http://localhost:8000 öffnen.
Dieser einfache Server speichert lokale Testkonten in data/db.json. Er ersetzt Supabase nicht und bietet keine automatische Online-Gegnersuche.

Version 10.1: Während einer Partie werden Navigation und Seitenleisten ausgeblendet. Im Spiel bleiben Brett drehen, Aufgeben und Remis anbieten sichtbar. Mobile Ziehbewegungen wurden verkleinert und die Touch-Bedienung angepasst. Für Online-Remisangebote und Aufgeben bitte das aktualisierte supabase-setup.sql im Supabase SQL Editor ausführen.

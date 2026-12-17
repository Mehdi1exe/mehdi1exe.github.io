# chess.de – Version 10.3

Eine browserbasierte Schachplattform mit 12 Computergegnern, Partienanalyse,
Spielerkonten, Freundesliste mit Anfragen und direkten 1-gegen-1-Herausforderungen, automatischer Online-Gegnersuche und speicherbaren Brettdesigns.

## Schnellstart mit GitHub Pages

1. Lade alle Dateien aus diesem Ordner in die oberste Ebene deines Repositories.
2. Überschreibe die vorhandenen Dateien.
3. Stelle unter **Settings → Pages** `main` und `/ (root)` ein.
4. Öffne deine Website nach der Veröffentlichung neu mit `Strg+F5`.

Für Konten auf mehreren Geräten und automatische Online-Gegnersuche ist zusätzlich
Supabase nötig. Lies dazu **LIESMICH.txt** und führe **supabase-setup.sql** aus.

`config.js` enthält absichtlich noch keine Projekt-Zugangsdaten. Trage dort nur
die öffentliche Supabase-URL und den öffentlichen anon/publishable Key ein –
niemals den `service_role`- oder einen anderen geheimen Schlüssel.

Version 10.2: Während einer Partie werden Navigation und Seitenleisten ausgeblendet. Im Spiel bleiben Brett drehen, Aufgeben und Remis anbieten sichtbar. Mobile Ziehbewegungen wurden verkleinert und die Touch-Bedienung angepasst. Für Online-Remisangebote und Aufgeben bitte das aktualisierte supabase-setup.sql im Supabase SQL Editor ausführen.

Version 10.3 ergänzt persönliche Brettfarben, Figuren-Sets und Figurengröße, die im Profil gespeichert werden können. Für Synchronisierung über mehrere Geräte Supabase in config.js einrichten und die aktualisierte supabase-setup.sql ausführen.

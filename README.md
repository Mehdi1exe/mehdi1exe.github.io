# chess.de – Version 10

Eine browserbasierte Schachplattform mit 12 Computergegnern, Partienanalyse,
Spielerkonten, Freundesliste mit Anfragen und direkten 1-gegen-1-Herausforderungen sowie automatischer Online-Gegnersuche.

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

// chess.de Server: statische Dateien + Konten. Start: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 8000, DB = path.join(__dirname, 'data', 'db.json');
const FILES = {
  'index.html': 'text/html;charset=utf-8',
  'style.css': 'text/css',
  'app.js': 'text/javascript',
  'config.js': 'text/javascript',
  'chessboard.js': 'text/javascript',
  'stockfish-worker.js': 'text/javascript',
  'fallback-engine.js': 'text/javascript'
};
const BOT_RATING = [400, 550, 700, 850, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400]; // Muss mit app.js und supabase-setup.sql übereinstimmen.
fs.mkdirSync(path.dirname(DB), { recursive: true });
let db = { users: {}, sessions: {} };
try { db = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch {}
const save = () => { fs.writeFileSync(DB + '.tmp', JSON.stringify(db)); fs.renameSync(DB + '.tmp', DB); };
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const scrypt = (pw, salt) => crypto.scryptSync(pw, salt, 64);
const pub = u => u && { name: u.name, rating: u.rating, w: u.w, d: u.d, l: u.l, appearance: u.appearance || null };
const json = (res, code, obj, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h }); res.end(JSON.stringify(obj)); };
const sid = r => (/(?:^|; )sid=([a-f0-9]{64})/.exec(r.headers.cookie || '') || [])[1];
const me = r => { const t = sid(r), s = t && db.sessions[sha(t)]; return s && s.exp > Date.now() ? db.users[s.u] : null; };
const body = r => new Promise((ok, no) => { let b = ''; r.on('data', c => { b += c; if (b.length > 4000) { no(); r.destroy(); } }); r.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { no(); } }); });
const hits = {};
const limited = r => { const k = r.socket.remoteAddress, now = Date.now(); hits[k] = (hits[k] || []).filter(t => now - t < 60000); hits[k].push(now); return hits[k].length > 10; };

function startSession(res, u) {
  const t = crypto.randomBytes(32).toString('hex');
  db.sessions[sha(t)] = { u: u.key, exp: Date.now() + 30 * 864e5 }; save();
  json(res, 200, pub(u), { 'Set-Cookie': `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${30 * 86400}` });
}

async function api(req, res, route) {
  if (route === 'me') return json(res, 200, pub(me(req)) || null);
  if (req.method !== 'POST' || !(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 400, { error: 'Ungültige Anfrage.' });
  let b; try { b = await body(req); } catch { return json(res, 400, { error: 'Ungültige Anfrage.' }); }
  if (route === 'register' || route === 'login') {
    if (limited(req)) return json(res, 429, { error: 'Zu viele Versuche. Bitte kurz warten.' });
    const name = String(b.name || ''), pw = String(b.password || ''), key = name.toLowerCase();
    if (route === 'register') {
      if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return json(res, 400, { error: 'Benutzername: 3–20 Zeichen (Buchstaben, Zahlen, _).' });
      if (pw.length < 8 || pw.length > 100) return json(res, 400, { error: 'Das Passwort braucht mindestens 8 Zeichen.' });
      if (db.users[key]) return json(res, 409, { error: 'Dieser Benutzername ist schon vergeben.' });
      const salt = crypto.randomBytes(16).toString('hex');
      db.users[key] = { key, name, salt, hash: scrypt(pw, salt).toString('hex'), rating: 1200, w: 0, d: 0, l: 0 };
      return startSession(res, db.users[key]);
    }
    const u = db.users[key], salt = u ? u.salt : 'x'.repeat(32), h = scrypt(pw, salt);
    if (!u || !crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'))) return json(res, 401, { error: 'Benutzername oder Passwort falsch.' });
    return startSession(res, u);
  }
  if (route === 'logout') { const t = sid(req); if (t) { delete db.sessions[sha(t)]; save(); } return json(res, 200, {}, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); }
  if (route === 'appearance') {
    const u = me(req); if (!u) return json(res, 401, { error: 'Bitte melde dich an.' });
    const a = b.appearance || {};
    const board = ['schiefer','gruen','holz','nacht','ozean','lavendel'].includes(a.board) ? a.board : 'schiefer';
    const pieces = ['klassisch','unicode','gold'].includes(a.pieces) ? a.pieces : 'klassisch';
    const size = Math.max(60, Math.min(100, Number.isFinite(Number(a.size)) ? Math.round(Number(a.size)) : 88));
    u.appearance = { board, pieces, size }; save(); return json(res, 200, pub(u));
  }
  if (route === 'result') {
    const u = me(req); if (!u) return json(res, 401, { error: 'Nicht angemeldet.' });
    const bot = BOT_RATING[b.bot], score = { w: 1, d: .5, l: 0 }[b.res];
    if (bot === undefined || score === undefined) return json(res, 400, { error: 'Ungültiges Ergebnis.' });
    u.rating = Math.round(u.rating + 32 * (score - 1 / (1 + 10 ** ((bot - u.rating) / 400))));
    u[b.res]++; save();
    return json(res, 200, pub(u));
  }
  json(res, 404, { error: 'Unbekannt.' });
}

http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p.startsWith('/api/')) return api(req, res, p.slice(5)).catch(() => json(res, 500, { error: 'Serverfehler.' }));
  const f = p === '/' ? 'index.html' : p.slice(1);
  if (!FILES[f]) { res.writeHead(404); return res.end('Nicht gefunden'); }
  res.writeHead(200, { 'Content-Type': FILES[f], 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(path.join(__dirname, f)).pipe(res);
}).listen(PORT, () => console.log('chess.de läuft auf http://localhost:' + PORT));

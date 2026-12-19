import { Chessboard } from './chessboard.js';

// Mehrere CDNs als Fallback: ein einzelner blockierter Anbieter legt die App nicht mehr lahm.
let Chess = null, chessImportError = null;
for (const source of [
  './vendor/chess.js',
  'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm',
  'https://esm.sh/chess.js@1.4.0?bundle',
  'https://unpkg.com/chess.js@1.4.0/dist/esm/chess.js'
]) {
  try {
    const mod = await import(source);
    if (mod?.Chess) { Chess = mod.Chess; break; }
  } catch (error) { chessImportError = error; }
}
if (!Chess) {
  const box = document.getElementById('stale');
  if (box) {
    box.hidden = false;
    box.textContent = 'Die Schach-Regelbibliothek konnte nicht geladen werden. Prüfe deine Internetverbindung oder füge chess.js im Ordner vendor hinzu.';
  }
  throw chessImportError || new Error('chess.js konnte nicht geladen werden');
}

// chess.js liefert die Regeln; chessboard.js erwartet zusätzlich _currentFen.
class Game extends Chess { get _currentFen() { return this.fen(); } }

const BOTS = [
  { n: 'Lilli',   s: 0,  ms: 70,   rating: 400,  avatar: '🌱', t: 'Einsteigerin – perfekt für die ersten Partien.' },
  { n: 'Milo',    s: 1,  ms: 100,  rating: 550,  avatar: '🐣', t: 'Spielt locker und lässt einfache Chancen liegen.' },
  { n: 'Nora',    s: 3,  ms: 140,  rating: 700,  avatar: '🦊', t: 'Kennt die Grundideen und entwickelt ihre Figuren.' },
  { n: 'Theo',    s: 4,  ms: 180,  rating: 850,  avatar: '🐼', t: 'Ein ruhiger Gegner mit einfachen Plänen.' },
  { n: 'Mia',     s: 6,  ms: 220,  rating: 1000, avatar: '🌼', t: 'Mittlere Stärke – sieht kurze taktische Motive.' },
  { n: 'Jonas',   s: 8,  ms: 300,  rating: 1200, avatar: '🧢', t: 'Spielt aktiv und bestraft grobe Fehler.' },
  { n: 'Emil',    s: 10, ms: 400,  rating: 1400, avatar: '🎯', t: 'Solider Allrounder mit gutem Positionsgefühl.' },
  { n: 'Klara',   s: 12, ms: 550,  rating: 1600, avatar: '🪻', t: 'Plant mehrere Züge voraus und sucht Initiative.' },
  { n: 'Ben',     s: 14, ms: 750,  rating: 1800, avatar: '🧩', t: 'Fortgeschritten – taktisch aufmerksam.' },
  { n: 'Vera',    s: 16, ms: 950,  rating: 2000, avatar: '🦉', t: 'Stark und geduldig, nutzt kleine Vorteile.' },
  { n: 'Arjun',   s: 18, ms: 1250, rating: 2200, avatar: '⚡', t: 'Sehr stark – rechnet Varianten gründlich.' },
  { n: 'Magnus',  s: 20, ms: 1700, rating: 2400, avatar: '♛', t: 'Maximale Stockfish-Stärke in dieser App.' }
];
const BOT_R = BOTS.map(b => b.rating);
const $ = id => document.getElementById(id);
window.__APP = 12;
if ($('stale')) $('stale').hidden = true;
if (!$('clkTop')) {
  document.body.prepend(Object.assign(document.createElement('p'), { textContent: 'Deine index.html ist veraltet. Lade alle Dateien aus Version 12 neu hoch und aktualisiere die Seite vollständig.', style: 'background:#c0392b;color:#fff;padding:1rem;margin:0' }));
  throw new Error('index.html veraltet');
}
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SF_API = 'https://data.jsdelivr.com/v1/packages/npm/stockfish';
const eng = t => ($('engine').textContent = t);
const net = t => ($('net').textContent = t);

/* ---------- Stockfish (stockfish-worker.js; die Version wird automatisch gefunden) ---------- */
let sf = null, boot = null, engineReady = false, readyRes;
const ready = new Promise(r => (readyRes = r));
let pending = 0, cur = null, tries = 0, cands = [], ci = -1;
const send = c => sf?.postMessage(c);

function onSf(e) {
  const l = String(e.data);
  if (l === 'readyok') {
    if (engineReady) return;
    engineReady = true; clearInterval(boot); readyRes();
    eng(engName === 'Stockfish' ? 'Stockfish bereit (' + (cands[ci].direct ? 'eigene Datei' : cands[ci].url.split('/npm/')[1].split('/')[0]) + ').'
      : 'Notfall-Engine bereit (KEIN Stockfish, deutlich schwächer). Für echtes Stockfish: Hilfe unten öffnen.'); ui();
  } else if (l.startsWith('info') && pending === 1 && cur?.onInfo) {
    const m = l.match(/score (cp|mate) (-?\d+)/), d = l.match(/depth (\d+)/);
    if (m) cur.onInfo({ type: m[1], v: +m[2], depth: d ? +d[1] : 0 });
  } else if (l.startsWith('bestmove')) {
    pending = Math.max(0, pending - 1);
    if (pending === 0 && cur) { const c = cur; cur = null; c.res(l.split(' ')[1]); }
  }
}

/*FIND-START*/
async function findEngines() {
  const files = async v => {
    try {
      const names = ((await (await fetch(`${SF_API}@${v}?structure=flat`)).json()).files || []).map(f => f.name);
      const js = names.find(n => /\/bin\/[^/]*lite-single[^/]*\.js$/.test(n));
      return js && names.includes(js.replace(/\.js$/, '.wasm')) ? `https://cdn.jsdelivr.net/npm/stockfish@${v}${js}` : null;
    } catch { return null; }
  };
  let vers = [];
  try {
    const m = await (await fetch(SF_API)).json();
    vers = [...new Set([m.tags?.latest, ...(m.versions || []).map(v => v.version || v)])].filter(v => v && !String(v).includes('-')).slice(0, 6);
  } catch {}
  const found = (await Promise.all(vers.map(files))).filter(Boolean);
  return [...new Set([...found,
    'https://cdn.jsdelivr.net/npm/stockfish@18/bin/stockfish-18-lite-single.js',
    'https://cdn.jsdelivr.net/npm/stockfish@17.1.0/bin/stockfish-17.1-lite-single-03e3232.js'])];
}
/*FIND-END*/

let engName = 'Stockfish';
// Nachrichten, die vor dem Laden der Engine ankommen, gehen verloren. Darum wiederholen, bis sie antwortet.
function nextEngine(why) {
  clearInterval(boot); sf?.terminate(); sf = null;
  const hint = location.protocol === 'file:' ? ' Öffne die Seite über https:// (z. B. GitHub Pages), nicht per Doppelklick.' : '';
  if (++ci >= cands.length) return eng('Keine Engine ließ sich laden' + (why ? ' (' + why + ')' : '') + '. Prüfe Internet und Werbeblocker.' + hint);
  const c = cands[ci], limit = c.builtin ? 40 : c.direct ? 20 : 18;
  engName = c.builtin ? 'Notfall-Engine' : 'Stockfish';
  try { sf = c.builtin ? new Worker('fallback-engine.js', { type: 'module' }) : new Worker(c.direct ? c.url : 'stockfish-worker.js#' + c.url.replace(/\.js$/, '.wasm')); }
  catch (err) { return nextEngine(err.message); }
  sf.onerror = e => { if (!engineReady) nextEngine(e.message || 'Worker-Fehler'); else eng(engName + '-Fehler: ' + e.message); };
  sf.onmessage = onSf;
  tries = 0;
  eng(c.builtin ? 'Stockfish ließ sich nicht laden. Starte die Notfall-Engine (KEIN Stockfish) …' : 'Stockfish lädt … (' + (c.direct ? 'eigene Datei' : c.url.split('/npm/')[1]) + ')');
  boot = setInterval(() => { send('uci'); send('isready'); if (++tries === limit) nextEngine('keine Antwort'); }, 700);
}
eng('Suche Stockfish …');
findEngines().then(async cdn => {
  const exists = async u => { try { return (await fetch(u, { method: 'HEAD', cache: 'no-store' })).ok; } catch { return false; } };
  const local = (await exists('engine/stockfish.js') && await exists('engine/stockfish.wasm')) ? [{ url: new URL('engine/stockfish.js', location.href).href, direct: true }] : [];
  cands = [...local, ...cdn.slice(0, 2).map(url => ({ url })), { builtin: true }];
  nextEngine('');
});

async function go(fen, cmd, skill, onInfo) {
  await ready;
  if (pending > 0) send('stop');
  if (cur) cur.res(null);            // abgelöste Suche
  pending++;
  const p = new Promise(res => (cur = { res, onInfo }));
  send('setoption name Skill Level value ' + skill);
  send('position fen ' + fen);
  send('go ' + cmd);
  return p;
}

/* ---------- Spiel ---------- */
const game = new Game();
const board = new Chessboard('#board', {
  theme: { boardLightSquareColor: '#ebe7da', boardDarkSquareColor: '#6a8799' },
  pieceAnimationDuration: 0.24,
  pieceAnimationEasing: 'cubic-bezier(.22,.8,.25,1)',
  pieceRevertDuration: 0.18,
  pieceRevertEasing: 'cubic-bezier(.22,.8,.25,1)',
  styling: { draggedPieceScale: 1.0 },
  pieceDragThreshold: 4,
  pieceClickThreshold: 10
}, game);

let user = 'w', busy = false, over = false, gen = 0, arrow = null, reported = false, online = null, clk = null, flagged = null, analysing = false, anaRun = 0;
let activeOpponentName = null, activeOpponentRating = null, agreedDraw = false, resignedByOpponent = false, resignedByMe = false, drawOfferHandled = false;
const bot = () => BOTS[Number($('bot').value)] || BOTS[4];
BOTS.forEach((b, i) => $('bot').add(new Option(b.n, i)));
$('bot').value = 4;
function info() {
  $('botInfo').textContent = bot().t;
  if ($('botName')) $('botName').textContent = bot().n;
  if ($('botAvatar')) $('botAvatar').textContent = bot().avatar;
  if ($('botElo')) $('botElo').textContent = bot().rating.toLocaleString('de-DE') + ' Elo';
  updatePlayerCards();
}
function updatePlayerCards() {
  const b = bot();
  const topName = online ? (activeOpponentName || 'Online-Gegner') : b.n;
  const topRating = online ? (activeOpponentRating ? activeOpponentRating.toLocaleString('de-DE') + ' Elo' : 'Online-Partie') : b.rating.toLocaleString('de-DE') + ' Elo · Computer';
  if ($('topPlayer')) $('topPlayer').textContent = topName;
  if ($('topRating')) $('topRating').textContent = topRating;
  if ($('topAvatar')) $('topAvatar').textContent = online ? '♟' : b.avatar;
  if ($('topTag')) $('topTag').textContent = online ? 'ONLINE' : 'BOT';
  if ($('bottomPlayer')) $('bottomPlayer').textContent = account?.name || 'Du';
  if ($('bottomRating')) $('bottomRating').textContent = account ? account.rating.toLocaleString('de-DE') + ' Elo' : 'Gast · nicht angemeldet';
  if ($('profileElo')) $('profileElo').textContent = account?.rating?.toLocaleString('de-DE') || '1200';
  if ($('profileWins')) $('profileWins').textContent = account?.w ?? 0;
  if ($('profileDraws')) $('profileDraws').textContent = account?.d ?? 0;
  if ($('profileLosses')) $('profileLosses').textContent = account?.l ?? 0;
  if ($('profileLine')) $('profileLine').textContent = account
    ? 'Deine Statistik ist mit deinem Profil verknüpft.'
    : (mode === 'local' ? 'Dieses Testprofil bleibt auf diesem Gerät gespeichert.' : 'Melde dich an, damit deine Wertung gespeichert wird.');
}

function showEval(i, fen) {
  const v = i.v * (fen.split(' ')[1] === 'w' ? 1 : -1);
  let pct, txt;
  if (i.type === 'mate') { pct = v > 0 ? 100 : 0; txt = (v > 0 ? '+' : '−') + 'M' + Math.abs(i.v); }
  else { pct = 50 + 50 * (2 / (1 + Math.exp(-v / 200)) - 1); txt = (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) / 100).toFixed(1).replace('.', ','); }
  $('fill').style.height = pct + '%';
  $('evalTxt').textContent = txt;
  if (i.depth) eng(engName + ' · Tiefe ' + i.depth);
}

function result() {
  if (agreedDraw) return 'Remis vereinbart.';
  if (resignedByMe) return 'Du hast aufgegeben. Die Partie ist verloren.';
  if (resignedByOpponent) return 'Dein Gegner hat aufgegeben. Du gewinnst!';
  if (flagged) return flagged === user ? 'Zeit abgelaufen. Du verlierst.' : 'Zeit abgelaufen. Du gewinnst!';
  if (!game.isGameOver()) return '';
  if (game.isCheckmate()) return game.turn() === user ? `Schachmatt. ${online ? 'Dein Gegner' : bot().n} gewinnt.` : 'Schachmatt. Du gewinnst!';
  if (game.isStalemate()) return 'Remis durch Patt.';
  if (game.isThreefoldRepetition()) return 'Remis durch Stellungswiederholung.';
  if (game.isInsufficientMaterial()) return 'Remis: zu wenig Material.';
  return 'Remis.';
}

function ui() {
  const t = result();
  over = !!t;
  document.body.classList.toggle('game-active', !over && (!!online || game.history().length > 0));
  $('resign').hidden = !(!over && (!!online || game.history().length > 0));
  $('drawOffer').hidden = !(!over && (!!online || game.history().length > 0));
  if (over && clk?.active) { clk[clk.active] = left(clk.active); clk.active = null; }
  if (over && !reported) { reported = true; report(); }
  if (over && online?.gameId && !online.finished && sb) {
    online.finished = true;
    sb.rpc('chess_leave_game', { p_game_id: online.gameId }).catch(() => {});
  }
  $('status').textContent = t || (busy ? (engineReady ? `${bot().n} denkt nach …` : 'Warte auf die Engine …')
    : game.turn() === user ? 'Du bist am Zug.' : online ? 'Gegner ist am Zug.' : '');
  $('board').style.pointerEvents = over || busy || analysing || game.turn() !== user ? 'none' : '';
  const h = game.history(), rows = [];
  for (let i = 0; i < h.length; i += 2) rows.push(`<li>${h[i]} ${h[i + 1] || ''}</li>`);
  $('moves').innerHTML = rows.join('');
  $('moves').scrollTop = 1e6;
  if ($('moveCount')) $('moveCount').textContent = h.length + (h.length === 1 ? ' Zug' : ' Züge');
  if ($('statusDot')) $('statusDot').classList.toggle('busy', !!busy || !!analysing);
  updatePlayerCards();
  drawClock();
}

function clearArrow() { if (arrow) { board.createArrow(...arrow); arrow = null; } }
function orient() { if ((user === 'b') !== board.flipped) board.flip(); }

async function botMove() {
  const g = gen, fen = game.fen(), b = bot(), bc = user === 'w' ? 'b' : 'w';
  busy = true; ui();
  await ready;
  if (g !== gen) return;
  const ms = Math.round(clk ? Math.max(50, Math.min(b.ms, left(bc) / 30)) : b.ms);
  const bm = await Promise.race([
    go(fen, 'movetime ' + ms, b.s, i => showEval(i, fen)),
    new Promise(r => setTimeout(() => r('timeout'), ms + 8000))
  ]);
  if (g !== gen || over) return;
  if (!bm || bm === 'timeout') {
    busy = false; send('stop'); if (cur) { cur.res(null); cur = null; } ui();
    $('status').textContent = 'Die Engine hat nicht geantwortet. Klicke „Neue Partie“ und versuche es erneut.';
    return;
  }
  if (game.fen() !== fen) return;
  busy = false;
  board.move({ from: bm.slice(0, 2), to: bm.slice(2, 4) }, true, undefined, null, false, bm[4]);
}

function refreshEval() {
  if (!engineReady || analysing) return;
  const fen = game.fen();
  go(fen, 'depth 12', 20, i => showEval(i, fen));
}

board.on('move', m => {
  clearArrow(); clockMove(m.color); ui();
  if (online) {
    if (m.color === user) {
      try {
        Promise.resolve(online.conn.send({ from: m.from, to: m.to, promotion: m.promotion }))
          .catch(error => net(error?.message || 'Zug konnte nicht übertragen werden.'));
      } catch { net('Zug konnte nicht übertragen werden.'); }
    }
    return;
  }
  if (over) return;
  if (game.turn() !== user) botMove(); else refreshEval();
});

function newGame() {
  if (online || matchPoll) leave();
  activeOpponentName = null; activeOpponentRating = null;
  gen++; busy = false; reported = false; agreedDraw = false; resignedByOpponent = false; resignedByMe = false; drawOfferHandled = false;
  if (pending > 0) send('stop');
  user = $('side').value;
  anaRun++; analysing = false; $('analysis').hidden = true; setClock($('tc').value);
  board.fen(START); clearArrow(); orient();
  showEval({ type: 'cp', v: 0, depth: 0 }, START);
  ui();
  if (user === 'b') botMove();
}

$('new').onclick = newGame;
$('side').onchange = newGame;
$('tc').onchange = newGame;
$('bot').onchange = () => { info(); newGame(); };
$('botMode').onclick = () => setPlayMode('bot');
$('onlineMode').onclick = () => setPlayMode('online');
function setPlayMode(which) {
  const onlineModeOn = which === 'online';
  if (!onlineModeOn && online) leave();
  $('botPanel').hidden = onlineModeOn;
  $('onlinePanel').hidden = !onlineModeOn;
  $('botMode').classList.toggle('active', !onlineModeOn);
  $('onlineMode').classList.toggle('active', onlineModeOn);
  $('botMode').setAttribute('aria-selected', String(!onlineModeOn));
  $('onlineMode').setAttribute('aria-selected', String(onlineModeOn));
  if (onlineModeOn) {
    const allowed = ['180,2', '300,0', '600,0', '900,10'];
    $('onlineTc').value = allowed.includes($('tc').value) ? $('tc').value : '300,0';
  }
}
$('onlineTc').onchange = () => { $('tc').value = $('onlineTc').value; };
function toast(message) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2600);
}
window.addEventListener('chess-auth-open', e => showDlg(e.detail === 'register' ? 'register' : 'login'));
$('flip').onclick = () => board.flip();
$('resign').onclick = async () => {
  if (over || !confirm('Möchtest du diese Partie wirklich aufgeben?')) return;
  if (online) {
    try { await online.conn.send({ type: 'resign' }); } catch {}
  }
  resignedByMe = true;
  if (clk?.active) { clk[clk.active] = left(clk.active); clk.active = null; }
  ui();
};
$('drawOffer').onclick = async () => {
  if (over || drawOfferHandled) return;
  if (!online) {
    if (confirm('Gegen den Bot die Partie als Remis beenden?')) { agreedDraw = true; ui(); }
    return;
  }
  try {
    await online.conn.send({ type: 'draw-offer' });
    $('status').textContent = 'Remisangebot gesendet. Warte auf die Antwort …';
    drawOfferHandled = true;
  } catch (e) { $('status').textContent = e?.message || 'Remisangebot konnte nicht gesendet werden.'; }
};
$('undo').onclick = () => {
  if (online || clk || busy || over || !game.history().length) return;
  gen++; clearArrow();
  const n = game.turn() === user ? 2 : 1;
  for (let i = 0; i < n && game.history().length; i++) board.unmove(false);
  ui(); refreshEval();
};
$('hint').onclick = async () => {
  if (online || analysing || over || busy || game.turn() !== user) return;
  if (!engineReady) return eng('Die Engine ist noch nicht bereit.');
  const g = gen, fen = game.fen();
  eng(engName + ' rechnet …');
  const bm = await go(fen, 'depth 16', 20, i => showEval(i, fen));
  if (!bm || g !== gen || game.fen() !== fen) return;
  const [f, t] = [bm.slice(0, 2), bm.slice(2, 4)];
  const san = new Chess(fen).move({ from: f, to: t, promotion: bm[4] }).san;
  clearArrow(); board.createArrow(f, t); arrow = [f, t];
  eng(`${engName} empfiehlt ${san}.`);
};

window.addEventListener('beforeunload', () => { send('quit'); sf?.terminate(); });

/* ---------- Konto: Server (server.js) oder, wenn keiner da ist, lokal im Browser ---------- */
/*LOCAL-START*/
const LS = {
  get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v))
};
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function pbk(pw, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 200000, hash: 'SHA-256' }, k, 256));
}
const pubU = u => u && { name: u.name, rating: u.rating, w: u.w, d: u.d, l: u.l, appearance: u.appearance || null };
async function localApi(route, b = {}) {
  const users = LS.get('chessde-users') || {}, me = users[LS.get('chessde-session')];
  if (route === 'me') return pubU(me) || null;
  if (route === 'appearance') {
    if (!me) throw 'Bitte melde dich an, um das Design im Profil zu speichern.';
    const a = normalizeAppearance(b.appearance);
    me.appearance = a; LS.set('chessde-users', users); return pubU(me);
  }
  if (route === 'logout') { localStorage.removeItem('chessde-session'); return {}; }
  if (route === 'result') {
    if (!me) throw 'Nicht angemeldet.';
    const bot = BOT_R[b.bot], sc = { w: 1, d: .5, l: 0 }[b.res];
    if (bot === undefined || sc === undefined) throw 'Ungültiges Ergebnis.';
    me.rating = Math.round(me.rating + 32 * (sc - 1 / (1 + 10 ** ((bot - me.rating) / 400))));
    me[b.res]++; LS.set('chessde-users', users); return pubU(me);
  }
  const name = String(b.name || ''), pw = String(b.password || ''), key = name.toLowerCase();
  if (route === 'register') {
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw 'Benutzername: 3–20 Zeichen (Buchstaben, Zahlen, _).';
    if (pw.length < 8) throw 'Das Passwort braucht mindestens 8 Zeichen.';
    if (users[key]) throw 'Dieser Benutzername ist schon vergeben.';
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    users[key] = { name, salt, hash: await pbk(pw, salt), rating: 1200, w: 0, d: 0, l: 0 };
    LS.set('chessde-users', users); LS.set('chessde-session', key);
    return pubU(users[key]);
  }
  const u = users[key];
  if (!u || await pbk(pw, u.salt) !== u.hash) throw 'Benutzername oder Passwort falsch.';
  LS.set('chessde-session', key); return pubU(u);
}
/*LOCAL-END*/

/*SB-START*/
const CFG = window.CHESS_CONFIG || {};
const sb = CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
const prof = async id => {
  const { data, error } = await sb.from('profiles').select('name,rating,w,d,l,appearance').eq('id', id).single();
  if (error || !data) throw 'Profil konnte nicht geladen werden.';
  return data;
};
async function sbApi(route, b = {}) {
  if (route === 'me') { const { data } = await sb.auth.getSession(); return data.session ? prof(data.session.user.id) : null; }
  if (route === 'logout') { await sb.auth.signOut(); return {}; }
  if (route === 'appearance') {
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) throw 'Bitte melde dich an, um das Design im Profil zu speichern.';
    const { error } = await sb.rpc('chess_update_appearance', { p_appearance: normalizeAppearance(b.appearance) });
    if (error) throw 'Design konnte nicht im Profil gespeichert werden. Führe das aktualisierte supabase-setup.sql aus.';
    return prof(sessionData.session.user.id);
  }
  if (route === 'result') {
    const { data: s } = await sb.auth.getSession(); if (!s.session) throw 'Nicht angemeldet.';
    const botRating = BOT_R[b.bot];
    if (botRating === undefined || !['w', 'd', 'l'].includes(b.res)) throw 'Ungültiges Ergebnis.';
    const { data, error } = await sb.rpc('chess_record_bot_result', { p_bot_rating: botRating, p_result: b.res });
    if (error || !data) throw 'Wertung konnte nicht gespeichert werden.';
    return data;
  }
  const email = String(b.email || '').trim(), pw = String(b.password || '');
  if (route === 'login') {
    const { data, error } = await sb.auth.signInWithPassword({ email, password: pw });
    if (error) throw /confirm/i.test(error.message) ? 'Bitte schließe zuerst die Registrierung mit dem E-Mail-Code ab.' : 'E-Mail oder Passwort falsch.';
    return prof(data.user.id);
  }
  if (route === 'register') {
    const name = String(b.name || '');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw 'Benutzername: 3–20 Zeichen (Buchstaben, Zahlen, _).';
    if (pw.length < 8) throw 'Das Passwort braucht mindestens 8 Zeichen.';
    const { data: ex } = await sb.from('profiles').select('id').eq('name_lower', name.toLowerCase()).limit(1);
    if (ex?.length) throw 'Dieser Benutzername ist schon vergeben.';
    const { data, error } = await sb.auth.signUp({ email, password: pw, options: { data: { name } } });
    if (error) throw 'Registrierung fehlgeschlagen: ' + error.message;
    if (Array.isArray(data.user?.identities) && !data.user.identities.length) throw 'Für diese E-Mail gibt es schon ein Konto. Bitte melde dich an.';
    return data.session ? prof(data.user.id) : { needCode: true };
  }
  if (route === 'verify') {
    const { data, error } = await sb.auth.verifyOtp({ email, token: String(b.code || '').trim(), type: 'signup' });
    if (error) throw 'Code falsch oder abgelaufen.';
    return prof(data.user.id);
  }
  throw 'Unbekannt.';
}
/*SB-END*/

let account = null, mode = null, dm = 'login';
async function api(p, b) {
  if (mode === 'sb') return sbApi(p, b);
  if (mode === 'local') return localApi(p, b);
  let r;
  try { r = await fetch('/api/' + p, { method: b ? 'POST' : 'GET', headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }); }
  catch { throw 'Server nicht erreichbar.'; }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw d.error || 'Fehler.';
  return d;
}
function renderAuth() {
  const box = $('auth'); box.textContent = '';
  const btn = (t, f, c) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; if (c) b.className = c; return b; };
  if (account) {
    const s = document.createElement('span');
    s.textContent = `${account.name} · ${account.rating} Elo`;
    box.append(s, btn('Abmelden', async () => {
      await api('logout', {}).catch(() => {});
      account = null; renderAuth(); updatePlayerCards(); startFriendRefresh();
      toast('Du wurdest abgemeldet.');
    }));
  } else {
    box.append(btn('Anmelden', () => showDlg('login')), btn('Konto erstellen', () => showDlg('register'), 'button-primary'));
  }
  updatePlayerCards();
}
async function report() {
  if (!account || online) return;
  const res = (flagged || resignedByMe) ? 'l' : game.isCheckmate() ? (game.turn() === user ? 'l' : 'w') : 'd';
  try { account = await api('result', { bot: +$('bot').value, res }); renderAuth(); $('status').textContent += ` Neue Wertung: ${account.rating}.`; } catch {}
}
function codeStep(on) {
  $('lCode').hidden = !on; $('verify').hidden = !on;
  $('login').hidden = on || dm !== 'login';
  $('register').hidden = on || dm !== 'register';
  $('lUn').hidden = on || (dm === 'login' && mode === 'sb');
  $('lPw').hidden = on;
  $('pw').required = !on;
  $('lPw2').hidden = on || dm !== 'register';
  $('pw2').required = !on && dm === 'register';
  $('cd').required = on;
  $('authSwitch').hidden = on;
}
function showDlg(m) {
  dm = m; codeStep(false);
  ['pw', 'pw2'].forEach(id => { $(id).type = 'password'; });
  document.querySelectorAll('[data-toggle-password]').forEach(button => { button.textContent = '👁'; button.setAttribute('aria-label', 'Passwort anzeigen'); button.setAttribute('aria-pressed', 'false'); });
  $('dt').textContent = m === 'login' ? 'Anmelden' : 'Konto erstellen';
  $('lUn').hidden = m === 'login' && mode === 'sb';
  $('lPw2').hidden = m !== 'register';
  $('pw2').required = m === 'register';
  $('pw').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('authSwitch').innerHTML = m === 'login'
    ? 'Noch kein Konto? <button type="button" data-auth="register">Jetzt registrieren</button>'
    : 'Schon registriert? <button type="button" data-auth="login">Anmelden</button>';
  $('authSwitch').querySelector('[data-auth]').onclick = () => showDlg(m === 'login' ? 'register' : 'login');
  $('amode').textContent = $('amode').dataset.t || '';
  $('aerr').textContent = '';
  $('dlg').showModal();
}
$('af').onsubmit = async e => {
  e.preventDefault();
  const action = e.submitter?.value || dm;
  if (action === 'register' && $('pw').value !== $('pw2').value) {
    $('aerr').textContent = 'Die beiden Passwörter stimmen nicht überein.';
    return;
  }
  try {
    const r = await api(action, { name: $('un').value, email: $('em').value, password: $('pw').value, code: $('cd').value });
    if (r.needCode) {
      codeStep(true); $('aerr').textContent = '';
      $('amode').textContent = 'Wir haben dir einen Bestätigungscode per E-Mail geschickt. Gib ihn hier ein (prüfe auch den Spam-Ordner).';
      return;
    }
    account = r; $('pw').value = ''; $('pw2').value = ''; $('cd').value = '';
    codeStep(false); $('dlg').close(); await loadAppearanceForAccount(); renderAuth(); startFriendRefresh(); toast('Anmeldung erfolgreich.');
  } catch (m) {
    $('aerr').textContent = typeof m === 'string' ? m : 'Das hat nicht geklappt. Bitte versuche es erneut.';
  }
};
$('cancel').onclick = () => { codeStep(false); $('dlg').close(); };
(async () => {
  if (sb) mode = 'sb';
  else { try { const r = await fetch('/api/me', { cache: 'no-store' }); mode = r.ok && (r.headers.get('content-type') || '').includes('json') ? 'server' : 'local'; } catch { mode = 'local'; } }
  if (mode === 'sb') {
    $('lEmail').hidden = false; $('em').required = true;
    ['required', 'pattern', 'minlength'].forEach(a => $('un').removeAttribute(a));
  }
  $('amode').textContent = mode === 'sb' ? 'Bei der Registrierung bekommst du einen Bestätigungscode per E-Mail. Beim Anmelden brauchst du keinen.'
    : mode === 'server' ? 'Dein Konto wird auf dem Server gespeichert.'
    : 'Testmodus: Das Konto wird nur in diesem Browser gespeichert. Für geräteübergreifende Konten richte Supabase ein.';
  $('amode').dataset.t = $('amode').textContent;
  account = await api('me').catch(() => null); await loadAppearanceForAccount(); renderAuth(); if (typeof startFriendRefresh === 'function') startFriendRefresh();
})();

/* ---------- Online gegen Freunde (WebRTC über PeerJS, kein eigener Server nötig) ---------- */
let peer = null, netTimer = null, matchPoll = null, syncTimer = null;
let matchmakingRun = 0, checkingMatch = false;
function leave() {
  const o = online;
  online = null; clearTimeout(netTimer);
  matchmakingRun++;
  if (matchPoll) {
    clearInterval(matchPoll); matchPoll = null;
    if (sb) sb.rpc('chess_cancel_matchmaking').catch(() => {});
  }
  if (o?.gameId && sb) sb.rpc('chess_leave_game', { p_game_id: o.gameId }).catch(() => {});
  try { o?.conn.close(); peer?.destroy(); } catch {}
  peer = null; activeOpponentName = null; activeOpponentRating = null;
  net(''); $('code').textContent = '';
  updatePlayerCards();
}
function startOnline(conn, color, opponent = {}) {
  clearTimeout(netTimer);
  activeOpponentName = opponent.name || null;
  activeOpponentRating = Number(opponent.rating) || null;
  online = { conn, gameId: opponent.gameId || null }; gen++; busy = false; reported = false; agreedDraw = false; resignedByOpponent = false; resignedByMe = false; drawOfferHandled = false; user = color; $('side').value = color;
  board.fen(START); clearArrow(); orient(); showEval({ type: 'cp', v: 0, depth: 0 }, START);
  anaRun++; analysing = false; $('analysis').hidden = true;
  if (opponent.gameId) { setClock($('tc').value); if (clk) { clk.active = 'w'; clk.last = performance.now(); } }
  else if (color === 'w') { setClock($('tc').value); if (clk) { clk.active = 'w'; clk.last = performance.now(); } try { conn.send({ tc: $('tc').value }); } catch {} }
  else setClock('0,0');
  eng('Online-Partie: Engine-Hilfe ist aus.');
  net('Verbunden. Du spielst ' + (color === 'w' ? 'Weiß' : 'Schwarz') + '.');
  ui();
  conn.on('data', d => {
    if (d && typeof d.tc === 'string' && /^\d{1,4},\d{1,3}$/.test(d.tc)) { setClock(d.tc); if (clk) { clk.active = 'w'; clk.last = performance.now(); } if ([...$('tc').options].some(o => o.value === d.tc)) $('tc').value = d.tc; return; }
    if (d?.type === 'draw-offer') {
      if (drawOfferHandled || over) return;
      drawOfferHandled = true;
      const accept = confirm('Dein Gegner bietet Remis an. Möchtest du das Remis annehmen?');
      Promise.resolve(conn.send({ type: 'draw-response', accept })).catch(() => {});
      if (accept) { agreedDraw = true; ui(); } else $('status').textContent = 'Remisangebot abgelehnt.';
      return;
    }
    if (d?.type === 'draw-response') {
      if (d.accept) { agreedDraw = true; ui(); }
      else $('status').textContent = 'Dein Gegner hat das Remisangebot abgelehnt.';
      return;
    }
    if (d?.type === 'resign') { resignedByOpponent = true; ui(); return; }
    if (!d || game.turn() === user || game.isGameOver()) return;
    if (!game.moves({ verbose: true }).some(x => x.from === d.from && x.to === d.to)) return; // nur legale Züge
    board.move({ from: d.from, to: d.to }, true, undefined, null, false, d.promotion || undefined);
  });
  conn.on('close', () => { if (online?.conn === conn) { online = null; net('Verbindung getrennt.'); ui(); } });
}
$('host').onclick = () => {
  if (!window.Peer) return net('PeerJS konnte nicht geladen werden (Werbeblocker oder Netzwerk?).');
  leave();
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => A[b % 32]).join('');
  net('Verbinde mit Vermittlungsserver …');
  netTimer = setTimeout(() => net('Vermittlungsserver nicht erreichbar. Prüfe dein Netzwerk und versuche es erneut.'), 12000);
  peer = new Peer('chessde-' + code);
  peer.on('open', () => { clearTimeout(netTimer); $('code').textContent = 'Raumcode: ' + code; net('Raum bereit. Schicke deinem Freund den Code und warte.'); });
  peer.on('connection', c => { if (online) return c.close(); c.on('open', () => startOnline(c, 'w')); });
  peer.on('error', e => { clearTimeout(netTimer); net('Fehler: ' + e.type); });
};
$('joinBtn').onclick = () => {
  if (!window.Peer) return net('PeerJS konnte nicht geladen werden (Werbeblocker oder Netzwerk?).');
  const code = $('join').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return net('Bitte den 6-stelligen Code eingeben.');
  leave(); net('Verbinde …');
  netTimer = setTimeout(() => net('Keine Verbindung möglich. Stimmt der Code? Ist der Raum noch offen?'), 15000);
  peer = new Peer();
  peer.on('open', () => { const c = peer.connect('chessde-' + code, { reliable: true }); c.on('open', () => startOnline(c, 'b')); });
  peer.on('error', e => { clearTimeout(netTimer); net(e.type === 'peer-unavailable' ? 'Raum nicht gefunden. Prüfe den Code.' : 'Fehler: ' + e.type); });
};

/* ---------- Automatische Online-Gegnersuche (Supabase) ---------- */
async function connectMatchedGame(match) {
  if (!sb || !match?.game_id) return;
  if (matchPoll) { clearInterval(matchPoll); matchPoll = null; }
  const { data: sessionData } = await sb.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) { net('Bitte melde dich erneut an.'); return; }
  if ([...$('tc').options].some(o => o.value === match.time_control)) $('tc').value = match.time_control;
  if ([...$('onlineTc').options].some(o => o.value === match.time_control)) $('onlineTc').value = match.time_control;

  let dataHandler = null, lastPly = 0, syncing = false, movesReady = false;
  syncTimer = null;
  const channel = sb.channel('chess-game-' + match.game_id)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'chess_game_moves',
      filter: 'game_id=eq.' + match.game_id
    }, () => syncMoves())
    .on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'chess_games',
      filter: 'id=eq.' + match.game_id
    }, payload => {
      if (online?.gameId === match.game_id) syncGameState();
    });
  await new Promise(resolve => {
    const timeout = setTimeout(resolve, 9000);
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') { clearTimeout(timeout); resolve(); }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timeout); resolve(); }
    });
  });

  async function syncGameState() {
    if (!online || online.gameId !== match.game_id) return;
    const { data: state } = await sb.from('chess_games').select('status,result,winner_id,draw_offer_by').eq('id', match.game_id).maybeSingle();
    if (!state) return;
    if (state.draw_offer_by && state.draw_offer_by !== uid && !drawOfferHandled && !over) {
      drawOfferHandled = true;
      const accept = confirm('Dein Gegner bietet Remis an. Möchtest du das Remis annehmen?');
      const { error } = await sb.rpc('chess_respond_draw', { p_game_id: match.game_id, p_accept: accept });
      if (error) $('status').textContent = error.message || 'Antwort konnte nicht gespeichert werden.';
      else if (!accept) $('status').textContent = 'Remisangebot abgelehnt.';
    }
    if (state.status === 'finished' && !over) {
      if (state.result === 'draw') agreedDraw = true;
      else if (state.result === 'resign' && state.winner_id === uid) resignedByOpponent = true;
      else if (!game.isGameOver()) $('status').textContent = 'Die Online-Partie wurde beendet.';
      online.finished = true; ui();
    }
  }

  const conn = {
    on(event, handler) {
      if (event === 'data') dataHandler = handler;
    },
    async send(move) {
      if (move?.tc) return;
      let response;
      if (move?.type === 'draw-offer') response = await sb.rpc('chess_offer_draw', { p_game_id: match.game_id });
      else if (move?.type === 'draw-response') response = await sb.rpc('chess_respond_draw', { p_game_id: match.game_id, p_accept: !!move.accept });
      else if (move?.type === 'resign') response = await sb.rpc('chess_resign_game', { p_game_id: match.game_id });
      else response = await sb.rpc('chess_submit_move', {
        p_game_id: match.game_id, p_from: move.from, p_to: move.to,
        p_promotion: move.promotion || null, p_fen: game.fen()
      });
      if (response?.error) throw new Error(response.error.message || 'Aktion konnte nicht gespeichert werden.');
    },
    close() {
      clearInterval(syncTimer); syncTimer = null;
      sb.removeChannel(channel);
    }
  };

  startOnline(conn, match.color, {
    gameId: match.game_id,
    name: match.opponent_name || 'Online-Gegner',
    rating: match.opponent_rating
  });
  // Beim Neuladen die bisherigen Züge wiederherstellen, statt mitten in der Partie
  // mit einem leeren Brett weiterzuspielen.
  busy = true; ui();
  const { data: historyRows, error: historyError } = await sb.from('chess_game_moves')
    .select('ply,from_sq,to_sq,promotion')
    .eq('game_id', match.game_id)
    .order('ply', { ascending: true });
  if (historyError) {
    leave();
    throw new Error('Partieverlauf konnte nicht geladen werden: ' + (historyError.message || 'Datenbankfehler.'));
  }
  game.reset();
  let invalidHistory = false;
  for (const row of historyRows || []) {
    const restored = game.move({ from: row.from_sq, to: row.to_sq, promotion: row.promotion || undefined });
    if (!restored) { invalidHistory = true; break; }
    lastPly = Math.max(lastPly, Number(row.ply));
  }
  if (invalidHistory) {
    leave();
    throw new Error('Der gespeicherte Partieverlauf ist fehlerhaft. Bitte starte eine neue Partie.');
  }
  board.refresh();
  busy = false;
  if (clk) { clk.active = game.turn(); clk.last = performance.now(); }
  ui();
  movesReady = true;

  async function syncMoves() {
    if (!movesReady || syncing || !online || online.gameId !== match.game_id) return;
    syncing = true;
    try {
      const { data: rows, error } = await sb.from('chess_game_moves')
        .select('ply,user_id,from_sq,to_sq,promotion')
        .eq('game_id', match.game_id)
        .gt('ply', lastPly)
        .order('ply', { ascending: true });
      if (error) throw error;
      for (const row of rows || []) {
        lastPly = Math.max(lastPly, Number(row.ply));
        if (row.user_id === uid) continue;
        dataHandler?.({ from: row.from_sq, to: row.to_sq, promotion: row.promotion || undefined });
      }
      await syncGameState();
    } catch (error) {
      net(error?.message || 'Online-Züge konnten nicht synchronisiert werden.');
    } finally { syncing = false; }
  }
  syncTimer = setInterval(syncMoves, 1400);
  syncMoves();
  net('Gegner gefunden: ' + (match.opponent_name || 'Online-Gegner') + '. Du spielst ' + (match.color === 'w' ? 'Weiß' : 'Schwarz') + '.');
}

async function checkMatchmaking(run = matchmakingRun) {
  if (!sb || checkingMatch || run !== matchmakingRun) return;
  checkingMatch = true;
  try {
    const { data, error } = await sb.rpc('chess_match_status');
    if (run !== matchmakingRun) return;
    if (error) {
      net('Die Gegnersuche ist gerade nicht erreichbar. Prüfe die Supabase-Einrichtung.');
      clearInterval(matchPoll); matchPoll = null;
      $('matchmake').hidden = false; $('cancelMatch').hidden = true;
      $('mmStatus').classList.remove('searching');
      return;
    }
    if (data?.status === 'matched') {
      $('mmStatus').textContent = 'Gegner gefunden! Partie wird verbunden …';
      await connectMatchedGame(data);
      if (run !== matchmakingRun) { leave(); return; }
      $('mmStatus').classList.remove('searching');
      $('mmStatus').textContent = 'Verbunden mit ' + (data.opponent_name || 'deinem Gegner') + '.';
      $('matchmake').hidden = false; $('cancelMatch').hidden = true;
    } else if (data?.status === 'idle') {
      clearInterval(matchPoll); matchPoll = null;
      $('mmStatus').classList.remove('searching');
      $('mmStatus').textContent = 'Die Suche wurde beendet. Starte eine neue Suche.';
      $('matchmake').hidden = false; $('cancelMatch').hidden = true;
    }
  } catch (error) {
    if (run !== matchmakingRun) return;
    net(error?.message || 'Fehler bei der Gegnersuche.');
    clearInterval(matchPoll); matchPoll = null;
    $('mmStatus').classList.remove('searching');
    $('matchmake').hidden = false; $('cancelMatch').hidden = true;
  } finally { checkingMatch = false; }
}

async function beginMatchmaking() {
  if (!sb) {
    $('mmStatus').textContent = 'Für automatische Gegnersuche brauchst du ein Supabase-Projekt. Die Einrichtung steht in LIESMICH.txt.';
    return;
  }
  if (online) leave();
  const run = ++matchmakingRun;
  let sessionData;
  try { ({ data: sessionData } = await sb.auth.getSession()); }
  catch { $('mmStatus').textContent = 'Deine Anmeldung konnte nicht geprüft werden. Lade die Seite neu.'; return; }
  if (run !== matchmakingRun) return;
  if (!sessionData.session) {
    $('mmStatus').textContent = 'Bitte melde dich zuerst mit deinem Konto an.';
    showDlg('login');
    return;
  }
  if (matchPoll) { clearInterval(matchPoll); matchPoll = null; }
  const tc = $('onlineTc').value;
  $('tc').value = tc;
  $('matchmake').hidden = true;
  $('cancelMatch').hidden = false;
  $('mmStatus').textContent = 'Suche einen Gegner mit ähnlicher Wertung …';
  $('mmStatus').classList.add('searching');
  net('Warte auf einen passenden Gegner …');
  try {
    const { data, error } = await sb.rpc('chess_find_match', { p_time_control: tc });
    if (run !== matchmakingRun) { await sb.rpc('chess_cancel_matchmaking').catch(() => {}); return; }
    if (error) {
      $('mmStatus').textContent = 'Die Gegnersuche konnte nicht gestartet werden. Führe supabase-setup.sql aus.';
      $('mmStatus').classList.remove('searching');
      $('matchmake').hidden = false; $('cancelMatch').hidden = true;
      net(error.message || 'Matchmaking-Fehler.');
      return;
    }
    if (data?.status === 'matched') {
      await connectMatchedGame(data);
      if (run !== matchmakingRun) { leave(); return; }
      $('mmStatus').classList.remove('searching');
      $('mmStatus').textContent = 'Verbunden mit ' + (data.opponent_name || 'deinem Gegner') + '.';
      $('matchmake').hidden = false; $('cancelMatch').hidden = true;
      return;
    }
    matchPoll = setInterval(() => checkMatchmaking(run), 1800);
    await checkMatchmaking(run);
  } catch (error) {
    if (run !== matchmakingRun) return;
    $('mmStatus').textContent = 'Die Gegnersuche konnte nicht gestartet werden. Prüfe deine Supabase-Einrichtung.';
    $('mmStatus').classList.remove('searching');
    $('matchmake').hidden = false; $('cancelMatch').hidden = true;
    net(error?.message || 'Matchmaking-Fehler.');
  }
}

async function cancelMatchmaking() {
  matchmakingRun++;
  if (matchPoll) { clearInterval(matchPoll); matchPoll = null; }
  if (sb) await sb.rpc('chess_cancel_matchmaking').catch(() => {});
  $('matchmake').hidden = false; $('cancelMatch').hidden = true;
  $('mmStatus').classList.remove('searching');
  $('mmStatus').textContent = 'Suche abgebrochen.';
  net('');
}
$('matchmake').onclick = beginMatchmaking;
$('cancelMatch').onclick = cancelMatchmaking;

/* ---------- Freundesliste und 1-gegen-1-Herausforderungen ---------- */
let friendRefreshTimer = null, selectedFriendId = null, friendBusy = false;
const handledFriendChallenges = new Set();
const friendRpc = async (name, args = {}) => {
  if (!sb) throw new Error('Freundesfunktionen benötigen Supabase.');
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(error.message || 'Datenbankfehler.');
  return data;
};
function friendButton(label, action, className = 'button-secondary') {
  const b = document.createElement('button'); b.type = 'button'; b.className = className; b.textContent = label; b.addEventListener('click', action); return b;
}
function friendRow(parent, label, detail, actions = []) {
  const row = document.createElement('div'); row.className = 'friend-row';
  const text = document.createElement('span'); text.textContent = label;
  if (detail) { const small = document.createElement('small'); small.textContent = ' · ' + detail; text.append(small); }
  row.append(text); const right = document.createElement('span'); right.style.display = 'flex'; right.style.gap = '.3rem';
  actions.forEach(a => right.append(friendButton(a.label, a.run, a.primary ? 'button-primary' : 'button-secondary')));
  row.append(right); parent.append(row);
}
async function refreshFriends() {
  if (!sb || !account || friendBusy) return;
  friendBusy = true;
  try {
    const data = await friendRpc('chess_friends_data');
    const outgoing = await friendRpc('chess_friend_outgoing_status').catch(() => []);
    for (const item of (outgoing || [])) {
      if (item.status === 'accepted' && item.match && !handledFriendChallenges.has(item.id) && !online) {
        handledFriendChallenges.add(item.id);
        try { await connectMatchedGame(item.match); $('friendStatus').textContent = 'Deine Herausforderung wurde angenommen. Die Partie startet!'; }
        catch (e) { handledFriendChallenges.delete(item.id); $('friendStatus').textContent = e.message; }
      } else if (item.status === 'declined' && !handledFriendChallenges.has(item.id)) {
        handledFriendChallenges.add(item.id); $('friendStatus').textContent = 'Eine Herausforderung wurde abgelehnt.';
      }
    }
    const list = $('friendList'), requests = $('friendRequests'), challenges = $('friendChallenges');
    list.replaceChildren(); requests.replaceChildren(); challenges.replaceChildren();
    const friends = data?.friends || [];
    if (!friends.length) list.append(Object.assign(document.createElement('p'), { className:'friend-empty', textContent:'Noch keine Freunde. Suche oben nach einem Spielernamen.' }));
    friends.forEach(fr => {
      const chosen = selectedFriendId === fr.id;
      friendRow(list, (chosen ? '✓ ' : '') + fr.name, `${Number(fr.rating || 1200)} Elo`, [{label:chosen?'Ausgewählt':'Auswählen', primary:chosen, run:()=>{selectedFriendId=fr.id;$('challengeFriend').disabled=false;refreshFriends();}}]);
    });
    if (!selectedFriendId || !friends.some(x=>x.id===selectedFriendId)) { selectedFriendId = friends[0]?.id || null; $('challengeFriend').disabled = !selectedFriendId; }
    (data?.incoming_requests || []).forEach(req => friendRow(requests, req.name, `${req.rating || 1200} Elo`, [
      {label:'Annehmen',primary:true,run:async()=>{try{await friendRpc('chess_friend_respond',{p_request_id:req.request_id,p_accept:true});await refreshFriends();}catch(e){$('friendStatus').textContent=e.message;}}},
      {label:'Ablehnen',run:async()=>{try{await friendRpc('chess_friend_respond',{p_request_id:req.request_id,p_accept:false});await refreshFriends();}catch(e){$('friendStatus').textContent=e.message;}}}
    ]));
    if (!requests.children.length) requests.append(Object.assign(document.createElement('p'),{className:'friend-empty',textContent:'Keine offenen Anfragen.'}));
    (data?.incoming_challenges || []).forEach(ch => friendRow(challenges, ch.name, ch.time_control, [
      {label:'Annehmen',primary:true,run:async()=>{try{const m=await friendRpc('chess_friend_answer_challenge',{p_challenge_id:ch.challenge_id,p_accept:true});await connectMatchedGame(m);$('friendStatus').textContent='Partie mit '+ch.name+' gestartet.';await refreshFriends();}catch(e){$('friendStatus').textContent=e.message;}}},
      {label:'Ablehnen',run:async()=>{try{await friendRpc('chess_friend_answer_challenge',{p_challenge_id:ch.challenge_id,p_accept:false});await refreshFriends();}catch(e){$('friendStatus').textContent=e.message;}}}
    ]));
    if (!challenges.children.length) challenges.append(Object.assign(document.createElement('p'),{className:'friend-empty',textContent:'Keine offenen Herausforderungen.'}));
    $('friendStatus').textContent = 'Freunde: '+friends.length+' · Anfragen: '+(data?.incoming_requests||[]).length;
  } catch (e) { $('friendStatus').textContent = e.message; }
  finally { friendBusy = false; }
}
$('addFriend').onclick = async () => {
  if (!account) { $('friendStatus').textContent='Bitte melde dich zuerst an.'; showDlg('login'); return; }
  const name=$('friendName').value.trim(); if (!name) { $('friendStatus').textContent='Gib einen Spielernamen ein.'; return; }
  try { await friendRpc('chess_friend_request',{p_username:name}); $('friendName').value=''; $('friendStatus').textContent='Freundschaftsanfrage gesendet.'; await refreshFriends(); }
  catch(e){$('friendStatus').textContent=e.message;}
};
$('challengeFriend').onclick = async () => {
  if (!account) { showDlg('login'); return; }
  if (!selectedFriendId) { $('friendStatus').textContent='Wähle zuerst einen Freund aus.'; return; }
  try { await friendRpc('chess_friend_challenge',{p_friend_id:selectedFriendId,p_time_control:$('friendTc').value}); $('friendStatus').textContent='Herausforderung gesendet. Warte auf die Annahme.'; }
  catch(e){$('friendStatus').textContent=e.message;}
};
function startFriendRefresh() {
  if (friendRefreshTimer) clearInterval(friendRefreshTimer);
  if (sb && account) { refreshFriends(); friendRefreshTimer=setInterval(refreshFriends,6000); }
  else { $('friendStatus').textContent='Melde dich an, um Freunde hinzuzufügen.'; $('challengeFriend').disabled=true; $('friendList').replaceChildren(); $('friendRequests').replaceChildren(); $('friendChallenges').replaceChildren(); }
}
startFriendRefresh();

/* ---------- Schachuhr ---------- */
const fmt = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
function left(c) { return clk[c] - (clk.active === c ? performance.now() - clk.last : 0); }
function setClock(tc) {
  const [base, inc] = tc.split(',').map(Number);
  flagged = null;
  clk = base ? { w: base * 1000, b: base * 1000, inc: inc * 1000, active: null, last: 0 } : null;
  drawClock();
}
function clockMove(c) {
  if (!clk || over) return;
  const now = performance.now();
  if (clk.active === c) clk[c] = clk[c] - (now - clk.last) + clk.inc;
  clk.active = c === 'w' ? 'b' : 'w'; clk.last = now;
}
function drawClock() {
  const top = user === 'w' ? 'b' : 'w';
  [['clkTop', top, online ? (activeOpponentName || 'Online-Gegner') : bot().n], ['clkBot', user, account?.name || 'Du']].forEach(([id, c, name]) => {
    const el = $(id), t = el.querySelector('.t');
    el.querySelector('.who').textContent = name;
    t.hidden = !clk;
    if (!clk) { el.classList.remove('on', 'low'); return; }
    t.textContent = fmt(left(c));
    el.classList.toggle('on', clk.active === c);
    el.classList.toggle('low', left(c) < 10000);
  });
}
setInterval(() => {
  if (!clk) return;
  drawClock();
  if (clk.active && !over && left(clk.active) <= 0) { flagged = clk.active; clk[flagged] = 0; clk.active = null; ui(); }
}, 200);

/* ---------- Partieanalyse mit Stockfish ---------- */
const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const accOf = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
const LABELS = [[2, 'Gut', 'ok'], [5, 'Solide', 'ok'], [10, 'Ungenauigkeit', 'warn'], [20, 'Fehler', 'bad'], [101, 'Patzer', 'bad']];
async function analyse() {
  if (analysing || busy || !game.history().length) return;
  if (!engineReady) return eng('Die Engine ist noch nicht bereit.');
  if (online && !over) return eng('Analyse ist in laufenden Online-Partien gesperrt.');
  const run = ++anaRun, hist = game.history({ verbose: true }), c0 = new Chess(), fens = [c0.fen()];
  hist.forEach(m => { c0.move(m.san); fens.push(c0.fen()); });
  analysing = true; $('analysis').hidden = false; ui();
  const ev = [];                                   // Bewertung aus Sicht von Weiß (Centipawn)
  for (let i = 0; i < fens.length; i++) {
    $('anaInfo').textContent = `${engName} analysiert Stellung ${i + 1} von ${fens.length} · 0,45 s pro Stellung …`;
    const c = new Chess(fens[i]);
    if (c.isGameOver()) { ev.push({ cp: c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0 }); continue; }
    let last = null;
    const bm = await go(fens[i], 'movetime 450', 20, x => (last = x));
    if (run !== anaRun) return;
    if (!bm) { $('anaInfo').textContent = 'Analyse abgebrochen.'; analysing = false; ui(); return; }
    const sg = c.turn() === 'w' ? 1 : -1;
    ev.push({ cp: last ? (last.type === 'mate' ? (last.v > 0 ? 10000 : -10000) : last.v) * sg : 0, best: bm });
  }
  const st = { w: { l: [], Patzer: 0, Fehler: 0, Ungenauigkeit: 0 }, b: { l: [], Patzer: 0, Fehler: 0, Ungenauigkeit: 0 } };
  const rows = hist.map((m, i) => {
    const sg = m.color === 'w' ? 1 : -1, loss = Math.max(0, winPct(ev[i].cp * sg) - winPct(ev[i + 1].cp * sg));
    const best = ev[i].best || '', isBest = best.slice(0, 4) === m.from + m.to;
    const [, name, cls] = isBest ? [0, 'Bester Zug', 'ok'] : LABELS.find(l => loss <= l[0]);
    st[m.color].l.push(loss); if (name in st[m.color]) st[m.color][name]++;
    const alt = !isBest && best ? new Chess(fens[i]).move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }).san : '';
    return `<li><b>${Math.floor(i / 2) + 1}${m.color === 'w' ? '.' : '…'}</b> ${m.san} <span class="${cls}">${name}</span>${alt ? ' · besser: ' + alt : ''}</li>`;
  });
  const acc = c => st[c].l.length ? Math.round(st[c].l.reduce((x, l) => x + accOf(l), 0) / st[c].l.length) : 0;
  const sum = c => `${st[c].Patzer} Patzer, ${st[c].Fehler} Fehler, ${st[c].Ungenauigkeit} Ungenauigkeiten`;
  $('anaInfo').textContent = `Genauigkeit (Näherung): Weiß ${acc('w')} %, Schwarz ${acc('b')} %. Weiß: ${sum('w')}. Schwarz: ${sum('b')}.` + (engName === 'Stockfish' ? '' : ' Achtung: Die Notfall-Engine ist deutlich schwächer als Stockfish, die Analyse ist nur grob.');
  const pts = ev.map((e, i) => `${(i / Math.max(1, ev.length - 1) * 600).toFixed(1)},${(120 - winPct(e.cp) * 1.2).toFixed(1)}`).join(' ');
  $('graph').innerHTML = `<rect width="600" height="120" fill="#222c34"/><polygon points="0,120 ${pts} 600,120" fill="#f4f2ea"/><line x1="0" x2="600" y1="60" y2="60" stroke="#888" stroke-dasharray="4"/>`;
  $('anaList').innerHTML = rows.join('');
  analysing = false; ui();
}
$('analyse').onclick = analyse;

/* ---------- Darstellung und persönliches Brettdesign ---------- */
const root = document.documentElement;
try { const t = localStorage.getItem('chessde-theme'); if (t) root.dataset.theme = t; } catch {}
$('theme').onclick = () => {
  const dark = (root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('chessde-theme', root.dataset.theme); } catch {}
};
const LOOKS = {
  schiefer: ['#ebe7da', '#6a8799'],
  gruen: ['#eeeed2', '#769656'],
  holz: ['#f0d9b5', '#b58863'],
  nacht: ['#a8b3bd', '#3d4a57'],
  ozean: ['#dcecf0', '#4d8394'],
  lavendel: ['#eee5f2', '#9279a5']
};
const DEFAULT_APPEARANCE = { board: 'schiefer', pieces: 'klassisch', size: 88 };
const CLASSIC_PIECES = { ...board.getOption('theme.customPieceUrls') };
const PIECE_GLYPHS = {
  w: { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕', k: '♔' },
  b: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' }
};
const SAHNE_PIECE_BASE64 = {"w_p":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDE0IEM0MCAxNCAzMyAyMiAzMyAzMiBDMzMgNDIgNDAgNDkgNTAgNDkgQzYwIDQ5IDY3IDQyIDY3IDMyIEM2NyAyMiA2MCAxNCA1MCAxNCBaIE0zOSA1MiBRNTAgNDcgNjEgNTIgTDY2IDY3IFE3MiA3NSA3NSA4NCBIMjUgUTI4IDc1IDM0IDY3IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiM2NjViNGQiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDE0IEM0MCAxNCAzMyAyMiAzMyAzMiBDMzMgNDIgNDAgNDkgNTAgNDkgQzYwIDQ5IDY3IDQyIDY3IDMyIEM2NyAyMiA2MCAxNCA1MCAxNCBaIE0zOSA1MiBRNTAgNDcgNjEgNTIgTDY2IDY3IFE3MiA3NSA3NSA4NCBIMjUgUTI4IDc1IDM0IDY3IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","w_n":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTI1IDc5IFEyMiA2MyAyNyA0OCBRMzEgMzQgNDQgMjYgTDU4IDE0IFE2MyAxMCA2OCAxNCBMNzMgMjIgTDY2IDMwIEw3OCAzOSBRODQgNDQgNzkgNTAgTDcyIDU2IFE3MCA2NSA3NyA3OSBMODIgODYgSDIxIFogTTQyIDM1IFEzNSA0NiAzOSA1NiBRNDcgNjMgNTcgNTYgTDY2IDQ2IEw1NiAzOSBMNDggNDMgWiBNNjQgMjcgTDY4IDI0IEw3MSAyOCBMNjcgMzEgWiBNMTggODggUTUwIDk1IDgyIDg4IEw4NyA5OCBRNTAgMTA1IDEzIDk4IFoiIGZpbGw9InVybCgjZykiIHN0cm9rZT0iIzY2NWI0ZCIgc3Ryb2tlLXdpZHRoPSIyLjMiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8cGF0aCBkPSJNMjUgNzkgUTIyIDYzIDI3IDQ4IFEzMSAzNCA0NCAyNiBMNTggMTQgUTYzIDEwIDY4IDE0IEw3MyAyMiBMNjYgMzAgTDc4IDM5IFE4NCA0NCA3OSA1MCBMNzIgNTYgUTcwIDY1IDc3IDc5IEw4MiA4NiBIMjEgWiBNNDIgMzUgUTM1IDQ2IDM5IDU2IFE0NyA2MyA1NyA1NiBMNjYgNDYgTDU2IDM5IEw0OCA0MyBaIE02NCAyNyBMNjggMjQgTDcxIDI4IEw2NyAzMSBaIE0xOCA4OCBRNTAgOTUgODIgODggTDg3IDk4IFE1MCAxMDUgMTMgOTggWiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMTUiIG9wYWNpdHk9Ii40MiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTEgLTEpIi8+Cjwvc3ZnPg==","w_b":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDEwIEM0MSAxMCAzNCAxNyAzNCAyNiBDMzQgMzQgNDAgNDAgNTAgNDIgQzYwIDQwIDY2IDM0IDY2IDI2IEM2NiAxNyA1OSAxMCA1MCAxMCBaIE01NCAxNiBMNDMgMzUgTTM1IDQ2IFE1MCAzOSA2NSA0NiBMNzIgNjEgUTY4IDcwIDYzIDc1IEgzNyBRMzIgNzAgMjggNjEgWiBNMzIgNzYgSDY4IEw3NyA4NSBRNTAgOTMgMjMgODUgWiBNMTggODggUTUwIDk1IDgyIDg4IEw4NyA5OCBRNTAgMTA1IDEzIDk4IFoiIGZpbGw9InVybCgjZykiIHN0cm9rZT0iIzY2NWI0ZCIgc3Ryb2tlLXdpZHRoPSIyLjMiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8cGF0aCBkPSJNNTAgMTAgQzQxIDEwIDM0IDE3IDM0IDI2IEMzNCAzNCA0MCA0MCA1MCA0MiBDNjAgNDAgNjYgMzQgNjYgMjYgQzY2IDE3IDU5IDEwIDUwIDEwIFogTTU0IDE2IEw0MyAzNSBNMzUgNDYgUTUwIDM5IDY1IDQ2IEw3MiA2MSBRNjggNzAgNjMgNzUgSDM3IFEzMiA3MCAyOCA2MSBaIE0zMiA3NiBINjggTDc3IDg1IFE1MCA5MyAyMyA4NSBaIE0xOCA4OCBRNTAgOTUgODIgODggTDg3IDk4IFE1MCAxMDUgMTMgOTggWiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMTUiIG9wYWNpdHk9Ii40MiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTEgLTEpIi8+Cjwvc3ZnPg==","w_r":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTI1IDE0IEgzOCBWMjQgSDQ0IFYxNCBINTYgVjI0IEg2MiBWMTQgSDc1IFYzOSBINzAgTDY4IDUyIEgzMiBMMzAgMzkgSDI1IFogTTMyIDU1IEg2OCBMNzUgODQgUTUwIDkxIDI1IDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiM2NjViNGQiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTI1IDE0IEgzOCBWMjQgSDQ0IFYxNCBINTYgVjI0IEg2MiBWMTQgSDc1IFYzOSBINzAgTDY4IDUyIEgzMiBMMzAgMzkgSDI1IFogTTMyIDU1IEg2OCBMNzUgODQgUTUwIDkxIDI1IDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","w_q":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDExIEM0NCAxMSA0MCAxNiA0MCAyMiBDNDAgMjggNDQgMzIgNTAgMzIgQzU2IDMyIDYwIDI4IDYwIDIyIEM2MCAxNiA1NiAxMSA1MCAxMSBaIE0yNCAzOSBMMTggMjIgTDMxIDMxIEw0MCAxNiBMNTAgMjkgTDYwIDE2IEw2OSAzMSBMODIgMjIgTDc2IDM5IFE3MiA1MSA2OCA1NiBIMzIgUTI4IDUxIDI0IDM5IFogTTI5IDU5IEg3MSBMNzcgODQgUTUwIDkxIDIzIDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiM2NjViNGQiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDExIEM0NCAxMSA0MCAxNiA0MCAyMiBDNDAgMjggNDQgMzIgNTAgMzIgQzU2IDMyIDYwIDI4IDYwIDIyIEM2MCAxNiA1NiAxMSA1MCAxMSBaIE0yNCAzOSBMMTggMjIgTDMxIDMxIEw0MCAxNiBMNTAgMjkgTDYwIDE2IEw2OSAzMSBMODIgMjIgTDc2IDM5IFE3MiA1MSA2OCA1NiBIMzIgUTI4IDUxIDI0IDM5IFogTTI5IDU5IEg3MSBMNzcgODQgUTUwIDkxIDIzIDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","w_k":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmZlZjciLz48c3RvcCBvZmZzZXQ9Ii40OCIgc3RvcC1jb2xvcj0iI2VlZTdkNyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2I5YWQ5OCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDEwIEw1MCAyIE00MyA3IEg1NyBNNTAgMTUgQzQzIDE1IDM5IDIxIDM5IDI4IEMzOSAzNSA0NCAzOSA1MCA0MCBDNTYgMzkgNjEgMzUgNjEgMjggQzYxIDIxIDU3IDE1IDUwIDE1IFogTTMyIDQzIEMyNCA0OCAyMSA1OCAyMiA2OCBMMTggNzkgUTE2IDg0IDIzIDg2IEg3NyBRODQgODQgODIgNzkgTDc4IDY4IEM3OSA1OCA3NiA0OCA2OCA0MyBRNjAgNDkgNTAgNDkgUTQwIDQ5IDMyIDQzIFogTTE3IDg3IFE1MCA5NCA4MyA4NyBMODcgOTYgUTUwIDEwMyAxMyA5NiBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiM2NjViNGQiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDEwIEw1MCAyIE00MyA3IEg1NyBNNTAgMTUgQzQzIDE1IDM5IDIxIDM5IDI4IEMzOSAzNSA0NCAzOSA1MCA0MCBDNTYgMzkgNjEgMzUgNjEgMjggQzYxIDIxIDU3IDE1IDUwIDE1IFogTTMyIDQzIEMyNCA0OCAyMSA1OCAyMiA2OCBMMTggNzkgUTE2IDg0IDIzIDg2IEg3NyBRODQgODQgODIgNzkgTDc4IDY4IEM3OSA1OCA3NiA0OCA2OCA0MyBRNjAgNDkgNTAgNDkgUTQwIDQ5IDMyIDQzIFogTTE3IDg3IFE1MCA5NCA4MyA4NyBMODcgOTYgUTUwIDEwMyAxMyA5NiBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","b_p":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDE0IEM0MCAxNCAzMyAyMiAzMyAzMiBDMzMgNDIgNDAgNDkgNTAgNDkgQzYwIDQ5IDY3IDQyIDY3IDMyIEM2NyAyMiA2MCAxNCA1MCAxNCBaIE0zOSA1MiBRNTAgNDcgNjEgNTIgTDY2IDY3IFE3MiA3NSA3NSA4NCBIMjUgUTI4IDc1IDM0IDY3IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiMwOTBlMTUiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDE0IEM0MCAxNCAzMyAyMiAzMyAzMiBDMzMgNDIgNDAgNDkgNTAgNDkgQzYwIDQ5IDY3IDQyIDY3IDMyIEM2NyAyMiA2MCAxNCA1MCAxNCBaIE0zOSA1MiBRNTAgNDcgNjEgNTIgTDY2IDY3IFE3MiA3NSA3NSA4NCBIMjUgUTI4IDc1IDM0IDY3IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNhYWI1YzUiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","b_n":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTI1IDc5IFEyMiA2MyAyNyA0OCBRMzEgMzQgNDQgMjYgTDU4IDE0IFE2MyAxMCA2OCAxNCBMNzMgMjIgTDY2IDMwIEw3OCAzOSBRODQgNDQgNzkgNTAgTDcyIDU2IFE3MCA2NSA3NyA3OSBMODIgODYgSDIxIFogTTQyIDM1IFEzNSA0NiAzOSA1NiBRNDcgNjMgNTcgNTYgTDY2IDQ2IEw1NiAzOSBMNDggNDMgWiBNNjQgMjcgTDY4IDI0IEw3MSAyOCBMNjcgMzEgWiBNMTggODggUTUwIDk1IDgyIDg4IEw4NyA5OCBRNTAgMTA1IDEzIDk4IFoiIGZpbGw9InVybCgjZykiIHN0cm9rZT0iIzA5MGUxNSIgc3Ryb2tlLXdpZHRoPSIyLjMiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8cGF0aCBkPSJNMjUgNzkgUTIyIDYzIDI3IDQ4IFEzMSAzNCA0NCAyNiBMNTggMTQgUTYzIDEwIDY4IDE0IEw3MyAyMiBMNjYgMzAgTDc4IDM5IFE4NCA0NCA3OSA1MCBMNzIgNTYgUTcwIDY1IDc3IDc5IEw4MiA4NiBIMjEgWiBNNDIgMzUgUTM1IDQ2IDM5IDU2IFE0NyA2MyA1NyA1NiBMNjYgNDYgTDU2IDM5IEw0OCA0MyBaIE02NCAyNyBMNjggMjQgTDcxIDI4IEw2NyAzMSBaIE0xOCA4OCBRNTAgOTUgODIgODggTDg3IDk4IFE1MCAxMDUgMTMgOTggWiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjYWFiNWM1IiBzdHJva2Utd2lkdGg9IjEuMTUiIG9wYWNpdHk9Ii40MiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTEgLTEpIi8+Cjwvc3ZnPg==","b_b":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDEwIEM0MSAxMCAzNCAxNyAzNCAyNiBDMzQgMzQgNDAgNDAgNTAgNDIgQzYwIDQwIDY2IDM0IDY2IDI2IEM2NiAxNyA1OSAxMCA1MCAxMCBaIE01NCAxNiBMNDMgMzUgTTM1IDQ2IFE1MCAzOSA2NSA0NiBMNzIgNjEgUTY4IDcwIDYzIDc1IEgzNyBRMzIgNzAgMjggNjEgWiBNMzIgNzYgSDY4IEw3NyA4NSBRNTAgOTMgMjMgODUgWiBNMTggODggUTUwIDk1IDgyIDg4IEw4NyA5OCBRNTAgMTA1IDEzIDk4IFoiIGZpbGw9InVybCgjZykiIHN0cm9rZT0iIzA5MGUxNSIgc3Ryb2tlLXdpZHRoPSIyLjMiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8cGF0aCBkPSJNNTAgMTAgQzQxIDEwIDM0IDE3IDM0IDI2IEMzNCAzNCA0MCA0MCA1MCA0MiBDNjAgNDAgNjYgMzQgNjYgMjYgQzY2IDE3IDU5IDEwIDUwIDEwIFogTTU0IDE2IEw0MyAzNSBNMzUgNDYgUTUwIDM5IDY1IDQ2IEw3MiA2MSBRNjggNzAgNjMgNzUgSDM3IFEzMiA3MCAyOCA2MSBaIE0zMiA3NiBINjggTDc3IDg1IFE1MCA5MyAyMyA4NSBaIE0xOCA4OCBRNTAgOTUgODIgODggTDg3IDk4IFE1MCAxMDUgMTMgOTggWiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjYWFiNWM1IiBzdHJva2Utd2lkdGg9IjEuMTUiIG9wYWNpdHk9Ii40MiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTEgLTEpIi8+Cjwvc3ZnPg==","b_r":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTI1IDE0IEgzOCBWMjQgSDQ0IFYxNCBINTYgVjI0IEg2MiBWMTQgSDc1IFYzOSBINzAgTDY4IDUyIEgzMiBMMzAgMzkgSDI1IFogTTMyIDU1IEg2OCBMNzUgODQgUTUwIDkxIDI1IDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiMwOTBlMTUiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTI1IDE0IEgzOCBWMjQgSDQ0IFYxNCBINTYgVjI0IEg2MiBWMTQgSDc1IFYzOSBINzAgTDY4IDUyIEgzMiBMMzAgMzkgSDI1IFogTTMyIDU1IEg2OCBMNzUgODQgUTUwIDkxIDI1IDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNhYWI1YzUiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","b_q":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDExIEM0NCAxMSA0MCAxNiA0MCAyMiBDNDAgMjggNDQgMzIgNTAgMzIgQzU2IDMyIDYwIDI4IDYwIDIyIEM2MCAxNiA1NiAxMSA1MCAxMSBaIE0yNCAzOSBMMTggMjIgTDMxIDMxIEw0MCAxNiBMNTAgMjkgTDYwIDE2IEw2OSAzMSBMODIgMjIgTDc2IDM5IFE3MiA1MSA2OCA1NiBIMzIgUTI4IDUxIDI0IDM5IFogTTI5IDU5IEg3MSBMNzcgODQgUTUwIDkxIDIzIDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiMwOTBlMTUiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDExIEM0NCAxMSA0MCAxNiA0MCAyMiBDNDAgMjggNDQgMzIgNTAgMzIgQzU2IDMyIDYwIDI4IDYwIDIyIEM2MCAxNiA1NiAxMSA1MCAxMSBaIE0yNCAzOSBMMTggMjIgTDMxIDMxIEw0MCAxNiBMNTAgMjkgTDYwIDE2IEw2OSAzMSBMODIgMjIgTDc2IDM5IFE3MiA1MSA2OCA1NiBIMzIgUTI4IDUxIDI0IDM5IFogTTI5IDU5IEg3MSBMNzcgODQgUTUwIDkxIDIzIDg0IFogTTE4IDg3IFE1MCA5NCA4MiA4NyBMODcgOTcgUTUwIDEwNCAxMyA5NyBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNhYWI1YzUiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+","b_k":"PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTA4IiB2aWV3Qm94PSIwIDAgMTAwIDEwOCI+CjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0iZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM3MDdiOGIiLz48c3RvcCBvZmZzZXQ9Ii40MiIgc3RvcC1jb2xvcj0iIzMwMzk0NiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzExMTcyMCIvPjwvbGluZWFyR3JhZGllbnQ+PGZpbHRlciBpZD0icyIgeD0iLTMwJSIgeT0iLTMwJSIgd2lkdGg9IjE2MCUiIGhlaWdodD0iMTcwJSI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMi4yIi8+PC9maWx0ZXI+PC9kZWZzPgo8ZWxsaXBzZSBjeD0iNTAiIGN5PSIxMDEiIHJ4PSIzNCIgcnk9IjMuMiIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjIyIiBmaWx0ZXI9InVybCgjcykiLz4KPHBhdGggZD0iTTUwIDEwIEw1MCAyIE00MyA3IEg1NyBNNTAgMTUgQzQzIDE1IDM5IDIxIDM5IDI4IEMzOSAzNSA0NCAzOSA1MCA0MCBDNTYgMzkgNjEgMzUgNjEgMjggQzYxIDIxIDU3IDE1IDUwIDE1IFogTTMyIDQzIEMyNCA0OCAyMSA1OCAyMiA2OCBMMTggNzkgUTE2IDg0IDIzIDg2IEg3NyBRODQgODQgODIgNzkgTDc4IDY4IEM3OSA1OCA3NiA0OCA2OCA0MyBRNjAgNDkgNTAgNDkgUTQwIDQ5IDMyIDQzIFogTTE3IDg3IFE1MCA5NCA4MyA4NyBMODcgOTYgUTUwIDEwMyAxMyA5NiBaIiBmaWxsPSJ1cmwoI2cpIiBzdHJva2U9IiMwOTBlMTUiIHN0cm9rZS13aWR0aD0iMi4zIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPHBhdGggZD0iTTUwIDEwIEw1MCAyIE00MyA3IEg1NyBNNTAgMTUgQzQzIDE1IDM5IDIxIDM5IDI4IEMzOSAzNSA0NCAzOSA1MCA0MCBDNTYgMzkgNjEgMzUgNjEgMjggQzYxIDIxIDU3IDE1IDUwIDE1IFogTTMyIDQzIEMyNCA0OCAyMSA1OCAyMiA2OCBMMTggNzkgUTE2IDg0IDIzIDg2IEg3NyBRODQgODQgODIgNzkgTDc4IDY4IEM3OSA1OCA3NiA0OCA2OCA0MyBRNjAgNDkgNTAgNDkgUTQwIDQ5IDMyIDQzIFogTTE3IDg3IFE1MCA5NCA4MyA4NyBMODcgOTYgUTUwIDEwMyAxMyA5NiBaIiBmaWxsPSJub25lIiBzdHJva2U9IiNhYWI1YzUiIHN0cm9rZS13aWR0aD0iMS4xNSIgb3BhY2l0eT0iLjQyIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtMSAtMSkiLz4KPC9zdmc+"};
function normalizeAppearance(value) {
  const a = value && typeof value === 'object' ? value : {};
  return {
    board: Object.hasOwn(LOOKS, a.board) ? a.board : DEFAULT_APPEARANCE.board,
    pieces: ['klassisch', 'unicode', 'gold', 'sahne'].includes(a.pieces) ? a.pieces : DEFAULT_APPEARANCE.pieces,
    size: Math.max(60, Math.min(100, Number.isFinite(Number(a.size)) ? Math.round(Number(a.size)) : DEFAULT_APPEARANCE.size))
  };
}
function svgPieceData(style, color, type) {
  const glyph = PIECE_GLYPHS[color][type];
  const whitePiece = color === 'w';
  const fill = style === 'gold'
    ? (whitePiece ? '#fff0bd' : '#453016')
    : (whitePiece ? '#fffdf5' : '#20252b');
  const stroke = style === 'gold'
    ? (whitePiece ? '#9a6b22' : '#f1d28d')
    : (whitePiece ? '#32383b' : '#f4f0e5');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><text x="50" y="53" text-anchor="middle" dominant-baseline="central" font-family="DejaVu Sans, Noto Sans Symbols 2, Segoe UI Symbol, Arial Unicode MS, serif" font-size="82" font-weight="${style === 'gold' ? '600' : '400'}" fill="${fill}" stroke="${stroke}" stroke-width="${style === 'gold' ? '2.4' : '1.8'}" paint-order="stroke fill">${glyph}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function pieceSetUrls(style) {
  const urls = {};
  for (const color of ['w', 'b']) for (const type of ['p', 'n', 'b', 'r', 'q', 'k']) {
    const key = `${color}_${type}`;
    urls[key] = style === 'sahne'
      ? `data:image/svg+xml;base64,${SAHNE_PIECE_BASE64[key]}`
      : svgPieceData(style, color, type);
  }
  return urls;
}
async function applyAppearance(value) {
  const a = normalizeAppearance(value);
  $('look').value = a.board;
  $('pieceSet').value = a.pieces;
  $('psize').value = String(a.size);
  root.style.setProperty('--piece', a.size + '%');
  const [light, dark] = LOOKS[a.board];
  const pieceUrls = a.pieces === 'klassisch' ? CLASSIC_PIECES : pieceSetUrls(a.pieces);
  await board.setOption({ theme: {
    boardLightSquareColor: light,
    boardDarkSquareColor: dark,
    customPieceUrls: pieceUrls
  }});
}
function currentAppearance() {
  return normalizeAppearance({ board: $('look').value, pieces: $('pieceSet').value, size: $('psize').value });
}
async function saveAppearance() {
  const appearance = currentAppearance();
  try { LS.set('chessde-appearance', appearance); } catch {}
  const status = $('appearanceStatus');
  if (!account) {
    status.textContent = 'Auf diesem Gerät gespeichert. Melde dich an, damit es in deinem Profil gespeichert wird.';
    return;
  }
  status.textContent = 'Speichere dein Design …';
  try {
    const updated = await api('appearance', { appearance });
    account = { ...account, ...updated, appearance };
    status.textContent = mode === 'local'
      ? 'Im Testprofil auf diesem Gerät gespeichert. Für Synchronisierung auf anderen Geräten muss Supabase eingerichtet sein.'
      : 'Gespeichert in deinem Spielerprofil.';
  } catch (error) {
    status.textContent = (typeof error === 'string' ? error : 'Speichern fehlgeschlagen. Prüfe deine Verbindung.')
      + ' Das Design bleibt vorerst auf diesem Gerät gespeichert.';
  }
}
async function loadAppearanceForAccount() {
  let saved = null;
  if (account?.appearance) saved = account.appearance;
  else {
    try { saved = LS.get('chessde-appearance'); } catch {}
  }
  const appearance = normalizeAppearance(saved);
  await applyAppearance(appearance);
  if (account && !account.appearance && saved) await saveAppearance();
  else if ($('appearanceStatus')) $('appearanceStatus').textContent = account
    ? (mode === 'local' ? 'Dein lokales Profil-Design ist geladen (nur auf diesem Gerät).' : 'Dein Profil-Design ist geladen.')
    : 'Änderungen werden auf diesem Gerät gespeichert. Mit angemeldetem Supabase-Profil auch auf anderen Geräten.';
}
$('look').onchange = async () => { await applyAppearance(currentAppearance()); await saveAppearance(); };
$('pieceSet').onchange = async () => { await applyAppearance(currentAppearance()); await saveAppearance(); };
$('psize').oninput = () => root.style.setProperty('--piece', $('psize').value + '%');
$('psize').onchange = saveAppearance;

info(); ui();

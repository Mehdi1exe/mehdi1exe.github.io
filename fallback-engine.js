// NOTFALL-ENGINE - KEIN Stockfish! Einfache Alpha-Beta-Suche, wird nur genutzt, wenn Stockfish nicht lädt.
// Spricht dasselbe UCI-Protokoll wie Stockfish, damit app.js nichts Besonderes tun muss.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm';

const V = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }, MATE = 1e5;
let skill = 10, fen = new Chess().fen(), g, deadline = 0, nodes = 0, aborted = false;

const mv = m => ({ from: m.from, to: m.to, promotion: m.promotion });
const uci = m => m.from + m.to + (m.promotion || '');
const fmt = sc => (Math.abs(sc) > MATE - 200 ? `mate ${Math.sign(sc) * Math.ceil((MATE - Math.abs(sc)) / 2)}` : `cp ${Math.round(sc)}`);
const tick = () => { if ((++nodes & 63) === 0 && performance.now() > deadline) aborted = true; return aborted; };

function evaluate() {                         // aus Sicht des Spielers am Zug
  let s = 0;
  g.board().forEach((row, i) => row.forEach((p, f) => {
    if (!p) return;
    const r = p.color === 'w' ? 7 - i : i, cf = 3.5 - Math.abs(f - 3.5), cr = 3.5 - Math.abs(r - 3.5);
    let v = V[p.type];
    if (p.type === 'p') v += r * 6 + cf * 2;
    else if (p.type === 'n') v += (cf + cr) * 7;
    else if (p.type === 'b') v += (cf + cr) * 4;
    else if (p.type === 'r') v += r === 6 ? 15 : 0;
    else if (p.type === 'q') v += cf + cr;
    else v += r === 0 ? 12 : -r * 6;
    s += p.color === 'w' ? v : -v;
  }));
  return g.turn() === 'w' ? s : -s;
}
const order = ms => ms.map(m => [m, (m.captured ? 10 * V[m.captured] - V[m.piece] : 0) + (m.promotion ? 800 : 0) + (m.san.includes('+') ? 40 : 0)])
  .sort((a, b) => b[1] - a[1]).map(x => x[0]);

function qs(alpha, beta, d) {
  const stand = evaluate();
  if (d === 0 || stand >= beta || tick()) return stand;
  alpha = Math.max(alpha, stand);
  for (const m of order(g.moves({ verbose: true }).filter(x => x.captured))) {
    g.move(mv(m)); const sc = -qs(-beta, -alpha, d - 1); g.undo();
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}
function search(d, alpha, beta, ply) {
  if (tick()) return 0;
  if (d === 0) return qs(alpha, beta, 2);
  const ms = g.moves({ verbose: true });
  if (!ms.length) return g.inCheck() ? -MATE + ply : 0;
  for (const m of order(ms)) {
    g.move(mv(m)); const sc = -search(d - 1, -beta, -alpha, ply + 1); g.undo();
    if (aborted) return 0;
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function think(ms, maxD) {
  g = new Chess(fen); nodes = 0; aborted = false; deadline = performance.now() + ms;
  let roots = order(g.moves({ verbose: true }));
  if (!roots.length) return postMessage('bestmove (none)');
  const cap = Math.min(maxD, skill <= 2 ? 1 : skill <= 7 ? 2 : skill <= 12 ? 3 : skill <= 17 ? 4 : 5);
  const noise = skill >= 15 ? 0 : (15 - skill) * 14;        // Zufall bei schwächeren Stufen
  let scores = roots.map(m => [m, 0]);
  for (let d = 1; d <= cap; d++) {
    const cur = []; let alpha = -2 * MATE;
    for (const m of roots) {
      g.move(mv(m));
      const sc = -search(d - 1, -2 * MATE, noise ? 2 * MATE : -alpha, 1);
      g.undo();
      if (aborted) break;
      cur.push([m, sc]); if (sc > alpha) alpha = sc;
    }
    if (aborted) break;
    cur.sort((a, b) => b[1] - a[1]); scores = cur; roots = cur.map(x => x[0]);
    postMessage(`info depth ${d} score ${fmt(cur[0][1])} nodes ${nodes} pv ${uci(cur[0][0])}`);
  }
  const top = scores[0][1], pool = noise ? scores.filter(x => x[1] >= top - noise) : [scores[0]];
  postMessage('bestmove ' + uci(pool[Math.floor(Math.random() * pool.length)][0]));
}

onmessage = e => {
  const c = String(e.data).trim();
  if (c === 'uci') { postMessage('id name Notfall-Engine (kein Stockfish)'); postMessage('uciok'); }
  else if (c === 'isready') postMessage('readyok');
  else if (c.startsWith('setoption')) { const m = c.match(/Skill Level value (\d+)/); if (m) skill = +m[1]; }
  else if (c.startsWith('position fen ')) fen = c.slice(13);
  else if (c.startsWith('go')) { const t = c.match(/movetime (\d+)/), d = c.match(/depth (\d+)/); think(t ? +t[1] : 800, d ? +d[1] : 99); }
};

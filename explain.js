// Says what a move really does, for either side, by reading the position (explain.js).
// Every claim here is checked on the board; nothing is guessed. If there is nothing to say, it says little.
import { Chess } from './vendor/chess.js';

export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const other = (c) => (c === 'w' ? 'b' : 'w');
const FILES = 'abcdefgh';
const at = (sq) => (8 - Number(sq[1])) * 8 + FILES.indexOf(sq[0]);
const sqOf = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const JUMP = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

// ---------- a small, fast board ----------
export function boardOf(fen) {
  const b = new Array(64).fill(null);
  let i = 0;
  for (const ch of fen.split(' ')[0]) {
    if (ch === '/') continue;
    if (ch >= '1' && ch <= '8') { i += Number(ch); continue; }
    b[i++] = { c: ch === ch.toLowerCase() ? 'b' : 'w', t: ch.toLowerCase() };
  }
  return b;
}
const step = (i, dr, df) => {
  const r = Math.floor(i / 8) + dr, f = (i % 8) + df;
  return r < 0 || r > 7 || f < 0 || f > 7 ? -1 : r * 8 + f;
};
const slides = (t) => (t === 'b' ? DIAG : t === 'r' ? LINE : t === 'q' ? [...DIAG, ...LINE] : []);

/** Squares the piece on i bears on (its own men included, since it guards them). */
function reach(b, i) {
  const p = b[i], out = [];
  if (!p) return out;
  if (p.t === 'p') {
    for (const df of [-1, 1]) { const j = step(i, p.c === 'w' ? -1 : 1, df); if (j >= 0) out.push(j); }
  } else if (p.t === 'n' || p.t === 'k') {
    for (const [dr, df] of p.t === 'n' ? JUMP : [...DIAG, ...LINE]) { const j = step(i, dr, df); if (j >= 0) out.push(j); }
  } else {
    for (const [dr, df] of slides(p.t)) {
      for (let j = step(i, dr, df); j >= 0; j = step(j, dr, df)) { out.push(j); if (b[j]) break; }
    }
  }
  return out;
}
function hitters(b, i, c) {
  const out = [];
  for (let j = 0; j < 64; j++) if (b[j]?.c === c && reach(b, j).includes(i)) out.push(j);
  return out.sort((x, y) => VAL[b[x].t] - VAL[b[y].t]);
}
function kingHit(b, c) {
  const k = b.findIndex((p) => p?.t === 'k' && p.c === c);
  return k >= 0 && hitters(b, k, other(c)).length > 0;
}
/** What side c nets by starting captures on square i, both sides taking back sensibly. */
function gain(b, i, c) {
  const target = b[i];
  if (!target) return 0;
  for (const j of hitters(b, i, c)) {
    const n = b.slice();
    n[i] = b[j]; n[j] = null;
    if (kingHit(n, c)) continue; // that piece is pinned, or the king would walk into check
    return Math.max(0, VAL[target.t] - gain(n, i, other(c)));
  }
  return 0;
}
/** Everything side c could win by capturing, if it were c's turn. */
export function winnable(fenOrBoard, c) {
  const b = typeof fenOrBoard === 'string' ? boardOf(fenOrBoard) : fenOrBoard, out = [];
  for (let i = 0; i < 64; i++) {
    if (!b[i] || b[i].c === c || b[i].t === 'k') continue;
    const g = gain(b, i, c);
    if (g > 0) out.push({ sq: sqOf(i), type: b[i].t, gain: g, by: hitters(b, i, c).map(sqOf), loose: hitters(b, i, other(c)).length === 0 });
  }
  return out.sort((x, y) => y.gain - x.gain);
}
function flipFen(fen) {
  const p = fen.split(' ');
  p[1] = other(p[1]); p[3] = '-';
  return p.join(' ');
}
export function material(fen, c) {
  return boardOf(fen).reduce((sum, p) => sum + (p && p.t !== 'k' ? (p.c === c ? VAL[p.t] : -VAL[p.t]) : 0), 0);
}
function mateThreat(fen) { // could the side that just moved mate at once, if left alone?
  try {
    const c = new Chess(flipFen(fen));
    return c.moves().find((m) => m.includes('#')) || '';
  } catch { return ''; }
}

// ---------- words ----------
export function moveWords(mv) {
  if (mv.san.startsWith('O-O-O')) return 'castling queenside';
  if (mv.san.startsWith('O-O')) return 'castling kingside';
  const promo = mv.promotion ? `, making a ${NAME[mv.promotion]}` : '';
  return `${NAME[mv.piece]} ${mv.captured ? 'takes' : 'to'} ${mv.to}${promo}`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
export function tryMove(fen, uci) {
  if (!uci || uci.length < 4) return null;
  try {
    const c = new Chess(fen);
    const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return mv ? { ...mv, fenAfter: c.fen(), uci } : null;
  } catch { return null; }
}

/**
 * Checked facts about one move, strongest first: [{k, text, w, sq}].
 * text is a verb phrase that follows "It": "attacks your loose rook on a8".
 * own/foe are how the listener hears each side: your/their, their/your, my/your.
 */
export function facts(fenBefore, mv, fenAfter, { own = 'your', foe = 'their', prev = null, moveNumber = 1 } = {}) {
  const c = mv.color, o = other(c), out = [];
  const A = boardOf(fenBefore), B = boardOf(fenAfter);
  const to = at(mv.to), from = at(mv.from), man = NAME[mv.piece], me = B[to];
  const add = (k, w, text, sq = '') => out.push({ k, w, text, sq });
  const big = B.filter((p) => p && p.t !== 'p' && p.t !== 'k').length;
  const early = moveNumber <= 12 && big > 9, late = big <= 6;
  const home = c === 'w' ? '1' : '8';
  const checks = mv.san.includes('+');

  if (mv.san.includes('#')) { add('mate', 100, 'is checkmate'); return out; }
  if (mv.promotion) add('promote', 90, `turns the pawn into a ${NAME[mv.promotion]}`);

  // Captures
  if (mv.captured) {
    const net = mv.promotion ? 0 : gain(A, to, c), loose = !hitters(A, to, o).length, what = NAME[mv.captured];
    const back = gain(B, to, o);
    if (prev && prev.captured && prev.to === mv.to) add('takeback', 58, `takes back on ${mv.to}`);
    else if (loose && !back && mv.captured === 'p') add('free', 62, `picks up ${foe} pawn on ${mv.to}`, mv.to);
    else if (loose && !back) add('free', 80, `takes ${foe} ${what} for free`, mv.to);
    else if (net > 0 && VAL[mv.captured] - back > 0) add('win', 76, `wins ${foe} ${what} on ${mv.to}`, mv.to);
    else if (mv.captured === mv.piece) add('trade', 50, `offers a trade of ${what}s`);
    else if (VAL[mv.captured] === VAL[mv.piece]) add('trade', 50, `trades the ${man} for ${foe} ${what}`);
    else if (back > VAL[mv.captured]) add('sac', 60, `gives up the ${man} for ${foe} ${what}`);
    else add('take', 48, `takes ${foe} ${what} on ${mv.to}`);
  }

  if (mv.san.startsWith('O-O')) {
    add('castle', 70, `gets ${own} king tucked away and brings the rook into play`);
  }

  // New threats
  const kingChecked = kingHit(B, o);
  const had = new Map(winnable(A, c).map((t) => [t.sq, t.gain]));
  const fresh = winnable(B, c).filter((t) => t.gain > (had.get(t.sq) || 0) && t.sq !== mv.to);
  const byMe = fresh.filter((t) => t.by.includes(mv.to) || t.by[0] === mv.to);
  const heavy = byMe.filter((t) => t.type !== 'p');
  const safe = gain(B, to, o) === 0;
  if (safe && kingChecked && reach(B, to).some((j) => B[j]?.t === 'k' && B[j].c === o) && heavy.length) {
    add('fork', 88, `forks ${foe} king and ${NAME[heavy[0].type]}`, heavy[0].sq);
  } else if (safe && heavy.length >= 2) {
    add('fork', 86, heavy[0].type === heavy[1].type ? `forks both of ${foe} ${NAME[heavy[0].type]}s` : `forks ${foe} ${NAME[heavy[0].type]} and ${NAME[heavy[1].type]}`, heavy[0].sq);
  } else if (fresh.length && !(mv.san.startsWith('O-O'))) {
    const t = fresh[0], direct = t.by.includes(mv.to);
    const w = t.type === 'p' ? 44 : 66 + Math.min(8, t.gain);
    if (direct && !safe) { /* it can simply be taken, so it threatens nothing yet */ }
    else if (direct) add('threat', w, `attacks ${foe} ${t.loose && t.type !== 'q' ? 'undefended ' : ''}${NAME[t.type]} on ${t.sq}`, t.sq);
    else add('discover', w, `uncovers an attack on ${foe} ${NAME[t.type]} on ${t.sq}`, t.sq);
  }
  if (checks && !out.some((f) => f.k === 'fork')) add('check', 75, `gives check`);
  if (!checks && !kingChecked) {
    const m = mateThreat(fenAfter);
    if (m) add('matethreat', 92, `threatens checkmate with ${wordsFromSan(m)}`);
  }

  // Pins and skewers by the piece that moved
  if (safe) {
    for (const [dr, df] of slides(me.t)) {
      let front = -1;
      for (let j = step(to, dr, df); j >= 0; j = step(j, dr, df)) {
        if (!B[j]) continue;
        if (B[j].c === c) break;
        if (front < 0) { front = j; if (B[j].t === 'k') break; continue; }
        const f = B[front].t, r = B[j].t;
        const was = A[from] && reach(A, from).includes(front) && A[front];
        if (!was && f !== 'p' && VAL[r] > VAL[f] && (r === 'k' || VAL[r] > VAL[me.t])) add('pin', r === 'k' ? 74 : 65, `pins ${foe} ${NAME[f]} to the ${NAME[r]}`, sqOf(front));
        else if (!was && VAL[f] > VAL[r] && VAL[f] > VAL[me.t] && VAL[r] >= 3) add('skewer', 72, `skewers ${foe} ${NAME[f]}, with the ${NAME[r]} behind it`, sqOf(front));
        break;
      }
    }
  }

  // Getting out of trouble
  if (kingHit(A, c)) {
    if (out.some((f) => f.k === 'takeback')) { /* already said */ }
    else if (mv.piece === 'k') add('escape', 60, 'steps out of check');
    else if (!mv.captured) add('block', 60, 'blocks the check');
    else add('escape', 55, 'gets rid of the piece giving check');
  } else {
    const was = winnable(A, o), now = new Set(winnable(B, o).map((t) => t.sq));
    const moved = was.find((t) => t.sq === mv.from);
    if (moved && !now.has(mv.to) && mv.piece !== 'p' && !mv.captured) add('save', 68, `gets the ${man} out of danger`);
    const kept = was.find((t) => t.sq !== mv.from && t.sq !== mv.to && B[at(t.sq)]?.c === c && !now.has(t.sq));
    if (kept && !mv.captured) add('guard', kept.type === 'p' ? 54 : 67, `protects ${own} ${NAME[kept.type]} on ${kept.sq}`, kept.sq);
  }

  // Quieter ideas
  const mid = ['d4', 'e4', 'd5', 'e5'];
  const eyes = reach(B, to).map(sqOf).filter((s) => mid.includes(s));
  if (mv.piece === 'p') {
    if (early && mid.includes(mv.to) && !mv.captured) add('center', 46, `claims the center`);
    const f = FILES.indexOf(mv.to[0]), r = Number(mv.to[1]);
    let passed = true;
    for (let i = 0; i < 64; i++) {
      if (B[i]?.t !== 'p' || B[i].c !== o || Math.abs((i % 8) - f) > 1) continue;
      const pr = 8 - Math.floor(i / 8);
      if (c === 'w' ? pr > r : pr < r) passed = false;
    }
    if (passed && !early) {
      const left = c === 'w' ? 8 - r : r - 1;
      if (left > 0) add('passed', left <= 2 ? 62 : 49, left === 1 ? 'puts a passed pawn one step from queening' : `pushes a passed pawn, ${left} steps from queening`);
    }
    if (early && ['g3', 'b3', 'g6', 'b6'].includes(mv.to)) {
      const bs = `${mv.to[0]}${c === 'w' ? '2' : '7'}`, bh = `${mv.to[0] === 'g' ? 'f' : 'c'}${home}`;
      if (B[at(bh)]?.t === 'b' && B[at(bh)].c === c && !B[at(bs)]) add('fianchetto', 45, `makes a home for the bishop on ${bs}`);
    }
    if (!mv.captured && early && ['h3', 'a3', 'h6', 'a6'].includes(mv.to)) {
      const s = `${mv.to[0] === 'h' ? 'g' : 'b'}${c === 'w' ? 4 : 5}`;
      if (!B[at(s)] && !out.some((x) => x.k === 'threat')) add('deny', 38, `keeps ${foe} pieces off ${s}`);
    }
    for (const [h, word] of [[`c${home}`, 'bishop'], [`f${home}`, 'bishop'], [`d${home}`, 'queen']]) {
      const i = at(h), p = B[i];
      if (early && p?.c === c && NAME[p.t] === word && A[i] && !out.some((x) => x.k === 'open')) {
        const n = reach(B, i).filter((j) => !B[j] || B[j].c !== c).length, was = reach(A, i).filter((j) => !A[j] || A[j].c !== c).length;
        if (n > was && was === 0) add('open', 37, `lets the ${word} out`);
      }
    }
    const props = reach(B, to).filter((j) => B[j]?.c === c && B[j].t === 'p' && mid.includes(sqOf(j)));
    if (props.length && !out.some((x) => x.k === 'guard')) add('prop', 36, `backs up the pawn on ${sqOf(props[0])}`);
  }
  if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === home && early) add('develop', 42, `develops the ${man}`);
  if (mv.piece === 'n' && !early || mv.piece === 'n' && Number(mv.to[1]) === (c === 'w' ? 5 : 4)) {
    const f = to % 8, r = Math.floor(to / 8);
    let kick = false;
    for (let i = 0; i < 64; i++) {
      if (B[i]?.t !== 'p' || B[i].c !== o || Math.abs((i % 8) - f) !== 1) continue;
      if (o === 'b' ? Math.floor(i / 8) < r : Math.floor(i / 8) > r) kick = true;
    }
    const deep = c === 'w' ? r <= 3 : r >= 4;
    if (deep && !kick && hitters(B, to, c).some((j) => B[j].t === 'p')) add('outpost', 52, 'plants the knight where no pawn can kick it out');
  }
  if (mv.piece !== 'k' && eyes.length && !late && (early || mv.piece === 'n')) add('eyes', 34, `${mv.piece === 'p' ? 'covers' : 'eyes'} ${list(eyes)}`);
  if (mv.piece === 'r' && !mv.captured) {
    const col = [];
    for (let r = 0; r < 8; r++) { const p = B[r * 8 + (to % 8)]; if (p?.t === 'p') col.push(p.c); }
    if (Number(mv.to[1]) === (c === 'w' ? 7 : 2)) add('seventh', 56, `gets the rook in among ${foe} pawns`);
    else if (!col.length && mv.from[0] !== mv.to[0]) add('openfile', 51, `takes the open ${mv.to[0]}-file`);
    else if (!col.includes(c) && mv.from[0] !== mv.to[0]) add('halfopen', 43, `lines the rook up against ${foe} ${mv.to[0]}-pawn`);
  }
  if (late && mv.piece === 'k' && !kingHit(A, c)) {
    const d = (i) => Math.max(Math.abs(Math.floor(i / 8) - 3.5), Math.abs((i % 8) - 3.5));
    if (d(to) < d(from)) add('king', 41, 'brings the king toward the middle, where it can fight');
  }
  if (early && mv.piece === 'q' && mv.from[1] === home && !mv.captured && !fresh.length && !checks) {
    const asleep = [...'bcfg'].filter((f) => { const p = B[at(f + home)]; return p?.c === c && (p.t === 'n' || p.t === 'b'); }).length;
    if (asleep >= 3) add('earlyq', 39, `brings the queen out while ${asleep} smaller pieces are still at home`);
  }
  const rights = fenAfter.split(' ')[2];
  if (early && (mv.piece === 'n' || mv.piece === 'b') && rights.includes(c === 'w' ? 'K' : 'k')) {
    const clear = (b) => !b[at(`f${home}`)] && !b[at(`g${home}`)];
    if (clear(B) && !clear(A)) add('cancastle', 40, 'clears the way to castle');
  }
  if (!out.length) {
    const more = reach(B, to).length - reach(A, from).length;
    if (mv.piece !== 'p' && mv.piece !== 'k' && more >= 3) add('active', 20, `puts the ${man} where it sees more of the board`);
    else if (mv.piece === 'p' && !mv.captured) add('space', 15, 'grabs a little space');
    else add('shift', 5, `moves the ${man} to ${mv.to}`);
  }
  return out.sort((x, y) => y.w - x.w);
}

export function wordsFromSan(san) {
  const s = san.replace(/[+#?!]/g, '');
  if (s === 'O-O') return 'castling kingside';
  if (s === 'O-O-O') return 'castling queenside';
  const m = s.match(/^([KQRBN]?)[a-h]?[1-8]?(x?)([a-h][1-8])(?:=([QRBN]))?$/);
  if (!m) return s;
  const man = NAME[(m[1] || 'p').toLowerCase()];
  return `${man} ${m[2] ? 'takes' : 'to'} ${m[3]}${m[4] ? `, making a ${NAME[m[4].toLowerCase()]}` : ''}`;
}

/** "It develops the knight and eyes d4 and e5." */
export function told(fs, n = 2) {
  if (fs[0]?.k === 'shift') return '';
  const pick = [];
  for (const f of fs) {
    if (pick.length >= n) break;
    if (pick.length && f.w < 30) break;
    pick.push(f.text);
  }
  if (!pick.length) return '';
  if (pick.length === 1) return `It ${pick[0]}.`;
  const last = pick.pop();
  return `It ${pick.join(', ')}${/ and /.test(pick[pick.length - 1]) ? ', and it ' : ' and '}${last}.`;
}

// ---------- the coach ----------
const QUIPS = {
  blunder: { salty: ['Bloody hell, mate.', 'Oh, for fuck\'s sake.', 'That one hurt to watch, you daft bastard.', 'Christ on a dinghy.', 'Were you pissed when you played this?', 'My parrot winced, and he\'s dead.', 'Shit. Right, look here.', 'That\'s how ships sink, dumbass.'],
    clean: ['Oh, mate.', 'That one hurt to watch.', 'My parrot winced.', 'Shiver me timbers.', 'That\'s how ships sink.', 'Right, look here.'] },
  mistake: { salty: ['Nah, mate.', 'Arse.', 'Half-asleep at the wheel, that.', 'Damn it, you were doing fine.', 'I\'d have smacked your hand away.', 'Sloppy, you scallywag.', 'Hold the bloody rum a second.'],
    clean: ['Nah, mate.', 'Half-asleep at the wheel.', 'You were doing fine.', 'I\'d have smacked your hand away.', 'Hold on a second.'] },
  great: { salty: ['Now that\'s a bloody good move.', 'Oh, you filthy genius.', 'Hell yes.', 'Where\'s this bastard been all game?', 'I\'d buy you a rum for that.'],
    clean: ['Now that\'s a good move.', 'Lovely.', 'Oh, very nice.', 'I\'d buy you a drink for that.'] },
  gift: { salty: ['Ha! What a plonker.', 'They\'ve cocked it up.', 'Christmas came early.', 'Look at this idiot.', 'They\'ve left the bloody door open.'],
    clean: ['They\'ve slipped.', 'Christmas came early.', 'They\'ve left the door open.', 'Look at this.'] }
};
const RULES = {
  hang: ['Before you let go of a piece, look at everything that could take it.', 'Count the attackers and the defenders on the square first.', 'Ask what stops them just taking it.'],
  left: ['Before your own plan, ask what their last move is after.', 'Check every piece of yours is guarded before you go hunting.', 'A quick look around the whole board saves pieces.'],
  fork: ['Two of your pieces a knight\'s hop or a line apart are asking to be forked.', 'Spread your big pieces out when a knight or queen is near.', 'Look for the one square that hits two of your pieces.'],
  mate: ['When your king is short of squares, look at every check first.', 'Give your king some air before you attack.'],
  missed: ['Checks, captures, threats. Look in that order, every turn.', 'When something of theirs is loose, stop and look for a way to take it.', 'Look for the forcing move before the pretty one.'],
  missedmate: ['When their king is stuck, look at every check to the very end.'],
  quiet: []
};
const NTH = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

export class Teller {
  /** voices: how the listener hears the two sides. Review: you and they. Play: you and I. */
  constructor({ rival = 'they' } = {}) {
    this.rival = rival;
    this.used = new Map();
    this.seen = {};
    this.quiet = 0;
  }
  pick(pool, key) { // never the same line twice until they have all been used
    if (!pool.length) return '';
    let bag = this.used.get(key);
    if (!bag || !bag.length) { bag = pool.map((_, i) => i).sort(() => Math.random() - 0.5); this.used.set(key, bag); }
    return pool[bag.pop()];
  }
  sides(isUser) {
    const them = this.rival === 'I' ? 'my' : 'their';
    return isUser ? { own: 'your', foe: them } : { own: them, foe: 'your' };
  }

  /** e: one analysed move, as made by analyzeGame. */
  note(e, isUser, prev = null) {
    const mv = tryMove(e.fenBefore, e.uci);
    if (!mv) return null;
    const S = this.sides(isUser), I = this.rival === 'I';
    const fs = facts(e.fenBefore, mv, e.fenAfter, { ...S, prev, moveNumber: e.moveNumber });
    const bad = ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(e.classification);
    const words = cap(moveWords(mv));
    const did = told(fs) || (bad ? '' : this.pick(['A quiet one.', 'Nothing dramatic.', 'Just a tidy little move.', 'A bit of housekeeping.'], 'calm'));
    const best = e.bestUci && e.bestUci !== e.uci ? tryMove(e.fenBefore, e.bestUci) : null;
    const bestFs = best ? facts(e.fenBefore, best, best.fenAfter, { ...S, prev, moveNumber: e.moveNumber }) : [];
    const reply = tryMove(e.fenAfter, e.pvAfterPlayed?.[0]);
    const T = this.sides(!isUser);
    const replyFs = reply ? facts(e.fenAfter, reply, reply.fenAfter, { ...T, prev: mv, moveNumber: e.moveNumber }) : [];
    const they = isUser ? (I ? 'I' : 'they') : 'you', They = cap(they), them = isUser ? (I ? 'me' : 'them') : 'you';
    const you = isUser ? 'you' : (I ? 'I' : 'they'), You = cap(you);
    const label = { blunder: 'a blunder', mistake: 'a mistake', miss: 'a missed chance', inaccuracy: 'a small slip', book: 'a book move', great: 'a great move', best: 'the best move', excellent: 'an excellent move', good: 'a good move' }[e.classification] || 'played';

    let wrong = '', better = '', rule = '', kind = '';
    if (bad) {
      ({ text: wrong, kind } = this.trouble(e, mv, reply, replyFs, best, bestFs, { S, T, they, They, them, you, You }));
      if (best) {
        const why = told(bestFs.filter((f) => f.w >= 15));
        better = isUser ? `${this.pick(['Your better option was', 'Stronger was', 'I\'d have played', 'The move was', 'Better was'], 'better')} ${moveWords(best)}. ${why}`
          : `${You} should have played ${moveWords(best)}. ${why}`;
        const swing = this.swing(e.fenBefore, e.pvBest, mv.color);
        if (swing >= 2 && !bestFs.some((f) => ['free', 'win', 'mate'].includes(f.k))) better += ` It ends up winning ${goods(swing)}.`;
      }
      if (isUser && kind) {
        const again = kind === 'left' && reply && this.lastLeft === reply.to;
        if (kind === 'left') this.lastLeft = reply?.to;
        const n = this.seen[kind] = (this.seen[kind] || 0) + (again ? 0 : 1);
        rule = this.pick(RULES[kind] || [], `rule-${kind}`);
        const stuck = again && reply.captured ? `That's the same ${NAME[reply.captured]} on ${reply.to} again. ` : '';
        const what = { hang: 'piece put where it can be taken', left: 'thing left unguarded', fork: 'fork you\'ve walked into', missed: 'chance missed' }[kind];
        if (!again && n >= 2 && n < NTH.length && what && e.classification !== 'inaccuracy') rule = `That's the ${NTH[n]} ${what} this game. ${rule}`;
        if (stuck) rule = stuck + rule;
      }
    }

    // What to do about their move
    let answer = '';
    if (!isUser && !mv.san.includes('#')) {
      const why = told(replyFs.filter((f) => f.w >= 30), 1);
      if (I) answer = '';
      else if (bad && reply && e.classification !== 'inaccuracy') answer = `${replyFs[0].w >= 60 && !['save', 'guard', 'castle'].includes(replyFs[0].k) ? this.pick(['You can punish it with', 'Make them pay with', 'Hit them with'], 'punish') : 'Your best answer is'} ${moveWords(reply)}. ${why}`;
      else if (reply && why && fs.some((f) => f.w >= 60 && ['threat', 'fork', 'pin', 'skewer', 'matethreat', 'check', 'discover'].includes(f.k))) answer = `${this.pick(['The answer is', 'You can meet it with', 'Best reply is', 'What you want is'], 'reply')} ${moveWords(reply)}. ${why}`;
    }
    let also = '';
    if (isUser && !bad && best && e.classification === 'good' && told(bestFs.filter((f) => f.w >= 30), 1)) also = `${cap(moveWords(best))} was a touch stronger. ${told(bestFs.filter((f) => f.w >= 30), 1)}`;

    let quip = null;
    const pool = isUser ? (e.classification === 'blunder' ? 'blunder' : ['mistake', 'miss'].includes(e.classification) ? 'mistake' : e.classification === 'great' ? 'great' : '')
      : (['blunder', 'mistake'].includes(e.classification) && !I ? 'gift' : '');
    if (pool) quip = { salty: this.pick(QUIPS[pool].salty, `s-${pool}`), clean: this.pick(QUIPS[pool].clean, `c-${pool}`) };

    return {
      headline: `${e.san} is ${label}`,
      words, did, wrong, better, rule, answer, also, quip, kind,
      loud: fs[0]?.w || 0,
      arrows: { reply: bad && reply ? [reply.from, reply.to] : null, best: bad && best ? [best.from, best.to] : null },
      after: this.line(e.fenAfter, e.pvAfterPlayed, e, S, T, mv),
      instead: best ? this.line(e.fenBefore, e.pvBest, e, S, T, prev) : [],
      facts: fs
    };
  }

  /** Why a move was bad, from the reply that punishes it. */
  trouble(e, mv, reply, replyFs, best, bestFs, W) {
    const mateFor = (m) => m !== null && m !== undefined && (mv.color === 'w' ? m : -m);
    const before = mateFor(e.whiteMateBefore), after = mateFor(e.whiteMateAfter);
    if (after !== false && after < 0 && !(before !== false && before < 0)) {
      return { kind: 'mate', text: `It lets ${W.them} force checkmate in ${Math.abs(after)}${reply ? `, starting with ${moveWords(reply)}` : ''}.` };
    }
    if (before !== false && before > 0 && !(after !== false && after > 0)) return { kind: 'missedmate', text: `There was a checkmate in ${before} here, and this lets it go.` };
    const lost = -this.swing(e.fenAfter, e.pvAfterPlayed, mv.color, e.fenBefore, mv);
    const top = replyFs[0];
    if (reply?.captured && ['free', 'win'].includes(top?.k) || reply?.captured && lost >= 2) {
      const man = NAME[reply.captured];
      if (reply.to === mv.to) return { kind: 'hang', text: `It puts ${W.S.own} ${man} on ${mv.to}, where ${W.T.own} ${NAME[reply.piece]} can take it${lost >= 2 ? `, and that costs ${W.you === 'I' ? 'me' : W.you === 'you' ? 'you' : 'them'} ${goods(lost)}` : ''}.` };
      const was = winnable(e.fenBefore, other(mv.color)).some((t) => t.sq === reply.to);
      const missedIt = best && bestFs.some((f) => ['save', 'guard'].includes(f.k));
      return { kind: 'left', text: `${was || missedIt ? `${cap(W.S.own)} ${man} on ${reply.to} was already in trouble, and this leaves it there` : `It leaves ${W.S.own} ${man} on ${reply.to} to be taken`}. ${W.They} can play ${moveWords(reply)}${lost >= 2 ? ` and come out ${goods(lost)} ahead` : ''}.` };
    }
    if (top && ['fork', 'skewer', 'pin', 'matethreat', 'threat', 'discover'].includes(top.k)) {
      return { kind: top.k === 'fork' ? 'fork' : top.k === 'matethreat' ? 'mate' : 'left', text: `It allows ${moveWords(reply)}, which ${top.text}${lost >= 2 ? ` and wins ${goods(lost)}` : ''}.` };
    }
    const shot = bestFs[0];
    if (shot && ['free', 'win', 'fork', 'skewer', 'pin', 'matethreat', 'threat', 'discover', 'promote'].includes(shot.k)) {
      return { kind: 'missed', text: this.pick([`It misses a chance ${W.you} had.`, 'There was something much better on the board.', `It lets ${W.them} off the hook.`], 'missed') };
    }
    if (lost >= 2) return { kind: 'left', text: `After ${moveWords(reply)}, it ends up costing ${goods(lost)}.` };
    if (reply) {
      const r = replyFs.find((f) => f.w >= 34);
      return { kind: 'quiet', text: `It gives ${W.them} ${moveWords(reply)}${r ? `, which ${r.text}` : ''}, and ${W.they} get the easier game.` };
    }
    return { kind: 'quiet', text: '' };
  }

  /** Material change for side c over the engine's line, once the captures settle. */
  swing(fen, pv, c, fromFen = null) {
    if (!pv?.length) return 0;
    const start = material(fromFen || fen, c);
    let f = fen, last = null, i = 0;
    for (; i < Math.min(6, pv.length); i++) {
      const mv = tryMove(f, pv[i]);
      if (!mv) break;
      f = mv.fenAfter; last = mv;
    }
    if (last?.captured && i < pv.length) { const mv = tryMove(f, pv[i]); if (mv?.captured && mv.to === last.to) f = mv.fenAfter; }
    return material(f, c) - start;
  }

  /** A line of the engine's, told one move at a time, for Explain and Best. */
  line(fen, pv, e, S, T, prev) {
    const out = [];
    for (const uci of (pv || []).slice(0, 5)) {
      const mv = tryMove(fen, uci);
      if (!mv) break;
      const fs = facts(fen, mv, mv.fenAfter, { ...(mv.color === e.color ? S : T), prev, moveNumber: e.moveNumber + Math.floor(out.length / 2) });
      out.push({ ...mv, text: `${cap(moveWords(mv))}. ${told(fs.filter((x) => x.w >= 15), 1)}`.trim() });
      fen = mv.fenAfter; prev = mv;
    }
    return out;
  }
}
export function goods(n) {
  return n >= 9 ? 'a queen\'s worth' : n >= 7 ? 'a lot of material' : n >= 5 ? 'a rook\'s worth' : n >= 3 ? 'a piece' : n === 2 ? 'two pawns\' worth' : 'a pawn';
}

// Positions are matched, not move orders, so a transposition still counts as the book.
export function posKey(fen) {
  let h = 0x811c9dc5;
  for (const ch of fen.split(' ').slice(0, 3).join(' ')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
/** How far a game stayed in known positions, the last named one, and the known moves from there. */
export function followBook(fens, sans, book) {
  let depth = 0, name = '';
  for (let i = 1; i < fens.length; i++) {
    const k = posKey(fens[i]);
    if (book.known.has(k)) depth = i;
    if (book.names.has(k)) name = book.names.get(k);
  }
  const c = new Chess(fens[depth]);
  const next = depth < sans.length ? c.moves().filter((m) => { c.move(m); const yes = book.known.has(posKey(c.fen())); c.undo(); return yes; }) : [];
  return { name, depth, next };
}

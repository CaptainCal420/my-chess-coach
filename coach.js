// Chess.com public finished-game fetcher, PGN clock parser, Stockfish game analyzer,
// deep turn-by-turn plain-English chess coach, and localStorage pattern tracker.

import { Chess } from './vendor/chess.js';
import { Teller, followBook } from './explain.js';
import { BOOK } from './openings-data.js';

export const HISTORY_KEY = 'my_chess_coach_history_v1';

const PIECE_NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king'
};

const PIECE_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

export function cpToWinPct(whiteCp) {
  const clamped = Math.max(-1200, Math.min(1200, whiteCp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function winDropToAccuracy(winDrop) {
  const drop = Math.max(0, winDrop);
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

export function formatScore(whiteCp, whiteMate) {
  if (whiteMate !== null && whiteMate !== undefined) {
    return `${whiteMate > 0 ? '+' : '-'}M${Math.abs(whiteMate)}`;
  }
  const pawns = (whiteCp || 0) / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

export function formatClock(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatSpent(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '';
  if (sec < 1) return '<1s';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const r = Math.round(sec % 60);
  return `${m}m ${r}s`;
}

export async function fetchChessComGames(username, limit = 500) {
  const cleanUser = (username || '').trim().toLowerCase();
  if (!cleanUser) throw new Error('Enter a Chess.com username first.');

  const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`;
  const archRes = await fetch(archivesUrl, { cache: 'no-store' });
  if (archRes.status === 404) {
    throw new Error(`Chess.com player "${username}" was not found. Double-check the spelling.`);
  }
  if (!archRes.ok) {
    throw new Error(`Chess.com returned HTTP ${archRes.status}. Try again in a moment.`);
  }

  const archData = await archRes.json();
  const archives = Array.isArray(archData.archives) ? archData.archives.slice().reverse() : [];
  if (archives.length === 0) {
    throw new Error(`No finished game archives found for "${username}".`);
  }

  const games = [];
  for (let i = 0; i < archives.length && games.length < limit; i++) {
    const res = await fetch(archives[i], { cache: 'no-store' });
    if (!res.ok) continue;
    const data = await res.json();
    const list = Array.isArray(data.games) ? data.games.slice().reverse() : [];
    for (const g of list) {
      if (g.rules && g.rules !== 'chess') continue;
      if (!g.pgn) continue;
      games.push(normalizeChessComGame(g, cleanUser));
      if (games.length >= limit) break;
    }
  }

  if (games.length === 0) {
    throw new Error(`No standard finished games with moves were found for "${username}".`);
  }

  return games;
}

export function normalizeChessComGame(raw, targetUsername = '') {
  const cleanTarget = (targetUsername || '').trim().toLowerCase();
  const whiteUser = raw.white?.username || 'White';
  const blackUser = raw.black?.username || 'Black';
  const whiteRating = raw.white?.rating || '';
  const blackRating = raw.black?.rating || '';
  const whiteResult = raw.white?.result || '';
  const blackResult = raw.black?.result || '';

  let userColor = 'w';
  if (cleanTarget && blackUser.toLowerCase() === cleanTarget) {
    userColor = 'b';
  } else if (cleanTarget && whiteUser.toLowerCase() === cleanTarget) {
    userColor = 'w';
  }

  let outcome = 'draw';
  const myRes = userColor === 'w' ? whiteResult : blackResult;
  const oppRes = userColor === 'w' ? blackResult : whiteResult;
  if (myRes === 'win') outcome = 'win';
  else if (oppRes === 'win') outcome = 'loss';

  const endTime = raw.end_time ? raw.end_time * 1000 : Date.now();
  const timeControl = raw.time_control || '';
  const timeClass = raw.time_class || 'game';
  const url = raw.url || '';
  const id = url || `${whiteUser}_${blackUser}_${endTime}`;
  const fullMoveMatches = (raw.pgn || '').match(/\b\d+\.\s+[A-Za-z0-9O+#=-]+/g);
  const moveCount = fullMoveMatches ? fullMoveMatches.length : 0;
  const endReason = outcome === 'win' ? oppRes : (outcome === 'loss' ? myRes : myRes);
  const ecoMatch = (raw.pgn || '').match(/\[ECOUrl\s+"([^"]+)"\]/);
  const openingName = ecoMatch
    ? decodeURIComponent(ecoMatch[1].split('/').pop() || '').replace(/-/g, ' ').replace(/\s+\d+\..*$/, '').trim()
    : '';

  return {
    id,
    url,
    pgn: raw.pgn,
    whiteUser,
    blackUser,
    whiteRating,
    blackRating,
    whiteResult,
    blackResult,
    userColor,
    opponent: userColor === 'w' ? blackUser : whiteUser,
    opponentRating: userColor === 'w' ? blackRating : whiteRating,
    userRating: userColor === 'w' ? whiteRating : blackRating,
    outcome,
    endReason,
    openingName,
    moveCount,
    endTime,
    timeControl,
    timeClass
  };
}

export function parsePastedInput(text, targetUsername = '') {
  const trimmed = (text || '').trim();
  if (!trimmed) throw new Error('Paste a Chess.com JSON game list or a PGN first.');

  if (/^(\{|\[\s*[{\]])/.test(trimmed)) { // a PGN starts with [ too, as in [White "..."]
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : (parsed.games || []);
    const games = list
      .filter((g) => g && g.pgn && (!g.rules || g.rules === 'chess'))
      .reverse()
      .slice(0, 100)
      .map((g) => normalizeChessComGame(g, targetUsername));
    if (!games.length) throw new Error('No standard finished games found in pasted JSON.');
    return games;
  }

  const whiteMatch = trimmed.match(/\[White\s+"([^"]+)"\]/);
  const blackMatch = trimmed.match(/\[Black\s+"([^"]+)"\]/);
  const resMatch = trimmed.match(/\[Result\s+"([^"]+)"\]/);
  const tcMatch = trimmed.match(/\[TimeControl\s+"([^"]+)"\]/);
  const wUser = whiteMatch ? whiteMatch[1] : 'White';
  const bUser = blackMatch ? blackMatch[1] : 'Black';
  const resStr = resMatch ? resMatch[1] : '*';

  const raw = {
    pgn: trimmed,
    white: { username: wUser, result: resStr === '1-0' ? 'win' : (resStr === '0-1' ? 'loss' : 'draw') },
    black: { username: bUser, result: resStr === '0-1' ? 'win' : (resStr === '1-0' ? 'loss' : 'draw') },
    time_control: tcMatch ? tcMatch[1] : '',
    time_class: 'pasted',
    end_time: Math.floor(Date.now() / 1000)
  };
  return [normalizeChessComGame(raw, targetUsername)];
}

export function parsePgnClocks(pgn, timeControlStr = '') {
  const clocks = [];
  const regex = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  let m;
  while ((m = regex.exec(pgn)) !== null) {
    const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    clocks.push(secs);
  }

  let baseSec = null;
  let incSec = 0;
  const tcHeader = timeControlStr || (pgn.match(/\[TimeControl\s+"([^"]+)"\]/)?.[1] || '');
  if (tcHeader && /^\d+(\+\d+)?$/.test(tcHeader)) {
    const [b, inc] = tcHeader.split('+');
    baseSec = Number(b);
    incSec = inc ? Number(inc) : 0;
  }

  const spent = [];
  let prevWhite = baseSec;
  let prevBlack = baseSec;
  for (let i = 0; i < clocks.length; i++) {
    const cur = clocks[i];
    if (i % 2 === 0) {
      spent.push(prevWhite !== null ? Math.max(0, prevWhite + (i === 0 ? 0 : incSec) - cur) : null);
      prevWhite = cur;
    } else {
      spent.push(prevBlack !== null ? Math.max(0, prevBlack + (i === 1 ? 0 : incSec) - cur) : null);
      prevBlack = cur;
    }
  }

  return { clocks, spent, baseSec, incSec };
}

export function uciToSan(fen, uci) {
  if (!uci || uci.length < 4) return '';
  try {
    const c = new Chess(fen);
    const move = c.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined
    });
    return move ? move.san : uci;
  } catch {
    return uci;
  }
}

export function pvToSanList(fen, pv, maxPlies = 6) {
  if (!Array.isArray(pv) || !pv.length) return [];
  const out = [];
  try {
    const c = new Chess(fen);
    for (let i = 0; i < Math.min(maxPlies, pv.length); i++) {
      const uci = pv[i];
      if (!uci || uci.length < 4) break;
      const move = c.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined
      });
      if (!move) break;
      out.push({ san: move.san, uci, fen: c.fen(), from: move.from, to: move.to });
    }
  } catch {
    // stop cleanly
  }
  return out;
}

export function classifyMove(winDrop, isBest, bestWasMate, playedMissedMate, { ply = 99, oppJustBlundered = false, moverWinBefore = 50, moverWinAfter = 50 } = {}) {
  if (ply <= 6 && winDrop <= 2.8) return 'book';
  if (oppJustBlundered && (isBest || winDrop <= 1.8) && moverWinAfter >= 58) return 'great';
  if (oppJustBlundered && winDrop >= 14 && moverWinBefore >= 60) return 'miss';
  if (isBest || winDrop <= 1.2) return 'best';
  if (playedMissedMate && winDrop >= 12) return 'blunder';
  if (winDrop <= 3.5) return 'excellent';
  if (winDrop <= 7.5) return 'good';
  if (winDrop <= 13.5) return 'inaccuracy';
  if (winDrop <= 22) return 'mistake';
  return 'blunder';
}

function accToGrade(acc) {
  if (acc === null || acc === undefined || Number.isNaN(acc)) return '—';
  if (acc >= 93) return 'A+';
  if (acc >= 87) return 'A';
  if (acc >= 81) return 'B+';
  if (acc >= 75) return 'B';
  if (acc >= 68) return 'C+';
  if (acc >= 60) return 'C';
  if (acc >= 50) return 'D';
  return 'F';
}

function estimatePerformanceElo(accuracy, acpl, baseRating = 800) {
  // Calibrated Chess.com-style game rating estimate blending accuracy & ACPL
  const accScore = Math.max(200, Math.min(2700, Math.round(250 + Math.pow(Math.max(0, accuracy) / 100, 1.55) * 2150)));
  const acplScore = Math.max(200, Math.min(2700, Math.round(2550 - Math.min(220, acpl) * 10.2)));
  const rawEst = Math.round(accScore * 0.65 + acplScore * 0.35);
  const anchor = Number(baseRating) || 800;
  // Blend softly with player's rating bracket so 800s playing an 85% game see ~1200-1400 (realistic, motivating!)
  const blended = Math.round((rawEst * 0.72 + (anchor + (accuracy - 70) * 14) * 0.28) / 10) * 10;
  return Math.max(200, Math.min(2900, blended));
}

/**
 * Helper: list all squares holding pieces of `targetColor` that are currently attacked by `attackerColor`.
 */
function findAttackedPieces(chessBoard, targetColor, attackerColor) {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const list = [];
  const grid = chessBoard.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (!p || p.color !== targetColor || p.type === 'k') continue;
      const sq = `${files[f]}${8 - r}`;
      if (chessBoard.isAttacked(sq, attackerColor)) {
        const defended = chessBoard.isAttacked(sq, targetColor);
        list.push({ sq, type: p.type, value: PIECE_VALUES[p.type], defended });
      }
    }
  }
  list.sort((a, b) => (Number(!b.defended) - Number(!a.defended)) || (b.value - a.value));
  return list;
}

function countNonPawnPieces(chessBoard) {
  let count = 0;
  for (const row of chessBoard.board()) {
    for (const p of row) {
      if (p && p.type !== 'p' && p.type !== 'k') count++;
    }
  }
  return count;
}

function countUnmovedMinors(chessBoard, color) {
  const rank = color === 'w' ? '1' : '8';
  let unmoved = 0;
  for (const file of ['b', 'c', 'f', 'g']) {
    const p = chessBoard.get(`${file}${rank}`);
    if (p && p.color === color && (p.type === 'n' || p.type === 'b')) unmoved++;
  }
  return unmoved;
}

function getMaterialDiff(chessBoard, color) {
  let mine = 0;
  let theirs = 0;
  for (const row of chessBoard.board()) {
    for (const p of row) {
      if (!p || p.type === 'k') continue;
      const v = PIECE_VALUES[p.type] || 0;
      if (p.color === color) mine += v;
      else theirs += v;
    }
  }
  return mine - theirs;
}

function countDoubledPawns(chessBoard, color) {
  const fileCounts = [0, 0, 0, 0, 0, 0, 0, 0];
  const grid = chessBoard.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (p && p.color === color && p.type === 'p') fileCounts[f]++;
    }
  }
  return fileCounts.reduce((acc, c) => acc + Math.max(0, c - 1), 0);
}

/**
 * Detect if a sliding piece on `sq` (`b`, `r`, `q`) pins an enemy piece to a higher-value enemy piece (e.g. King or Queen) behind it.
 */
function detectPinFromSquare(chessBoard, sq, color) {
  const piece = chessBoard.get(sq);
  if (!piece || piece.color !== color || !['b', 'r', 'q'].includes(piece.type)) return null;
  const f0 = sq.charCodeAt(0) - 97;
  const r0 = 8 - Number(sq[1]);
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const dirs = [];
  if (piece.type === 'r' || piece.type === 'q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  if (piece.type === 'b' || piece.type === 'q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);

  for (const [dr, df] of dirs) {
    let firstEnemy = null;
    for (let step = 1; step < 8; step++) {
      const r = r0 + dr * step;
      const f = f0 + df * step;
      if (r < 0 || r > 7 || f < 0 || f > 7) break;
      const tSq = `${files[f]}${8 - r}`;
      const p = chessBoard.get(tSq);
      if (!p) continue;
      if (p.color === color) break;
      if (!firstEnemy) {
        if (p.type === 'k') break;
        firstEnemy = { sq: tSq, type: p.type, val: PIECE_VALUES[p.type] || 1 };
      } else {
        const behindVal = PIECE_VALUES[p.type] || 1;
        if (behindVal > firstEnemy.val && (p.type === 'k' || p.type === 'q' || behindVal >= 5)) {
          return {
            pinnedSq: firstEnemy.sq,
            pinnedName: PIECE_NAMES[firstEnemy.type],
            behindSq: tSq,
            behindName: PIECE_NAMES[p.type]
          };
        }
        break;
      }
    }
  }
  return null;
}

/**
 * Walk 4 plies of Stockfish's PV from `startFen` to extract concrete tactical proof:
 * net material swing, checkmate, promotion, or exact SAN continuation.
 */
function inspectStockfishPv(startFen, pv, perspectiveColor, startMoveNum, firstMoveColor) {
  if (!Array.isArray(pv) || !pv.length) return null;
  const c = new Chess(startFen);
  const startMat = getMaterialDiff(c, perspectiveColor);
  const sanSeq = [];
  let hitsMate = false;
  let mateSq = '';
  let promotes = false;

  for (let i = 0; i < Math.min(4, pv.length); i++) {
    const uci = pv[i];
    if (!uci || uci.length < 4) break;
    try {
      const mv = c.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined
      });
      if (!mv) break;
      const plyMoveNum = startMoveNum + Math.floor((i + (firstMoveColor === 'b' ? 1 : 0)) / 2);
      const prefix = mv.color === 'w' ? `${plyMoveNum}.` : (i === 0 ? `${plyMoveNum}...` : '');
      sanSeq.push(`${prefix}${mv.san}`);
      if (mv.promotion) promotes = true;
      if (mv.san.includes('#')) {
        hitsMate = true;
        mateSq = mv.to;
        break;
      }
    } catch {
      break;
    }
  }

  const endMat = getMaterialDiff(c, perspectiveColor);
  return {
    lineText: sanSeq.join(' '),
    matDelta: endMat - startMat,
    hitsMate,
    isBackRankMate: hitsMate && (mateSq[1] === '1' || mateSq[1] === '8'),
    promotes
  };
}

function isPassedPawn(chessBoard, sq, color) {
  const fIdx = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]);
  const opp = color === 'w' ? 'b' : 'w';
  const grid = chessBoard.board();
  for (let r = 0; r < 8; r++) {
    const curRank = 8 - r;
    const ahead = color === 'w' ? curRank > rank : curRank < rank;
    if (!ahead) continue;
    for (let f = Math.max(0, fIdx - 1); f <= Math.min(7, fIdx + 1); f++) {
      const p = grid[r][f];
      if (p && p.color === opp && p.type === 'p') return false;
    }
  }
  return true;
}

function isPawnChainMove(chessBoard, sq, color) {
  const fIdx = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]);
  const backRank = color === 'w' ? rank - 1 : rank + 1;
  if (backRank < 1 || backRank > 8) return false;
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (const df of [-1, 1]) {
    const nf = fIdx + df;
    if (nf < 0 || nf > 7) continue;
    const p = chessBoard.get(`${files[nf]}${backRank}`);
    if (p && p.color === color && p.type === 'p') return true;
  }
  return false;
}

function areRooksConnected(chessBoard, color) {
  const grid = chessBoard.board();
  const rooks = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (p && p.color === color && p.type === 'r') rooks.push({ r, f });
    }
  }
  if (rooks.length < 2) return false;
  const [a, b] = rooks;
  if (a.r === b.r) {
    for (let f = Math.min(a.f, b.f) + 1; f < Math.max(a.f, b.f); f++) {
      if (grid[a.r][f]) return false;
    }
    return true;
  }
  if (a.f === b.f) {
    for (let r = Math.min(a.r, b.r) + 1; r < Math.max(a.r, b.r); r++) {
      if (grid[r][a.f]) return false;
    }
    return true;
  }
  return false;
}

/**
 * Explain in concrete chess English WHAT the engine's recommended alternative (`bestUci`) accomplishes.
 */
function explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber) {
  if (!bestUci || bestUci.length < 4 || !bestSan) return '';
  const bestLabel = `${moveNumber}${color === 'w' ? '.' : '...'}${bestSan}`;
  const oppColor = color === 'w' ? 'b' : 'w';
  try {
    const before = new Chess(fenBefore);
    const fromSq = bestUci.slice(0, 2);
    const toSq = bestUci.slice(2, 4);
    const movingPiece = before.get(fromSq);
    const wasThreatened = movingPiece && before.isAttacked(fromSq, oppColor);

    const after = new Chess(fenBefore);
    const bm = after.move({
      from: fromSq,
      to: toSq,
      promotion: bestUci.length > 4 ? bestUci[4] : undefined
    });
    if (!bm) return `Look at ${bestLabel} instead.`;

    if (bm.san.includes('#')) {
      return `${bestLabel} delivers immediate checkmate!`;
    }
    if (bm.san === 'O-O' || bm.san === 'O-O-O') {
      return `${bestLabel} tucks your king safely away and brings your rook toward the center files.`;
    }
    if (bm.captured) {
      return `${bestLabel} captures the ${PIECE_NAMES[bm.captured]} on ${toSq}${bm.san.includes('+') ? ' with check' : ''}, winning clean value.`;
    }
    if (wasThreatened && !after.isAttacked(toSq, oppColor) && movingPiece.type !== 'p') {
      return `Your ${PIECE_NAMES[movingPiece.type]} on ${fromSq} was in danger — ${bestLabel} moves it to a safe, active square.`;
    }
    if (bm.san.includes('+')) {
      return `${bestLabel} forces the opponent king to react to check and seizes the initiative.`;
    }
    const homeRank = color === 'w' ? '1' : '8';
    if ((bm.piece === 'n' || bm.piece === 'b') && fromSq[1] === homeRank) {
      return `${bestLabel} brings another sleeping ${PIECE_NAMES[bm.piece]} into the fight and improves your control of the center.`;
    }
    if (bm.piece === 'p' && CENTER_SQUARES.has(toSq)) {
      return `${bestLabel} challenges the center directly and opens lines for your bishops and queen.`;
    }
    if (bm.piece === 'r') {
      return `${bestLabel} activates your rook along the ${toSq[0]}-file where it can apply real pressure.`;
    }
    return `${bestLabel} keeps your pieces coordinated and prevents the opponent from gaining free counterplay.`;
  } catch {
    return `${bestLabel} was the cleaner continuation here.`;
  }
}

/**
 * Rich, concrete turn-by-turn chess coach note for EVERY single move (both user & opponent).
 */
function generateCoachNote(entry, userColor) {
  const {
    fenBefore,
    fenAfter,
    color,
    moveNumber,
    san,
    from,
    to,
    piece,
    captured,
    bestUci,
    bestSan,
    pvAfterPlayed,
    classification,
    winDrop,
    timeSpent,
    clockAfter,
    whiteMateBefore,
    whiteMateAfter
  } = entry;

  const isUser = color === userColor;
  const oppColor = color === 'w' ? 'b' : 'w';
  const moveLabel = `${moveNumber}${color === 'w' ? '.' : '...'}${san}`;
  const bestLabel = bestSan ? `${moveNumber}${color === 'w' ? '.' : '...'}${bestSan}` : '';
  const boardBefore = new Chess(fenBefore);
  const boardAfter = new Chess(fenAfter);
  const nonPawnCount = countNonPawnPieces(boardAfter);
  const isEndgame = nonPawnCount <= 6;
  const isOpening = moveNumber <= 10 && !isEndgame;
  const homeRank = color === 'w' ? '1' : '8';
  const tags = [];

  const matBefore = getMaterialDiff(boardBefore, color);
  const pinInfo = detectPinFromSquare(boardAfter, to, color);
  const doubledBefore = countDoubledPawns(boardBefore, color);
  const doubledAfter = countDoubledPawns(boardAfter, color);
  const evalShiftText = `${formatScore(entry.whiteCpBefore, entry.whiteMateBefore)} → ${formatScore(entry.whiteCpAfter, entry.whiteMateAfter)}`;
  const sfBestProof = inspectStockfishPv(fenBefore, entry.pvBest, color, moveNumber, color);
  const sfRefuteProof = inspectStockfishPv(fenAfter, pvAfterPlayed, oppColor, color === 'w' ? moveNumber : moveNumber + 1, oppColor);

  // Newly created threats against the other side
  const attackedBefore = new Set(findAttackedPieces(boardBefore, oppColor, color).map((x) => x.sq));
  const attackedAfter = findAttackedPieces(boardAfter, oppColor, color);
  const newThreats = attackedAfter.filter((x) => !attackedBefore.has(x.sq) || !x.defended);

  // =========================================================================
  // A) OPPONENT'S TURN — Coach the user on what the opponent just did & what to look for next!
  // =========================================================================
  if (!isUser) {
    const nextUserSan = pvAfterPlayed?.length ? uciToSan(fenAfter, pvAfterPlayed[0]) : '';
    const nextUserNum = color === 'w' ? `${moveNumber}...` : `${moveNumber + 1}.`;

    if (san.includes('#')) {
      return {
        headline: `Opponent Checkmate (${moveLabel})`,
        whatHappened: `Your opponent finished the attack with ${moveLabel}.`,
        advice: `Rewind 2–3 moves to see which king-safety defense or block could have stopped the mating net earlier.`,
        body: `Your opponent delivered checkmate with ${moveLabel}. Rewind a couple of moves to spot where the king's shelter broke open.`,
        tags: [],
        voiceClip: 'tip_king_safety'
      };
    }

    if (san.includes('+')) {
      const replyHint = nextUserSan ? ` Notice how ${nextUserNum}${nextUserSan} handles the check cleanly.` : '';
      return {
        headline: `Opponent Check: ${moveLabel}`,
        whatHappened: `${moveLabel} puts your king in check.`,
        advice: `Always compare all three answers to check in order — Capture the attacker, Block the line, or Move the king.${replyHint}`,
        body: `${moveLabel} puts your king in check. Always compare Capturing the attacker, Blocking, or Stepping the king to safety.${replyHint}`,
        tags: [],
        voiceClip: 'opp_check'
      };
    }

    if (classification === 'blunder' || classification === 'mistake') {
      const punish = nextUserSan
        ? `Take your time on your turn — look at ${nextUserNum}${nextUserSan} to punish their slip!`
        : `Slow down here and scan Checks, Captures, and Threats to punish their slip.`;
      return {
        headline: `Opponent Slip: ${moveLabel} (${classification})`,
        whatHappened: `Your opponent slipped with ${moveLabel}, dropping ${Math.round(winDrop)}% in win probability.`,
        advice: punish,
        body: `Your opponent slipped with ${moveLabel}! ${punish}`,
        tags: [],
        voiceClip: 'opp_mistake'
      };
    }

    if (newThreats.length > 0 && (newThreats[0].value >= 3 || !newThreats[0].defended)) {
      const t = newThreats[0];
      const replySuggestion = nextUserSan ? ` Consider ${nextUserNum}${nextUserSan} to handle it cleanly.` : '';
      return {
        headline: `Threat Alert: ${moveLabel} Targets ${t.sq}`,
        whatHappened: `Opponent moved their ${PIECE_NAMES[piece]} to ${to} and is now attacking your ${!t.defended ? 'undefended ' : ''}${PIECE_NAMES[t.type]} on ${t.sq}.`,
        advice: `Address the threat to ${t.sq} first — defend it, move it to safety, or counter-attack something bigger.${replySuggestion}`,
        body: `Heads up: ${moveLabel} attacks your ${!t.defended ? 'undefended ' : ''}${PIECE_NAMES[t.type]} on ${t.sq}. Address that threat first.${replySuggestion}`,
        tags: [],
        voiceClip: 'opp_threat'
      };
    }

    if (captured) {
      const replySuggestion = nextUserSan ? ` (${nextUserNum}${nextUserSan} is Stockfish's top reply.)` : '';
      return {
        headline: `Opponent Capture: ${moveLabel}`,
        whatHappened: `${moveLabel} captured your ${PIECE_NAMES[captured]} on ${to}.`,
        advice: `Check whether recapturing on ${to} wins back the material cleanly, and notice which file or diagonal just opened.${replySuggestion}`,
        body: `${moveLabel} captured your ${PIECE_NAMES[captured]} on ${to}. Check recaptures first and scan newly opened lines.`,
        tags: [],
        voiceClip: 'opp_capture'
      };
    }

    if (san === 'O-O' || san === 'O-O-O') {
      return {
        headline: `Opponent Castled (${moveLabel})`,
        whatHappened: `Your opponent tucked their king behind a pawn shield and activated their rook.`,
        advice: `Make sure your own king gets castled soon and finish developing your knights and bishops before starting an attack.`,
        body: `Opponent castled with ${moveLabel}. Make sure your own king is safe and finish developing before attacking.`,
        tags: [],
        voiceClip: 'opp_develop'
      };
    }

    if (isOpening && piece === 'p' && CENTER_SQUARES.has(to)) {
      const replySuggestion = nextUserSan ? ` Answering with ${nextUserNum}${nextUserSan} fights for your fair share of the center.` : '';
      return {
        headline: `Center Claim: ${moveLabel}`,
        whatHappened: `Opponent pushed ${moveLabel} to grab central space and open diagonals for their bishop and queen.`,
        advice: `Don't let them own the middle of the board for free — stake your own pawn claim in the center and develop toward it.${replySuggestion}`,
        body: `Opponent claimed central space with ${moveLabel}.${replySuggestion}`,
        tags: [],
        voiceClip: 'opp_develop'
      };
    }

    if (isOpening && piece === 'b' && (to === 'c4' || to === 'c5')) {
      const weakSq = color === 'w' ? 'f7' : 'f2';
      return {
        headline: `Bishop Aims at ${weakSq}: ${moveLabel}`,
        whatHappened: `${moveLabel} develops their bishop onto an active diagonal aimed right at your sensitive ${weakSq} pawn near your king.`,
        advice: `Keep an eye on ${weakSq} — if their knight or queen joins that attack, be ready to block the diagonal or challenge it in the center.`,
        body: `${moveLabel} aims directly at ${weakSq}. Watch for a knight or queen teaming up on that square.`,
        tags: [],
        voiceClip: 'opp_develop'
      };
    }

    const bestHint = nextUserSan ? ` Look at ${nextUserNum}${nextUserSan} to keep improving your position.` : '';
    return {
      headline: `Opponent Move: ${moveLabel}`,
      whatHappened: `Opponent played ${moveLabel}, repositioning their ${PIECE_NAMES[piece]} to ${to}.`,
      advice: `No immediate alarm, so focus on improving your least active piece and keeping your king safe.${bestHint}`,
      body: `Opponent played ${moveLabel}.${bestHint}`,
      tags: [],
      voiceClip: 'opp_develop'
    };
  }

  // =========================================================================
  // B) USER'S TURN — Deep coaching on what your move did, why it worked or hurt, and the right plan!
  // =========================================================================
  if (san.includes('#')) {
    return {
      headline: `Checkmate! (${moveLabel})`,
      whatHappened: `${moveLabel} traps the enemy king with no legal escape!`,
      advice: `Textbook finish — always verify every flight square is covered and no piece can block or capture your attacker.`,
      body: `${moveLabel} seals checkmate! Every escape square is cut off and nothing can block or capture.`,
      tags: [],
      voiceClip: 'checkmate'
    };
  }

  // Strong / Good User Moves — Concrete praise & tactical/strategic explanation (zero generic filler!)
  if (classification === 'book' || classification === 'great' || classification === 'best' || classification === 'excellent' || classification === 'good') {
    let whatHappened = '';
    let advice = '';
    let voiceClip = 'turn_solid';

    const wasInCheck = boardBefore.inCheck();
    const wasInDanger = boardBefore.isAttacked(from, oppColor) && !boardAfter.isAttacked(to, oppColor);
    const newlyConnectedRooks = !areRooksConnected(boardBefore, color) && areRooksConnected(boardAfter, color);

    if (san === 'O-O' || san === 'O-O-O') {
      whatHappened = `${moveLabel} castles your king behind a fortress pawn shield and brings your rook into action.`;
      advice = `Smart seamanship — getting castled early keeps your king clear of central cannon fire!`;
      voiceClip = 'castle';
    } else if (wasInCheck && piece === 'k') {
      whatHappened = `${moveLabel} dodges the check cleanly, sliding your king out of harm's way to ${to}.`;
      advice = `Good composure under fire — once the king is safe, look right back for counterplay.`;
      voiceClip = 'tip_dodge_check';
    } else if (captured) {
      const capVal = PIECE_VALUES[captured] || 1;
      const myVal = PIECE_VALUES[piece] || 1;
      const targetWasUndefended = !boardBefore.isAttacked(to, oppColor);
      const stillSafe = !boardAfter.isAttacked(to, oppColor);
      if (targetWasUndefended && capVal >= 3) {
        whatHappened = `BOOM! ${moveLabel} snatches their completely undefended ${PIECE_NAMES[captured]} on ${to}!`;
        advice = `Free plunder! Whenever you pull ahead in material, stay calm, keep your pieces guarded, and simplify cleanly.`;
        voiceClip = 'tip_free_piece';
      } else if (stillSafe || capVal > myVal) {
        whatHappened = `${moveLabel} wins the ${PIECE_NAMES[captured]} on ${to}${san.includes('+') ? ' with check' : ''}.`;
        advice = `Clean material gain — keep your remaining fleet defended and don't rush the conversion.`;
        voiceClip = 'turn_capture_win';
      } else if (captured === 'q' && piece === 'q' && matBefore >= 3) {
        whatHappened = `Smart simplification! ${moveLabel} trades queens while you're up +${matBefore} in material.`;
        advice = `Trading queens when ahead kills your opponent's counterplay and steers straight into a winning endgame.`;
        voiceClip = 'turn_trade';
      } else {
        whatHappened = `${moveLabel} makes a logical capture on ${to} (${PIECE_NAMES[piece]} for ${PIECE_NAMES[captured]}).`;
        advice = `Solid recapture — check which newly opened file or diagonal your pieces can claim next.`;
        voiceClip = 'turn_trade';
      }
    } else if (pinInfo) {
      whatHappened = `Sharp tactic! ${moveLabel} pins their ${pinInfo.pinnedName} on ${pinInfo.pinnedSq} directly to their ${pinInfo.behindName} on ${pinInfo.behindSq}!`;
      advice = `That ${pinInfo.pinnedName} is frozen in place — pile more attackers onto ${pinInfo.pinnedSq} to win it!`;
      voiceClip = 'turn_pin';
    } else if (newlyConnectedRooks) {
      whatHappened = `${moveLabel} connects your rooks so they can see and defend each other across the rank!`;
      advice = `Connected rooks are a hallmark of strong play — now steer them onto open files.`;
      voiceClip = 'tip_connect_rooks';
    } else if (wasInDanger && piece !== 'p') {
      whatHappened = `Good awareness! ${moveLabel} calmly steps your threatened ${PIECE_NAMES[piece]} out of trouble to ${to}.`;
      advice = `Spotting enemy threats before they land keeps your whole fleet alive.`;
      voiceClip = 'tip_calm_escape';
    } else if (san.includes('+')) {
      whatHappened = `${moveLabel} puts the enemy king in check from ${to}.`;
      advice = `Checks are deadliest when they force the king onto a bad square or set up a follow-up capture.`;
      voiceClip = 'turn_check';
    } else if (piece === 'p' && !isOpening && isPassedPawn(boardAfter, to, color)) {
      whatHappened = `Aha! ${moveLabel} pushes a passed pawn to ${to} with no enemy pawns left to stop it!`;
      advice = `Passed pawns must be pushed — escort it forward with your rook or king toward promotion!`;
      voiceClip = 'tip_passed_pawn';
    } else if (isOpening && piece === 'p' && CENTER_SQUARES.has(to)) {
      whatHappened = `${moveLabel} stakes a direct claim in the center (${to}) and opens diagonals for your bishop and queen.`;
      advice = `Best by test — follow up by developing your knights and bishops toward the center.`;
      voiceClip = 'turn_center_open';
    } else if (isOpening && (piece === 'n' || piece === 'b') && from[1] === homeRank) {
      const threatNote = newThreats.length && newThreats[0].value >= 3
        ? ` while immediately pressuring their ${PIECE_NAMES[newThreats[0].type]} on ${newThreats[0].sq}`
        : '';
      whatHappened = `${moveLabel} develops your ${PIECE_NAMES[piece]} off the back rank onto an active square (${to})${threatNote}.`;
      advice = `Great opening discipline — keep bringing out your remaining pieces and prepare to castle.`;
      voiceClip = 'turn_develop_minor';
    } else if (isOpening && piece === 'q' && countUnmovedMinors(boardBefore, color) >= 2) {
      whatHappened = `${moveLabel} brings your queen out early while minor pieces are still waiting on the back rank.`;
      advice = `It worked here, just watch out for enemy knights and bishops chasing your queen for free tempo.`;
      voiceClip = 'turn_early_queen';
    } else if (newThreats.length >= 2 && newThreats[0].value >= 3 && newThreats[1].value >= 3) {
      whatHappened = `${moveLabel} unleashes a double attack from ${to}, eyeing both ${newThreats[0].sq} and ${newThreats[1].sq}!`;
      advice = `Forks and double attacks win wars — always hunt for squares that hit two loose pieces at once.`;
      voiceClip = 'best';
    } else if (piece === 'b' && newThreats.length > 0) {
      whatHappened = `${moveLabel} lines your bishop up along a sharp diagonal, putting pressure on ${newThreats[0].sq}.`;
      advice = `Long-range bishops shine when they pin or tie down enemy defenders along open diagonals.`;
      voiceClip = 'turn_pin';
    } else if (piece === 'r') {
      whatHappened = `${moveLabel} lines your rook up on the ${to[0]}-file to control critical squares.`;
      advice = `Look to double your rooks or invade the 7th/8th rank once the file opens up.`;
      voiceClip = 'turn_rook_file';
    } else if (isEndgame && piece === 'k') {
      whatHappened = `${moveLabel} activates your king toward ${to} for the endgame.`;
      advice = `Once heavy pieces come off, an active central king is worth an extra minor piece!`;
      voiceClip = 'turn_endgame_king';
    } else if (piece === 'p' && isPawnChainMove(boardAfter, to, color)) {
      whatHappened = `Nice idea! ${moveLabel} links your pawns into a solid pawn chain on ${to}.`;
      advice = `Connected pawn chains are tough to crack — just keep an eye on the base pawn at the bottom of the chain.`;
      voiceClip = 'tip_pawn_chain';
    } else if (piece === 'p') {
      whatHappened = `${moveLabel} advances your pawn to ${to} to claim space and fight for key squares.`;
      advice = `Every pawn push permanently changes your structure — make sure the squares beside it stay defended.`;
      voiceClip = 'turn_pawn_push';
    } else {
      whatHappened = `${moveLabel} improves your ${PIECE_NAMES[piece]} to ${to}${EXTENDED_CENTER.has(to) ? ', tightening control around the center' : ''}.`;
      advice = classification === 'good' && bestLabel
        ? `Solid choice. (${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)})`
        : `Good patience — improving your least active piece keeps pressure building naturally.`;
      voiceClip = classification === 'best' ? 'best' : 'turn_solid';
    }

    const headPrefix = classification === 'book'
      ? 'Book Move'
      : classification === 'great'
      ? 'Great Move!'
      : classification === 'best'
      ? 'Strong Move'
      : classification === 'excellent'
      ? 'Solid Move'
      : 'Playable Move';
    return {
      headline: `${headPrefix}: ${moveLabel}`,
      whatHappened,
      advice,
      body: `${whatHappened} ${advice}`,
      proofLine: sfBestProof?.lineText || '',
      evalShift: evalShiftText,
      tags: [],
      voiceClip: classification === 'great' ? 'best' : voiceClip
    };
  }

  // =========================================================================
  // C) USER INACCURACY / MISTAKE / BLUNDER — Exact diagnosis + Why the better plan works!
  // =========================================================================
  let whatHappened = '';
  let advice = '';
  let voiceClip = classification === 'blunder' ? 'blunder' : 'mistake';

  // 1. Fried Liver / Bc4 + Ng5 attack on f7
  if (color === 'b' && moveNumber <= 8) {
    const g5 = boardBefore.get('g5');
    const c4 = boardBefore.get('c4');
    const f7 = boardBefore.get('f7');
    if (g5?.color === 'w' && g5.type === 'n' && c4?.color === 'w' && c4.type === 'b' && f7?.color === 'b' && bestUci === 'd7d5') {
      tags.push('f7-attack');
      whatHappened = `White's bishop on c4 and knight on g5 are both aimed straight at your f7 pawn, and ${moveLabel} leaves that diagonal wide open.`;
      advice = `Whenever Ng5 lands with Bc4 on the board, play ...d5 immediately! It blocks the c4-bishop's line to f7 and attacks the bishop with tempo.`;
      voiceClip = 'tip_f7_attack';
    }
  }

  // 2. Missed mate or walked into mate
  const myMateBefore = whiteMateBefore !== null ? (color === 'w' ? whiteMateBefore : -whiteMateBefore) : null;
  const myMateAfter = whiteMateAfter !== null ? (color === 'w' ? whiteMateAfter : -whiteMateAfter) : null;
  if (!whatHappened && myMateBefore !== null && myMateBefore > 0 && (myMateAfter === null || myMateAfter <= 0)) {
    tags.push('missed-mate');
    whatHappened = `You had a forced checkmate in ${myMateBefore} on the board, and ${moveLabel} let the opponent off the hook.`;
    advice = `Start with ${bestLabel}! Whenever the enemy king is cornered or exposed, calculate every forcing check all the way through before playing a quiet move.`;
    voiceClip = 'tip_missed_mate';
  } else if (!whatHappened && myMateAfter !== null && myMateAfter < 0) {
    tags.push('king-safety');
    whatHappened = `${moveLabel} leaves a fatal gap around your king, allowing a forced checkmate in ${Math.abs(myMateAfter)}.`;
    advice = `${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)} Always check back-rank and diagonal checks against your king before moving.`;
    voiceClip = 'tip_king_safety';
  }

  // 3. Inspect the opponent's immediate refutation (`pvAfterPlayed[0]`)
  const refUci = pvAfterPlayed?.length ? pvAfterPlayed[0] : '';
  let refMove = null;
  if (refUci && refUci.length >= 4) {
    try {
      const sim = new Chess(fenAfter);
      refMove = sim.move({
        from: refUci.slice(0, 2),
        to: refUci.slice(2, 4),
        promotion: refUci.length > 4 ? refUci[4] : undefined
      });
    } catch {
      refMove = null;
    }
  }

  if (!whatHappened && refMove) {
    const oppRefLabel = `${color === 'w' ? `${moveNumber}...` : `${moveNumber + 1}.`}${refMove.san}`;
    if (refMove.to === to && refMove.captured) {
      tags.push('hung-piece');
      whatHappened = `${moveLabel} places your ${PIECE_NAMES[piece]} directly onto ${to}, where ${oppRefLabel} can capture it cleanly.`;
      advice = `Pause 3 seconds before clicking to scan every enemy pawn, bishop, knight, rook, and queen aimed at your destination square (${to}). ${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)}`;
      voiceClip = 'tip_hung_piece';
    } else if (refMove.captured && PIECE_VALUES[refMove.captured] >= 3) {
      tags.push('ignored-threat');
      whatHappened = `${moveLabel} left your ${PIECE_NAMES[refMove.captured]} on ${refMove.to} exposed to ${oppRefLabel}.`;
      advice = `Before launching your own plan, always ask: "Which of my pieces is the opponent threatening right now?" ${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)}`;
      voiceClip = 'tip_ignored_threat';
    } else if (piece !== 'p' && piece !== 'k') {
      try {
        const afterRef = new Chess(fenAfter);
        afterRef.move({
          from: refUci.slice(0, 2),
          to: refUci.slice(2, 4),
          promotion: refUci.length > 4 ? refUci[4] : undefined
        });
        if (afterRef.isAttacked(to, oppColor)) {
          const escapes = afterRef.moves({ square: to, verbose: true }).filter((m) => {
            const s2 = new Chess(afterRef.fen());
            s2.move(m);
            return !s2.isAttacked(m.to, oppColor);
          });
          if (escapes.length === 0) {
            tags.push('trapped-piece');
            whatHappened = `Advancing with ${moveLabel} walks into ${oppRefLabel}, trapping your ${PIECE_NAMES[piece]} on ${to} with zero safe retreat squares.`;
            advice = `Before jumping a knight or queen forward, always verify its escape route if a pawn attacks it next turn. ${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)}`;
            voiceClip = 'tip_trapped_piece';
          } else {
            tags.push('exposed-piece');
            whatHappened = `${moveLabel} lets the opponent play ${oppRefLabel} with tempo, kicking your ${PIECE_NAMES[piece]} around for free.`;
            advice = `${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)}`;
            voiceClip = 'tip_exposed_piece';
          }
        }
      } catch {
        // ignore
      }
    }
  }

  // 4. Missed tactical capture / check, or early queen / opening principle slip
  if (!whatHappened && bestUci && bestUci.length >= 4) {
    try {
      const tb = new Chess(fenBefore);
      const bm = tb.move({
        from: bestUci.slice(0, 2),
        to: bestUci.slice(2, 4),
        promotion: bestUci.length > 4 ? bestUci[4] : undefined
      });
      if (bm && (bm.captured || bm.san.includes('+'))) {
        tags.push('missed-tactic');
        whatHappened = `${moveLabel} plays too quietly when you had a forcing tactical shot available.`;
        advice = `${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)} Scan every Check and Capture first on every turn!`;
        voiceClip = 'tip_missed_tactic';
      }
    } catch {
      // ignore
    }
  }

  if (!whatHappened && isOpening && piece === 'q' && countUnmovedMinors(boardBefore, color) >= 2) {
    tags.push('exposed-piece');
    whatHappened = `${moveLabel} brings your queen out too early while minor pieces are still undeveloped on your back rank.`;
    advice = `${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)} Develop knights and bishops before committing the queen.`;
    voiceClip = 'turn_early_queen';
  }

  if (!whatHappened) {
    if (doubledAfter > doubledBefore) {
      tags.push('positional');
      whatHappened = `${moveLabel} allows your pawn structure to split into doubled pawns (${evalShiftText}).`;
      advice = explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber);
      voiceClip = 'tip_doubled_pawns';
    } else if (captured === 'q' && piece === 'q' && matBefore <= -3) {
      tags.push('positional');
      whatHappened = `${moveLabel} trades queens while you are down ${Math.abs(matBefore)} points of material, making it easier for your opponent to convert.`;
      advice = `When behind in material, avoid queen trades and keep pieces on the board for counterplay. ${explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber)}`;
      voiceClip = 'tip_positional';
    } else {
      tags.push('positional');
      const refConseq = sfRefuteProof?.isBackRankMate
        ? ` — it allows a back-rank mate threat (${sfRefuteProof.lineText})`
        : sfRefuteProof && sfRefuteProof.matDelta >= 2
        ? ` — Stockfish punishes it with ${sfRefuteProof.lineText} (winning +${sfRefuteProof.matDelta} material)`
        : refMove
        ? ` and allows ${color === 'w' ? `${moveNumber}...` : `${moveNumber + 1}.`}${refMove.san} to take over the initiative`
        : '';
      whatHappened = `${moveLabel} drops the eval (${evalShiftText})${refConseq}.`;
      advice = explainBetterMove(fenBefore, bestUci, bestSan, color, moveNumber);
      voiceClip = 'tip_positional';
    }
  }

  // Enrich advice with concrete Stockfish 3-4 move proof when the engine sees a clear material or mate win!
  if (sfBestProof && sfBestProof.matDelta >= 2 && !advice.includes(sfBestProof.lineText)) {
    advice += ` Stockfish's line (${sfBestProof.lineText}) nets +${sfBestProof.matDelta} material.`;
  } else if (sfRefuteProof && sfRefuteProof.hitsMate && !whatHappened.includes('mate')) {
    whatHappened += ` Watch the forced mate line: ${sfRefuteProof.lineText}!`;
  }

  // Rushed clock warning
  if (timeSpent !== null && timeSpent <= 10 && clockAfter !== null && clockAfter >= 120 && (classification === 'mistake' || classification === 'blunder')) {
    tags.push('rushed-move');
    advice += ` Also notice the clock: you spent only ${formatSpent(timeSpent)} here with ${formatClock(clockAfter)} left — take 15–20 seconds on forcing turns.`;
    if (voiceClip === 'tip_positional' || voiceClip === 'mistake') {
      voiceClip = 'tip_rushed_move';
    }
  }

  const labelMap = {
    inaccuracy: `Small Slip: ${moveLabel}`,
    mistake: `Mistake: ${moveLabel}`,
    miss: `Missed Chance: ${moveLabel}`,
    blunder: `Turning Point: ${moveLabel}`
  };

  return {
    headline: labelMap[classification] || moveLabel,
    whatHappened,
    advice,
    body: `${whatHappened} ${advice}`,
    proofLine: sfBestProof?.lineText || '',
    refuteLine: sfRefuteProof?.lineText || '',
    evalShift: evalShiftText,
    tags,
    voiceClip: classification === 'miss' ? 'tip_miss_punish' : voiceClip
  };
}

export async function analyzeGame(game, engine, { depth = 12, onProgress = null, signal = null } = {}) {
  const chess = new Chess();
  try {
    chess.loadPgn(game.pgn);
  } catch (err) {
    throw new Error(`Could not parse PGN for this game: ${err.message}`);
  }

  const verboseMoves = chess.history({ verbose: true });
  if (!verboseMoves.length) {
    throw new Error('This game has no moves to analyze.');
  }

  const { clocks, spent, baseSec } = parsePgnClocks(game.pgn, game.timeControl);

  const replay = new Chess();
  const fens = [replay.fen()];
  for (const m of verboseMoves) {
    replay.move(m);
    fens.push(replay.fen());
  }

  engine.newGame();
  const evals = [];
  const totalPositions = fens.length;

  for (let i = 0; i < totalPositions; i++) {
    if (signal && signal.aborted) {
      engine.stop();
      throw new DOMException('Analysis cancelled', 'AbortError');
    }
    if (onProgress) {
      onProgress(i, totalPositions, `Analyzing move ${Math.ceil(i / 2)} of ${Math.ceil((totalPositions - 1) / 2)} (depth ${depth})...`);
    }

    const posCheck = new Chess(fens[i]);
    if (posCheck.isCheckmate()) {
      const loser = posCheck.turn();
      evals.push({
        whiteCp: loser === 'w' ? -10000 : 10000,
        whiteMate: loser === 'w' ? -0 : 0,
        bestMove: '',
        pv: [],
        depth
      });
    } else if (posCheck.isDraw()) {
      evals.push({ whiteCp: 0, whiteMate: null, bestMove: '', pv: [], depth });
    } else {
      const res = await engine.analyze(fens[i], { depth });
      evals.push(res);
    }
  }

  if (onProgress) {
    onProgress(totalPositions, totalPositions, 'Writing turn-by-turn coaching notes...');
  }

  const moves = [];
  const whiteAccs = [];
  const blackAccs = [];
  const counts = {
    w: { book: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 },
    b: { book: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 }
  };

  const teller = new Teller();
  const book = followBook(fens, verboseMoves.map((m) => m.san), BOOK);
  let prevOppBlundered = false;
  for (let i = 0; i < verboseMoves.length; i++) {
    const m = verboseMoves[i];
    const before = evals[i];
    const after = evals[i + 1];
    const color = m.color;
    const moveNumber = Math.floor(i / 2) + 1;

    const winWhiteBefore = cpToWinPct(before.whiteCp);
    const winWhiteAfter = cpToWinPct(after.whiteCp);
    const moverWinBefore = color === 'w' ? winWhiteBefore : 100 - winWhiteBefore;
    const moverWinAfter = color === 'w' ? winWhiteAfter : 100 - winWhiteAfter;
    const winDrop = Math.max(0, moverWinBefore - moverWinAfter);

    const cpBeforeMover = Math.max(-1000, Math.min(1000, color === 'w' ? before.whiteCp : -before.whiteCp));
    const cpAfterMover = Math.max(-1000, Math.min(1000, color === 'w' ? after.whiteCp : -after.whiteCp));
    const cpLoss = Math.max(0, cpBeforeMover - cpAfterMover);

    const playedUci = `${m.from}${m.to}${m.promotion || ''}`;
    const isBest = Boolean(before.bestMove && before.bestMove === playedUci);
    const bestWasMate = before.whiteMate !== null && ((color === 'w' && before.whiteMate > 0) || (color === 'b' && before.whiteMate < 0));
    const playedMissedMate = bestWasMate && !(after.whiteMate !== null && ((color === 'w' && after.whiteMate > 0) || (color === 'b' && after.whiteMate < 0)));

    const inBook = i < book.depth && winDrop <= 7.5;
    const classification = inBook ? 'book' : classifyMove(winDrop, isBest, bestWasMate, playedMissedMate, {
      oppJustBlundered: prevOppBlundered,
      moverWinBefore,
      moverWinAfter
    });
    prevOppBlundered = classification === 'blunder' || classification === 'mistake';

    const accuracy = winDropToAccuracy(winDrop);
    if (color === 'w') whiteAccs.push(accuracy);
    else blackAccs.push(accuracy);
    counts[color][classification]++;

    const nonPawns = countNonPawnPieces(new Chess(fens[i]));
    const phase = moveNumber <= 10 && nonPawns > 10 ? 'opening' : (nonPawns <= 6 ? 'endgame' : 'middlegame');

    const bestSan = before.bestMove ? uciToSan(fens[i], before.bestMove) : '';
    const entry = {
      ply: i + 1,
      moveNumber,
      color,
      phase,
      san: m.san,
      uci: playedUci,
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured || null,
      fenBefore: fens[i],
      fenAfter: fens[i + 1],
      whiteCpBefore: before.whiteCp,
      whiteCpAfter: after.whiteCp,
      whiteMateBefore: before.whiteMate,
      whiteMateAfter: after.whiteMate,
      winWhiteBefore,
      winWhiteAfter,
      winDrop,
      cpLoss,
      accuracy,
      classification,
      bestUci: before.bestMove || '',
      bestSan,
      pvBest: before.pv || [],
      pvAfterPlayed: after.pv || [],
      clockAfter: clocks[i] ?? null,
      timeSpent: spent[i] ?? null
    };

    entry.coach = generateCoachNote(entry, game.userColor);
    entry.note = teller.note(entry, color === game.userColor, i ? verboseMoves[i - 1] : null);
    if (entry.note && i === book.depth && i >= 1 && book.next.length) {
      const known = book.next.slice(0, 3).join(', ');
      entry.note.book = color === game.userColor
        ? `This is where you left the known lines${book.name ? ` of the ${book.name}` : ''}. The book move${book.next.length > 1 ? 's here are' : ' here is'} ${known}.`
        : `They've left the known lines here, so you're both on your own now. The usual move${book.next.length > 1 ? 's are' : ' is'} ${known}.`;
    }
    moves.push(entry);
  }

  const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
  const whiteAccuracy = avg(whiteAccs) ?? 0;
  const blackAccuracy = avg(blackAccs) ?? 0;

  // Compute rich Advanced Stats (Phase Grades, ACPL, Performance Elo, Tactical Radar, Swings, Clock)
  const buildSideStats = (sideColor, baseRating) => {
    const sideMoves = moves.filter((m) => m.color === sideColor);
    const acpl = avg(sideMoves.map((m) => m.cpLoss)) ?? 0;
    const overallAcc = sideColor === 'w' ? whiteAccuracy : blackAccuracy;
    const perfElo = estimatePerformanceElo(overallAcc, acpl, baseRating);
    const phaseAcc = (ph) => avg(sideMoves.filter((m) => m.phase === ph).map((m) => m.accuracy));
    const opAcc = phaseAcc('opening');
    const midAcc = phaseAcc('middlegame');
    const endAcc = phaseAcc('endgame');

    const capAcc = avg(sideMoves.filter((m) => m.captured).map((m) => m.accuracy));
    const defAcc = avg(sideMoves.filter((m) => (sideColor === 'w' ? m.whiteCpBefore : -m.whiteCpBefore) <= -200).map((m) => m.accuracy));

    let punishChances = 0;
    let punishHits = 0;
    for (let idx = 1; idx < moves.length; idx++) {
      const prev = moves[idx - 1];
      const cur = moves[idx];
      if (cur.color === sideColor && (prev.classification === 'blunder' || prev.classification === 'mistake')) {
        punishChances++;
        if (cur.classification === 'great' || cur.classification === 'best' || cur.classification === 'excellent') {
          punishHits++;
        }
      }
    }

    const withTime = sideMoves.filter((m) => m.timeSpent !== null);
    const longestThink = withTime.length
      ? withTime.reduce((best, cur) => (cur.timeSpent > best.timeSpent ? cur : best), withTime[0])
      : null;

    return {
      acpl,
      perfElo,
      phases: {
        opening: { acc: opAcc, grade: accToGrade(opAcc) },
        middlegame: { acc: midAcc, grade: accToGrade(midAcc) },
        endgame: { acc: endAcc, grade: accToGrade(endAcc) }
      },
      capturesAcc: capAcc,
      defenseAcc: defAcc,
      punishChances,
      punishHits,
      punishRate: punishChances ? Math.round((punishHits / punishChances) * 100) : null,
      longestThink: longestThink ? { moveNumber: longestThink.moveNumber, san: longestThink.san, sec: longestThink.timeSpent, classification: longestThink.classification } : null
    };
  };

  const wStats = buildSideStats('w', game.whiteRating);
  const bStats = buildSideStats('b', game.blackRating);

  // Fair Play Statistical Analyzer for Opponent (Switch-On Surge, #1 Engine Match, Metronome Clock, God-Mode Streak)
  const fairPlay = computeFairPlayAnalysis(moves, game, game.userColor === 'w' ? bStats : wStats);

  // Momentum & Swings from user's perspective
  const userSign = game.userColor === 'w' ? 1 : -1;
  let peakCp = 0;
  let worstCp = 0;
  let leadChanges = 0;
  let prevLead = 0;
  let biggestSwing = null;
  for (const m of moves) {
    const uCp = Math.max(-1200, Math.min(1200, m.whiteCpAfter * userSign));
    if (uCp > peakCp) peakCp = uCp;
    if (uCp < worstCp) worstCp = uCp;
    const curLead = uCp >= 100 ? 1 : (uCp <= -100 ? -1 : 0);
    if (curLead !== 0 && prevLead !== 0 && curLead !== prevLead) leadChanges++;
    if (curLead !== 0) prevLead = curLead;

    const swing = Math.abs(m.winWhiteAfter - m.winWhiteBefore);
    if (!biggestSwing || swing > biggestSwing.swing) {
      biggestSwing = { ply: m.ply, moveNumber: m.moveNumber, san: m.san, color: m.color, swing: Math.round(swing) };
    }
  }

  const userMoves = moves.filter((m) => m.color === game.userColor);
  const keyMoments = userMoves
    .filter((m) => m.classification === 'blunder' || m.classification === 'mistake' || m.classification === 'miss' || (m.classification === 'inaccuracy' && m.winDrop >= 10))
    .sort((a, b) => b.winDrop - a.winDrop)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply);

  const walkthroughMoments = keyMoments.length
    ? keyMoments
    : userMoves.slice().sort((a, b) => b.winDrop - a.winDrop).slice(0, 3).sort((a, b) => a.ply - b.ply);

  const myTagCounts = {};
  for (const m of userMoves) {
    for (const t of m.coach.tags) {
      myTagCounts[t] = (myTagCounts[t] || 0) + 1;
    }
  }

  const myClocks = userMoves.map((m) => m.clockAfter).filter((v) => v !== null);
  const mySpent = userMoves.map((m) => m.timeSpent).filter((v) => v !== null);
  const endClock = myClocks.length ? myClocks[myClocks.length - 1] : null;
  const rushedMistakes = userMoves.filter(
    (m) => (m.classification === 'mistake' || m.classification === 'blunder' || m.classification === 'miss') && m.timeSpent !== null && m.timeSpent <= 10
  ).length;
  const avgMoveTime = mySpent.length ? mySpent.reduce((a, b) => a + b, 0) / mySpent.length : null;

  const summary = {
    game,
    depth,
    startFen: fens[0],
    startEval: evals[0],
    book,
    moves,
    whiteAccuracy,
    blackAccuracy,
    counts,
    advanced: {
      w: wStats,
      b: bStats,
      my: game.userColor === 'w' ? wStats : bStats,
      opp: game.userColor === 'w' ? bStats : wStats,
      peakCp,
      worstCp,
      leadChanges,
      biggestSwing
    },
    fairPlay,
    walkthroughMoments,
    myTagCounts,
    timeStats: { baseSec, endClock, avgMoveTime, rushedMistakes },
    habits: buildCoachingHabits(myTagCounts, { endClock, rushedMistakes, baseSec }),
    strengths: buildStrengths(userMoves, counts[game.userColor])
  };

  saveReviewToHistory(summary);
  return summary;
}

const TAG_HABIT_MAP = {
  'f7-attack': {
    title: 'Meet Bc4 + Ng5 with ...d5 immediately',
    desc: 'When White lines up a bishop on c4 and a knight on g5 against f7, check ...d5 first. It blocks the diagonal and attacks the bishop.'
  },
  'trapped-piece': {
    title: 'Check your escape square before advancing',
    desc: 'Before pushing a knight or queen deep into enemy territory, ask: "If they attack it next move, where does it go safely?"'
  },
  'hung-piece': {
    title: 'Run a 3-second blunder check before clicking',
    desc: 'Right before releasing a move, scan what attacks the destination square and whether your piece is defended.'
  },
  'ignored-threat': {
    title: 'Always ask what your opponent just threatened',
    desc: 'After every opponent move, check which of your pieces or pawns are now attacked before continuing your own plan.'
  },
  'rushed-move': {
    title: 'Use your clock on forcing positions',
    desc: 'You finished with plenty of time left while rushing key moments in under 10 seconds. Spend 20–30 seconds whenever pieces are in contact.'
  },
  'missed-tactic': {
    title: 'Scan Checks, Captures, and Threats first',
    desc: 'Before making a quiet move, scan every check and capture on the board — you had tactical shots available.'
  },
  'missed-mate': {
    title: 'Look for forcing checkmates around an open king',
    desc: 'When the opponent king is exposed, calculate checks first — a forced mate was on the board.'
  },
  'king-safety': {
    title: 'Prioritize king safety and back-rank checks',
    desc: 'Keep your king shielded and double-check open files or diagonals aimed at your king before grabbing material.'
  },
  'exposed-piece': {
    title: 'Avoid giving away free tempo',
    desc: 'Placing pieces where they are immediately kicked lets your opponent develop for free.'
  },
  'positional': {
    title: 'Keep pieces active and coordinated',
    desc: 'Develop your minor pieces toward the center and connect your rooks before launching side attacks.'
  }
};

function buildCoachingHabits(tagCounts, timeStats) {
  const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
  const habits = [];
  for (const [tag, count] of sortedTags) {
    if (TAG_HABIT_MAP[tag] && habits.length < 3) {
      habits.push({ tag, count, ...TAG_HABIT_MAP[tag] });
    }
  }
  if (habits.length < 3 && timeStats.rushedMistakes > 0 && !habits.some((h) => h.tag === 'rushed-move')) {
    habits.push({ tag: 'rushed-move', count: timeStats.rushedMistakes, ...TAG_HABIT_MAP['rushed-move'] });
  }
  const defaults = ['hung-piece', 'ignored-threat', 'missed-tactic'];
  for (const d of defaults) {
    if (habits.length >= 3) break;
    if (!habits.some((h) => h.tag === d)) {
      habits.push({ tag: d, count: 0, ...TAG_HABIT_MAP[d] });
    }
  }
  return habits;
}

function buildStrengths(userMoves, myCounts) {
  const list = [];
  const cleanCount = myCounts.best + myCounts.excellent;
  if (cleanCount > 0) {
    list.push(`You played ${cleanCount} Best or Excellent moves out of ${userMoves.length} total moves.`);
  }
  const bestStreak = userMoves.reduce(
    (acc, m) => {
      if (m.classification === 'best' || m.classification === 'excellent' || m.classification === 'good') {
        acc.cur++;
        acc.max = Math.max(acc.max, acc.cur);
      } else {
        acc.cur = 0;
      }
      return acc;
    },
    { cur: 0, max: 0 }
  ).max;
  if (bestStreak >= 4) {
    list.push(`Strong stretch: you strung together ${bestStreak} consecutive solid moves without a slip.`);
  }
  const castled = userMoves.find((m) => m.san === 'O-O' || m.san === 'O-O-O');
  if (castled && castled.moveNumber <= 12) {
    list.push(`Good discipline getting castled by move ${castled.moveNumber}.`);
  }
  return list;
}

/**
 * Compute statistical Fair Play indicators for the opponent:
 * 1) "Engine Switch-On" Surge (bad early play -> sudden 92%+ Stockfish-god play)
 * 2) Non-Trivial Engine #1 Move Match Rate
 * 3) Robotic / Metronome Clock Timing (low time variance across trivial & complex turns)
 * 4) Rating-vs-Performance Elo Gap
 * 5) Longest "God-Mode" Streak (consecutive Best/Great/Excellent moves)
 */
function computeFairPlayAnalysis(moves, game, oppStats) {
  const oppColor = game.userColor === 'w' ? 'b' : 'w';
  const oppMoves = moves.filter((m) => m.color === oppColor);
  const oppRating = Number(game.opponentRating) || 800;
  const n = oppMoves.length;

  if (n < 8) {
    return {
      score: 0,
      verdict: 'Too Short to Evaluate',
      tier: 'low',
      summary: 'Games under 8 moves do not have enough statistical data for a reliable fair-play check.',
      signals: [],
      switchOn: null,
      godStreak: null,
      engineMatchPct: 0,
      nonTrivialCount: 0,
      metronomeCv: null
    };
  }

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  // 1. Non-trivial Engine #1 Match Rate (exclude book moves <= move 4 and obvious recaptures)
  const nonTrivial = oppMoves.filter((m) => {
    if (m.moveNumber <= 4 && m.classification === 'book') return false;
    if (m.san.includes('#')) return false;
    return true;
  });
  const top1Hits = nonTrivial.filter((m) => m.bestUci && m.uci === m.bestUci).length;
  const engineMatchPct = nonTrivial.length ? Math.round((top1Hits / nonTrivial.length) * 100) : 0;

  // 2. "Engine Switch-On" Surge Detector: scan every split k (min 5 moves before, min 6 moves after)
  let bestSwitch = null;
  if (n >= 12) {
    for (let k = 4; k <= n - 6; k++) {
      const before = oppMoves.slice(0, k);
      const after = oppMoves.slice(k);
      const accBefore = avg(before.map((m) => m.accuracy));
      const accAfter = avg(after.map((m) => m.accuracy));
      const acplBefore = avg(before.map((m) => m.cpLoss));
      const acplAfter = avg(after.map((m) => m.cpLoss));
      const topAfter = Math.round((after.filter((m) => m.bestUci && m.uci === m.bestUci).length / after.length) * 100);
      const jump = accAfter - accBefore;

      // Look for bad/mediocre opening (accBefore <= 78) followed by sudden god-mode (accAfter >= 89, jump >= 16)
      if (accAfter >= 86 && jump >= 14) {
        const scoreMetric = jump + (accAfter - 85) * 1.4 + (topAfter >= 60 ? 8 : 0);
        if (!bestSwitch || scoreMetric > bestSwitch._metric) {
          const triggerMove = after[0];
          const pauseSec = triggerMove.timeSpent;
          bestSwitch = {
            _metric: scoreMetric,
            moveNumber: triggerMove.moveNumber,
            ply: triggerMove.ply,
            san: triggerMove.san,
            accBefore: Math.round(accBefore * 10) / 10,
            accAfter: Math.round(accAfter * 10) / 10,
            acplBefore: Math.round(acplBefore),
            acplAfter: Math.round(acplAfter),
            jump: Math.round(jump * 10) / 10,
            afterCount: after.length,
            topAfterPct: topAfter,
            pauseSec
          };
        }
      }
    }
  }

  // 2b. "Tilt-Toggle" Comeback Detector: find first moment opponent falls behind (<= -2.5 pawns) and measure their play AFTER falling behind!
  let behindToggle = null;
  let firstDeficitIdx = -1;
  for (let i = 0; i < n; i++) {
    const oppCp = (oppColor === 'w' ? oppMoves[i].whiteCpBefore : -oppMoves[i].whiteCpBefore);
    if (oppCp <= -250) {
      firstDeficitIdx = i;
      break;
    }
  }
  if (firstDeficitIdx >= 3 && n - firstDeficitIdx >= 6) {
    const beforeDef = oppMoves.slice(0, firstDeficitIdx);
    const afterDef = oppMoves.slice(firstDeficitIdx);
    const accBefore = Math.round(avg(beforeDef.map((m) => m.accuracy)) * 10) / 10;
    const accAfter = Math.round(avg(afterDef.map((m) => m.accuracy)) * 10) / 10;
    const acplBefore = Math.round(avg(beforeDef.map((m) => m.cpLoss)));
    const acplAfter = Math.round(avg(afterDef.map((m) => m.cpLoss)));
    const topAfterPct = Math.round((afterDef.filter((m) => m.bestUci && m.uci === m.bestUci).length / afterDef.length) * 100);
    const worstDefCp = Math.min(...afterDef.map((m) => (oppColor === 'w' ? m.whiteCpBefore : -m.whiteCpBefore)));
    const triggerMove = afterDef[0];
    behindToggle = {
      moveNumber: triggerMove.moveNumber,
      ply: triggerMove.ply,
      san: triggerMove.san,
      deficitPawns: Math.round((Math.abs(worstDefCp) / 100) * 10) / 10,
      movesAfter: afterDef.length,
      accBefore,
      accAfter,
      acplBefore,
      acplAfter,
      jump: Math.round((accAfter - accBefore) * 10) / 10,
      topAfterPct,
      pauseSec: triggerMove.timeSpent,
      flagged: accAfter >= 89 && (accAfter - accBefore) >= 12 && acplAfter <= 38
    };
  }

  // 2c. "Suck Early -> Endgame Master" Anomaly (Opening vs Endgame accuracy gap)
  const opMoves = oppMoves.filter((m) => m.phase === 'opening');
  const endMoves = oppMoves.filter((m) => m.phase === 'endgame');
  let endgameMastery = null;
  if (opMoves.length >= 4 && endMoves.length >= 6) {
    const opAcc = Math.round(avg(opMoves.map((m) => m.accuracy)) * 10) / 10;
    const endAcc = Math.round(avg(endMoves.map((m) => m.accuracy)) * 10) / 10;
    const endAcpl = Math.round(avg(endMoves.map((m) => m.cpLoss)));
    const endTopPct = Math.round((endMoves.filter((m) => m.bestUci && m.uci === m.bestUci).length / endMoves.length) * 100);
    endgameMastery = {
      opAcc,
      endAcc,
      endAcpl,
      endCount: endMoves.length,
      endTopPct,
      gap: Math.round((endAcc - opAcc) * 10) / 10,
      startPly: endMoves[0].ply,
      startMove: endMoves[0].moveNumber,
      flagged: endAcc >= 91 && (endAcc - opAcc) >= 14 && oppRating < 1500
    };
  }

  // 3. Longest "God-Mode" Streak (consecutive Best / Great / Excellent moves after move 4)
  let curStreak = 0;
  let curStart = null;
  let godStreak = { length: 0, startMove: 0, startPly: 0, endMove: 0 };
  for (const m of oppMoves) {
    if (m.moveNumber > 3 && (m.classification === 'best' || m.classification === 'great' || m.classification === 'excellent')) {
      if (curStreak === 0) curStart = m;
      curStreak++;
      if (curStreak > godStreak.length) {
        godStreak = {
          length: curStreak,
          startMove: curStart.moveNumber,
          startPly: curStart.ply,
          endMove: m.moveNumber
        };
      }
    } else {
      curStreak = 0;
      curStart = null;
    }
  }

  // 4. Clock Metronome Check (Coefficient of Variation on moves >= 4)
  const timedMoves = oppMoves.filter((m) => m.moveNumber >= 4 && m.timeSpent !== null && m.timeSpent >= 1);
  let metronomeCv = null;
  let meanTime = null;
  let tightBandPct = 0;
  if (timedMoves.length >= 8) {
    const times = timedMoves.map((m) => m.timeSpent);
    meanTime = avg(times);
    const variance = avg(times.map((t) => (t - meanTime) ** 2));
    const std = Math.sqrt(variance);
    metronomeCv = meanTime > 0 ? Math.round((std / meanTime) * 100) / 100 : null;
    // Percentage of moves falling in a tight 3s..12s copy-paste window
    const inBand = times.filter((t) => t >= 3 && t <= 12).length;
    tightBandPct = Math.round((inBand / times.length) * 100);
  }

  // 5. Rating vs Performance Elo Gap
  const eloGap = (oppStats?.perfElo || oppRating) - oppRating;

  // --- Weighted Fair Play Suspicion Score (0..100) ---
  let pts = 0;
  const signals = [];

  // Signal A1: Tilt-Toggle After Falling Behind (up to 38 pts — classic "suck early, toggle engine when losing")
  if (behindToggle && behindToggle.flagged) {
    const tPts = Math.min(38, Math.round((behindToggle.jump - 10) * 0.9 + (behindToggle.accAfter - 88) * 2.4 + (behindToggle.pauseSec >= 15 ? 6 : 0)));
    pts += Math.max(14, tPts);
    const pauseTxt = behindToggle.pauseSec && behindToggle.pauseSec >= 15 ? ` after a ${formatSpent(behindToggle.pauseSec)} pause` : '';
    signals.push({
      level: tPts >= 24 ? 'high' : 'med',
      title: `🎯 Tilt-Toggle Signal: Master Play After Falling Down -${behindToggle.deficitPawns} (Move ${behindToggle.moveNumber}${pauseTxt})`,
      detail: `Before falling behind: ${behindToggle.accBefore}% acc (ACPL ${behindToggle.acplBefore}). After dropping to -${behindToggle.deficitPawns}: played ${behindToggle.movesAfter} moves at ${behindToggle.accAfter}% acc (ACPL ${behindToggle.acplAfter}, ${behindToggle.topAfterPct}% #1 engine match).`,
      ply: behindToggle.ply
    });
  } else if (bestSwitch && bestSwitch.accBefore <= 80 && bestSwitch.accAfter >= 90 && bestSwitch.afterCount >= 7) {
    const switchPts = Math.min(34, Math.round((bestSwitch.jump - 12) * 0.9 + (bestSwitch.accAfter - 89) * 2.2));
    pts += Math.max(8, switchPts);
    const pauseNote = bestSwitch.pauseSec && bestSwitch.pauseSec >= 18
      ? ` (after a ${formatSpent(bestSwitch.pauseSec)} pause!)`
      : '';
    signals.push({
      level: switchPts >= 22 ? 'high' : 'med',
      title: `Sudden "Switch-On" Surge at Move ${bestSwitch.moveNumber}${pauseNote}`,
      detail: `Before move ${bestSwitch.moveNumber}: ${bestSwitch.accBefore}% acc (ACPL ${bestSwitch.acplBefore}). From move ${bestSwitch.moveNumber} onward (${bestSwitch.afterCount} moves): ${bestSwitch.accAfter}% acc (ACPL ${bestSwitch.acplAfter}, ${bestSwitch.topAfterPct}% #1 engine match).`,
      ply: bestSwitch.ply
    });
  } else {
    signals.push({
      level: 'low',
      title: 'No Tilt-Toggle Surge After Falling Behind',
      detail: 'Opponent did not suddenly jump into 90%+ engine accuracy after falling into a losing position.'
    });
  }

  // Signal A2: Endgame Master Anomaly (up to 22 pts)
  if (endgameMastery && endgameMastery.flagged) {
    const ePts = Math.min(22, Math.round((endgameMastery.gap - 10) * 0.7 + (endgameMastery.endAcc - 90) * 1.8));
    pts += Math.max(10, ePts);
    signals.push({
      level: ePts >= 16 ? 'high' : 'med',
      title: `🏁 Endgame Master Anomaly: ${endgameMastery.opAcc}% Opening → ${endgameMastery.endAcc}% Endgame`,
      detail: `Played like a beginner in the opening (${endgameMastery.opAcc}%), then played ${endgameMastery.endCount} endgame moves at ${endgameMastery.endAcc}% (ACPL ${endgameMastery.endAcpl}, ${endgameMastery.endTopPct}% #1 match).`,
      ply: endgameMastery.startPly
    });
  }

  // Signal B: Engine #1 Match Rate (up to 28 pts — calibrated to opponent rating!)
  const expectedMatch = Math.min(58, 30 + (oppRating / 100) * 1.4);
  const matchExcess = engineMatchPct - expectedMatch;
  if (nonTrivial.length >= 10 && matchExcess >= 16) {
    const mPts = Math.min(28, Math.round(matchExcess * 0.95));
    pts += mPts;
    signals.push({
      level: mPts >= 18 ? 'high' : 'med',
      title: `High Stockfish #1 Match Rate (${engineMatchPct}%)`,
      detail: `Matched Stockfish 19's exact top move on ${top1Hits} of ${nonTrivial.length} non-book moves (typical for ~${oppRating} Elo is ~${Math.round(expectedMatch)}%).`
    });
  } else {
    signals.push({
      level: 'low',
      title: `Normal Engine #1 Match Rate (${engineMatchPct}%)`,
      detail: `Matched Stockfish's top choice on ${top1Hits} of ${nonTrivial.length} moves — within normal human range for ~${oppRating} Elo.`
    });
  }

  // Signal C: God-Mode Streak (up to 18 pts)
  if (godStreak.length >= 10 && oppRating < 1500) {
    const sPts = Math.min(18, (godStreak.length - 7) * 3);
    pts += sPts;
    signals.push({
      level: godStreak.length >= 13 ? 'high' : 'med',
      title: `${godStreak.length}-Move "God-Mode" Streak (Moves ${godStreak.startMove}–${godStreak.endMove})`,
      detail: `Played ${godStreak.length} consecutive Best/Great/Excellent moves without a single inaccuracy.`,
      ply: godStreak.startPly
    });
  } else {
    signals.push({
      level: 'low',
      title: `Longest Clean Streak: ${godStreak.length} moves`,
      detail: godStreak.length >= 6 ? `Solid ${godStreak.length}-move stretch (Moves ${godStreak.startMove}–${godStreak.endMove}), normal for a good run.` : 'No abnormal error-free streak detected.'
    });
  }

  // Signal D: Clock Metronome Pattern (up to 14 pts)
  if (metronomeCv !== null && metronomeCv <= 0.48 && meanTime >= 3.5 && meanTime <= 18 && tightBandPct >= 65) {
    const cPts = metronomeCv <= 0.32 ? 14 : 9;
    pts += cPts;
    signals.push({
      level: cPts >= 12 ? 'high' : 'med',
      title: `Robotic / Metronome Clock Timing (CV ${metronomeCv})`,
      detail: `${tightBandPct}% of moves took a uniform 3–12s (avg ${formatSpent(meanTime)}) — unusually steady timing across both simple and complex turns.`
    });
  } else if (metronomeCv !== null) {
    signals.push({
      level: 'low',
      title: `Natural Human Clock Variance (CV ${metronomeCv})`,
      detail: `Move times varied naturally (avg ${formatSpent(meanTime)}/move) — typical of human thinking.`
    });
  }

  // Signal E: Rating vs Performance Elo Gap (up to 16 pts)
  if (eloGap >= 700 && n >= 14) {
    const gPts = Math.min(16, Math.round((eloGap - 550) / 45));
    pts += gPts;
    signals.push({
      level: eloGap >= 1000 ? 'high' : 'med',
      title: `Huge Rating Spike (+${eloGap} Elo above rating)`,
      detail: `Rated ${oppRating}, but performed like a ${oppStats.perfElo} (ACPL ${oppStats.acpl}) over ${n} moves.`
    });
  }

  const score = Math.max(0, Math.min(99, Math.round(pts)));
  let verdict = 'Low — Looks Like Normal Human Play';
  let tier = 'low';
  if (score >= 72) {
    verdict = 'High Suspicion — Strong Engine Signals';
    tier = 'high';
  } else if (score >= 46) {
    verdict = 'Elevated — Suspicious Surge / Worth Checking Profile';
    tier = 'med';
  } else if (score >= 24) {
    verdict = 'Mild — A Few Sharp Stretches, Likely Human';
    tier = 'mild';
  }

  const summary = bestSwitch && bestSwitch.accBefore <= 80 && bestSwitch.accAfter >= 90
    ? `${game.opponent} played at ${bestSwitch.accBefore}% early on, then suddenly jumped to ${bestSwitch.accAfter}% from Move ${bestSwitch.moveNumber} onward (+${bestSwitch.jump}% surge).`
    : `${game.opponent} (${oppRating}) matched Stockfish's #1 move ${engineMatchPct}% of the time with an ACPL of ${oppStats?.acpl ?? '—'}.`;

  const timeline = oppMoves.map((m) => ({
    ply: m.ply,
    moveNumber: m.moveNumber,
    san: m.san,
    acc: Math.round(m.accuracy),
    isTop1: Boolean(m.bestUci && m.uci === m.bestUci),
    wasBehind: (oppColor === 'w' ? m.whiteCpBefore : -m.whiteCpBefore) <= -200,
    classification: m.classification
  }));

  return {
    score,
    verdict,
    tier,
    summary,
    signals,
    switchOn: bestSwitch,
    behindToggle,
    endgameMastery,
    timeline,
    godStreak,
    engineMatchPct,
    nonTrivialCount: nonTrivial.length,
    metronomeCv
  };
}

/**
 * 1-click public Chess.com Opponent Profile & Recent Win-Streak Scanner
 */
export async function scanOpponentRecentRecord(username) {
  const clean = (username || '').trim().toLowerCase();
  if (!clean) throw new Error('Missing opponent username');
  const [profRes, archRes] = await Promise.all([
    fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}`, { cache: 'no-store' }),
    fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`, { cache: 'no-store' })
  ]);
  const prof = profRes.ok ? await profRes.json() : {};
  const archData = archRes.ok ? await archRes.json() : { archives: [] };
  const archives = (archData.archives || []).slice().reverse();

  const recent = [];
  for (let i = 0; i < Math.min(2, archives.length) && recent.length < 20; i++) {
    const r = await fetch(archives[i], { cache: 'no-store' });
    if (!r.ok) continue;
    const d = await r.json();
    const list = (d.games || []).slice().reverse();
    for (const g of list) {
      if (g.rules && g.rules !== 'chess') continue;
      const isW = (g.white?.username || '').toLowerCase() === clean;
      const mySide = isW ? g.white : g.black;
      const oppSide = isW ? g.black : g.white;
      const res = mySide?.result === 'win' ? 'W' : (oppSide?.result === 'win' ? 'L' : 'D');
      recent.push({ res, rating: mySide?.rating || null, endTime: g.end_time || 0 });
      if (recent.length >= 20) break;
    }
  }

  const wins = recent.filter((x) => x.res === 'W').length;
  const losses = recent.filter((x) => x.res === 'L').length;
  const winRate = recent.length ? Math.round((wins / recent.length) * 100) : 0;
  const ratings = recent.map((x) => x.rating).filter((v) => v != null);
  const ratingDelta = ratings.length >= 2 ? ratings[0] - ratings[ratings.length - 1] : 0;
  const joinedDaysAgo = prof.joined ? Math.floor((Date.now() / 1000 - prof.joined) / 86400) : null;
  const status = prof.status || 'basic';

  return {
    username: prof.username || username,
    status,
    joinedDaysAgo,
    gamesChecked: recent.length,
    wins,
    losses,
    draws: recent.length - wins - losses,
    winRate,
    ratingDelta,
    streakStr: recent.slice(0, 12).map((x) => x.res).join(' ')
  };
}

export function loadReviewHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveReviewToHistory(summary) {
  try {
    const history = loadReviewHistory();
    const record = {
      id: summary.game.id,
      date: summary.game.endTime,
      opponent: summary.game.opponent,
      userColor: summary.game.userColor,
      outcome: summary.game.outcome,
      accuracy: summary.game.userColor === 'w' ? summary.whiteAccuracy : summary.blackAccuracy,
      blunders: summary.counts[summary.game.userColor].blunder,
      mistakes: summary.counts[summary.game.userColor].mistake,
      tags: summary.myTagCounts
    };
    const filtered = history.filter((h) => h.id !== record.id);
    filtered.unshift(record);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(filtered.slice(0, 40)));
  } catch {
    // ignore
  }
}

export function getAggregatePatterns() {
  const history = loadReviewHistory();
  const totals = {};
  for (const h of history) {
    for (const [tag, cnt] of Object.entries(h.tags || {})) {
      totals[tag] = (totals[tag] || 0) + cnt;
    }
  }
  const ranked = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .map(([tag, count]) => ({
      tag,
      count,
      ...(TAG_HABIT_MAP[tag] || { title: tag, desc: '' })
    }));
  return {
    gamesReviewed: history.length,
    avgAccuracy: history.length
      ? Math.round((history.reduce((s, h) => s + (h.accuracy || 0), 0) / history.length) * 10) / 10
      : 0,
    ranked,
    recent: history.slice(0, 8)
  };
}

/** One move judged on its own, for games played here. Same shape as a move from analyzeGame. */
export function judgeMove({ fenBefore, fenAfter, mv, before, after, ply, foeSlipped = false }) {
  const color = mv.color;
  const mine = (cp) => (color === 'w' ? cpToWinPct(cp) : 100 - cpToWinPct(cp));
  const winDrop = Math.max(0, mine(before.whiteCp) - mine(after.whiteCp));
  const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
  const forMe = (m) => m !== null && (color === 'w' ? m > 0 : m < 0);
  const classification = classifyMove(winDrop, before.bestMove === uci, forMe(before.whiteMate), forMe(before.whiteMate) && !forMe(after.whiteMate) && !mv.san.includes('#'), {
    ply, oppJustBlundered: foeSlipped, moverWinBefore: mine(before.whiteCp), moverWinAfter: mine(after.whiteCp)
  });
  return {
    ply, moveNumber: Math.ceil(ply / 2), color, san: mv.san, uci, from: mv.from, to: mv.to, piece: mv.piece, captured: mv.captured || null,
    fenBefore, fenAfter, whiteCpBefore: before.whiteCp, whiteCpAfter: after.whiteCp, whiteMateBefore: before.whiteMate, whiteMateAfter: after.whiteMate,
    winDrop, classification, bestUci: before.bestMove || '', pvBest: before.pv || [], pvAfterPlayed: after.pv || []
  };
}

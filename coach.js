// Chess.com public finished-game fetcher, PGN clock parser, Stockfish game analyzer,
// plain-English chess coach note generator, and localStorage pattern tracker.

import { Chess } from './vendor/chess.js';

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

/**
 * Convert centipawns (White's perspective) to White's Win% [0..100]
 * Lichess / Chess.com-style logistic curve.
 */
export function cpToWinPct(whiteCp) {
  const clamped = Math.max(-1200, Math.min(1200, whiteCp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Compute single-move accuracy % from win% drop (mover's perspective).
 */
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

/**
 * Fetch ALL finished standard chess games across ALL monthly archives from Chess.com public API.
 * Never touches live games (the public archive endpoint only serves completed games).
 */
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
    moveCount,
    endTime,
    timeControl,
    timeClass
  };
}

/**
 * Parse pasted input: either Chess.com JSON archive (`{"games":[...]}`) or raw PGN text.
 */
export function parsePastedInput(text, targetUsername = '') {
  const trimmed = (text || '').trim();
  if (!trimmed) throw new Error('Paste a Chess.com JSON game list or a PGN first.');

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : (parsed.games || []);
    const games = list
      .filter((g) => g && g.pgn && (!g.rules || g.rules === 'chess'))
      .reverse()
      .slice(0, 20)
      .map((g) => normalizeChessComGame(g, targetUsername));
    if (!games.length) throw new Error('No standard finished games found in pasted JSON.');
    return games;
  }

  // Raw PGN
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

/**
 * Parse `[%clk H:MM:SS.d]` comments from a PGN in ply order.
 */
export function parsePgnClocks(pgn, timeControlStr = '') {
  const clocks = [];
  const regex = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  let m;
  while ((m = regex.exec(pgn)) !== null) {
    const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    clocks.push(secs);
  }

  // Determine base time and increment from TimeControl header (e.g. "600", "900+10", "180+2")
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
      if (prevWhite !== null) {
        spent.push(Math.max(0, prevWhite + (i === 0 ? 0 : incSec) - cur));
      } else {
        spent.push(null);
      }
      prevWhite = cur;
    } else {
      if (prevBlack !== null) {
        spent.push(Math.max(0, prevBlack + (i === 1 ? 0 : incSec) - cur));
      } else {
        spent.push(null);
      }
      prevBlack = cur;
    }
  }

  return { clocks, spent, baseSec, incSec };
}

/**
 * Convert UCI move string (e.g. "e2e4", "e7e8q") to SAN in a given FEN.
 */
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

/**
 * Convert a PV UCI array into a readable SAN sequence (up to maxPlies).
 */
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

/**
 * Classify a move by win% loss and whether it matched the engine's best move.
 */
function classifyMove(winDrop, isBest, bestWasMate, playedMissedMate) {
  if (isBest || winDrop <= 1.2) return 'best';
  if (playedMissedMate && winDrop >= 12) return 'blunder';
  if (winDrop <= 3.5) return 'excellent';
  if (winDrop <= 7.5) return 'good';
  if (winDrop <= 13.5) return 'inaccuracy';
  if (winDrop <= 22) return 'mistake';
  return 'blunder';
}

/**
 * Analyze tactical/positional reasons why a move was good or bad and return plain-English coaching notes + tags.
 */
function generateCoachNote(entry, prevEntry) {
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
    pvBest,
    classification,
    winDrop,
    timeSpent,
    clockAfter,
    whiteMateBefore,
    whiteMateAfter
  } = entry;

  const moveLabel = `${moveNumber}${color === 'w' ? '.' : '...'}${san}`;
  const bestLabel = bestSan ? `${moveNumber}${color === 'w' ? '.' : '...'}${bestSan}` : '';
  const oppColor = color === 'w' ? 'b' : 'w';
  const tags = [];
  const parts = [];

  // Positive / good moves
  if (classification === 'best' || classification === 'excellent') {
    if (captured) {
      return {
        headline: `Strong capture with ${moveLabel}`,
        body: `Nice find — taking on ${to} kept you right on track with Stockfish's top choice.`,
        tags: []
      };
    }
    if (san === 'O-O' || san === 'O-O-O') {
      return {
        headline: `Good king safety (${moveLabel})`,
        body: `Getting your king castled early keeps you safe from central tactics and brings your rook into the game.`,
        tags: []
      };
    }
    return {
      headline: classification === 'best' ? `Best move (${moveLabel})` : `Solid move (${moveLabel})`,
      body: `${moveLabel} keeps your position strong and matches the engine's plan.`,
      tags: []
    };
  }

  if (classification === 'good') {
    return {
      headline: `Playable move (${moveLabel})`,
      body: `${moveLabel} is reasonable. ${bestLabel ? `The engine slightly preferred ${bestLabel} for a cleaner edge.` : ''}`,
      tags: []
    };
  }

  // --- Diagnose Mistakes / Inaccuracies / Blunders ---
  const boardBefore = new Chess(fenBefore);
  const boardAfter = new Chess(fenAfter);

  // 1. Check for the Fried Liver / Italian Ng5 + Bc4 attack on f7!
  if (color === 'b' && moveNumber <= 8) {
    const g5 = boardBefore.get('g5');
    const c4 = boardBefore.get('c4');
    const f7 = boardBefore.get('f7');
    if (g5 && g5.color === 'w' && g5.type === 'n' && c4 && c4.color === 'w' && c4.type === 'b' && f7 && f7.color === 'b') {
      if (bestUci === 'd7d5') {
        tags.push('f7-attack');
        parts.push(`White's bishop on c4 and knight on g5 are both aiming straight at your weak f7 pawn. Whenever you see Ng5 land with Bc4 already out, look at ...d5 first — it blocks the bishop's diagonal and attacks it at the same time.`);
      }
    }
  }

  // 2. Check if the user walked into a forced mate or missed a mate
  const myMateBefore = whiteMateBefore !== null ? (color === 'w' ? whiteMateBefore : -whiteMateBefore) : null;
  const myMateAfter = whiteMateAfter !== null ? (color === 'w' ? whiteMateAfter : -whiteMateAfter) : null;
  if (myMateBefore !== null && myMateBefore > 0 && (myMateAfter === null || myMateAfter <= 0)) {
    tags.push('missed-mate');
    parts.push(`You had a forced checkmate in ${myMateBefore} starting with ${bestLabel}, and ${moveLabel} let the opponent escape.`);
  } else if (myMateAfter !== null && myMateAfter < 0) {
    tags.push('king-safety');
    parts.push(`${moveLabel} allows a forced checkmate in ${Math.abs(myMateAfter)}. ${bestLabel ? `${bestLabel} kept your king alive.` : ''}`);
  }

  // 3. Check if the moved piece was left hanging or immediately captured / trapped by the engine's refutation
  const refutationUci = pvAfterPlayed && pvAfterPlayed.length > 0 ? pvAfterPlayed[0] : '';
  let refutationMove = null;
  if (refutationUci && refutationUci.length >= 4) {
    try {
      const testBoard = new Chess(fenAfter);
      refutationMove = testBoard.move({
        from: refutationUci.slice(0, 2),
        to: refutationUci.slice(2, 4),
        promotion: refutationUci.length > 4 ? refutationUci[4] : undefined
      });
    } catch {
      refutationMove = null;
    }
  }

  if (refutationMove) {
    const oppRefLabel = `${color === 'w' ? `${moveNumber}...` : `${moveNumber + 1}.`}${refutationMove.san}`;
    // Opponent immediately captures the piece we just moved
    if (refutationMove.to === to && refutationMove.captured) {
      tags.push('hung-piece');
      parts.push(`${moveLabel} puts your ${PIECE_NAMES[piece]} on ${to} where ${oppRefLabel} can simply win it.`);
    } else if (refutationMove.captured && PIECE_VALUES[refutationMove.captured] >= 3) {
      // Opponent captures another valuable piece we ignored
      tags.push('ignored-threat');
      parts.push(`You ignored a direct threat: ${oppRefLabel} wins your ${PIECE_NAMES[refutationMove.captured]} on ${refutationMove.to}.`);
    } else if (piece !== 'p' && piece !== 'k') {
      // Check if the refutation attacks the piece we just moved and leaves it with no safe square (trapped!)
      try {
        const afterRef = new Chess(fenAfter);
        afterRef.move({
          from: refutationUci.slice(0, 2),
          to: refutationUci.slice(2, 4),
          promotion: refutationUci.length > 4 ? refutationUci[4] : undefined
        });
        const attackedNow = afterRef.isAttacked(to, oppColor);
        if (attackedNow) {
          const escapeMoves = afterRef.moves({ square: to, verbose: true });
          const safeEscapes = escapeMoves.filter((m) => {
            const sim = new Chess(afterRef.fen());
            sim.move(m);
            return !sim.isAttacked(m.to, oppColor);
          });
          if (safeEscapes.length === 0) {
            tags.push('trapped-piece');
            parts.push(`After ${moveLabel}, ${oppRefLabel} attacks your ${PIECE_NAMES[piece]} on ${to} and it has no safe square left — it gets trapped.`);
          } else {
            tags.push('exposed-piece');
            parts.push(`${moveLabel} lets ${oppRefLabel} attack your ${PIECE_NAMES[piece]} with tempo and take over the initiative.`);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  // 4. Check if the engine's best move was a winning capture or check that we missed
  if (bestUci && bestUci.length >= 4 && parts.length === 0) {
    try {
      const testBest = new Chess(fenBefore);
      const bm = testBest.move({
        from: bestUci.slice(0, 2),
        to: bestUci.slice(2, 4),
        promotion: bestUci.length > 4 ? bestUci[4] : undefined
      });
      if (bm && bm.captured) {
        tags.push('missed-tactic');
        parts.push(`You missed a strong capture: ${bestLabel} wins the ${PIECE_NAMES[bm.captured]} on ${bm.to} cleanly.`);
      } else if (bm && bm.san.includes('+')) {
        tags.push('missed-tactic');
        parts.push(`${bestLabel} delivered an important check that kept the pressure on.`);
      }
    } catch {
      // ignore
    }
  }

  // 5. Fallback clear positional explanation
  if (parts.length === 0) {
    tags.push('positional');
    const refText = refutationMove
      ? ` It allows ${color === 'w' ? `${moveNumber}...` : `${moveNumber + 1}.`}${refutationMove.san}.`
      : '';
    parts.push(`${moveLabel} gives up significant ground (${Math.round(winDrop)}% win-chance drop).${refText}`);
  }

  // 6. Always recommend the engine's better move
  if (bestLabel && !parts.join(' ').includes(bestLabel)) {
    parts.push(`${bestLabel} was the stronger choice here.`);
  }

  // 7. Time management observation
  if (timeSpent !== null && timeSpent <= 10 && clockAfter !== null && clockAfter >= 120 && (classification === 'mistake' || classification === 'blunder')) {
    tags.push('rushed-move');
    parts.push(`You spent only ${formatSpent(timeSpent)} on this move with ${formatClock(clockAfter)} still on your clock — slow down for 15 seconds on forcing turns.`);
  }

  const headlineMap = {
    inaccuracy: `Inaccuracy: ${moveLabel}`,
    mistake: `Mistake: ${moveLabel}`,
    blunder: `Big turning point: ${moveLabel}`
  };

  return {
    headline: headlineMap[classification] || moveLabel,
    body: parts.join(' '),
    tags
  };
}

/**
 * Analyze a full game using StockfishEngine.
 * Calls `onProgress(donePlies, totalPlies, statusText)` during evaluation.
 */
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

  // Build FEN list for every ply (0 = startpos, i+1 = after move i)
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

    // Check if terminal position (checkmate / stalemate)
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
      evals.push({
        whiteCp: 0,
        whiteMate: null,
        bestMove: '',
        pv: [],
        depth
      });
    } else {
      const res = await engine.analyze(fens[i], { depth });
      evals.push(res);
    }
  }

  if (onProgress) {
    onProgress(totalPositions, totalPositions, 'Building coaching notes...');
  }

  const moves = [];
  const whiteAccs = [];
  const blackAccs = [];
  const counts = {
    w: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
  };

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

    const playedUci = `${m.from}${m.to}${m.promotion || ''}`;
    const isBest = Boolean(before.bestMove && before.bestMove === playedUci);
    const bestWasMate = before.whiteMate !== null && ((color === 'w' && before.whiteMate > 0) || (color === 'b' && before.whiteMate < 0));
    const playedMissedMate = bestWasMate && !(after.whiteMate !== null && ((color === 'w' && after.whiteMate > 0) || (color === 'b' && after.whiteMate < 0)));

    const classification = classifyMove(winDrop, isBest, bestWasMate, playedMissedMate);
    const accuracy = winDropToAccuracy(winDrop);
    if (color === 'w') whiteAccs.push(accuracy);
    else blackAccs.push(accuracy);
    counts[color][classification]++;

    const bestSan = before.bestMove ? uciToSan(fens[i], before.bestMove) : '';
    const entry = {
      ply: i + 1,
      moveNumber,
      color,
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
      accuracy,
      classification,
      bestUci: before.bestMove || '',
      bestSan,
      pvBest: before.pv || [],
      pvAfterPlayed: after.pv || [],
      clockAfter: clocks[i] ?? null,
      timeSpent: spent[i] ?? null
    };

    entry.coach = generateCoachNote(entry, moves[i - 1] || null);
    moves.push(entry);
  }

  const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0);
  const whiteAccuracy = avg(whiteAccs);
  const blackAccuracy = avg(blackAccs);

  // Pick key turning points for the USER's side (sorted by ply)
  const userMoves = moves.filter((m) => m.color === game.userColor);
  const keyMoments = userMoves
    .filter((m) => m.classification === 'blunder' || m.classification === 'mistake' || (m.classification === 'inaccuracy' && m.winDrop >= 10))
    .sort((a, b) => b.winDrop - a.winDrop)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply);

  // If the user played a super clean game, still include top 3 moments to review
  const walkthroughMoments = keyMoments.length
    ? keyMoments
    : userMoves.slice().sort((a, b) => b.winDrop - a.winDrop).slice(0, 3).sort((a, b) => a.ply - b.ply);

  // Summarize game-level habits & time usage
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
    (m) => (m.classification === 'mistake' || m.classification === 'blunder') && m.timeSpent !== null && m.timeSpent <= 10
  ).length;
  const avgMoveTime = mySpent.length ? mySpent.reduce((a, b) => a + b, 0) / mySpent.length : null;

  const summary = {
    game,
    depth,
    startFen: fens[0],
    startEval: evals[0],
    moves,
    whiteAccuracy,
    blackAccuracy,
    counts,
    walkthroughMoments,
    myTagCounts,
    timeStats: {
      baseSec,
      endClock,
      avgMoveTime,
      rushedMistakes
    },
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
    // ignore storage quota errors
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

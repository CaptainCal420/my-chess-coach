// My Chess Coach — Main UI Controller
import { Chess } from './vendor/chess.js';
import { PIECE_SVG } from './pieces.js';
import { StockfishEngine } from './engine.js';
import {
  fetchChessComGames,
  parsePastedInput,
  analyzeGame,
  cpToWinPct,
  formatScore,
  formatClock,
  formatSpent,
  pvToSanList,
  getAggregatePatterns
} from './coach.js';

const USER_STORAGE_KEY = 'my_chess_coach_username';

const state = {
  username: localStorage.getItem(USER_STORAGE_KEY) || 'mattthesecond69',
  games: [],
  currentGame: null,
  analysis: null,
  ply: 0, // 0 = startpos, 1..N = after move N
  flipped: false,
  selectedSquare: null,
  hintSquare: null,
  activeTab: 'walkthrough',
  voiceEnabled: true,
  activeAudio: null,

  // Walkthrough & Practice interactive state
  wtIndex: 0,
  wtResolved: false,
  wtLineSteps: [],
  wtLineIndex: -1, // -1 = not viewing PV line
  freeBrowse: false, // true whenever user scrubs/steps through full game moves
  playTimer: null,
  narrating: false,
  narrationToken: 0,
  currentGameIndex: 0,

  drillIndex: 0,
  drillSolved: new Set(),
  drillResolved: false,
  customBoardFen: null, // overrides analysis ply FEN when testing moves or playing better line
  customArrows: [],

  abortController: null
};

const engine = new StockfishEngine('./vendor/stockfish.js');

// DOM refs
const el = {
  usernameInput: document.getElementById('usernameInput'),
  depthSelect: document.getElementById('depthSelect'),
  reviewLatestBtn: document.getElementById('reviewLatestBtn'),
  gamesCountLabel: document.getElementById('gamesCountLabel'),
  prevGameBtn: document.getElementById('prevGameBtn'),
  nextGameBtn: document.getElementById('nextGameBtn'),
  gameSelect: document.getElementById('gameSelect'),
  voiceToggleBtn: document.getElementById('voiceToggleBtn'),
  statusBanner: document.getElementById('statusBanner'),
  statusText: document.getElementById('statusText'),
  statusPct: document.getElementById('statusPct'),
  progressFill: document.getElementById('progressFill'),
  errorBanner: document.getElementById('errorBanner'),
  errorMessage: document.getElementById('errorMessage'),
  openPasteFromErrorBtn: document.getElementById('openPasteFromErrorBtn'),

  topDot: document.getElementById('topDot'),
  topPlayerName: document.getElementById('topPlayerName'),
  topPlayerRating: document.getElementById('topPlayerRating'),
  topPlayerClock: document.getElementById('topPlayerClock'),
  bottomDot: document.getElementById('bottomDot'),
  bottomPlayerName: document.getElementById('bottomPlayerName'),
  bottomPlayerRating: document.getElementById('bottomPlayerRating'),
  bottomPlayerClock: document.getElementById('bottomPlayerClock'),

  evalFillWhite: document.getElementById('evalFillWhite'),
  evalScoreLabel: document.getElementById('evalScoreLabel'),
  chessboard: document.getElementById('chessboard'),
  boardWrap: document.getElementById('boardWrap'),
  arrowLayer: document.getElementById('arrowLayer'),
  btnFirst: document.getElementById('btnFirst'),
  btnPrev: document.getElementById('btnPrev'),
  btnPlay: document.getElementById('btnPlay'),
  btnNext: document.getElementById('btnNext'),
  btnLast: document.getElementById('btnLast'),
  btnNarrate: document.getElementById('btnNarrate'),
  btnStopNarration: document.getElementById('btnStopNarration'),
  narrationBanner: document.getElementById('narrationBanner'),
  narrationAvatar: document.getElementById('narrationAvatar'),
  narrationKicker: document.getElementById('narrationKicker'),
  narrationLine: document.getElementById('narrationLine'),
  btnFlip: document.getElementById('btnFlip'),
  moveSlider: document.getElementById('moveSlider'),
  moveCounterLabel: document.getElementById('moveCounterLabel'),
  chessComLink: document.getElementById('chessComLink'),
  evalGraph: document.getElementById('evalGraph'),

  resultPill: document.getElementById('resultPill'),
  gameTitle: document.getElementById('gameTitle'),
  gameMeta: document.getElementById('gameMeta'),
  whiteAccLabel: document.getElementById('whiteAccLabel'),
  whiteAccVal: document.getElementById('whiteAccVal'),
  whiteCounts: document.getElementById('whiteCounts'),
  blackAccLabel: document.getElementById('blackAccLabel'),
  blackAccVal: document.getElementById('blackAccVal'),
  blackCounts: document.getElementById('blackCounts'),

  wtStepLabel: document.getElementById('wtStepLabel'),
  wtHeadline: document.getElementById('wtHeadline'),
  wtPrompt: document.getElementById('wtPrompt'),
  wtFeedback: document.getElementById('wtFeedback'),
  calicoAvatar: document.getElementById('calicoAvatar'),
  wtSpeakTipBtn: document.getElementById('wtSpeakTipBtn'),
  wtHintBtn: document.getElementById('wtHintBtn'),
  wtRevealBtn: document.getElementById('wtRevealBtn'),
  wtPlayLineBtn: document.getElementById('wtPlayLineBtn'),
  wtReturnLineBtn: document.getElementById('wtReturnLineBtn'),
  wtPrevMomentBtn: document.getElementById('wtPrevMomentBtn'),
  wtNextMomentBtn: document.getElementById('wtNextMomentBtn'),
  wtLineBar: document.getElementById('wtLineBar'),

  moveBadge: document.getElementById('moveBadge'),
  moveNoteTitle: document.getElementById('moveNoteTitle'),
  moveTimeTag: document.getElementById('moveTimeTag'),
  moveSpeakTipBtn: document.getElementById('moveSpeakTipBtn'),
  moveNoteBody: document.getElementById('moveNoteBody'),
  moveListWrap: document.getElementById('moveListWrap'),

  drillCounter: document.getElementById('drillCounter'),
  drillTitle: document.getElementById('drillTitle'),
  drillScore: document.getElementById('drillScore'),
  drillPrompt: document.getElementById('drillPrompt'),
  drillFeedback: document.getElementById('drillFeedback'),
  drillHintBtn: document.getElementById('drillHintBtn'),
  drillSolutionBtn: document.getElementById('drillSolutionBtn'),
  drillRetryBtn: document.getElementById('drillRetryBtn'),
  drillNextBtn: document.getElementById('drillNextBtn'),
  drillPills: document.getElementById('drillPills'),

  habitsList: document.getElementById('habitsList'),
  strengthsList: document.getElementById('strengthsList'),
  patternsSummary: document.getElementById('patternsSummary'),
  gamesSearchInput: document.getElementById('gamesSearchInput'),
  gamesFilterCount: document.getElementById('gamesFilterCount'),
  allGamesList: document.getElementById('allGamesList'),

  backupDrawer: document.getElementById('backupDrawer'),
  manualArchiveLink: document.getElementById('manualArchiveLink'),
  pasteInput: document.getElementById('pasteInput'),
  reviewPastedBtn: document.getElementById('reviewPastedBtn')
};

const TAG_TO_CLIP = {
  'f7-attack': 'tip_f7_attack',
  'trapped-piece': 'tip_trapped_piece',
  'hung-piece': 'tip_hung_piece',
  'ignored-threat': 'tip_ignored_threat',
  'rushed-move': 'tip_rushed_move',
  'missed-tactic': 'tip_missed_tactic',
  'missed-mate': 'tip_missed_mate',
  'king-safety': 'tip_king_safety',
  'exposed-piece': 'tip_exposed_piece',
  'positional': 'tip_positional'
};

function stopCalicoAudio() {
  if (state.activeAudio) {
    try {
      state.activeAudio.pause();
      state.activeAudio.currentTime = 0;
    } catch {
      // ignore
    }
    state.activeAudio = null;
  }
  if (el.calicoAvatar) el.calicoAvatar.classList.remove('speaking');
  if (el.narrationAvatar) el.narrationAvatar.classList.remove('speaking');
}

function playCalicoClip(clipKey, { force = false } = {}) {
  if ((!state.voiceEnabled && !force) || !clipKey) return Promise.resolve();
  stopCalicoAudio();
  return new Promise((resolve) => {
    try {
      const audio = new Audio(`./audio/calico/${clipKey}.mp3`);
      state.activeAudio = audio;
      if (el.calicoAvatar) el.calicoAvatar.classList.add('speaking');
      if (el.narrationAvatar) el.narrationAvatar.classList.add('speaking');
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (state.activeAudio === audio) {
          state.activeAudio = null;
          if (el.calicoAvatar) el.calicoAvatar.classList.remove('speaking');
          if (el.narrationAvatar) el.narrationAvatar.classList.remove('speaking');
        }
        resolve();
      };
      audio.addEventListener('ended', done);
      audio.addEventListener('pause', done);
      audio.addEventListener('error', done);
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(done);
      }
    } catch {
      resolve();
    }
  });
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function getClipForMove(m) {
  if (!m) return 'tip_positional';
  if (m.san && m.san.includes('#')) return 'checkmate';
  if (m.san === 'O-O' || m.san === 'O-O-O') return 'castle';
  if (m.coach?.tags?.length) {
    for (const tag of m.coach.tags) {
      if (TAG_TO_CLIP[tag]) return TAG_TO_CLIP[tag];
    }
  }
  if (m.classification === 'blunder') return 'blunder';
  if (m.classification === 'mistake') return 'mistake';
  if (m.classification === 'best' || m.classification === 'excellent') return 'best';
  return 'tip_positional';
}

function showStatus(text, pct = 0) {
  el.statusBanner.classList.remove('hidden');
  el.statusText.textContent = text;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  el.statusPct.textContent = `${clamped}%`;
  el.progressFill.style.width = `${clamped}%`;
}

function hideStatus() {
  el.statusBanner.classList.add('hidden');
}

function showError(msg) {
  el.errorMessage.textContent = msg;
  el.errorBanner.classList.remove('hidden');
}

function hideError() {
  el.errorBanner.classList.add('hidden');
}

function getDisplayFen() {
  if (state.customBoardFen) return state.customBoardFen;
  if (!state.analysis) return new Chess().fen();
  if (state.ply === 0) return state.analysis.startFen;
  return state.analysis.moves[state.ply - 1]?.fenAfter || state.analysis.startFen;
}

function isInteractiveMode() {
  if (!state.analysis) return false;
  if (state.freeBrowse) return false;
  if (state.wtLineIndex >= 0) return false;
  if (state.activeTab === 'walkthrough' && !state.wtResolved && state.analysis.walkthroughMoments.length > 0) {
    return true;
  }
  if (state.activeTab === 'practice' && !state.drillResolved && state.analysis.walkthroughMoments.length > 0) {
    return true;
  }
  return false;
}

function stopAutoPlay() {
  if (state.playTimer) {
    clearInterval(state.playTimer);
    state.playTimer = null;
    if (el.btnPlay) el.btnPlay.textContent = '▶';
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stopNarration() {
  if (!state.narrating) return;
  state.narrating = false;
  state.narrationToken++;
  stopCalicoAudio();
  if (el.btnNarrate) {
    el.btnNarrate.classList.remove('active');
    el.btnNarrate.textContent = '🎙️ Narrate Game';
  }
  if (el.narrationBanner) {
    el.narrationBanner.classList.add('hidden');
  }
}

async function startNarration() {
  if (!state.analysis) return;
  if (state.narrating) {
    stopNarration();
    return;
  }

  stopAutoPlay();
  state.narrating = true;
  const token = ++state.narrationToken;

  // Ensure Calico voice is active when user explicitly clicks Narrate Game
  if (!state.voiceEnabled) {
    state.voiceEnabled = true;
    el.voiceToggleBtn.setAttribute('aria-pressed', 'true');
    el.voiceToggleBtn.textContent = '🔊 Calico Voice';
  }

  el.btnNarrate.classList.add('active');
  el.btnNarrate.textContent = '⏹ Stop Narration';
  el.narrationBanner.classList.remove('hidden');

  const moves = state.analysis.moves;
  const userColor = state.analysis.game.userColor;
  let lastClip = '';
  let lastSpokenPly = -10;
  let praisedCastle = false;

  // Step 0: Start of game intro
  jumpToPly(0, { keepPlaying: true, keepNarrating: true });
  el.narrationKicker.textContent = `Captain Calico • Game Intro`;
  el.narrationLine.textContent = `Watching ${state.analysis.game.whiteUser} vs ${state.analysis.game.blackUser} — sit back and listen as we sail through every move.`;
  const introClip = state.analysis.game.outcome === 'win'
    ? 'intro_win'
    : (state.analysis.game.outcome === 'loss' ? 'intro_loss' : 'intro_draw');
  await playCalicoClip(introClip, { force: true });
  if (token !== state.narrationToken) return;
  await sleep(450);

  for (let i = 0; i < moves.length; i++) {
    if (token !== state.narrationToken) return;
    const m = moves[i];
    const ply = i + 1;
    jumpToPly(ply, { keepPlaying: true, keepNarrating: true });

    const moveLabel = `${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san}`;
    el.narrationKicker.textContent = `Move ${m.moveNumber} • ${moveLabel} (${m.classification})`;
    el.narrationLine.textContent = m.coach.body;

    // Decide whether Captain Calico pauses to voice advice on this move
    let clipToPlay = null;
    const isMine = m.color === userColor;
    const isCheckmate = Boolean(m.san && m.san.includes('#'));

    if (isCheckmate) {
      clipToPlay = 'checkmate';
    } else if (isMine && !praisedCastle && (m.san === 'O-O' || m.san === 'O-O-O')) {
      praisedCastle = true;
      clipToPlay = 'castle';
    } else if (isMine && (m.classification === 'blunder' || m.classification === 'mistake' || (m.classification === 'inaccuracy' && m.winDrop >= 12))) {
      let candidate = getClipForMove(m);
      if (candidate === lastClip) {
        candidate = m.classification === 'blunder' ? 'blunder' : 'mistake';
      }
      clipToPlay = candidate;
    } else if (isMine && m.classification === 'best' && m.captured && (ply - lastSpokenPly >= 10)) {
      clipToPlay = 'best';
    }

    if (clipToPlay) {
      lastClip = clipToPlay;
      lastSpokenPly = ply;
      await playCalicoClip(clipToPlay, { force: true });
      if (token !== state.narrationToken) return;
      await sleep(750);
    } else {
      await sleep(780);
    }
  }

  if (token !== state.narrationToken) return;
  el.narrationKicker.textContent = 'Captain Calico • Narration Complete';
  el.narrationLine.textContent = `That's the full game! Check the Plan tab for your 3 habits or replay any turning point in Drills.`;
  state.narrating = false;
  el.btnNarrate.classList.remove('active');
  el.btnNarrate.textContent = '🎙️ Narrate Game';
}

function toggleAutoPlay() {
  if (!state.analysis) return;
  if (state.playTimer) {
    stopAutoPlay();
    return;
  }
  if (state.ply >= state.analysis.moves.length) {
    jumpToPly(0);
  }
  el.btnPlay.textContent = '⏸';
  state.playTimer = setInterval(() => {
    if (!state.analysis || state.ply >= state.analysis.moves.length) {
      stopAutoPlay();
      return;
    }
    jumpToPly(state.ply + 1, { keepPlaying: true });
  }, 650);
}

function renderBoard() {
  const fen = getDisplayFen();
  const chess = new Chess(fen);
  const board = chess.board();
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  // Determine last move squares
  let lastFrom = null;
  let lastTo = null;
  if (!state.customBoardFen && state.analysis && state.ply > 0) {
    const m = state.analysis.moves[state.ply - 1];
    if (m) {
      lastFrom = m.from;
      lastTo = m.to;
    }
  } else if (state.wtLineIndex >= 0 && state.wtLineSteps[state.wtLineIndex]) {
    const step = state.wtLineSteps[state.wtLineIndex];
    lastFrom = step.from;
    lastTo = step.to;
  }

  // Legal destinations if a piece is selected
  const legalTargets = new Map();
  if (state.selectedSquare && isInteractiveMode()) {
    const legals = chess.moves({ square: state.selectedSquare, verbose: true });
    for (const lm of legals) {
      legalTargets.set(lm.to, Boolean(lm.captured));
    }
  }

  el.chessboard.innerHTML = '';
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const rankIndex = state.flipped ? 7 - rIdx : rIdx; // 0 = rank 8, 7 = rank 1
    for (let fIdx = 0; fIdx < 8; fIdx++) {
      const fileIndex = state.flipped ? 7 - fIdx : fIdx;
      const sqName = `${files[fileIndex]}${8 - rankIndex}`;
      const isLight = (rankIndex + fileIndex) % 2 === 0;

      const sqDiv = document.createElement('div');
      sqDiv.className = `square ${isLight ? 'light' : 'dark'}`;
      sqDiv.dataset.square = sqName;

      if (sqName === lastFrom || sqName === lastTo) sqDiv.classList.add('last-move');
      if (sqName === state.selectedSquare) sqDiv.classList.add('selected');
      if (sqName === state.hintSquare) sqDiv.classList.add('hint-sq');

      if (legalTargets.has(sqName)) {
        sqDiv.classList.add(legalTargets.get(sqName) ? 'legal-capture' : 'legal-dot');
      }

      if (fIdx === 0) {
        const rk = document.createElement('span');
        rk.className = 'coord-rank';
        rk.textContent = String(8 - rankIndex);
        sqDiv.appendChild(rk);
      }
      if (rIdx === 7) {
        const fl = document.createElement('span');
        fl.className = 'coord-file';
        fl.textContent = files[fileIndex];
        sqDiv.appendChild(fl);
      }

      const pieceObj = board[rankIndex][fileIndex];
      if (pieceObj) {
        const key = `${pieceObj.color}${pieceObj.type}`;
        const pDiv = document.createElement('div');
        pDiv.className = 'piece';
        pDiv.innerHTML = PIECE_SVG[key] || '';
        sqDiv.appendChild(pDiv);
      }

      sqDiv.addEventListener('click', () => handleSquareClick(sqName));
      el.chessboard.appendChild(sqDiv);
    }
  }

  renderArrows();
  renderEvalBar();
  renderPlayerStrips();
}

function squareToCoords(sq) {
  const file = sq.charCodeAt(0) - 97; // 0..7
  const rank = 8 - Number(sq[1]); // 0..7 (0=rank8)
  const col = state.flipped ? 7 - file : file;
  const row = state.flipped ? 7 - rank : rank;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function renderArrows() {
  const arrows = [];
  if (state.customArrows.length > 0) {
    arrows.push(...state.customArrows);
  } else if (state.analysis && state.ply > 0 && !isInteractiveMode()) {
    const m = state.analysis.moves[state.ply - 1];
    if (m) {
      if ((m.classification === 'blunder' || m.classification === 'mistake') && (m.from !== m.bestUci?.slice(0, 2) || m.to !== m.bestUci?.slice(2, 4))) {
        arrows.push({ from: m.from, to: m.to, color: '#ef4444' });
      }
      if (m.bestUci && m.bestUci.length >= 4) {
        arrows.push({ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), color: '#22c55e' });
      }
    }
  }

  if (!arrows.length) {
    el.arrowLayer.innerHTML = '';
    return;
  }

  const defs = `
    <defs>
      <marker id="ah-green" markerWidth="4.2" markerHeight="4.2" refX="2.8" refY="2.1" orient="auto">
        <path d="M0,0 L4.2,2.1 L0,4.2 z" fill="#22c55e" />
      </marker>
      <marker id="ah-red" markerWidth="4.2" markerHeight="4.2" refX="2.8" refY="2.1" orient="auto">
        <path d="M0,0 L4.2,2.1 L0,4.2 z" fill="#ef4444" />
      </marker>
      <marker id="ah-blue" markerWidth="4.2" markerHeight="4.2" refX="2.8" refY="2.1" orient="auto">
        <path d="M0,0 L4.2,2.1 L0,4.2 z" fill="#38bdf8" />
      </marker>
    </defs>
  `;

  const lines = arrows.map((a) => {
    const p1 = squareToCoords(a.from);
    const p2 = squareToCoords(a.to);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const shrink = 20;
    const x2 = p2.x - (dx / len) * shrink;
    const y2 = p2.y - (dy / len) * shrink;
    const marker = a.color === '#ef4444' ? 'ah-red' : (a.color === '#38bdf8' ? 'ah-blue' : 'ah-green');
    return `<line x1="${p1.x}" y1="${p1.y}" x2="${x2}" y2="${y2}" stroke="${a.color}" stroke-width="14" stroke-linecap="round" opacity="0.82" marker-end="url(#${marker})" />`;
  });

  el.arrowLayer.innerHTML = defs + lines.join('');
}

function renderEvalBar() {
  if (!state.analysis) {
    el.evalFillWhite.style.height = '50%';
    el.evalScoreLabel.textContent = '0.0';
    return;
  }

  let whiteCp = state.analysis.startEval.whiteCp;
  let whiteMate = state.analysis.startEval.whiteMate;
  if (state.ply > 0) {
    const m = state.analysis.moves[state.ply - 1];
    if (m) {
      whiteCp = m.whiteCpAfter;
      whiteMate = m.whiteMateAfter;
    }
  }

  const winWhite = cpToWinPct(whiteCp);
  const fillPct = state.flipped ? 100 - winWhite : winWhite;
  el.evalFillWhite.style.height = `${Math.max(4, Math.min(96, fillPct))}%`;
  el.evalFillWhite.style.background = state.flipped ? '#1f242c' : '#f1f5f9';
  el.evalFillWhite.parentElement.style.background = state.flipped ? '#f1f5f9' : '#1f242c';
  el.evalScoreLabel.textContent = formatScore(whiteCp, whiteMate);
}

function renderPlayerStrips() {
  if (!state.currentGame) return;
  const g = state.currentGame;
  const topColor = state.flipped ? 'w' : 'b';
  const botColor = state.flipped ? 'b' : 'w';

  el.topDot.className = `color-dot ${topColor === 'w' ? 'dot-white' : 'dot-black'}`;
  el.topPlayerName.textContent = topColor === 'w' ? g.whiteUser : g.blackUser;
  el.topPlayerRating.textContent = (topColor === 'w' ? g.whiteRating : g.blackRating) ? `(${topColor === 'w' ? g.whiteRating : g.blackRating})` : '';

  el.bottomDot.className = `color-dot ${botColor === 'w' ? 'dot-white' : 'dot-black'}`;
  el.bottomPlayerName.textContent = botColor === 'w' ? g.whiteUser : g.blackUser;
  el.bottomPlayerRating.textContent = (botColor === 'w' ? g.whiteRating : g.blackRating) ? `(${botColor === 'w' ? g.whiteRating : g.blackRating})` : '';

  // Find latest clock for white & black up to state.ply
  let wClock = state.analysis?.timeStats?.baseSec ?? null;
  let bClock = state.analysis?.timeStats?.baseSec ?? null;
  if (state.analysis) {
    for (let i = 0; i < state.ply; i++) {
      const m = state.analysis.moves[i];
      if (!m || m.clockAfter === null) continue;
      if (m.color === 'w') wClock = m.clockAfter;
      else bClock = m.clockAfter;
    }
  }

  el.topPlayerClock.textContent = formatClock(topColor === 'w' ? wClock : bClock);
  el.bottomPlayerClock.textContent = formatClock(botColor === 'w' ? wClock : bClock);
}

function renderEvalGraph() {
  const canvas = el.evalGraph;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Midline
  ctx.strokeStyle = 'rgba(148,163,184,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!state.analysis || !state.analysis.moves.length) return;
  const pts = [cpToWinPct(state.analysis.startEval.whiteCp), ...state.analysis.moves.map((m) => m.winWhiteAfter)];
  const n = pts.length - 1;

  // Area fill
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i <= n; i++) {
    const x = (i / Math.max(1, n)) * w;
    const y = h - (pts[i] / 100) * h;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(241, 245, 249, 0.16)';
  ctx.fill();

  // Line
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const x = (i / Math.max(1, n)) * w;
    const y = h - (pts[i] / 100) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Blunder & mistake markers
  for (const m of state.analysis.moves) {
    if (m.classification !== 'blunder' && m.classification !== 'mistake') continue;
    const x = (m.ply / Math.max(1, n)) * w;
    const y = h - (m.winWhiteAfter / 100) * h;
    ctx.beginPath();
    ctx.arc(x, y, m.classification === 'blunder' ? 4.2 : 3.2, 0, Math.PI * 2);
    ctx.fillStyle = m.classification === 'blunder' ? '#ef4444' : '#f59e0b';
    ctx.fill();
  }

  // Current ply cursor
  const curX = (state.ply / Math.max(1, n)) * w;
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(curX, 0);
  ctx.lineTo(curX, h);
  ctx.stroke();
}

function renderSummary() {
  const a = state.analysis;
  if (!a) return;
  const g = a.game;

  el.resultPill.className = `result-pill ${g.outcome}`;
  el.resultPill.textContent = g.outcome === 'win' ? 'Victory' : g.outcome === 'loss' ? 'Loss' : 'Draw';
  el.gameTitle.textContent = `${g.whiteUser} vs ${g.blackUser}`;

  const dateStr = new Date(g.endTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  el.gameMeta.textContent = `${g.timeClass.toUpperCase()} (${g.timeControl || 'standard'}) • ${dateStr} • ${a.moves.length} plies • Stockfish depth ${a.depth}`;

  el.whiteAccLabel.textContent = `${g.whiteUser} (White)`;
  el.whiteAccVal.textContent = `${a.whiteAccuracy}%`;
  el.whiteCounts.textContent = `${a.counts.w.blunder} blunders • ${a.counts.w.mistake} mistakes • ${a.counts.w.inaccuracy} inac.`;

  el.blackAccLabel.textContent = `${g.blackUser} (Black)`;
  el.blackAccVal.textContent = `${a.blackAccuracy}%`;
  el.blackCounts.textContent = `${a.counts.b.blunder} blunders • ${a.counts.b.mistake} mistakes • ${a.counts.b.inaccuracy} inac.`;

  if (g.url) {
    el.chessComLink.href = g.url;
    el.chessComLink.classList.remove('hidden');
  } else {
    el.chessComLink.classList.add('hidden');
  }
}

function renderCurrentMoveNote() {
  if (!state.analysis) return;
  const total = state.analysis.moves.length;
  el.moveCounterLabel.textContent = `Move ${Math.ceil(state.ply / 2)} (${state.ply}/${total})`;

  if (state.ply === 0) {
    el.moveBadge.className = 'class-badge badge-best';
    el.moveBadge.textContent = 'Start';
    el.moveNoteTitle.textContent = 'Starting Position';
    el.moveTimeTag.textContent = '';
    el.moveNoteBody.textContent = 'Step through moves or use the Coach Walkthrough above to replay your biggest turning points.';
    return;
  }

  const m = state.analysis.moves[state.ply - 1];
  el.moveBadge.className = `class-badge badge-${m.classification}`;
  el.moveBadge.textContent = m.classification;
  el.moveNoteTitle.textContent = m.coach.headline;
  el.moveTimeTag.textContent = m.timeSpent !== null ? `⏱ ${formatSpent(m.timeSpent)}` : '';
  el.moveNoteBody.textContent = m.coach.body;
}

function renderMoveList() {
  if (!state.analysis) return;
  const moves = state.analysis.moves;
  let html = `<table class="movelist-table"><thead><tr><th>#</th><th>White</th><th>Black</th></tr></thead><tbody>`;

  for (let i = 0; i < moves.length; i += 2) {
    const num = Math.floor(i / 2) + 1;
    const w = moves[i];
    const b = moves[i + 1];
    html += `<tr><td class="muted">${num}.</td>${renderMoveCell(w)}${b ? renderMoveCell(b) : '<td></td>'}</tr>`;
  }
  html += `</tbody></table>`;
  el.moveListWrap.innerHTML = html;

  el.moveListWrap.querySelectorAll('.move-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      const ply = Number(cell.dataset.ply);
      jumpToPly(ply);
    });
  });
}

function renderMoveCell(m) {
  const sym = m.classification === 'blunder' ? '??' : m.classification === 'mistake' ? '?' : m.classification === 'inaccuracy' ? '?!' : m.classification === 'best' ? '★' : '';
  const active = state.ply === m.ply ? ' active' : '';
  return `<td class="move-cell${active}" data-ply="${m.ply}">
    <div class="move-cell-inner">
      <span><strong>${m.san}</strong> <span class="class-badge badge-${m.classification}">${sym || m.classification[0].toUpperCase()}</span></span>
      <span class="move-meta-sm">${formatScore(m.whiteCpAfter, m.whiteMateAfter)}</span>
    </div>
  </td>`;
}

function jumpToPly(ply, { keepPlaying = false, keepNarrating = false } = {}) {
  if (!state.analysis) return;
  if (!keepPlaying) stopAutoPlay();
  if (!keepNarrating) stopNarration();
  state.freeBrowse = true;
  state.ply = Math.max(0, Math.min(state.analysis.moves.length, ply));
  if (el.moveSlider) el.moveSlider.value = String(state.ply);
  state.customBoardFen = null;
  state.customArrows = [];
  state.selectedSquare = null;
  state.hintSquare = null;
  state.wtLineIndex = -1;
  el.wtLineBar.classList.add('hidden');
  el.wtReturnLineBtn.classList.add('hidden');

  renderBoard();
  renderEvalGraph();
  renderCurrentMoveNote();
  highlightActiveMoveRow();

  if (!keepPlaying && !keepNarrating && state.ply > 0) {
    const curM = state.analysis.moves[state.ply - 1];
    if (curM && curM.san && curM.san.includes('#')) {
      playCalicoClip('checkmate');
    }
  }
}

function highlightActiveMoveRow() {
  el.moveListWrap.querySelectorAll('.move-cell').forEach((cell) => {
    const isAct = Number(cell.dataset.ply) === state.ply;
    cell.classList.toggle('active', isAct);
    if (isAct && state.activeTab === 'moves') {
      cell.scrollIntoView({ block: 'nearest' });
    }
  });
}

// --- Coached Walkthrough ---
function loadWalkthroughMoment(idx) {
  if (!state.analysis) return;
  const moments = state.analysis.walkthroughMoments;
  if (!moments.length) {
    el.wtStepLabel.textContent = 'Clean Game';
    el.wtHeadline.textContent = 'No major mistakes found!';
    el.wtPrompt.textContent = 'You played a very steady game. Browse the Move List to check any position.';
    return;
  }

  state.wtIndex = Math.max(0, Math.min(moments.length - 1, idx));
  const m = moments[state.wtIndex];
  stopAutoPlay();
  state.freeBrowse = false;
  state.wtResolved = false;
  state.wtLineIndex = -1;
  state.wtLineSteps = [];
  state.customBoardFen = null;
  state.customArrows = [];
  state.selectedSquare = null;
  state.hintSquare = null;

  // Position right BEFORE the user's move
  state.ply = m.ply - 1;
  if (el.moveSlider) el.moveSlider.value = String(state.ply);

  el.wtStepLabel.textContent = `Turning Point ${state.wtIndex + 1} of ${moments.length} • Move ${m.moveNumber}`;
  el.wtHeadline.textContent = `What would you play instead of ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san}?`;
  const clockNote = m.timeSpent !== null ? ` (you spent ${formatSpent(m.timeSpent)} here)` : '';
  el.wtPrompt.textContent = `In the game you played ${m.san}${clockNote}, which was a ${m.classification}. Click a piece on the board to try a better move — Stockfish 19 will grade whatever legal move you pick.`;

  el.wtFeedback.className = 'feedback-box hidden';
  el.wtSpeakTipBtn.disabled = false;
  el.wtHintBtn.disabled = false;
  el.wtRevealBtn.disabled = false;
  el.wtPlayLineBtn.classList.add('hidden');
  el.wtReturnLineBtn.classList.add('hidden');
  el.wtLineBar.classList.add('hidden');
  el.wtPrevMomentBtn.disabled = state.wtIndex === 0;
  el.wtNextMomentBtn.disabled = state.wtIndex >= moments.length - 1;

  renderBoard();
  renderEvalGraph();
  renderCurrentMoveNote();
  playCalicoClip(pickRandom(['prompt_1', 'prompt_2', 'prompt_3']));
}

function revealWalkthroughMoment(customIntro = null, boxClass = 'warn', clipOverride = null) {
  const m = state.analysis.walkthroughMoments[state.wtIndex];
  if (!m) return;
  state.wtResolved = true;
  state.selectedSquare = null;
  state.hintSquare = null;

  const bestArrows = [{ from: m.from, to: m.to, color: '#ef4444' }];
  if (m.bestUci && m.bestUci.length >= 4) {
    bestArrows.push({ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), color: '#22c55e' });
  }
  state.customArrows = bestArrows;

  const text = `${customIntro ? `${customIntro} ` : ''}${m.coach.body}`;
  el.wtFeedback.className = `feedback-box ${boxClass}`;
  el.wtFeedback.textContent = text;
  el.wtPlayLineBtn.classList.toggle('hidden', !m.pvBest || m.pvBest.length === 0);

  renderBoard();
  playCalicoClip(clipOverride || getClipForMove(m));
}

function startBetterLine() {
  const m = state.analysis.walkthroughMoments[state.wtIndex];
  if (!m || !m.pvBest.length) return;
  state.wtLineSteps = pvToSanList(m.fenBefore, m.pvBest, 6);
  if (!state.wtLineSteps.length) return;

  state.wtLineIndex = 0;
  showBetterLineStep(0);
}

function showBetterLineStep(idx) {
  if (!state.wtLineSteps.length) return;
  state.wtLineIndex = Math.max(0, Math.min(state.wtLineSteps.length - 1, idx));
  const step = state.wtLineSteps[state.wtLineIndex];
  state.customBoardFen = step.fen;
  state.customArrows = [{ from: step.from, to: step.to, color: '#22c55e' }];

  el.wtReturnLineBtn.classList.remove('hidden');
  el.wtLineBar.classList.remove('hidden');
  el.wtLineBar.innerHTML = `<span class="muted" style="font-size:0.78rem">Better line:</span>` +
    state.wtLineSteps.map((s, i) => `<button class="line-chip${i === state.wtLineIndex ? ' active' : ''}" data-step="${i}">${s.san}</button>`).join('');

  el.wtLineBar.querySelectorAll('.line-chip').forEach((btn) => {
    btn.addEventListener('click', () => showBetterLineStep(Number(btn.dataset.step)));
  });

  renderBoard();
}

// --- Practice Drills ---
function renderDrillPills() {
  const moments = state.analysis?.walkthroughMoments || [];
  el.drillScore.textContent = `Solved: ${state.drillSolved.size} / ${moments.length}`;
  el.drillPills.innerHTML = moments.map((m, i) => {
    const cls = `drill-pill${i === state.drillIndex ? ' active' : ''}${state.drillSolved.has(i) ? ' solved' : ''}`;
    return `<button class="${cls}" data-drill="${i}">#${i + 1} (Move ${m.moveNumber})</button>`;
  }).join('');

  el.drillPills.querySelectorAll('.drill-pill').forEach((btn) => {
    btn.addEventListener('click', () => loadDrill(Number(btn.dataset.drill)));
  });
}

function loadDrill(idx) {
  const moments = state.analysis?.walkthroughMoments || [];
  if (!moments.length) return;
  state.drillIndex = Math.max(0, Math.min(moments.length - 1, idx));
  const m = moments[state.drillIndex];
  stopAutoPlay();
  state.freeBrowse = false;
  state.drillResolved = false;
  state.customBoardFen = null;
  state.customArrows = [];
  state.selectedSquare = null;
  state.hintSquare = null;
  state.ply = m.ply - 1;
  if (el.moveSlider) el.moveSlider.value = String(state.ply);

  el.drillCounter.textContent = `Practice Drill ${state.drillIndex + 1} of ${moments.length}`;
  el.drillTitle.textContent = `Move ${m.moveNumber} — Find the stronger move`;
  el.drillPrompt.textContent = `You played ${m.san} here in the game. Play any legal move on the board to test your idea against Stockfish 19.`;
  el.drillFeedback.className = 'feedback-box hidden';
  el.drillHintBtn.disabled = false;
  el.drillSolutionBtn.disabled = false;
  el.drillRetryBtn.classList.add('hidden');
  el.drillNextBtn.disabled = moments.length <= 1;

  renderDrillPills();
  renderBoard();
  renderEvalGraph();
}

// --- Board Click & Live Stockfish Move Grading ---
async function handleSquareClick(sqName) {
  if (!isInteractiveMode()) return;

  const fen = getDisplayFen();
  const chess = new Chess(fen);
  const targetTurn = chess.turn();

  // If a square is already selected, try making that move
  if (state.selectedSquare) {
    if (state.selectedSquare === sqName) {
      state.selectedSquare = null;
      renderBoard();
      return;
    }

    const legalMoves = chess.moves({ square: state.selectedSquare, verbose: true });
    const match = legalMoves.find((m) => m.to === sqName);
    if (match) {
      await evaluateUserAttempt(chess, match);
      return;
    }
  }

  // Otherwise select a piece belonging to the side to move
  const piece = chess.get(sqName);
  if (piece && piece.color === targetTurn) {
    state.selectedSquare = sqName;
    renderBoard();
  } else {
    state.selectedSquare = null;
    renderBoard();
  }
}

async function evaluateUserAttempt(chessBefore, moveObj) {
  const moments = state.analysis.walkthroughMoments;
  const moment = state.activeTab === 'walkthrough' ? moments[state.wtIndex] : moments[state.drillIndex];
  if (!moment) return;

  const fenBefore = chessBefore.fen();
  const playedUci = `${moveObj.from}${moveObj.to}${moveObj.promotion || ''}`;
  const afterBoard = new Chess(fenBefore);
  afterBoard.move({ from: moveObj.from, to: moveObj.to, promotion: moveObj.promotion || 'q' });

  state.selectedSquare = null;
  state.hintSquare = null;
  state.customBoardFen = afterBoard.fen();
  state.customArrows = [{ from: moveObj.from, to: moveObj.to, color: '#38bdf8' }];
  renderBoard();

  const feedbackEl = state.activeTab === 'walkthrough' ? el.wtFeedback : el.drillFeedback;
  feedbackEl.className = 'feedback-box';
  feedbackEl.textContent = `Checking ${moveObj.san} with Stockfish 19...`;

  // Compare with engine's best move directly or evaluate with Stockfish
  let isGreat = playedUci === moment.bestUci;
  let winDrop = 0;
  let oppReplySan = '';

  if (!isGreat) {
    const evalRes = await engine.analyze(afterBoard.fen(), { depth: 11 });
    const winBefore = moment.color === 'w' ? cpToWinPct(moment.whiteCpBefore) : 100 - cpToWinPct(moment.whiteCpBefore);
    const winAfter = moment.color === 'w' ? cpToWinPct(evalRes.whiteCp) : 100 - cpToWinPct(evalRes.whiteCp);
    winDrop = Math.max(0, winBefore - winAfter);
    if (winDrop <= 4.5) isGreat = true;
    if (evalRes.bestMove && evalRes.bestMove.length >= 4) {
      const oppBoard = new Chess(afterBoard.fen());
      try {
        const rep = oppBoard.move({
          from: evalRes.bestMove.slice(0, 2),
          to: evalRes.bestMove.slice(2, 4),
          promotion: evalRes.bestMove[4]
        });
        if (rep) oppReplySan = rep.san;
      } catch {
        // ignore
      }
    }
  }

  if (state.activeTab === 'walkthrough') {
    if (isGreat) {
      const msg = playedUci === moment.bestUci
        ? `Spot on! ${moveObj.san} is Stockfish's #1 choice here.`
        : `Nice find! ${moveObj.san} keeps you right in the game (Stockfish also likes ${moment.bestSan}).`;
      revealWalkthroughMoment(msg, 'good', pickRandom(['correct_1', 'correct_2', 'correct_3']));
    } else if (playedUci === moment.uci) {
      revealWalkthroughMoment(`That's the exact move played in the game (${moveObj.san}).`, 'bad', getClipForMove(moment));
    } else {
      const msg = `${moveObj.san} still loses ground (${Math.round(winDrop)}% win drop)${oppReplySan ? ` after ${oppReplySan}` : ''}.`;
      revealWalkthroughMoment(msg, 'warn', pickRandom(['wrong_1', 'wrong_2']));
    }
  } else {
    // Practice Drill mode
    if (isGreat) {
      state.drillSolved.add(state.drillIndex);
      state.drillResolved = true;
      state.customArrows = [{ from: moveObj.from, to: moveObj.to, color: '#22c55e' }];
      feedbackEl.className = 'feedback-box good';
      feedbackEl.textContent = `Solved! ${moveObj.san} is a winning/solid choice here. ${moment.coach.body}`;
      renderDrillPills();
      renderBoard();
      playCalicoClip(pickRandom(['correct_1', 'correct_2', 'correct_3']));
    } else {
      feedbackEl.className = 'feedback-box warn';
      feedbackEl.textContent = `Not quite — ${moveObj.san} drops ${Math.round(winDrop)}% win chance${oppReplySan ? ` (opponent plays ${oppReplySan})` : ''}. Try another move or click Hint.`;
      el.drillRetryBtn.classList.remove('hidden');
      // Snap back after a short beat or let user click Retry / try another piece immediately
      state.customBoardFen = null;
      state.customArrows = [{ from: moveObj.from, to: moveObj.to, color: '#ef4444' }];
      renderBoard();
      playCalicoClip(pickRandom(['wrong_1', 'wrong_2']));
    }
  }
}

// --- Coaching Plan & Patterns Tab ---
function renderPlanTab() {
  if (!state.analysis) return;
  const a = state.analysis;

  el.habitsList.innerHTML = a.habits.map((h, i) => `
    <div class="habit-item">
      <div class="habit-head">
        <strong>${i + 1}. ${h.title}</strong>
        <button class="btn btn-ghost btn-sm habit-speak-btn" data-clip="${TAG_TO_CLIP[h.tag] || 'tip_positional'}">🔊 Hear Tip</button>
      </div>
      <p>${h.desc}</p>
    </div>
  `).join('');

  el.habitsList.querySelectorAll('.habit-speak-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      playCalicoClip(btn.dataset.clip, { force: true });
    });
  });

  const strengthItems = [...a.strengths];
  if (a.timeStats.endClock !== null) {
    strengthItems.push(`Clock check: you finished with ${formatClock(a.timeStats.endClock)} left${a.timeStats.avgMoveTime ? ` (avg ${formatSpent(a.timeStats.avgMoveTime)}/move)` : ''}${a.timeStats.rushedMistakes ? `, with ${a.timeStats.rushedMistakes} rushed mistake(s) under 10s.` : '.'}`);
  }
  el.strengthsList.innerHTML = strengthItems.length
    ? strengthItems.map((s) => `<div class="habit-item"><p style="color:#dce6f5">${s}</p></div>`).join('')
    : `<div class="habit-item"><p>Review more moves to unlock clock and streak insights.</p></div>`;

  const patterns = getAggregatePatterns();
  const topPatterns = patterns.ranked.slice(0, 4);
  el.patternsSummary.innerHTML = `
    <div class="habit-item">
      <strong>${patterns.gamesReviewed} game${patterns.gamesReviewed === 1 ? '' : 's'} reviewed in this browser • Avg Accuracy: ${patterns.avgAccuracy}%</strong>
      <p>${topPatterns.length
        ? 'Most frequent themes: ' + topPatterns.map((p) => `${p.title} (${p.count}x)`).join(' • ')
        : 'Review a few games and your recurring mistake patterns will appear here automatically.'}</p>
    </div>
  `;
}

// --- Game Loading & Analysis Orchestration ---
async function loadGamesForUsername(username, autoAnalyzeFirst = true) {
  hideError();
  const clean = (username || '').trim();
  if (!clean) {
    showError('Enter your Chess.com username.');
    return;
  }

  state.username = clean;
  localStorage.setItem(USER_STORAGE_KEY, clean);
  el.manualArchiveLink.href = `https://api.chess.com/pub/player/${encodeURIComponent(clean.toLowerCase())}/games/archives`;

  showStatus(`Fetching finished games for ${clean} from Chess.com...`, 5);
  el.gameSelect.disabled = true;
  el.reviewLatestBtn.disabled = true;

  try {
    const games = await fetchChessComGames(clean, 500);
    state.games = games;
    state.currentGameIndex = 0;
    populateGameSelect(games);
    renderAllGamesList();
    if (autoAnalyzeFirst && games.length > 0) {
      await runAnalysis(games[0], 0);
    } else {
      hideStatus();
    }
  } catch (err) {
    hideStatus();
    showError(`Could not reach Chess.com: ${err.message}`);
  } finally {
    el.reviewLatestBtn.disabled = false;
  }
}

function updateGameNavButtons() {
  const n = state.games.length;
  el.prevGameBtn.disabled = n === 0 || state.currentGameIndex <= 0;
  el.nextGameBtn.disabled = n === 0 || state.currentGameIndex >= n - 1;
  el.gameSelect.value = String(state.currentGameIndex);
}

function populateGameSelect(games) {
  el.gamesCountLabel.textContent = `All Games (${games.length})`;
  el.gameSelect.innerHTML = '';
  games.forEach((g, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    const badge = g.outcome === 'win' ? 'W' : g.outcome === 'loss' ? 'L' : 'D';
    const dt = new Date(g.endTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const reason = g.endReason === 'checkmated' ? ' • Mate' : '';
    opt.textContent = `#${idx + 1} [${badge}] vs ${g.opponent} (${g.moveCount}m${reason}) • ${dt}`;
    el.gameSelect.appendChild(opt);
  });
  el.gameSelect.disabled = games.length === 0;
  updateGameNavButtons();
}

function renderAllGamesList() {
  const query = (el.gamesSearchInput?.value || '').trim().toLowerCase();
  const filtered = state.games
    .map((g, idx) => ({ g, idx }))
    .filter(({ g }) => !query || g.opponent.toLowerCase().includes(query) || (g.endReason || '').toLowerCase().includes(query));

  if (el.gamesFilterCount) {
    el.gamesFilterCount.textContent = `${filtered.length} / ${state.games.length} games`;
  }

  if (!filtered.length) {
    el.allGamesList.innerHTML = `<p class="muted pad">No matching games found.</p>`;
    return;
  }

  el.allGamesList.innerHTML = filtered.map(({ g, idx }) => {
    const dt = new Date(g.endTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const pillText = g.outcome === 'win' ? 'WIN' : g.outcome === 'loss' ? 'LOSS' : 'DRAW';
    const reasonText = g.endReason ? g.endReason.replace(/_/g, ' ') : '';
    const active = idx === state.currentGameIndex ? ' active' : '';
    return `<button class="game-row-btn${active}" data-game-idx="${idx}">
      <div class="game-row-left">
        <span class="result-pill ${g.outcome}">${pillText}</span>
        <div>
          <div class="game-row-title">#${idx + 1} vs ${g.opponent} ${g.opponentRating ? `(${g.opponentRating})` : ''}</div>
          <div class="game-row-sub">${g.userColor === 'w' ? 'White' : 'Black'} • ${g.moveCount} moves • ${reasonText} • ${dt}</div>
        </div>
      </div>
      <span class="btn btn-ghost btn-sm">Review →</span>
    </button>`;
  }).join('');

  el.allGamesList.querySelectorAll('.game-row-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.gameIdx);
      if (state.games[idx]) {
        runAnalysis(state.games[idx], idx);
      }
    });
  });
}

async function runAnalysis(game, gameIndex = null) {
  if (!game) return;
  stopAutoPlay();
  stopNarration();
  if (gameIndex !== null) {
    state.currentGameIndex = gameIndex;
  }
  updateGameNavButtons();
  renderAllGamesList();
  if (state.abortController) {
    state.abortController.abort();
  }
  state.abortController = new AbortController();
  const { signal } = state.abortController;

  hideError();
  state.currentGame = game;
  state.flipped = game.userColor === 'b';
  state.drillSolved = new Set();
  state.wtIndex = 0;
  state.drillIndex = 0;

  const depth = Number(el.depthSelect.value) || 12;
  showStatus('Loading Stockfish 19 WASM engine...', 4);

  try {
    const summary = await analyzeGame(game, engine, {
      depth,
      signal,
      onProgress: (done, total, text) => {
        const pct = total > 0 ? 5 + (done / total) * 95 : 10;
        showStatus(text, pct);
      }
    });

    state.analysis = summary;
    if (el.moveSlider) {
      el.moveSlider.max = String(summary.moves.length);
      el.moveSlider.value = '0';
    }
    hideStatus();
    renderSummary();
    renderMoveList();
    renderPlanTab();
    renderDrillPills();

    if (state.activeTab === 'practice') {
      loadDrill(0);
    } else if (state.activeTab === 'moves') {
      jumpToPly(summary.moves.length);
    } else {
      loadWalkthroughMoment(0);
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    hideStatus();
    showError(`Analysis failed: ${err.message}`);
  }
}

// --- Event Listeners ---
function bindEvents() {
  el.usernameInput.value = state.username;

  el.reviewLatestBtn.addEventListener('click', () => {
    loadGamesForUsername(el.usernameInput.value, true);
  });

  el.usernameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadGamesForUsername(el.usernameInput.value, true);
  });

  el.gameSelect.addEventListener('change', () => {
    const idx = Number(el.gameSelect.value);
    if (state.games[idx]) runAnalysis(state.games[idx], idx);
  });

  el.prevGameBtn.addEventListener('click', () => {
    if (state.currentGameIndex > 0) {
      runAnalysis(state.games[state.currentGameIndex - 1], state.currentGameIndex - 1);
    }
  });

  el.nextGameBtn.addEventListener('click', () => {
    if (state.currentGameIndex < state.games.length - 1) {
      runAnalysis(state.games[state.currentGameIndex + 1], state.currentGameIndex + 1);
    }
  });

  el.gamesSearchInput.addEventListener('input', renderAllGamesList);

  el.depthSelect.addEventListener('change', () => {
    if (state.currentGame) runAnalysis(state.currentGame, state.currentGameIndex);
  });

  el.voiceToggleBtn.addEventListener('click', () => {
    state.voiceEnabled = !state.voiceEnabled;
    el.voiceToggleBtn.setAttribute('aria-pressed', String(state.voiceEnabled));
    el.voiceToggleBtn.textContent = state.voiceEnabled ? '🔊 Calico Voice' : '🔇 Calico Muted';
    if (!state.voiceEnabled) {
      stopCalicoAudio();
    } else if (state.currentGame) {
      const introClip = state.currentGame.outcome === 'win' ? 'intro_win' : (state.currentGame.outcome === 'loss' ? 'intro_loss' : 'intro_draw');
      playCalicoClip(introClip, { force: true });
    }
  });

  el.wtSpeakTipBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.wtIndex];
    if (!m) return;
    playCalicoClip(getClipForMove(m), { force: true });
  });

  el.moveSpeakTipBtn.addEventListener('click', () => {
    if (!state.analysis) return;
    if (state.ply === 0) {
      const g = state.currentGame;
      playCalicoClip(g?.outcome === 'win' ? 'intro_win' : (g?.outcome === 'loss' ? 'intro_loss' : 'intro_draw'), { force: true });
      return;
    }
    const m = state.analysis.moves[state.ply - 1];
    playCalicoClip(getClipForMove(m), { force: true });
  });

  el.openPasteFromErrorBtn.addEventListener('click', () => {
    el.backupDrawer.open = true;
    el.pasteInput.focus();
  });

  el.reviewPastedBtn.addEventListener('click', async () => {
    try {
      hideError();
      const games = parsePastedInput(el.pasteInput.value, el.usernameInput.value);
      state.games = games;
      populateGameSelect(games);
      el.backupDrawer.open = false;
      await runAnalysis(games[0]);
    } catch (err) {
      showError(err.message);
    }
  });

  // Transport + Slider + Mouse-Wheel Scrolling + Narrate Game
  el.btnFirst.addEventListener('click', () => jumpToPly(0));
  el.btnPrev.addEventListener('click', () => jumpToPly(state.ply - 1));
  el.btnPlay.addEventListener('click', toggleAutoPlay);
  el.btnNext.addEventListener('click', () => jumpToPly(state.ply + 1));
  el.btnLast.addEventListener('click', () => state.analysis && jumpToPly(state.analysis.moves.length));
  el.btnNarrate.addEventListener('click', startNarration);
  el.btnStopNarration.addEventListener('click', stopNarration);
  el.btnFlip.addEventListener('click', () => {
    state.flipped = !state.flipped;
    renderBoard();
  });

  el.moveSlider.addEventListener('input', () => {
    jumpToPly(Number(el.moveSlider.value));
  });

  el.boardWrap.addEventListener('wheel', (e) => {
    if (!state.analysis) return;
    e.preventDefault();
    if (e.deltaY > 0) jumpToPly(state.ply + 1);
    else if (e.deltaY < 0) jumpToPly(state.ply - 1);
  }, { passive: false });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') jumpToPly(state.ply - 1);
    else if (e.key === 'ArrowRight') jumpToPly(state.ply + 1);
    else if (e.key === ' ') {
      e.preventDefault();
      toggleAutoPlay();
    }
    else if (e.key === 'Home') jumpToPly(0);
    else if (e.key === 'End' && state.analysis) jumpToPly(state.analysis.moves.length);
    else if (e.key.toLowerCase() === 'f') {
      state.flipped = !state.flipped;
      renderBoard();
    }
  });

  // Clickable Eval Graph
  el.evalGraph.addEventListener('click', (e) => {
    if (!state.analysis) return;
    const rect = el.evalGraph.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ply = Math.round(frac * state.analysis.moves.length);
    jumpToPly(ply);
  });

  // Tabs
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      state.activeTab = target;
      document.querySelectorAll('.tab').forEach((t) => {
        const isAct = t.dataset.tab === target;
        t.classList.toggle('active', isAct);
        t.setAttribute('aria-selected', String(isAct));
      });
      document.querySelectorAll('.tab-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.id === `tab-${target}`);
      });

      if (target === 'walkthrough' && state.analysis) {
        loadWalkthroughMoment(state.wtIndex);
      } else if (target === 'practice' && state.analysis) {
        loadDrill(state.drillIndex);
      } else {
        state.customBoardFen = null;
        state.customArrows = [];
        renderBoard();
      }
    });
  });

  // Walkthrough controls
  el.wtHintBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.wtIndex];
    if (!m || !m.bestUci) return;
    state.hintSquare = m.bestUci.slice(0, 2);
    renderBoard();
    playCalicoClip('hint');
  });

  el.wtRevealBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.wtIndex];
    if (!m) return;
    revealWalkthroughMoment(`Best move was ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.bestSan}.`, 'warn');
  });

  el.wtPlayLineBtn.addEventListener('click', startBetterLine);
  el.wtReturnLineBtn.addEventListener('click', () => {
    state.wtLineIndex = -1;
    state.customBoardFen = null;
    el.wtLineBar.classList.add('hidden');
    el.wtReturnLineBtn.classList.add('hidden');
    renderBoard();
  });

  el.wtPrevMomentBtn.addEventListener('click', () => loadWalkthroughMoment(state.wtIndex - 1));
  el.wtNextMomentBtn.addEventListener('click', () => loadWalkthroughMoment(state.wtIndex + 1));

  // Practice drill controls
  el.drillHintBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.drillIndex];
    if (!m || !m.bestUci) return;
    state.hintSquare = m.bestUci.slice(0, 2);
    renderBoard();
    playCalicoClip('hint');
  });

  el.drillSolutionBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.drillIndex];
    if (!m) return;
    state.drillResolved = true;
    state.customBoardFen = null;
    state.customArrows = m.bestUci ? [{ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), color: '#22c55e' }] : [];
    el.drillFeedback.className = 'feedback-box warn';
    el.drillFeedback.textContent = `Solution: ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.bestSan}. ${m.coach.body}`;
    el.drillRetryBtn.classList.remove('hidden');
    renderBoard();
  });

  el.drillRetryBtn.addEventListener('click', () => loadDrill(state.drillIndex));
  el.drillNextBtn.addEventListener('click', () => {
    const len = state.analysis?.walkthroughMoments.length || 1;
    loadDrill((state.drillIndex + 1) % len);
  });
}

// Boot
bindEvents();
renderBoard();
loadGamesForUsername(state.username, true);

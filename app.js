// Captain Calico's Chess Study — Main UI Controller
// Clean arrow-free board, deep turn-by-turn coaching, slowed-down voice narration, and walnut/brass aesthetics.

import { Chess } from './vendor/chess.js';
import { PIECE_SVG } from './pieces.js';
import { StockfishEngine } from './engine.js';
import { buildTelestratorSvg, buildArrowsSvg } from './visuals.js';
import { createStudio, rememberMistakes } from './studio.js';
import { CalicoAvatar } from './avatar.js';
import {
  fetchChessComGames,
  parsePastedInput,
  analyzeGame,
  scanOpponentRecentRecord,
  cpToWinPct,
  formatScore,
  formatClock,
  formatSpent,
  pvToSanList,
  getAggregatePatterns
} from './coach.js';

const USER_STORAGE_KEY = 'my_chess_coach_username';
const THEME_STORAGE_KEY = 'my_chess_coach_board_theme';

const PACE_CONFIG = {
  slow: { dwellMs: 4800, silentMs: 3600, speechRate: 0.93 },
  relaxed: { dwellMs: 3300, silentMs: 2400, speechRate: 0.97 },
  steady: { dwellMs: 2000, silentMs: 1500, speechRate: 1.0 }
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

const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const state = {
  username: localStorage.getItem(USER_STORAGE_KEY) || 'CalicoCavendish',
  boardTheme: localStorage.getItem(THEME_STORAGE_KEY) || 'walnut',
  games: [],
  currentGame: null,
  currentGameIndex: 0,
  analysis: null,
  ply: 0,
  flipped: false,
  selectedSquare: null,
  hintSquare: null,
  activeTab: 'stats',
  voiceEnabled: true,
  visualsEnabled: true,
  visualBeatPhase: 'beat2',
  beatTimer: null,
  activeAudio: null,

  // Interactive Turning Points & Practice Drills
  wtIndex: 0,
  wtResolved: false,
  wtLineSteps: [],
  wtLineIndex: -1,
  freeBrowse: true,
  playTimer: null,

  // Slowed-Down Turn-by-Turn Narration
  narrating: false,
  narrationPaused: false,
  narrationToken: 0,

  drillIndex: 0,
  drillSolved: new Set(),
  drillResolved: false,
  customBoardFen: null,

  abortController: null
};

const HERE = ['localhost', '127.0.0.1'].includes(location.hostname);
state.mode = null; // set while playing, drilling openings or solving puzzles: {fen, last, canMove, onMove, onTap, arrows, rings, names, cp}
state.salty = (localStorage.getItem('coach_salty') ?? String(HERE)) === 'true';
const engine = new StockfishEngine('./vendor/stockfish.js');

const el = {
  usernameInput: document.getElementById('usernameInput'),
  depthSelect: document.getElementById('depthSelect'),
  boardThemeSelect: document.getElementById('boardThemeSelect'),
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
  topMaterialTag: document.getElementById('topMaterialTag'),
  topPlayerClock: document.getElementById('topPlayerClock'),
  bottomDot: document.getElementById('bottomDot'),
  bottomPlayerName: document.getElementById('bottomPlayerName'),
  bottomPlayerRating: document.getElementById('bottomPlayerRating'),
  bottomMaterialTag: document.getElementById('bottomMaterialTag'),
  bottomPlayerClock: document.getElementById('bottomPlayerClock'),

  evalFillWhite: document.getElementById('evalFillWhite'),
  evalScoreLabel: document.getElementById('evalScoreLabel'),
  chessboard: document.getElementById('chessboard'),
  pieceAnimLayer: document.getElementById('pieceAnimLayer'),
  telestratorLayer: document.getElementById('telestratorLayer'),
  boardWrap: document.getElementById('boardWrap'),
  btnFirst: document.getElementById('btnFirst'),
  btnPrev: document.getElementById('btnPrev'),
  btnPlay: document.getElementById('btnPlay'),
  btnNext: document.getElementById('btnNext'),
  btnLast: document.getElementById('btnLast'),
  btnNarrate: document.getElementById('btnNarrate'),
  paceSelect: document.getElementById('paceSelect'),
  btnVisuals: document.getElementById('btnVisuals'),
  btnPauseNarration: document.getElementById('btnPauseNarration'),
  btnStopNarration: document.getElementById('btnStopNarration'),
  narrationBanner: document.getElementById('narrationBanner'),
  narrationAvatarShell: document.getElementById('narrationAvatarShell'),
  narrationAvatar: document.getElementById('narrationAvatar'),
  narrationVideo: document.getElementById('narrationVideo'),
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
  whiteEloVal: document.getElementById('whiteEloVal'),
  whiteCounts: document.getElementById('whiteCounts'),
  blackAccLabel: document.getElementById('blackAccLabel'),
  blackAccVal: document.getElementById('blackAccVal'),
  blackEloVal: document.getElementById('blackEloVal'),
  blackCounts: document.getElementById('blackCounts'),

  openingTag: document.getElementById('openingTag'),
  moveScoreboard: document.getElementById('moveScoreboard'),
  advancedRatingsGrid: document.getElementById('advancedRatingsGrid'),
  tacticalMetricsGrid: document.getElementById('tacticalMetricsGrid'),
  longestThinkTag: document.getElementById('longestThinkTag'),
  timeChart: document.getElementById('timeChart'),

  fpVerdict: document.getElementById('fpVerdict'),
  fpSummary: document.getElementById('fpSummary'),
  fpGauge: document.getElementById('fpGauge'),
  fpScoreNum: document.getElementById('fpScoreNum'),
  fpMeterFill: document.getElementById('fpMeterFill'),
  btnScanOpponent: document.getElementById('btnScanOpponent'),
  fpProfileScanResult: document.getElementById('fpProfileScanResult'),
  fpProfileLink: document.getElementById('fpProfileLink'),
  fpSwitchCard: document.getElementById('fpSwitchCard'),
  fpChart: document.getElementById('fpChart'),
  fpSignalMeta: document.getElementById('fpSignalMeta'),
  fpSignalsList: document.getElementById('fpSignalsList'),

  calicoAvatarShell: document.getElementById('calicoAvatarShell'),
  calicoAvatar: document.getElementById('calicoAvatar'),
  calicoVideo: document.getElementById('calicoVideo'),
  voiceEq: document.getElementById('voiceEq'),
  blockOnBoard: document.getElementById('blockOnBoard'),
  blockAdvice: document.getElementById('blockAdvice'),
  moveBadge: document.getElementById('moveBadge'),
  turnOwnerTag: document.getElementById('turnOwnerTag'),
  moveTimeTag: document.getElementById('moveTimeTag'),
  moveNoteTitle: document.getElementById('moveNoteTitle'),
  btnShowWhy: document.getElementById('btnShowWhy'),
  btnExplain: document.getElementById('btnExplain'),
  btnNextTurn: document.getElementById('btnNextTurn'),
  saltToggleBtn: document.getElementById('saltToggleBtn'),
  adviceKicker: document.getElementById('adviceKicker'),
  deckPane: document.getElementById('deckPane'),
  moveSpeakTipBtn: document.getElementById('moveSpeakTipBtn'),
  moveWhatHappened: document.getElementById('moveWhatHappened'),
  moveAdviceBody: document.getElementById('moveAdviceBody'),
  sfProofStrip: document.getElementById('sfProofStrip'),

  moveListWrap: document.getElementById('moveListWrap'),

  wtStepLabel: document.getElementById('wtStepLabel'),
  wtHeadline: document.getElementById('wtHeadline'),
  wtPrompt: document.getElementById('wtPrompt'),
  wtFeedback: document.getElementById('wtFeedback'),
  wtSpeakTipBtn: document.getElementById('wtSpeakTipBtn'),
  wtHintBtn: document.getElementById('wtHintBtn'),
  wtRevealBtn: document.getElementById('wtRevealBtn'),
  wtPlayLineBtn: document.getElementById('wtPlayLineBtn'),
  wtReturnLineBtn: document.getElementById('wtReturnLineBtn'),
  wtPrevMomentBtn: document.getElementById('wtPrevMomentBtn'),
  wtNextMomentBtn: document.getElementById('wtNextMomentBtn'),
  wtLineBar: document.getElementById('wtLineBar'),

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

function getCurrentPace() {
  return PACE_CONFIG[el.paceSelect?.value] || PACE_CONFIG.slow;
}

const HYPE_CLIPS = new Set([
  'checkmate', 'intro_win', 'turn_capture_win', 'turn_check',
  'best', 'correct_1', 'correct_2', 'correct_3', 'opp_mistake', 'turn_pin',
  'tip_passed_pawn', 'tip_connect_rooks', 'tip_free_piece'
]);

const HEARTBREAK_CLIPS = new Set([
  'intro_loss', 'blunder', 'mistake', 'tip_hung_piece', 'tip_missed_mate',
  'tip_trapped_piece', 'tip_ignored_threat', 'tip_rushed_move', 'tip_king_safety',
  'wrong_1', 'wrong_2', 'tip_doubled_pawns', 'tip_miss_punish'
]);

const NEURAL_VIDEO_CLIPS = new Set([
  'intro_win', 'intro_loss', 'checkmate', 'blunder', 'mistake', 'best',
  'turn_capture_win', 'opp_threat', 'opp_mistake',
  'tip_hung_piece', 'tip_ignored_threat', 'tip_positional'
]);

const calicoAvatar = new CalicoAvatar([el.calicoAvatar, el.narrationAvatar]);

function setSpeakingUi(isSpeaking, mood = null) {
  el.calicoAvatarShell?.classList.toggle('speaking', isSpeaking);
  el.narrationAvatarShell?.classList.toggle('speaking', isSpeaking);
  el.voiceEq?.classList.toggle('active', isSpeaking);

  el.calicoAvatarShell?.classList.toggle('mood-hype', isSpeaking && mood === 'hype');
  el.calicoAvatarShell?.classList.toggle('mood-heartbreak', isSpeaking && mood === 'heartbreak');
  el.narrationBanner?.classList.toggle('mood-hype', isSpeaking && mood === 'hype');
  el.narrationBanner?.classList.toggle('mood-heartbreak', isSpeaking && mood === 'heartbreak');
  if (!isSpeaking) calicoAvatar.stopSpeaking();
}

function stopCalicoAudio() {
  voice.token++;
  voice.finish?.();
  if ('speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
  if (state.activeAudio) {
    try {
      state.activeAudio.pause();
      state.activeAudio.currentTime = 0;
    } catch {
      // ignore
    }
    state.activeAudio = null;
  }
  if (el.calicoVideo) {
    try { el.calicoVideo.pause(); } catch { /* ignore */ }
    el.calicoVideo.classList.add('hidden');
  }
  if (el.narrationVideo) {
    try { el.narrationVideo.pause(); } catch { /* ignore */ }
    el.narrationVideo.classList.add('hidden');
  }
  calicoAvatar.stopSpeaking();
  setSpeakingUi(false, null);
}

function playCalicoClip(clipKey, { force = false, rate = null } = {}) {
  if ((!state.voiceEnabled && !force) || !clipKey) return Promise.resolve();
  stopCalicoAudio();
  const mood = HYPE_CLIPS.has(clipKey) ? 'hype' : (HEARTBREAK_CLIPS.has(clipKey) ? 'heartbreak' : null);
  const baseRate = rate || getCurrentPace().speechRate;
  const emoRate = mood === 'hype'
    ? Math.min(1.06, baseRate + 0.06)
    : (mood === 'heartbreak' ? Math.max(0.88, baseRate - 0.04) : baseRate);

  // Use real WanInfiniteTalk neural talking-head MP4 when available for this clip!
  if (NEURAL_VIDEO_CLIPS.has(clipKey) && el.calicoVideo) {
    return new Promise((resolve) => {
      const vid = el.calicoVideo;
      const navVid = el.narrationVideo;
      const src = `./video/calico/${clipKey}.mp4`;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        vid.onended = null;
        vid.onerror = null;
        if (state.activeAudio === vid) {
          state.activeAudio = null;
          vid.classList.add('hidden');
          navVid?.classList.add('hidden');
          try { navVid?.pause(); } catch { /* ignore */ }
          setSpeakingUi(false, null);
        }
        resolve();
      };

      vid.src = src;
      vid.playbackRate = emoRate;
      vid.currentTime = 0;
      vid.classList.remove('hidden');
      vid.onended = done;
      vid.onerror = () => {
        // Seamless fallback to MP3 if a neural video clip isn't deployed yet
        vid.classList.add('hidden');
        navVid?.classList.add('hidden');
        finished = true;
        playAudioFallback(clipKey, mood, emoRate).then(resolve);
      };

      if (navVid && !el.narrationBanner?.classList.contains('hidden')) {
        navVid.src = src;
        navVid.playbackRate = emoRate;
        navVid.currentTime = 0;
        navVid.classList.remove('hidden');
        navVid.play().catch(() => {});
      }

      state.activeAudio = vid;
      setSpeakingUi(true, mood);
      const p = vid.play();
      if (p && typeof p.catch === 'function') p.catch(done);
    });
  }

  return playAudioFallback(clipKey, mood, emoRate);
}

// ---------- Calico says any line, in his own voice when the assistant is running on this PC ----------
const voice = { token: 0, finish: null, local: null, lines: new Map() };
async function askCalico(path, body, ms) {
  const res = await fetch(`http://127.0.0.1:8421${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
async function askForLine(text) {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), 12000); // he may still be making it
  try {
    const res = await fetch('http://127.0.0.1:8421/talk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'say', text }), signal: stop.signal });
    if (!res.ok) throw new Error(String(res.status));
    const reader = res.body.getReader(), parts = [];
    for (;;) {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), 500);
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
    return JSON.parse(await new Blob(parts).text());
  } finally { clearTimeout(timer); }
}
function calicoIsHere() {
  if (!HERE) return Promise.resolve(false);
  if (!voice.local || Date.now() - voice.asked > 10000 && !voice.found) {
    voice.asked = Date.now();
    voice.local = askCalico('/hello', {}, 5000).then((r) => (voice.found = r.name === 'Calico')).catch(() => (voice.found = false));
  }
  return voice.local;
}
// One line is made at a time; whatever he needs to say now jumps the queue.
const queue = { jobs: [], busy: false };
function makeLine(text, now) {
  return new Promise((resolve, reject) => {
    queue.jobs[now ? 'unshift' : 'push']({ text, resolve, reject });
    if (queue.jobs.length > 12) queue.jobs.pop().reject(new Error('stale'));
    pump();
  });
}
async function pump() {
  if (queue.busy || !queue.jobs.length) return;
  queue.busy = true;
  const job = queue.jobs.shift();
  // A reply sometimes stalls halfway across. He keeps finished lines, so asking again is instant.
  for (let go = 1; go <= 8; go++) {
    try { job.resolve(await askForLine(job.text)); break; } catch (err) { if (go === 8) job.reject(err); }
  }
  queue.busy = false;
  pump();
}
function lineAudio(text, now = false) { // made once, and kept for a while
  const waiting = now ? queue.jobs.findIndex((j) => j.text === text) : -1;
  if (waiting > 0) queue.jobs.unshift(...queue.jobs.splice(waiting, 1));
  if (!voice.lines.has(text)) {
    voice.lines.set(text, calicoIsHere().then((yes) => (yes ? makeLine(text, now) : Promise.reject(new Error('away'))))
      .then((r) => (r?.wav ? URL.createObjectURL(new Blob([Uint8Array.from(atob(r.wav), (c) => c.charCodeAt(0))], { type: 'audio/wav' })) : null))
      .catch(() => { voice.lines.delete(text); return null; }));
    if (voice.lines.size > 60) {
      const [old, url] = voice.lines.entries().next().value;
      voice.lines.delete(old);
      url.then((u) => u && URL.revokeObjectURL(u));
    }
  }
  return voice.lines.get(text);
}
function chunks(text) {
  const out = [''];
  for (const bit of text.match(/[^.!?]+[.!?]*\s*/g) || [text]) {
    if ((out[out.length - 1] + bit).length > 110 && out[out.length - 1].trim().length > 12) out.push('');
    out[out.length - 1] += bit;
  }
  return out.map((t) => t.trim()).filter(Boolean);
}
function warmUp(text) { if (state.voiceEnabled && text) chunks(text).slice(0, 2).forEach((part) => lineAudio(part)); }
async function say(text, mood = null) {
  stopCalicoAudio();
  if (!state.voiceEnabled || !text) return;
  const token = voice.token, parts = chunks(text);
  queue.jobs = queue.jobs.filter((j) => parts.includes(j.text) || (j.reject(new Error('stale')), false));
  for (const [i, part] of parts.entries()) {
    const ready = lineAudio(part, true);
    if (parts[i + 1]) lineAudio(parts[i + 1]);
    const url = await ready;
    if (token !== voice.token) return;
    if (parts[i + 2]) lineAudio(parts[i + 2]);
    await new Promise((resolve) => {
      const done = () => { if (voice.finish === done) voice.finish = null; resolve(); };
      voice.finish = done;
      if (url) {
        const audio = new Audio(url);
        state.activeAudio = audio;
        calicoAvatar.attachAudio(audio, mood);
        setSpeakingUi(true, mood);
        audio.onended = audio.onerror = done;
        audio.play().catch(done);
      } else if (voice.found) { // he's here but missed this line: leave time to read it, rather than switch voices
        setTimeout(done, 1200 + part.length * 45);
      } else if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(humanizeChessMoveForSpeech(part));
        const all = window.speechSynthesis.getVoices() || [];
        u.voice = all.find((v) => /en-gb/i.test(v.lang) && /george|ryan|daniel|arthur|male/i.test(v.name) && !/female/i.test(v.name)) || all.find((v) => /en-gb/i.test(v.lang)) || null;
        u.pitch = 0.84; u.rate = 0.97;
        u.onstart = () => { calicoAvatar.isSpeaking = true; setSpeakingUi(true, mood); };
        u.onend = u.onerror = done;
        window.speechSynthesis.speak(u);
      } else done();
    });
    if (token !== voice.token) return;
  }
  state.activeAudio = null;
  setSpeakingUi(false, null);
}

function humanizeChessMoveForSpeech(text) {
  const pieceMap = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
  return text
    .replace(/\bO-O-O\b/g, 'castles queenside')
    .replace(/\bO-O\b/g, 'castles kingside')
    // e.g. 8...Bb7, 15.Qxd2+, 4...f4, 36...Rd1#
    .replace(/\b(\d+)(\.{1,3})([KQRBN]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(=?[QRBN]?)([+#]?)\b/g, (_, num, dots, pc, dis, cap, sq, promo, chk) => {
      const pName = pc ? pieceMap[pc] : 'pawn';
      const action = cap ? 'takes' : 'to';
      const sqSpoken = `${sq[0]} ${sq[1]}`;
      const promoTxt = promo ? ` promoting to ${pieceMap[promo.replace('=', '')] || 'queen'}` : '';
      const chkTxt = chk === '#' ? ', checkmate!' : (chk === '+' ? ', with check' : '');
      return `move ${num}, ${pName} ${action} ${sqSpoken}${promoTxt}${chkTxt}`;
    })
    .replace(/\b([a-h])([1-8])\b/g, '$1 $2');
}

function playAudioFallback(clipKey, mood, emoRate) {
  return new Promise((resolve) => {
    try {
      const audio = new Audio(`./audio/calico/${clipKey}.mp3?v=2`);
      audio.crossOrigin = 'anonymous';
      audio.playbackRate = emoRate;
      state.activeAudio = audio;
      calicoAvatar.attachAudio(audio, mood);
      setSpeakingUi(true, mood);
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (state.activeAudio === audio) {
          state.activeAudio = null;
          setSpeakingUi(false, null);
        }
        resolve();
      };
      audio.addEventListener('ended', done);
      audio.addEventListener('error', done);
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(done);
    } catch {
      resolve();
    }
  });
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function getClipForMove(m) {
  if (!m) return 'turn_solid';
  if (m.coach?.voiceClip) return m.coach.voiceClip;
  if (m.san?.includes('#')) return 'checkmate';
  if (m.san === 'O-O' || m.san === 'O-O-O') return 'castle';
  if (m.coach?.tags?.length) {
    for (const tag of m.coach.tags) {
      if (TAG_TO_CLIP[tag]) return TAG_TO_CLIP[tag];
    }
  }
  if (m.classification === 'blunder') return 'blunder';
  if (m.classification === 'mistake') return 'mistake';
  return 'turn_solid';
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
  if (state.mode) return state.mode.fen;
  if (state.customBoardFen) return state.customBoardFen;
  if (!state.analysis) return new Chess().fen();
  if (state.ply === 0) return state.analysis.startFen;
  return state.analysis.moves[state.ply - 1]?.fenAfter || state.analysis.startFen;
}

function isInteractiveMode() {
  if (state.mode) return Boolean(state.mode.canMove);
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

function toggleAutoPlay() {
  if (!state.analysis) return;
  stopNarration();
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
  }, 1400);
}

function clearBeatChoreography() {
  if (state.beatTimer) {
    clearTimeout(state.beatTimer);
    state.beatTimer = null;
  }
  el.blockOnBoard?.classList.remove('active-beat');
  el.blockAdvice?.classList.remove('active-beat');
}

/**
 * Choreograph a 2-beat animated visual presentation on the board & advice cards:
 * Beat 1 (0.0s): "On the Board" lights up + move trajectory, zones, and threat/refutation rays draw in.
 * Beat 2 (1.35s): "Captain Calico's Advice" lights up + recommended plan curve smoothly draws in.
 */
function triggerTwoBeatVisuals(beatDelayMs = 1350) {
  clearBeatChoreography();
  if (!state.analysis || state.ply === 0 || isInteractiveMode()) {
    state.visualBeatPhase = 'beat2';
    renderTelestrator();
    return;
  }

  state.visualBeatPhase = 'beat1';
  el.blockOnBoard?.classList.add('active-beat');
  renderTelestrator();

  state.beatTimer = setTimeout(() => {
    state.visualBeatPhase = 'beat2';
    el.blockOnBoard?.classList.remove('active-beat');
    el.blockAdvice?.classList.add('active-beat');
    renderTelestrator();
  }, beatDelayMs);
}

function renderTelestrator() {
  if (!el.telestratorLayer) return;
  if (state.mode) {
    el.telestratorLayer.innerHTML = buildArrowsSvg(state.mode, state.flipped);
    return;
  }
  // Always keep board 100% clean when user is actively solving a puzzle or testing a custom move!
  if (!state.visualsEnabled || !state.analysis || state.ply === 0 || isInteractiveMode() || state.customBoardFen) {
    el.telestratorLayer.innerHTML = '';
    return;
  }
  const entry = state.analysis.moves[state.ply - 1];
  if (!entry) {
    el.telestratorLayer.innerHTML = '';
    return;
  }
  el.telestratorLayer.innerHTML = buildTelestratorSvg(entry, {
    flipped: state.flipped,
    userColor: state.analysis.game.userColor,
    phase: state.visualBeatPhase
  });
}
async function waitWithPause(ms, token) {
  const step = 120;
  let elapsed = 0;
  while (elapsed < ms) {
    if (token !== state.narrationToken) return false;
    if (!state.narrationPaused) {
      elapsed += step;
    }
    await new Promise((r) => setTimeout(r, step));
  }
  return token === state.narrationToken;
}

async function waitWhilePaused(token) {
  while (state.narrationPaused && token === state.narrationToken) {
    await new Promise((r) => setTimeout(r, 150));
  }
  return token === state.narrationToken;
}

function stopNarration() {
  if (!state.narrating) return;
  state.narrating = false;
  state.narrationPaused = false;
  state.narrationToken++;
  stopCalicoAudio();
  if (el.btnNarrate) {
    el.btnNarrate.classList.remove('active');
    el.btnNarrate.textContent = '🎙️ Narrate Game';
  }
  if (el.btnPauseNarration) {
    el.btnPauseNarration.textContent = '⏸ Pause';
  }
  el.narrationBanner?.classList.add('hidden');
}

function togglePauseNarration() {
  if (!state.narrating) return;
  state.narrationPaused = !state.narrationPaused;
  el.btnPauseNarration.textContent = state.narrationPaused ? '▶ Resume' : '⏸ Pause';
  if (state.narrationPaused && state.activeAudio) {
    try { state.activeAudio.pause(); } catch { /* ignore */ }
    setSpeakingUi(false);
  } else if (!state.narrationPaused && state.activeAudio) {
    try {
      state.activeAudio.play();
      setSpeakingUi(true);
    } catch { /* ignore */ }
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
  state.narrationPaused = false;
  const token = ++state.narrationToken;

  // Ensure both voice and animated tactical visuals are on when user starts Narrate Game
  if (!state.voiceEnabled) {
    state.voiceEnabled = true;
    el.voiceToggleBtn.setAttribute('aria-pressed', 'true');
    el.voiceToggleBtn.textContent = '🔊 Calico Voice';
  }
  if (!state.visualsEnabled) {
    state.visualsEnabled = true;
    el.btnVisuals?.setAttribute('aria-pressed', 'true');
  }

  el.btnNarrate.classList.add('active');
  el.btnNarrate.textContent = '⏹ Stop';
  el.btnPauseNarration.textContent = '⏸ Pause';
  el.narrationBanner.classList.remove('hidden');

  const moves = state.analysis.moves;
  const userColor = state.analysis.game.userColor;
  let lastSpokenClip = '';

  // Start from current ply if user already scrubbed partway, or from 0 if at the end / beginning
  const startFromZero = state.ply === 0 || state.ply >= moves.length;
  if (startFromZero) {
    jumpToPly(0, { keepPlaying: true, keepNarrating: true });
    el.narrationKicker.textContent = `Captain Calico • Opening Brief`;
    el.narrationLine.textContent = `Reviewing ${state.analysis.game.whiteUser} vs ${state.analysis.game.blackUser} slowly, turn by turn.`;
    const introClip = state.analysis.game.outcome === 'win'
      ? 'intro_win'
      : (state.analysis.game.outcome === 'loss' ? 'intro_loss' : 'intro_draw');
    await playCalicoClip(introClip, { force: true });
    if (!(await waitWithPause(1400, token))) return;
  }

  const startIdx = startFromZero ? 0 : state.ply;

  for (let i = startIdx; i < moves.length; i++) {
    if (!(await waitWhilePaused(token))) return;

    const m = moves[i];
    const ply = i + 1;
    jumpToPly(ply, { keepPlaying: true, keepNarrating: true });

    const isMine = m.color === userColor;
    const who = isMine ? 'Your Turn' : 'Opponent Turn';
    const moveLabel = `${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san}`;
    el.narrationKicker.textContent = `Turn ${ply} of ${moves.length} • ${who} (${moveLabel})`;
    el.narrationLine.textContent = m.coach.advice;

    const pace = getCurrentPace();
    if (moves[i + 1]) warmUp(spokenNote(moves[i + 1]));
    await say(spokenNote(m), moodOf(m, isMine));
    if (!(await waitWhilePaused(token))) return;
    if (!(await waitWithPause(m.note?.wrong ? pace.dwellMs / 2 : pace.silentMs / 3, token))) return;
  }

  if (token !== state.narrationToken) return;
  el.narrationKicker.textContent = 'Captain Calico • Match Review Complete';
  el.narrationLine.textContent = 'Every turn reviewed! Open 3 Habits & Plan to lock in your takeaways for the next match.';
  await playCalicoClip('outro_summary', { force: true });
  if (token !== state.narrationToken) return;
  state.narrating = false;
  el.btnNarrate.classList.remove('active');
  el.btnNarrate.textContent = '🎙️ Narrate Game';
}

let animCleanTimer = null;
let sfxAudioCtx = null;

function playWoodMoveSound(type = 'move') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sfxAudioCtx) sfxAudioCtx = new AudioCtx();
    if (sfxAudioCtx.state === 'suspended') sfxAudioCtx.resume().catch(() => {});

    const now = sfxAudioCtx.currentTime;
    const osc = sfxAudioCtx.createOscillator();
    const gain = sfxAudioCtx.createGain();
    osc.type = type === 'capture' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(type === 'capture' ? 240 : 175, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'capture' ? 75 : 58, now + 0.065);
    gain.gain.setValueAtTime(type === 'capture' ? 0.16 : 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(sfxAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } catch {
    // ignore sound errors before user gesture
  }
}

function sqToGridPos(sq) {
  const file = sq.charCodeAt(0) - 97;
  const rank = 8 - Number(sq[1]);
  const col = state.flipped ? 7 - file : file;
  const row = state.flipped ? 7 - rank : rank;
  return { col, row };
}

function clearPieceAnimations() {
  if (animCleanTimer) {
    clearTimeout(animCleanTimer);
    animCleanTimer = null;
  }
  if (el.pieceAnimLayer) el.pieceAnimLayer.innerHTML = '';
  el.chessboard?.querySelectorAll('.piece.piece-in-flight').forEach((p) => p.classList.remove('piece-in-flight'));
}

/**
 * Build slide descriptors for a single-ply move (forward or backward),
 * including simultaneous King + Rook slides on castling and fading captured piece ghosts.
 */
function buildMoveAnimations(moveEntry, reverse = false) {
  if (!moveEntry) return { slides: [], ghost: null };
  const fromSq = reverse ? moveEntry.to : moveEntry.from;
  const toSq = reverse ? moveEntry.from : moveEntry.to;
  const pieceKey = `${moveEntry.color}${moveEntry.piece}`;
  const slides = [{ from: fromSq, to: toSq, pieceKey }];

  // Also slide the rook on castling!
  if (moveEntry.san === 'O-O' || moveEntry.san === 'O-O-O') {
    const rank = moveEntry.color === 'w' ? '1' : '8';
    const rFrom = moveEntry.san === 'O-O' ? `h${rank}` : `a${rank}`;
    const rTo = moveEntry.san === 'O-O' ? `f${rank}` : `d${rank}`;
    slides.push({
      from: reverse ? rTo : rFrom,
      to: reverse ? rFrom : rTo,
      pieceKey: `${moveEntry.color}r`
    });
  }

  let ghost = null;
  if (!reverse && moveEntry.captured) {
    const oppColor = moveEntry.color === 'w' ? 'b' : 'w';
    ghost = { sq: moveEntry.to, pieceKey: `${oppColor}${moveEntry.captured}` };
  }

  return { slides, ghost };
}

function runPieceAnimations({ slides = [], ghost = null } = {}) {
  clearPieceAnimations();
  if (!el.pieceAnimLayer || !slides.length) return;

  const hiddenEls = [];
  for (const s of slides) {
    const destSq = el.chessboard?.querySelector(`.square[data-square="${s.to}"] .piece`);
    if (destSq) {
      destSq.classList.add('piece-in-flight');
      hiddenEls.push(destSq);
    }
  }

  if (ghost) {
    const gPos = sqToGridPos(ghost.sq);
    const gWrap = document.createElement('div');
    gWrap.className = 'captured-ghost';
    gWrap.style.left = `${gPos.col * 12.5}%`;
    gWrap.style.top = `${gPos.row * 12.5}%`;
    gWrap.innerHTML = `<div class="piece">${PIECE_SVG[ghost.pieceKey] || ''}</div>`;
    el.pieceAnimLayer.appendChild(gWrap);
  }

  const flyers = [];
  for (const s of slides) {
    const p1 = sqToGridPos(s.from);
    const p2 = sqToGridPos(s.to);
    const flyer = document.createElement('div');
    flyer.className = 'flying-piece';
    flyer.style.left = `${p1.col * 12.5}%`;
    flyer.style.top = `${p1.row * 12.5}%`;
    flyer.style.transform = 'translate(0%, 0%)';
    flyer.innerHTML = `<div class="piece">${PIECE_SVG[s.pieceKey] || ''}</div>`;
    el.pieceAnimLayer.appendChild(flyer);
    flyers.push({ flyer, dxPct: (p2.col - p1.col) * 100, dyPct: (p2.row - p1.row) * 100 });
  }

  // Trigger GPU slide on next animation frame
  requestAnimationFrame(() => {
    for (const f of flyers) {
      f.flyer.style.transform = `translate(${f.dxPct}%, ${f.dyPct}%)`;
      f.flyer.classList.add('settled');
    }
  });

  playWoodMoveSound(ghost ? 'capture' : 'move');

  animCleanTimer = setTimeout(() => {
    for (const p of hiddenEls) p.classList.remove('piece-in-flight');
    if (el.pieceAnimLayer) el.pieceAnimLayer.innerHTML = '';
    animCleanTimer = null;
  }, 390);
}

// --- Clean Board Renderer ---
function renderBoard(animSpec = null) {
  clearPieceAnimations();
  const fen = getDisplayFen();
  const chess = new Chess(fen);
  const board = chess.board();
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  let lastFrom = null;
  let lastTo = null;
  if (state.mode) {
    lastFrom = state.mode.last?.from;
    lastTo = state.mode.last?.to;
  } else if (!state.customBoardFen && state.analysis && state.ply > 0) {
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

  // Highlight king in check cleanly
  let checkSquare = null;
  if (chess.inCheck()) {
    const turnColor = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p && p.type === 'k' && p.color === turnColor) {
          checkSquare = `${files[f]}${8 - r}`;
        }
      }
    }
  }

  const legalTargets = new Map();
  if (state.selectedSquare && isInteractiveMode()) {
    const legals = chess.moves({ square: state.selectedSquare, verbose: true });
    for (const lm of legals) {
      legalTargets.set(lm.to, Boolean(lm.captured));
    }
  }

  el.chessboard.innerHTML = '';
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const rankIndex = state.flipped ? 7 - rIdx : rIdx;
    for (let fIdx = 0; fIdx < 8; fIdx++) {
      const fileIndex = state.flipped ? 7 - fIdx : fIdx;
      const sqName = `${files[fileIndex]}${8 - rankIndex}`;
      const isLight = (rankIndex + fileIndex) % 2 === 0;

      const sqDiv = document.createElement('div');
      sqDiv.className = `square ${isLight ? 'light' : 'dark'}`;
      sqDiv.dataset.square = sqName;

      if (sqName === lastFrom || sqName === lastTo) sqDiv.classList.add('last-move');
      if (sqName === state.selectedSquare) sqDiv.classList.add('selected');
      if (sqName === checkSquare) sqDiv.classList.add('in-check');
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

  renderEvalBar();
  renderPlayerStrips(board);
  renderTelestrator();
  if (animSpec && animSpec.slides?.length) {
    runPieceAnimations(animSpec);
  }
}

function renderEvalBar() {
  if (!state.mode && !state.analysis || state.mode && state.mode.cp == null) {
    el.evalFillWhite.style.height = '50%';
    el.evalScoreLabel.textContent = '0.0';
    return;
  }

  let whiteCp = state.mode ? state.mode.cp : state.analysis.startEval.whiteCp;
  let whiteMate = state.mode ? state.mode.mate ?? null : state.analysis.startEval.whiteMate;
  if (!state.mode && state.ply > 0) {
    const m = state.analysis.moves[state.ply - 1];
    if (m) {
      whiteCp = m.whiteCpAfter;
      whiteMate = m.whiteMateAfter;
    }
  }

  const winWhite = cpToWinPct(whiteCp);
  const fillPct = state.flipped ? 100 - winWhite : winWhite;
  el.evalFillWhite.style.height = `${Math.max(4, Math.min(96, fillPct))}%`;
  el.evalFillWhite.style.background = state.flipped
    ? 'linear-gradient(180deg, #1b202b, #141821)'
    : 'linear-gradient(180deg, #fbf7ee, #dfd5c2)';
  el.evalFillWhite.parentElement.style.background = state.flipped ? '#efe6d5' : '#1b202b';
  el.evalScoreLabel.textContent = formatScore(whiteCp, whiteMate);
}

function renderPlayerStrips(boardGrid = null) {
  const g = state.mode?.names || state.currentGame;
  if (!g) return;
  const topColor = state.flipped ? 'w' : 'b';
  const botColor = state.flipped ? 'b' : 'w';

  el.topDot.className = `color-dot ${topColor === 'w' ? 'dot-white' : 'dot-black'}`;
  el.topPlayerName.textContent = topColor === 'w' ? g.whiteUser : g.blackUser;
  el.topPlayerRating.textContent = (topColor === 'w' ? g.whiteRating : g.blackRating) ? `(${topColor === 'w' ? g.whiteRating : g.blackRating})` : '';

  el.bottomDot.className = `color-dot ${botColor === 'w' ? 'dot-white' : 'dot-black'}`;
  el.bottomPlayerName.textContent = botColor === 'w' ? g.whiteUser : g.blackUser;
  el.bottomPlayerRating.textContent = (botColor === 'w' ? g.whiteRating : g.blackRating) ? `(${botColor === 'w' ? g.whiteRating : g.blackRating})` : '';

  // Compute material edge cleanly
  if (boardGrid) {
    let wMat = 0;
    let bMat = 0;
    for (const row of boardGrid) {
      for (const p of row) {
        if (!p) continue;
        if (p.color === 'w') wMat += PIECE_VAL[p.type] || 0;
        else bMat += PIECE_VAL[p.type] || 0;
      }
    }
    const diff = wMat - bMat;
    const wEdge = diff > 0 ? `+${diff}` : '';
    const bEdge = diff < 0 ? `+${Math.abs(diff)}` : '';
    el.topMaterialTag.textContent = topColor === 'w' ? wEdge : bEdge;
    el.bottomMaterialTag.textContent = botColor === 'w' ? wEdge : bEdge;
  }

  if (state.mode) {
    el.topPlayerClock.textContent = el.bottomPlayerClock.textContent = '';
    return;
  }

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

  ctx.strokeStyle = 'rgba(228, 180, 84, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!state.analysis || !state.analysis.moves.length) return;
  const pts = [cpToWinPct(state.analysis.startEval.whiteCp), ...state.analysis.moves.map((m) => m.winWhiteAfter)];
  const n = pts.length - 1;

  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i <= n; i++) {
    const x = (i / Math.max(1, n)) * w;
    const y = h - (pts[i] / 100) * h;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(228, 180, 84, 0.14)';
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const x = (i / Math.max(1, n)) * w;
    const y = h - (pts[i] / 100) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#f5e6c8';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  for (const m of state.analysis.moves) {
    if (m.classification !== 'blunder' && m.classification !== 'mistake') continue;
    const x = (m.ply / Math.max(1, n)) * w;
    const y = h - (m.winWhiteAfter / 100) * h;
    ctx.beginPath();
    ctx.arc(x, y, m.classification === 'blunder' ? 4.2 : 3.2, 0, Math.PI * 2);
    ctx.fillStyle = m.classification === 'blunder' ? '#ef5350' : '#f5a623';
    ctx.fill();
  }

  const curX = (state.ply / Math.max(1, n)) * w;
  ctx.strokeStyle = '#e4b454';
  ctx.lineWidth = 2.2;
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
  el.resultPill.textContent = g.outcome === 'win' ? 'Victory' : g.outcome === 'loss' ? 'Defeat' : 'Draw';
  el.gameTitle.textContent = `${g.whiteUser} vs ${g.blackUser}`;

  const dateStr = new Date(g.endTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  el.gameMeta.textContent = `${g.timeClass.toUpperCase()} (${g.timeControl || 'standard'}) • ${dateStr} • ${Math.ceil(a.moves.length / 2)} moves (${a.moves.length} turns) • Stockfish depth ${a.depth}`;

  el.whiteAccLabel.textContent = `${g.whiteUser} (White)`;
  el.whiteAccVal.textContent = `${a.whiteAccuracy}%`;
  if (el.whiteEloVal) el.whiteEloVal.textContent = `Rating ${a.advanced.w.perfElo}`;
  el.whiteCounts.textContent = `ACPL ${a.advanced.w.acpl} • ${a.counts.w.blunder} blunders • ${a.counts.w.miss} misses • ${a.counts.w.mistake} mistakes`;

  el.blackAccLabel.textContent = `${g.blackUser} (Black)`;
  el.blackAccVal.textContent = `${a.blackAccuracy}%`;
  if (el.blackEloVal) el.blackEloVal.textContent = `Rating ${a.advanced.b.perfElo}`;
  el.blackCounts.textContent = `ACPL ${a.advanced.b.acpl} • ${a.counts.b.blunder} blunders • ${a.counts.b.miss} misses • ${a.counts.b.mistake} mistakes`;

  if (g.url) {
    el.chessComLink.href = g.url;
    el.chessComLink.classList.remove('hidden');
  } else {
    el.chessComLink.classList.add('hidden');
  }

  renderAdvancedStats();
  renderFairPlayTab();
}

function renderFairPlayTab() {
  const a = state.analysis;
  if (!a || !a.fairPlay || !el.fpVerdict) return;
  const fp = a.fairPlay;
  const g = a.game;

  el.fpVerdict.textContent = fp.verdict;
  el.fpSummary.textContent = fp.summary;
  el.fpScoreNum.textContent = String(fp.score);
  el.fpGauge.className = `fp-gauge tier-${fp.tier}`;

  const fillColors = {
    low: 'linear-gradient(90deg, #22c55e, #10b981)',
    mild: 'linear-gradient(90deg, #38bdf8, #0ea5e9)',
    med: 'linear-gradient(90deg, #f59e0b, #f97316)',
    high: 'linear-gradient(90deg, #f97316, #ef4444)'
  };
  el.fpMeterFill.style.width = `${Math.max(4, fp.score)}%`;
  el.fpMeterFill.style.background = fillColors[fp.tier] || fillColors.low;

  if (el.fpProfileLink) {
    el.fpProfileLink.href = `https://www.chess.com/member/${encodeURIComponent(g.opponent)}`;
  }

  if (el.fpSignalMeta) {
    el.fpSignalMeta.textContent = `${g.opponent} (${g.opponentRating || '?'}) • ${fp.engineMatchPct}% #1 match`;
  }

  if (el.fpProfileScanResult) {
    el.fpProfileScanResult.classList.add('hidden');
    el.fpProfileScanResult.innerHTML = '';
  }

  // Highlight Tilt-Toggle (After Falling Behind) OR general Switch-On Split Comparison
  const sw = (fp.behindToggle && fp.behindToggle.flagged) ? fp.behindToggle : (fp.switchOn && fp.switchOn.jump >= 14 ? fp.switchOn : null);
  if (sw) {
    const isBehind = Boolean(fp.behindToggle && sw === fp.behindToggle);
    const afterCnt = isBehind ? sw.movesAfter : sw.afterCount;
    el.fpSwitchCard.classList.remove('hidden');
    el.fpSwitchCard.innerHTML = `
      <div class="adv-section-title">
        <span>${isBehind ? `🎯 Tilt-Toggle: After Falling Down -${sw.deficitPawns}` : '⚡ Opening vs. Mid-Game Surge'}</span>
        <button class="btn btn-ghost btn-sm" id="jumpSwitchMoveBtn">Jump to Move ${sw.moveNumber} (${sw.san}) ↗</button>
      </div>
      <div class="fp-switch-grid">
        <div class="fp-switch-box">
          <div class="metric-label">Before Move ${sw.moveNumber}</div>
          <div class="metric-val" style="color:#fca5a5">${sw.accBefore}%</div>
          <div class="metric-sub">Avg CP Loss: ${sw.acplBefore}</div>
        </div>
        <div style="font-size:1.25rem;font-weight:900;color:var(--gold-bright)">→ +${sw.jump}% →</div>
        <div class="fp-switch-box">
          <div class="metric-label">Move ${sw.moveNumber}+ (${afterCnt} moves)</div>
          <div class="metric-val" style="color:#86efac">${sw.accAfter}%</div>
          <div class="metric-sub">ACPL ${sw.acplAfter} • ${sw.topAfterPct}% #1 match</div>
        </div>
      </div>
    `;
    document.getElementById('jumpSwitchMoveBtn')?.addEventListener('click', () => jumpToPly(sw.ply));
  } else {
    el.fpSwitchCard.classList.add('hidden');
  }

  renderFairPlayTimeline(fp.timeline || []);

  el.fpSignalsList.innerHTML = (fp.signals || []).map((s) => `
    <div class="fp-signal level-${s.level}${s.ply ? ' clickable' : ''}" ${s.ply ? `data-ply="${s.ply}" title="Click to jump to this move"` : ''}>
      <strong>${s.title}${s.ply ? ' ↗' : ''}</strong>
      <p>${s.detail}</p>
    </div>
  `).join('');

  el.fpSignalsList.querySelectorAll('.fp-signal.clickable').forEach((node) => {
    node.addEventListener('click', () => jumpToPly(Number(node.dataset.ply)));
  });
}

function renderFairPlayTimeline(timeline) {
  const canvas = el.fpChart;
  if (!canvas || !timeline.length) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const slotW = (w - 16) / timeline.length;
  const barW = Math.max(3, slotW - 2);

  // Shaded red background behind moves where the opponent was losing (<= -2.0 pawns)
  timeline.forEach((pt, i) => {
    const x = 8 + i * slotW;
    if (pt.wasBehind) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
      ctx.fillRect(x - 1, 2, slotW, h - 4);
    }
    const bh = Math.max(4, (pt.acc / 100) * (h - 14));
    ctx.fillStyle = pt.acc >= 90 ? '#22c55e' : (pt.acc >= 75 ? '#38bdf8' : (pt.acc >= 55 ? '#f59e0b' : '#ef4444'));
    ctx.fillRect(x, h - bh - 4, barW, bh);

    // Bright cyan top cap whenever opponent matched Stockfish's exact #1 move!
    if (pt.isTop1) {
      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(x, h - bh - 7, barW, 3);
    }
  });
}

function gradeClass(grade) {
  if (!grade || grade === '—') return 'grade-C';
  if (grade.startsWith('A')) return 'grade-A';
  if (grade.startsWith('B')) return 'grade-B';
  if (grade.startsWith('C')) return 'grade-C';
  return 'grade-D';
}

function renderAdvancedStats() {
  const a = state.analysis;
  if (!a || !a.advanced) return;
  const g = a.game;

  if (el.openingTag) {
    el.openingTag.textContent = g.openingName ? `📖 ${g.openingName}` : '';
  }

  // 1. Chess.com-style Move Classification Scoreboard
  const rows = [
    { key: 'great', label: 'Great', icon: '!', bg: '#38bdf8', fg: '#061522' },
    { key: 'best', label: 'Best', icon: '★', bg: '#22c55e', fg: '#052010' },
    { key: 'excellent', label: 'Excellent', icon: '✓', bg: '#10b981', fg: '#052010' },
    { key: 'book', label: 'Book', icon: '📖', bg: '#d99b4e', fg: '#1d1205' },
    { key: 'inaccuracy', label: 'Inaccuracy', icon: '?!', bg: '#f5b942', fg: '#1d1404' },
    { key: 'mistake', label: 'Mistake', icon: '?', bg: '#f97316', fg: '#1c0b02' },
    { key: 'miss', label: 'Miss', icon: '✕', bg: '#f43f5e', fg: '#fff' },
    { key: 'blunder', label: 'Blunder', icon: '??', bg: '#ef4444', fg: '#fff' }
  ];

  el.moveScoreboard.innerHTML =
    `<div class="sb-row sb-head"><span>Category (click count to jump)</span><span class="sb-num">${g.whiteUser.slice(0, 8)}</span><span></span><span class="sb-num">${g.blackUser.slice(0, 8)}</span></div>` +
    rows.map((r) => {
      const wCnt = a.counts.w[r.key] ?? 0;
      const bCnt = a.counts.b[r.key] ?? 0;
      return `<div class="sb-row">
        <span>${r.label}</span>
        <button class="sb-num-btn" data-side="w" data-cat="${r.key}" style="color:${r.bg}" ${wCnt === 0 ? 'disabled' : ''} title="Click to jump to White's ${r.label} move${wCnt > 1 ? 's' : ''}">${wCnt}</button>
        <span class="sb-icon" style="background:${r.bg};color:${r.fg}">${r.icon}</span>
        <button class="sb-num-btn" data-side="b" data-cat="${r.key}" style="color:${r.bg}" ${bCnt === 0 ? 'disabled' : ''} title="Click to jump to Black's ${r.label} move${bCnt > 1 ? 's' : ''}">${bCnt}</button>
      </div>`;
    }).join('') +
    `<div id="sbJumpStrip" class="sb-jump-strip hidden"></div>`;

  let lastSbKey = '';
  let lastSbIdx = -1;
  el.moveScoreboard.querySelectorAll('.sb-num-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const side = btn.dataset.side;
      const cat = btn.dataset.cat;
      const matches = a.moves.filter((m) => m.color === side && m.classification === cat);
      if (!matches.length) return;

      const key = `${side}:${cat}`;
      if (key === lastSbKey) {
        lastSbIdx = (lastSbIdx + 1) % matches.length;
      } else {
        lastSbKey = key;
        lastSbIdx = 0;
      }

      const target = matches[lastSbIdx];
      jumpToPly(target.ply);

      const strip = document.getElementById('sbJumpStrip');
      if (strip) {
        const who = side === 'w' ? g.whiteUser : g.blackUser;
        strip.classList.remove('hidden');
        strip.innerHTML = `<span class="muted" style="font-size:0.74rem">${who} • ${cat}:</span>` +
          matches.map((m, idx) => `<button class="sb-jump-chip${idx === lastSbIdx ? ' active' : ''}" data-ply="${m.ply}">${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san}</button>`).join('');
        strip.querySelectorAll('.sb-jump-chip').forEach((chip) => {
          chip.addEventListener('click', () => {
            jumpToPly(Number(chip.dataset.ply));
            strip.querySelectorAll('.sb-jump-chip').forEach((c) => c.classList.toggle('active', c === chip));
          });
        });
      }
    });
  });

  // 2. Unlocked Advanced Stats (Opening, Tactics, Strategy, Endgame) for BOTH sides
  const w = a.advanced.w;
  const b = a.advanced.b;
  const tacW = w.capturesAcc ?? w.phases.middlegame.acc;
  const tacB = b.capturesAcc ?? b.phases.middlegame.acc;
  const toGr = (v) => (v == null ? '—' : v >= 93 ? 'A+' : v >= 87 ? 'A' : v >= 81 ? 'B+' : v >= 75 ? 'B' : v >= 68 ? 'C+' : v >= 60 ? 'C' : v >= 50 ? 'D' : 'F');

  const phaseRows = [
    { name: 'Opening', wAcc: w.phases.opening.acc, wGr: w.phases.opening.grade, bAcc: b.phases.opening.acc, bGr: b.phases.opening.grade },
    { name: 'Tactics', wAcc: tacW, wGr: toGr(tacW), bAcc: tacB, bGr: toGr(tacB) },
    { name: 'Strategy', wAcc: w.phases.middlegame.acc, wGr: w.phases.middlegame.grade, bAcc: b.phases.middlegame.acc, bGr: b.phases.middlegame.grade },
    { name: 'Endgame', wAcc: w.phases.endgame.acc, wGr: w.phases.endgame.grade, bAcc: b.phases.endgame.acc, bGr: b.phases.endgame.grade }
  ];

  el.advancedRatingsGrid.innerHTML = phaseRows.map((p) => `
    <div class="adv-phase-row">
      <span class="adv-phase-name">${p.name}</span>
      <div class="grade-cell">
        <span class="muted" style="font-size:0.75rem">${p.wAcc != null ? p.wAcc + '%' : 'N/A'}</span>
        <span class="grade-badge ${gradeClass(p.wGr)}">${p.wGr}</span>
      </div>
      <div class="grade-cell">
        <span class="muted" style="font-size:0.75rem">${p.bAcc != null ? p.bAcc + '%' : 'N/A'}</span>
        <span class="grade-badge ${gradeClass(p.bGr)}">${p.bGr}</span>
      </div>
    </div>
  `).join('');

  // 3. Precision, Momentum & Tactical Radar
  const my = a.advanced.my;
  const swing = a.advanced.biggestSwing;
  el.tacticalMetricsGrid.innerHTML = `
    <div class="metric-box">
      <div class="metric-label">Your Game Rating</div>
      <div class="metric-val" style="color:var(--gold-bright)">${my.perfElo} Elo</div>
      <div class="metric-sub">Avg Centipawn Loss: ${my.acpl} cp</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Blunder Punish Rate</div>
      <div class="metric-val">${my.punishRate != null ? my.punishRate + '%' : '—'}</div>
      <div class="metric-sub">${my.punishHits} / ${my.punishChances} opponent slips punished</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Peak / Worst Position</div>
      <div class="metric-val">+${(a.advanced.peakCp / 100).toFixed(1)} / ${(a.advanced.worstCp / 100).toFixed(1)}</div>
      <div class="metric-sub">${a.advanced.leadChanges} lead change${a.advanced.leadChanges === 1 ? '' : 's'}</div>
    </div>
    <div class="metric-box clickable" id="jumpSwingBox" title="Click to jump to the biggest turning point">
      <div class="metric-label">Biggest Swing Move ↗</div>
      <div class="metric-val">${swing ? `Move ${swing.moveNumber} (${swing.san})` : '—'}</div>
      <div class="metric-sub">${swing ? `${swing.swing}% win-chance swing` : ''}</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Defense Under Pressure</div>
      <div class="metric-val">${my.defenseAcc != null ? my.defenseAcc + '%' : 'Clean'}</div>
      <div class="metric-sub">Accuracy when down ≥ 2.0 pawns</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Clock Discipline</div>
      <div class="metric-val">${a.timeStats.avgMoveTime != null ? formatSpent(a.timeStats.avgMoveTime) + '/mv' : '—'}</div>
      <div class="metric-sub">${a.timeStats.rushedMistakes} rushed mistake(s) under 10s</div>
    </div>
  `;

  document.getElementById('jumpSwingBox')?.addEventListener('click', () => {
    if (swing) jumpToPly(swing.ply);
  });

  if (el.longestThinkTag && my.longestThink) {
    el.longestThinkTag.textContent = `Longest think: Move ${my.longestThink.moveNumber} (${my.longestThink.san}) • ${formatSpent(my.longestThink.sec)}`;
  }

  renderTimeChart();
}

function renderTimeChart() {
  const canvas = el.timeChart;
  if (!canvas || !state.analysis) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const myMoves = state.analysis.moves.filter((m) => m.color === state.analysis.game.userColor);
  const maxSec = Math.max(15, ...myMoves.map((m) => m.timeSpent || 0));
  const barW = Math.max(3, (w - 16) / Math.max(1, myMoves.length) - 2);

  const colorMap = {
    book: '#d99b4e',
    great: '#38bdf8',
    best: '#22c55e',
    excellent: '#10b981',
    good: '#4cc9f0',
    inaccuracy: '#f5b942',
    mistake: '#f97316',
    miss: '#f43f5e',
    blunder: '#ef4444'
  };

  myMoves.forEach((m, i) => {
    const sec = m.timeSpent || 0;
    const bh = Math.max(4, (sec / maxSec) * (h - 14));
    const x = 8 + i * ((w - 16) / Math.max(1, myMoves.length));
    ctx.fillStyle = colorMap[m.classification] || '#94a3b8';
    ctx.fillRect(x, h - bh - 4, barW, bh);
  });
}

function renderCurrentMoveNote() {
  if (!state.analysis || state.mode) return;
  const total = state.analysis.moves.length;
  el.moveCounterLabel.textContent = `Move ${Math.ceil(state.ply / 2)} • Turn ${state.ply} of ${total}`;

  if (state.ply === 0) {
    el.moveBadge.className = 'class-badge badge-best';
    el.moveBadge.textContent = 'Ready';
    el.turnOwnerTag.textContent = 'Opening Deck';
    el.moveNoteTitle.textContent = `${state.analysis.game.whiteUser} vs ${state.analysis.game.blackUser}`;
    el.moveTimeTag.textContent = '';
    el.moveWhatHappened.textContent = `All pieces are at their starting stations. You played as ${state.analysis.game.userColor === 'w' ? 'White' : 'Black'}.`;
    el.moveAdviceBody.textContent = `Click 🎙️ Narrate Game for Captain Calico's slow, turn-by-turn voiced walkthrough, or step one turn at a time with ⏩ / mouse wheel.`;
    return;
  }

  const m = state.analysis.moves[state.ply - 1];
  const isMine = m.color === state.analysis.game.userColor;
  const n = m.note;
  el.moveBadge.className = `class-badge badge-${m.classification}`;
  el.moveBadge.textContent = m.classification;
  el.turnOwnerTag.textContent = isMine ? 'Your Turn' : `Opponent (${state.analysis.game.opponent})`;
  el.moveNoteTitle.textContent = `${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${n?.headline || m.coach.headline}`;
  el.moveTimeTag.textContent = m.timeSpent !== null ? `⏱ ${formatSpent(m.timeSpent)}` : '';
  const second = n ? secondPart(n) : m.coach.advice;
  el.moveWhatHappened.textContent = n ? [quipOf(n), n.did, n.wrong].filter(Boolean).join(' ') : m.coach.whatHappened;
  el.moveAdviceBody.textContent = second;
  el.adviceKicker.textContent = !n ? "Calico's advice" : n.better ? (isMine ? 'Your better option' : 'What they should have played') : n.answer ? 'What to do about it' : n.also ? 'Also worth a look' : n.book ? 'The book' : 'Stockfish says';
  el.blockAdvice.classList.toggle('hidden', !second && !m.coach.evalShift);
  el.btnExplain?.classList.toggle('hidden', !n?.after?.length);

  // Render concrete Stockfish 19 PV proof line + eval shift right inside Captain Calico's advice block
  if (el.sfProofStrip) {
    const chips = [];
    if (m.coach.evalShift) chips.push(`<span class="sf-eval-chip">SF19: ${m.coach.evalShift}</span>`);
    if (m.coach.proofLine) chips.push(`<span>Best line: ${m.coach.proofLine}</span>`);
    if (m.coach.refuteLine && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification)) {
      chips.push(`<span class="sf-refute-chip">Refutation: ${m.coach.refuteLine}</span>`);
    }
    el.sfProofStrip.innerHTML = chips.join('');
    el.sfProofStrip.classList.toggle('hidden', chips.length === 0);
  }

  // Show 1-click "▶ Show Why" animated preview on slips/mistakes/misses/blunders!
  const isSlip = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification);
  const hasPreviewLine = Boolean(n?.instead?.length) && (isSlip || m.classification === 'good');
  el.btnShowWhy?.classList.toggle('hidden', !hasPreviewLine);
}

// Explain walks through what follows; Best walks through the stronger line. Any other click stops it.
const lineShow = { token: 0 };
async function showLine(which) {
  if (!state.analysis || state.ply === 0 || state.mode) return;
  const m = state.analysis.moves[state.ply - 1];
  const moves = which === 'best' ? m.note?.instead : m.note?.after;
  if (!moves?.length) return;
  stopAutoPlay();
  stopNarration();
  clearBeatChoreography();
  const token = ++lineShow.token;
  const intro = which === 'best' ? 'Watch this instead.' : (m.note.wrong ? 'Here\'s what comes next.' : 'Here\'s how it goes from here.');
  let fen = which === 'best' ? m.fenBefore : m.fenAfter;
  state.customBoardFen = fen;
  renderBoard();
  el.adviceKicker.textContent = which === 'best' ? 'The better line' : 'What comes next';
  el.blockAdvice.classList.remove('hidden');
  el.moveAdviceBody.textContent = intro;
  await Promise.all([say(intro), new Promise((r) => setTimeout(r, 700))]);
  for (const [i, mv] of moves.entries()) {
    if (token !== lineShow.token) return;
    if (moves[i + 1]) warmUp(moves[i + 1].text);
    state.customBoardFen = mv.fenAfter;
    renderBoard(buildMoveAnimations(mv));
    el.telestratorLayer.innerHTML = buildArrowsSvg({ arrows: [[mv.from, mv.to, mv.color === state.analysis.game.userColor ? 'good' : 'bad']] }, state.flipped);
    el.moveAdviceBody.textContent = `${mv.san}: ${mv.text}`;
    await Promise.all([say(mv.text), new Promise((r) => setTimeout(r, 1700))]);
  }
  await new Promise((r) => setTimeout(r, 1200));
  if (token !== lineShow.token) return;
  state.customBoardFen = null;
  renderBoard();
  renderCurrentMoveNote();
}
const quipOf = (n) => (n.quip ? n.quip[state.salty ? 'salty' : 'clean'] : '');
const secondPart = (n) => [n.better, n.rule, n.answer, n.also, n.book].filter(Boolean).join(' ');
const spokenNote = (m) => (m.note ? [quipOf(m.note), `${m.note.words}.`, m.note.did, m.note.wrong, secondPart(m.note)].filter(Boolean).join(' ') : `${m.coach.whatHappened} ${m.coach.advice}`);
const moodOf = (m, mine) => (!mine ? null : ['blunder', 'mistake', 'miss'].includes(m.classification) ? 'heartbreak' : ['great', 'best'].includes(m.classification) ? 'hype' : null);

function renderMoveList() {
  if (!state.analysis) return;
  const moves = state.analysis.moves;
  let html = `<table class="movelist-table"><thead><tr><th>Move</th><th>White</th><th>Black</th></tr></thead><tbody>`;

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
      jumpToPly(Number(cell.dataset.ply));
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
  if (!state.analysis || state.mode) return;
  lineShow.token++;
  if (!keepPlaying) stopAutoPlay();
  if (!keepNarrating) stopNarration();
  const prevPly = state.ply;
  const nextPly = Math.max(0, Math.min(state.analysis.moves.length, ply));
  state.freeBrowse = true;
  state.ply = nextPly;
  if (el.moveSlider) el.moveSlider.value = String(state.ply);
  state.customBoardFen = null;
  state.selectedSquare = null;
  state.hintSquare = null;
  state.wtLineIndex = -1;
  el.wtLineBar?.classList.add('hidden');
  el.wtReturnLineBtn?.classList.add('hidden');

  // Smoothly slide pieces on single-ply forward or backward steps!
  let animSpec = null;
  if (nextPly === prevPly + 1 && nextPly > 0) {
    animSpec = buildMoveAnimations(state.analysis.moves[nextPly - 1], false);
  } else if (nextPly === prevPly - 1 && prevPly > 0) {
    animSpec = buildMoveAnimations(state.analysis.moves[prevPly - 1], true);
  }

  renderBoard(animSpec);
  renderEvalGraph();
  renderCurrentMoveNote();
  highlightActiveMoveRow();
  triggerTwoBeatVisuals(keepNarrating ? 1450 : 950);

  if (!keepPlaying && !keepNarrating && state.ply > 0) {
    const curM = state.analysis.moves[state.ply - 1];
    if (curM?.san?.includes('#')) {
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

// --- Turning Points Tab (Clean Board, Zero Arrows!) ---
function loadWalkthroughMoment(idx, { speakPrompt = true } = {}) {
  if (!state.analysis) return;
  const moments = state.analysis.walkthroughMoments;
  if (!moments.length) {
    el.wtStepLabel.textContent = 'Clean Sailing';
    el.wtHeadline.textContent = 'No major mistakes in this match!';
    el.wtPrompt.textContent = 'Step through the Turn-by-Turn Log or hit Narrate Game to enjoy the full breakdown.';
    return;
  }

  state.wtIndex = Math.max(0, Math.min(moments.length - 1, idx));
  const m = moments[state.wtIndex];
  stopAutoPlay();
  stopNarration();
  state.freeBrowse = false;
  state.wtResolved = false;
  state.wtLineIndex = -1;
  state.wtLineSteps = [];
  state.customBoardFen = null;
  state.selectedSquare = null;
  state.hintSquare = null;

  state.ply = m.ply - 1;
  if (el.moveSlider) el.moveSlider.value = String(state.ply);

  el.wtStepLabel.textContent = `Turning Point ${state.wtIndex + 1} of ${moments.length} • Move ${m.moveNumber}`;
  el.wtHeadline.textContent = `Before ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san} — what would you play instead?`;
  const clockNote = m.timeSpent !== null ? ` (spent ${formatSpent(m.timeSpent)})` : '';
  el.wtPrompt.textContent = `In the match you played ${m.san}${clockNote}. The board is completely clear — click a piece to test a stronger move.`;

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
  if (speakPrompt) {
    playCalicoClip(pickRandom(['prompt_1', 'prompt_2', 'prompt_3']));
  }
}

function revealWalkthroughMoment(customIntro = null, boxClass = 'warn', clipOverride = null) {
  const m = state.analysis.walkthroughMoments[state.wtIndex];
  if (!m) return;
  state.wtResolved = true;
  state.selectedSquare = null;
  // Subtle square highlight on the piece to move instead of an arrow
  state.hintSquare = m.bestUci ? m.bestUci.slice(0, 2) : null;

  const text = `${customIntro ? `${customIntro} ` : ''}${m.coach.whatHappened} ${m.coach.advice}`;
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
  state.hintSquare = null;

  el.wtReturnLineBtn.classList.remove('hidden');
  el.wtLineBar.classList.remove('hidden');
  el.wtLineBar.innerHTML = `<span class="muted" style="font-size:0.78rem">Recommended continuation:</span>` +
    state.wtLineSteps.map((s, i) => `<button class="line-chip${i === state.wtLineIndex ? ' active' : ''}" data-step="${i}">${s.san}</button>`).join('');

  el.wtLineBar.querySelectorAll('.line-chip').forEach((btn) => {
    btn.addEventListener('click', () => showBetterLineStep(Number(btn.dataset.step)));
  });

  renderBoard();
}

// --- Practice Drills (Clean Board, Zero Arrows!) ---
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
  stopNarration();
  state.freeBrowse = false;
  state.drillResolved = false;
  state.customBoardFen = null;
  state.selectedSquare = null;
  state.hintSquare = null;
  state.ply = m.ply - 1;
  if (el.moveSlider) el.moveSlider.value = String(state.ply);

  el.drillCounter.textContent = `Practice Drill ${state.drillIndex + 1} of ${moments.length}`;
  el.drillTitle.textContent = `Move ${m.moveNumber} — Find the stronger plan`;
  el.drillPrompt.textContent = `You played ${m.san} in the game. Click a piece on the board to play a stronger move.`;
  el.drillFeedback.className = 'feedback-box hidden';
  el.drillHintBtn.disabled = false;
  el.drillSolutionBtn.disabled = false;
  el.drillRetryBtn.classList.add('hidden');
  el.drillNextBtn.disabled = moments.length <= 1;

  renderDrillPills();
  renderBoard();
  renderEvalGraph();
  renderCurrentMoveNote();
}

// --- Interactive Board Move Grading ---
async function handleSquareClick(sqName) {
  if (state.mode?.onTap?.(sqName)) return;
  if (!isInteractiveMode()) return;

  const fen = getDisplayFen();
  const chess = new Chess(fen);
  const targetTurn = chess.turn();

  if (state.selectedSquare) {
    if (state.selectedSquare === sqName) {
      state.selectedSquare = null;
      renderBoard();
      return;
    }

    const legalMoves = chess.moves({ square: state.selectedSquare, verbose: true });
    const match = legalMoves.find((m) => m.to === sqName);
    if (match && state.mode) {
      state.selectedSquare = state.hintSquare = null;
      state.mode.onMove(legalMoves.find((m) => m.to === sqName && (!m.promotion || m.promotion === 'q')) || match);
      return;
    }
    if (match) {
      await evaluateUserAttempt(chess, match);
      return;
    }
  }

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
  renderBoard({
    slides: [{ from: moveObj.from, to: moveObj.to, pieceKey: `${moveObj.color}${moveObj.piece}` }],
    ghost: moveObj.captured ? { sq: moveObj.to, pieceKey: `${moveObj.color === 'w' ? 'b' : 'w'}${moveObj.captured}` } : null
  });

  const feedbackEl = state.activeTab === 'walkthrough' ? el.wtFeedback : el.drillFeedback;
  feedbackEl.className = 'feedback-box';
  feedbackEl.textContent = `Evaluating ${moveObj.san} with Stockfish 19...`;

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
        ? `Spot on! ${moveObj.san} is Stockfish's #1 move.`
        : `Great find! ${moveObj.san} keeps your position strong (Stockfish also likes ${moment.bestSan}).`;
      revealWalkthroughMoment(msg, 'good', pickRandom(['correct_1', 'correct_2', 'correct_3']));
    } else if (playedUci === moment.uci) {
      state.customBoardFen = null;
      revealWalkthroughMoment(`That was the move from the match (${moveObj.san}).`, 'bad', getClipForMove(moment));
    } else {
      state.customBoardFen = null;
      const msg = `${moveObj.san} still drops ${Math.round(winDrop)}% win probability${oppReplySan ? ` after ${oppReplySan}` : ''}.`;
      revealWalkthroughMoment(msg, 'warn', pickRandom(['wrong_1', 'wrong_2']));
    }
  } else {
    if (isGreat) {
      state.drillSolved.add(state.drillIndex);
      state.drillResolved = true;
      feedbackEl.className = 'feedback-box good';
      feedbackEl.textContent = `Solved! ${moveObj.san} nails the position. ${moment.coach.advice}`;
      renderDrillPills();
      renderBoard();
      playCalicoClip(pickRandom(['correct_1', 'correct_2', 'correct_3']));
    } else {
      feedbackEl.className = 'feedback-box warn';
      feedbackEl.textContent = `Not quite — ${moveObj.san} drops ${Math.round(winDrop)}% win chance${oppReplySan ? ` (opponent answers with ${oppReplySan})` : ''}. Try another piece or click Highlight Piece.`;
      el.drillRetryBtn.classList.remove('hidden');
      state.customBoardFen = null;
      renderBoard();
      playCalicoClip(pickRandom(['wrong_1', 'wrong_2']));
    }
  }
}

// --- Plan & Patterns ---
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
    btn.addEventListener('click', () => playCalicoClip(btn.dataset.clip, { force: true }));
  });

  const strengthItems = [...a.strengths];
  if (a.timeStats.endClock !== null) {
    strengthItems.push(`Clock discipline: you finished with ${formatClock(a.timeStats.endClock)} left${a.timeStats.avgMoveTime ? ` (averaging ${formatSpent(a.timeStats.avgMoveTime)} per move)` : ''}${a.timeStats.rushedMistakes ? `, with ${a.timeStats.rushedMistakes} rushed slip(s) under 10s.` : '.'}`);
  }
  el.strengthsList.innerHTML = strengthItems.length
    ? strengthItems.map((s) => `<div class="habit-item"><p>${s}</p></div>`).join('')
    : `<div class="habit-item"><p>Review more turns to unlock clock and streak insights.</p></div>`;

  const patterns = getAggregatePatterns();
  const topPatterns = patterns.ranked.slice(0, 4);
  el.patternsSummary.innerHTML = `
    <div class="habit-item">
      <strong>${patterns.gamesReviewed} match${patterns.gamesReviewed === 1 ? '' : 'es'} reviewed • Average Accuracy: ${patterns.avgAccuracy}%</strong>
      <p>${topPatterns.length
        ? 'Recurring focus areas: ' + topPatterns.map((p) => `${p.title} (${p.count}×)`).join(' • ')
        : 'Review a few matches and your recurring themes will build up here automatically.'}</p>
    </div>
  `;
}

// --- Fetch & Analyze ---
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

  showStatus(`Fetching all finished games for ${clean} from Chess.com...`, 5);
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
    el.gamesFilterCount.textContent = `${filtered.length} / ${state.games.length}`;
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
      <span class="btn btn-ghost btn-sm">Open →</span>
    </button>`;
  }).join('');

  el.allGamesList.querySelectorAll('.game-row-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.gameIdx);
      if (state.games[idx]) runAnalysis(state.games[idx], idx);
    });
  });
}

async function runAnalysis(game, gameIndex = null) {
  if (!game) return;
  stopAutoPlay();
  stopNarration();
  if (gameIndex !== null) state.currentGameIndex = gameIndex;
  updateGameNavButtons();
  renderAllGamesList();

  if (state.abortController) state.abortController.abort();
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
    rememberMistakes(summary);
    el.moveSlider.max = String(summary.moves.length);
    el.moveSlider.value = '0';
    hideStatus();
    if (state.mode) { state.ply = 0; }
    renderSummary();
    renderMoveList();
    renderPlanTab();
    renderDrillPills();
    if (state.mode) return;
    loadWalkthroughMoment(0, { speakPrompt: false });

    if (state.activeTab === 'practice') {
      loadDrill(0);
    } else if (state.activeTab === 'walkthrough') {
      loadWalkthroughMoment(0, { speakPrompt: true });
    } else {
      // Default clean start at Move 0 ready for turn-by-turn stepping or Narrate Game
      jumpToPly(0);
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    hideStatus();
    showError(`Analysis failed: ${err.message}`);
  }
}

function showSalt() {
  el.saltToggleBtn.textContent = state.salty ? '🏴‍☠️ Salty' : '😇 Clean';
  el.saltToggleBtn.setAttribute('aria-pressed', String(state.salty));
}
function sayTurn() {
  const m = state.analysis?.moves[state.ply - 1];
  if (m) say(spokenNote(m), moodOf(m, m.color === state.analysis.game.userColor));
}

function applyBoardTheme(theme) {
  state.boardTheme = theme;
  document.body.dataset.boardTheme = theme;
  localStorage.setItem(THEME_STORAGE_KEY, theme);
}

// --- Bindings ---
function bindEvents() {
  el.usernameInput.value = state.username;
  el.boardThemeSelect.value = state.boardTheme;
  applyBoardTheme(state.boardTheme);

  el.boardThemeSelect.addEventListener('change', () => applyBoardTheme(el.boardThemeSelect.value));

  el.reviewLatestBtn.addEventListener('click', () => loadGamesForUsername(el.usernameInput.value, true));
  el.usernameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadGamesForUsername(el.usernameInput.value, true);
  });

  el.gameSelect.addEventListener('change', () => {
    const idx = Number(el.gameSelect.value);
    if (state.games[idx]) runAnalysis(state.games[idx], idx);
  });

  el.prevGameBtn.addEventListener('click', () => {
    if (state.currentGameIndex > 0) runAnalysis(state.games[state.currentGameIndex - 1], state.currentGameIndex - 1);
  });

  el.nextGameBtn.addEventListener('click', () => {
    if (state.currentGameIndex < state.games.length - 1) runAnalysis(state.games[state.currentGameIndex + 1], state.currentGameIndex + 1);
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

  el.fpChart?.addEventListener('click', (e) => {
    const tl = state.analysis?.fairPlay?.timeline;
    if (!tl || !tl.length) return;
    const rect = el.fpChart.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    const pt = tl[Math.floor(frac * tl.length)];
    if (pt) jumpToPly(pt.ply);
  });

  el.btnScanOpponent?.addEventListener('click', async () => {
    const opp = state.analysis?.game?.opponent;
    if (!opp) return;
    el.btnScanOpponent.disabled = true;
    el.btnScanOpponent.textContent = 'Scanning...';
    el.fpProfileScanResult.classList.remove('hidden');
    el.fpProfileScanResult.textContent = `Fetching ${opp}'s last 20 public games from Chess.com...`;
    try {
      const rec = await scanOpponentRecentRecord(opp);
      const ageTxt = rec.joinedDaysAgo != null ? `Account age: ${rec.joinedDaysAgo} days` : '';
      const statusBadge = rec.status === 'closed:fair_play_violations'
        ? `<strong style="color:#ff4d6d">🚨 ACCOUNT ALREADY CLOSED FOR FAIR PLAY VIOLATIONS ON CHESS.COM!</strong>`
        : '';
      const deltaSign = rec.ratingDelta >= 0 ? '+' : '';
      el.fpProfileScanResult.innerHTML = `
        ${statusBadge}
        <div><strong>${rec.username}</strong> — Last ${rec.gamesChecked} games: <strong>${rec.wins}W - ${rec.losses}L - ${rec.draws}D (${rec.winRate}% win rate)</strong> • Rating shift: <strong>${deltaSign}${rec.ratingDelta}</strong></div>
        <div class="muted">${ageTxt} • Recent form (newest first): <code>${rec.streakStr}</code></div>
      `;
    } catch (err) {
      el.fpProfileScanResult.textContent = `Could not scan profile: ${err.message}`;
    } finally {
      el.btnScanOpponent.disabled = false;
      el.btnScanOpponent.textContent = '🔍 Scan Last 20 Games';
    }
  });

  el.btnShowWhy?.addEventListener('click', () => showLine('best'));
  el.btnExplain?.addEventListener('click', () => showLine('after'));
  el.btnNextTurn?.addEventListener('click', () => { stopCalicoAudio(); jumpToPly(state.ply + 1); if (state.ply) sayTurn(); });
  el.saltToggleBtn.addEventListener('click', () => {
    state.salty = !state.salty;
    localStorage.setItem('coach_salty', String(state.salty));
    showSalt();
    renderCurrentMoveNote();
  });
  showSalt();

  el.timeChart?.addEventListener('click', (e) => {
    if (!state.analysis) return;
    const myMoves = state.analysis.moves.filter((m) => m.color === state.analysis.game.userColor);
    if (!myMoves.length) return;
    const rect = el.timeChart.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    const chosen = myMoves[Math.floor(frac * myMoves.length)];
    if (chosen) jumpToPly(chosen.ply);
  });

  el.blockOnBoard?.addEventListener('click', () => {
    if (!state.analysis) return;
    if (state.ply === 0) {
      say(el.moveWhatHappened.textContent);
      return;
    }
    const m = state.analysis.moves[state.ply - 1];
    state.visualBeatPhase = 'beat1';
    el.blockOnBoard?.classList.add('active-beat');
    el.blockAdvice?.classList.remove('active-beat');
    renderTelestrator();
    say(el.moveWhatHappened.textContent);
  });

  el.blockAdvice?.addEventListener('click', () => {
    if (!state.analysis) return;
    if (state.ply === 0) {
      say(el.moveAdviceBody.textContent);
      return;
    }
    const m = state.analysis.moves[state.ply - 1];
    state.visualBeatPhase = 'beat2';
    el.blockOnBoard?.classList.remove('active-beat');
    el.blockAdvice?.classList.add('active-beat');
    renderTelestrator();
    say(el.moveAdviceBody.textContent);
  });

  el.moveSpeakTipBtn.addEventListener('click', () => {
    if (!state.analysis) return;
    if (state.ply === 0) {
      const g = state.currentGame;
      playCalicoClip(g?.outcome === 'win' ? 'intro_win' : (g?.outcome === 'loss' ? 'intro_loss' : 'intro_draw'), { force: true });
      return;
    }
    triggerTwoBeatVisuals(1300);
    sayTurn();
  });

  el.btnVisuals.addEventListener('click', () => {
    state.visualsEnabled = !state.visualsEnabled;
    el.btnVisuals.setAttribute('aria-pressed', String(state.visualsEnabled));
    if (!state.visualsEnabled) clearBeatChoreography();
    renderTelestrator();
  });

  el.wtSpeakTipBtn.addEventListener('click', () => {
    const m = state.analysis?.walkthroughMoments[state.wtIndex];
    if (m) playCalicoClip(getClipForMove(m), { force: true });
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
      state.currentGameIndex = 0;
      populateGameSelect(games);
      renderAllGamesList();
      el.backupDrawer.open = false;
      await runAnalysis(games[0], 0);
    } catch (err) {
      showError(err.message);
    }
  });

  // Transport + Slider + Wheel + Narrate
  el.btnFirst.addEventListener('click', () => jumpToPly(0));
  el.btnPrev.addEventListener('click', () => jumpToPly(state.ply - 1));
  el.btnPlay.addEventListener('click', toggleAutoPlay);
  el.btnNext.addEventListener('click', () => jumpToPly(state.ply + 1));
  el.btnLast.addEventListener('click', () => state.analysis && jumpToPly(state.analysis.moves.length));
  el.btnNarrate.addEventListener('click', startNarration);
  el.btnPauseNarration.addEventListener('click', togglePauseNarration);
  el.btnStopNarration.addEventListener('click', stopNarration);
  el.btnFlip.addEventListener('click', () => {
    state.flipped = !state.flipped;
    renderBoard();
  });

  el.moveSlider.addEventListener('input', () => jumpToPly(Number(el.moveSlider.value)));

  el.boardWrap.addEventListener('wheel', (e) => {
    if (!state.analysis) return;
    e.preventDefault();
    if (e.deltaY > 0) jumpToPly(state.ply + 1);
    else if (e.deltaY < 0) jumpToPly(state.ply - 1);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (state.mode && e.key !== 'f') return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') jumpToPly(state.ply - 1);
    else if (e.key === 'ArrowRight') jumpToPly(state.ply + 1);
    else if (e.key === ' ') {
      e.preventDefault();
      if (state.narrating) togglePauseNarration();
      else toggleAutoPlay();
    } else if (e.key === 'Home') jumpToPly(0);
    else if (e.key === 'End' && state.analysis) jumpToPly(state.analysis.moves.length);
    else if (e.key.toLowerCase() === 'f') {
      state.flipped = !state.flipped;
      renderBoard();
    }
  });

  el.evalGraph.addEventListener('click', (e) => {
    if (!state.analysis) return;
    const rect = el.evalGraph.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    jumpToPly(Math.round(frac * state.analysis.moves.length));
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
        state.freeBrowse = true;
        state.customBoardFen = null;
        state.hintSquare = null;
        renderBoard();
      }
    });
  });

  // Turning Point controls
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
    revealWalkthroughMoment(`Stronger choice: ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.bestSan}.`, 'warn');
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

  // Practice Drill controls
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
    state.hintSquare = m.bestUci ? m.bestUci.slice(0, 2) : null;
    el.drillFeedback.className = 'feedback-box warn';
    el.drillFeedback.textContent = `Answer: ${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.bestSan}. ${m.coach.advice}`;
    el.drillRetryBtn.classList.remove('hidden');
    renderBoard();
    playCalicoClip(getClipForMove(m));
  });

  el.drillRetryBtn.addEventListener('click', () => loadDrill(state.drillIndex));
  el.drillNextBtn.addEventListener('click', () => {
    const len = state.analysis?.walkthroughMoments.length || 1;
    loadDrill((state.drillIndex + 1) % len);
  });
}

const studio = createStudio({
  state, el, say, warmUp, stopTalk: stopCalicoAudio, render: renderBoard, anim: buildMoveAnimations, sound: playWoodMoveSound,
  makeEngine: () => new StockfishEngine('./vendor/stockfish.js'),
  setMode(mode) {
    stopAutoPlay();
    stopNarration();
    clearBeatChoreography();
    lineShow.token++;
    stopCalicoAudio();
    state.mode = mode;
    state.selectedSquare = state.hintSquare = state.customBoardFen = null;
    el.btnExplain.classList.add('hidden');
    el.btnShowWhy.classList.add('hidden');
  },
  card({ badge = 'Calico', tone = 'best', tag = '', title = '', body = '', advice = '', proof = '' }) {
    el.moveBadge.className = `class-badge badge-${tone}`;
    el.moveBadge.textContent = badge;
    el.turnOwnerTag.textContent = tag;
    el.moveTimeTag.textContent = '';
    el.moveNoteTitle.textContent = title;
    el.moveWhatHappened.textContent = body;
    if (el.moveAdviceBody) {
      el.moveAdviceBody.textContent = advice || 'Scan checks, captures, and loose targets first—then activate your laziest piece toward the center.';
    }
    if (el.sfProofStrip) {
      el.sfProofStrip.textContent = proof || '';
      el.sfProofStrip.classList.toggle('hidden', !proof);
    }
  },
  review(pgn) {
    openDeck('review');
    const games = parsePastedInput(pgn, state.username);
    return runAnalysis(games[0], null);
  }
});
function openDeck(name) {
  document.querySelectorAll('.deck-btn').forEach((b) => b.classList.toggle('active', b.dataset.deck === name));
  document.body.dataset.deck = name;
  if (name === 'review') {
    studio.close();
    state.flipped = state.currentGame?.userColor === 'b';
    if (state.analysis) jumpToPly(state.ply);
    else renderBoard();
  } else studio.open(name);
}
document.querySelectorAll('.deck-btn').forEach((b) => b.addEventListener('click', () => openDeck(b.dataset.deck)));

bindEvents();
renderBoard();
loadGamesForUsername(state.username, true);

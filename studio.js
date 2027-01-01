// Play Calico, Openings and Puzzles (studio.js). Each one borrows the board from app.js through state.mode.
import { Chess } from './vendor/chess.js';
import { judgeMove } from './coach.js';
import { Teller, facts, told, tryMove, winnable, moveWords, wordsFromSan, other } from './explain.js';
import { OPENINGS, LINES } from './openings-data.js';
import { PUZZLES } from './puzzles-data.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const any = (a) => a[Math.floor(Math.random() * a.length)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };

const MISTAKES = 'coach_mistakes_v1', LEARNT = 'coach_openings_v1', RATED = 'coach_puzzles_v1';
const KINDS = { fork: 'Forks', pin: 'Pins and skewers', free: 'Free pieces', mate: 'Checkmates', end: 'Endgames', def: 'Defending' };

/** Keep the user's own mistakes from every reviewed game, to practise later. */
export function rememberMistakes(summary) {
  const old = load(MISTAKES, []), have = new Set(old.map((m) => m.fen));
  const fresh = summary.moves.filter((m) => m.color === summary.game.userColor && ['blunder', 'mistake', 'miss'].includes(m.classification) && m.bestUci && !have.has(m.fenBefore))
    .map((m) => ({ fen: m.fenBefore, best: m.bestUci, played: m.uci, cp: m.whiteCpBefore, kind: m.note?.kind || '', vs: summary.game.opponent, move: m.moveNumber }));
  if (fresh.length) save(MISTAKES, [...fresh, ...old].slice(0, 200));
}

export function createStudio(app) {
  const { state, el } = app;
  const pane = el.deckPane;
  let engine = null, deck = null;
  const brain = () => (engine ||= app.makeEngine());
  const $ = (sel) => pane.querySelector(sel);
  const on = (sel, fn) => $(sel)?.addEventListener('click', fn);
  const you = () => state.username || 'You';
  const salty = (a, b) => (state.salty ? a : b);
  const names = (side) => ({ whiteUser: side === 'w' ? you() : 'Captain Calico', blackUser: side === 'b' ? you() : 'Captain Calico' });

  // ==================================================================== Play Calico
  class Play {
    constructor() { this.tick = 0; }
    close() { this.tick++; }
    open(opening = null) {
      const last = load('coach_play_v1', { side: 'w', level: 'match' });
      const savedCpl = Number(load('coach_calico_cpl_v1', 72)) || 72;
      const startElo = Math.round(Math.max(600, Math.min(2150, 2050 - 9.2 * savedCpl)));
      const board = new Chess().fen();
      state.flipped = false;
      app.setMode({ fen: board, canMove: false, names: names('w') });
      app.card({
        title: 'Fancy a coached match?',
        tag: `Matched ~${startElo} Elo`,
        body: 'I match your skill level dynamically as we play and break down every turn on the board.',
        advice: 'Drop a mistake and we rewind with the concrete punishment, the stronger plan, and the habit rule—just like a live coaching lesson.',
      });
      app.render();
      pane.innerHTML = `<div class="coach-card">
        <h3>Play Calico (Live Skill Match &amp; Coach)</h3>
        <p class="coach-body">He adapts move-by-move to match your live playing strength, explains what every move accomplishes on the board, tests your tactical eye, and lets you rewind blunders.</p>
        <div class="deck-row"><label class="field"><span>You play</span><select id="pSide"><option value="w">White</option><option value="b">Black</option></select></label>
        <label class="field"><span>He plays</span><select id="pLevel"><option value="match">Match my skill (Live ~${startElo} Elo)</option><option value="easy">Gentle (~850 Elo)</option><option value="even">Club (~1200 Elo)</option><option value="hard">Cutthroat (~1650 Elo)</option></select></label>
        <label class="field"><span>Opening</span><select id="pOpening"><option value="">Anything goes</option>${OPENINGS.map((o, i) => `<option value="${i}">${esc(o.name)}</option>`).join('')}</select></label></div>
        <div class="coach-actions"><button id="pStart" class="btn btn-primary">Start coached game</button></div></div>`;
      $('#pSide').value = last.side;
      $('#pLevel').value = ['match', 'easy', 'even', 'hard'].includes(last.level) ? last.level : 'match';
      if (opening) { $('#pOpening').value = String(OPENINGS.indexOf(opening)); $('#pSide').value = opening.side; }
      $('#pOpening').addEventListener('change', (e) => { if (e.target.value) $('#pSide').value = OPENINGS[e.target.value].side; });
      on('#pStart', () => this.start($('#pSide').value, $('#pLevel').value, OPENINGS[$('#pOpening').value] || null));
    }
    start(side, level, opening) {
      save('coach_play_v1', { side, level });
      const baseCpl = Number(load('coach_calico_cpl_v1', 72)) || 72;
      const matchedElo = Math.round(Math.max(600, Math.min(2150, 2050 - 9.2 * baseCpl)));
      Object.assign(this, { side, level, opening, g: new Chess(), hist: [], tries: 0, hints: 0, quiz: null, slipped: false, asked: '', left: false, over: false, baseCpl, liveCpls: [], matchedElo });
      this.teller = new Teller({ rival: 'I' });
      state.flipped = side === 'b';
      pane.innerHTML = `<div class="coach-card"><div id="pSkillBar" class="muted" style="font-size:12px;font-weight:700;margin-bottom:8px;color:#e8b84b">⚔️ ${level === 'match' ? `Live Skill Match: ~${matchedElo} Elo` : `Preset: ${level.toUpperCase()}`}</div>
        <div id="pQuiz" class="feedback-box hidden"></div>
        <div class="coach-actions"><button id="pHint" class="btn btn-ghost btn-sm">💡 Hint</button><button id="pBack" class="btn btn-ghost btn-sm">↩ Take back</button>
        <button id="pKeep" class="btn btn-ghost btn-sm hidden">Keep my move</button><button id="pStop" class="btn btn-ghost btn-sm">🏳 End game</button></div>
        <div id="pMoves" class="play-moves"></div></div>`;
      on('#pHint', () => this.hint());
      on('#pBack', () => this.back());
      on('#pStop', () => this.finish(true));
      const hello = opening ? `${opening.name}. ${opening.idea}` : any(['Right then. Show me what you\'ve got—I\'m matching your pace move for move.', 'Board\'s set. Play sharp and I\'ll tighten right up with you.', 'Come on then. Let\'s play and break down the board as we go.']);
      const plan = opening ? opening.plan : 'Claim the center with pawns, develop knights and bishops off the back rank before your queen, and castle early.';
      this.mode({ canMove: false });
      app.card({ title: opening ? opening.name : 'Game on', tag: level === 'match' ? `Matched ~${matchedElo} Elo` : level, body: hello, advice: plan });
      if (side === 'w') { app.say(`${hello} ${opening ? opening.plan : ''}`.trim()); this.ready(); } else this.his(hello);
    }
    mode(extra = {}) {
      const last = this.hist[this.hist.length - 1];
      const keepTalking = extra.quiet;
      const m = { fen: this.g.fen(), last: last?.mv, canMove: true, names: names(this.side), cp: this.cp ?? 20, mate: this.mate ?? null, onMove: (mv) => this.mine(mv), onTap: (sq) => this.tap(sq), ...extra };
      if (state.mode && keepTalking) { state.mode = m; state.selectedSquare = state.hintSquare = null; } else app.setMode(m);
      app.render(extra.anim ? app.anim(extra.anim) : null);
      const list = $('#pMoves');
      if (list) list.textContent = this.g.history().map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join('  ');
    }
    look() { this.base = brain().analyze(this.g.fen(), { depth: 12 }); return this.base; }
    ready() { this.look(); this.hints = 0; this.mode({ quiet: true }); }
    inLine() { // the opening being practised, if the game is still in it
      const line = this.opening?.moves.split(' '), h = this.g.history();
      return line && h.every((s, i) => s === line[i]) ? line[h.length] || null : null;
    }

    async mine(mv) {
      const tick = ++this.tick, book = this.inLine(), fenBefore = this.g.fen();
      this.setQuiz('');
      const base = this.base || this.look();
      this.g.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
      this.hist.push({ mv, fenBefore });
      app.stopTalk();
      app.sound(mv.captured ? 'capture' : 'move');
      this.mode({ canMove: false, quiet: true });
      const before = await base;
      const after = await this.score();
      if (tick !== this.tick) return;
      const e = judgeMove({ fenBefore, fenAfter: this.g.fen(), mv, before, after, ply: this.hist.length, foeSlipped: this.slipped });
      if (this.tries === 0) {
        const cpl = Math.max(0, Math.min(280, Math.round(e.cpLoss || 0)));
        this.liveCpls.push(cpl);
        this.updateMatchedSkill();
      }
      const prev = this.hist[this.hist.length - 2]?.mv || null;
      const n = this.teller.note(e, true, prev);
      const bad = ['blunder', 'mistake', 'miss'].includes(e.classification) && mv.san !== book;
      if (bad && this.tries < 2 && !this.g.isGameOver()) return this.rewind(tick, e, n);
      this.settle(e, n, after, book);
    }
    updateMatchedSkill() {
      let ewma = this.baseCpl;
      if (this.liveCpls.length) {
        ewma = this.liveCpls[0];
        for (let i = 1; i < this.liveCpls.length; i++) ewma = 0.58 * ewma + 0.42 * this.liveCpls[i];
      }
      const w = Math.min(0.7, 0.22 * this.liveCpls.length);
      let eff = (1 - w) * this.baseCpl + w * ewma;
      const userCp = (this.cp ?? 0) * (this.side === 'w' ? 1 : -1);
      if (userCp > 100) eff -= Math.min(24, (userCp - 100) * 0.08);
      else if (userCp < -240) eff += Math.min(20, (-userCp - 240) * 0.06);
      this.effCpl = Math.max(15, Math.min(175, eff));
      this.matchedElo = Math.round(Math.max(600, Math.min(2150, 2050 - 9.2 * this.effCpl)));
      const bar = $('#pSkillBar');
      if (bar && this.level === 'match') {
        const tier = this.matchedElo >= 1650 ? 'Admiral' : this.matchedElo >= 1380 ? 'Cutthroat Captain' : this.matchedElo >= 1120 ? 'Seasoned Privateer' : 'Corsair';
        bar.textContent = `⚔️ Live Skill Match: ~${this.matchedElo} Elo (${tier})`;
      }
    }
    async score() {
      if (this.g.isCheckmate()) { const w = this.g.turn() === 'w'; return { whiteCp: w ? -10000 : 10000, whiteMate: null, bestMove: '', pv: [] }; }
      if (this.g.isGameOver()) return { whiteCp: 0, whiteMate: null, bestMove: '', pv: [] };
      return brain().analyze(this.g.fen(), { depth: 12 });
    }
    async rewind(tick, e, n) {
      this.tries++;
      const quip = n.quip ? n.quip[state.salty ? 'salty' : 'clean'] : '';
      const onBoardText = [quip, n.wrong || 'That move gives away serious tactical ground.'].filter(Boolean).join(' ');
      const contLine = (n.instead || []).slice(0, 3).map((s) => s.san).join(' → ');
      const adviceParts = [
        this.tries > 1 ? n.better : (this.nudge(e.fenBefore, e.bestUci) + (n.rule ? ` ${n.rule}` : '')),
        this.tries > 1 && n.rule ? n.rule : '',
        this.tries === 1 ? 'Let\'s rewind—spot the stronger move (or click Keep my move to play on).' : 'Here is the stronger plan on the board—try playing it now.',
      ].filter(Boolean).join(' ');
      const proof = contLine ? `SF19 Best Line: ${contLine}` : '';
      const arrows = [];
      if (n.arrows.reply) arrows.push([...n.arrows.reply, 'bad']);
      if (this.tries > 1 && n.arrows.best) arrows.push([...n.arrows.best, 'good']);
      app.card({
        badge: e.classification,
        tone: e.classification,
        tag: `Matched ~${this.matchedElo} Elo`,
        title: `${e.san} — ${n.headline || 'Take another look'}`,
        body: onBoardText,
        advice: adviceParts,
        proof,
      });
      this.mode({ canMove: false, quiet: true, cp: e.whiteCpAfter, arrows });
      const keep = $('#pKeep');
      keep.classList.remove('hidden');
      keep.onclick = () => { if (tick !== this.tick) return; this.tick++; app.stopTalk(); keep.classList.add('hidden'); this.settle(e, null, { whiteCp: e.whiteCpAfter, whiteMate: e.whiteMateAfter }, null); };
      const spoken = [onBoardText, adviceParts].filter(Boolean).join(' ');
      await Promise.all([app.say(spoken, 'heartbreak'), wait(3600)]);
      if (tick !== this.tick) return;
      keep.classList.add('hidden');
      this.g.undo(); this.hist.pop();
      this.mode({ quiet: true, arrows: this.tries > 1 && n.arrows.best ? [[...n.arrows.best, 'good']] : [] });
      this.look();
    }
    settle(e, n, after, book) {
      this.tries = 0;
      this.cp = after.whiteCp; this.mate = after.whiteMate;
      this.foeCp = after.whiteCp;
      if (this.g.isGameOver()) return this.finish();
      let line = '', adviceNote = '';
      if (n) {
        const mvObj = tryMove(e.fenBefore, e.uci);
        const nice = ['great', 'best', 'excellent'].includes(e.classification);
        if (e.classification === 'great' && n.quip) line = n.quip[state.salty ? 'salty' : 'clean'] + ' ';
        if (mvObj && n.did) line += `Your ${moveWords(mvObj)}: ${n.did}`;
        if (e.classification === 'inaccuracy' && n.better) adviceNote = `${n.wrong ? n.wrong + ' ' : ''}${n.better}`;
        else if (n.also) adviceNote = n.also;
        else if (nice && n.did) adviceNote = `Strong discipline—${n.did.replace(/^It /i, 'that move ')}`;
      }
      if (this.opening && book && e.san !== book && !this.left) {
        this.left = true;
        adviceNote = `Main ${this.opening.name} book plays ${wordsFromSan(book)} here, though your move is playable. ${adviceNote}`.trim();
      }
      this.his(line.trim(), adviceNote.trim(), e);
    }

    async his(said = '', userAdvice = '', userEval = null) {
      const tick = ++this.tick, fenBefore = this.g.fen();
      this.mode({ canMove: false, quiet: true });
      const book = this.inLine();
      let mv = book ? this.g.move(book) : null;
      if (!mv) {
        const uci = await this.choose(fenBefore);
        if (tick !== this.tick) return;
        mv = this.g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      }
      const prev = this.hist[this.hist.length - 1]?.mv || null;
      this.hist.push({ mv, fenBefore });
      const base = this.g.isGameOver() ? await this.score() : await this.look();
      if (tick !== this.tick) return;
      const was = this.foeCp ?? 20, sign = this.side === 'w' ? 1 : -1;
      this.slipped = (base.whiteCp - was) * sign > 130;
      this.cp = base.whiteCp; this.mate = base.whiteMate;
      this.updateMatchedSkill();
      app.sound(mv.captured ? 'capture' : 'move');
      this.hints = 0;
      this.mode({ canMove: !this.g.isGameOver(), quiet: true, anim: mv });
      if (this.g.isGameOver()) return this.finish();
      const fs = facts(fenBefore, mv, this.g.fen(), { own: 'my', foe: 'your', prev, moveNumber: this.g.moveNumber() });
      const hisPurpose = told(fs);
      const how = `${any(['I\'ll play', 'My answer:', 'I\'m going', 'Here\'s mine:'])} ${moveWords(mv)}. ${hisPurpose}`.trim();
      const quiz = this.ask(base);

      // Build concrete coaching guidance for the user's upcoming turn (just like the coaching video!)
      const nextBest = tryMove(this.g.fen(), base.bestMove);
      const nextFs = nextBest ? facts(this.g.fen(), nextBest, nextBest.fenAfter, { own: 'your', foe: 'my', prev: mv, moveNumber: this.g.moveNumber() }) : [];
      const topNext = nextFs[0];
      let nextPlan = '';
      if (quiz) nextPlan = quiz;
      else if (topNext && ['save', 'guard', 'escape', 'block'].includes(topNext.k)) nextPlan = `Watch my threat first: look for a move that ${topNext.text}.`;
      else if (topNext && ['free', 'win', 'fork', 'pin', 'skewer', 'matethreat'].includes(topNext.k)) nextPlan = `Tactical alert: there is a chance on the board to ${topNext.text.replace(/^captures |^wins |^forks |^pins /, (m) => ({ 'captures ': 'capture ', 'wins ': 'win ', 'forks ': 'fork ', 'pins ': 'pin ' }[m] || m))}.`;
      else if (topNext && topNext.w >= 40) nextPlan = `Plan for your turn: look to ${topNext.text.replace(/^(develops|castles|stakes|seizes|plants|advances|clears|opens)/, (w) => w.replace(/s$/, ''))}.`;
      else nextPlan = 'Scan checks, captures, and threats first—then improve your least active piece.';

      const fullAdvice = [userAdvice, nextPlan].filter(Boolean).join(' ');
      const proof = userEval?.pvBest?.length ? `Last turn best line: ${userEval.pvBest.slice(0, 3).join(' ')}` : '';

      app.card({
        badge: 'Your turn',
        tone: 'best',
        tag: this.level === 'match' ? `Calico (~${this.matchedElo} Elo) played ${mv.san}` : `Calico played ${mv.san}`,
        title: `${cap(moveWords(mv))}`,
        body: [said, `My reply (${mv.san}): ${hisPurpose || 'Developing smoothly.'}`].filter(Boolean).join(' '),
        advice: fullAdvice,
        proof,
      });
      this.setQuiz(quiz);
      app.say([said, how, quiz || nextPlan].filter(Boolean).join(' '));
    }
    /** Adaptive move selector: dynamically matches your rolling CPL & board tension when level === 'match'. */
    async choose(fen) {
      let depth = 8, soft = 55, most = 200;
      if (this.level === 'match') {
        const cpl = this.effCpl ?? this.baseCpl ?? 72;
        depth = cpl <= 38 ? 12 : cpl <= 62 ? 10 : cpl <= 95 ? 9 : 7;
        soft = Math.round(Math.max(14, Math.min(135, cpl * 0.78)));
        most = Math.round(Math.max(42, Math.min(380, cpl * 2.35)));
      } else {
        depth = { easy: 6, even: 9, hard: 12 }[this.level] || 9;
        [soft, most] = { easy: [130, 420], even: [55, 190], hard: [16, 60] }[this.level] || [55, 190];
      }
      const list = await brain().candidates(fen, { n: 7, depth });
      if (!list.length) return new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ''))[0];
      // Prevent trivial 1-move hangs when matched above ~1050 Elo
      const clean = (this.matchedElo >= 1050 && list.length > 1)
        ? (list.filter((c, idx) => idx === 0 || (list[0].score - c.score) <= most) || list)
        : list;
      const odds = clean.map((c) => { const loss = clean[0].score - c.score; return loss > most ? 0 : Math.exp(-loss / soft); });
      const sum = odds.reduce((a, b) => a + b, 0);
      if (sum <= 0) return clean[0].uci;
      let r = Math.random() * sum;
      return (clean.find((_, i) => (r -= odds[i]) <= 0) || clean[0]).uci;
    }

    /** A small test, only when the board really holds one. */
    ask(base) {
      const fen = this.g.fen(), best = tryMove(fen, base.bestMove), foe = other(this.side);
      this.quiz = null;
      if (!best) return '';
      const mate = base.whiteMate === null ? 0 : base.whiteMate * (this.side === 'w' ? 1 : -1);
      const top = facts(fen, best, best.fenAfter, { own: 'your', foe: 'my', prev: this.hist[this.hist.length - 1].mv })[0];
      const key = `${top?.k}${top?.sq || best.to}`;
      if (mate > 0 && mate <= 3) return `There's checkmate in ${mate} here. Find it.`;
      if (key === this.asked) return '';
      const loot = winnable(fen, this.side).filter((t) => t.gain >= 2);
      if (['free', 'win'].includes(top?.k) && loot.some((t) => t.sq === best.to)) {
        this.asked = key;
        this.quiz = { squares: loot.map((t) => t.sq), yes: any(['That\'s the one. Now, can you take it?', 'Aye, that\'s loose. Help yourself.']), no: 'Not that one. Which of mine has nobody watching its back?' };
        return any(['One of my pieces is there for the taking. Tap it.', 'I\'ve left something loose. Which piece? Tap it.']);
      }
      if (['fork', 'pin', 'skewer', 'matethreat'].includes(top?.k)) {
        this.asked = key;
        return { fork: 'There\'s a fork on the board. Can you find it?', pin: 'You can pin something of mine. See it?', skewer: 'There\'s a skewer here. Can you spot it?', matethreat: 'You\'ve got a move that threatens checkmate. Where?' }[top.k];
      }
      const danger = this.g.inCheck() ? [] : winnable(fen, foe).filter((t) => t.gain >= 2);
      if (danger.length && this.asked !== danger[0].sq) {
        this.asked = danger[0].sq;
        this.quiz = { squares: danger.map((t) => t.sq), yes: any(['Right, that\'s what I\'m after. Do something about it.', 'Good eye. Now save it.']), no: 'Not that one. Look at what my pieces are pointing at.', mine: true };
        return any(['I\'m after one of your pieces. Tap the one in trouble.', 'Something of yours is in danger. Which one? Tap it.']);
      }
      return '';
    }
    tap(sq) {
      const q = this.quiz;
      if (!q || state.selectedSquare) return false;
      const p = this.g.get(sq);
      if (!p) return false;
      if (q.squares.includes(sq)) {
        this.quiz = null;
        this.setQuiz(q.yes, 'good');
        app.say(q.yes);
        state.mode.rings = [[sq, q.mine ? 'bad' : 'good']];
        if (q.mine) return false; // and it is picked up, ready to move
        app.render();
        return true;
      }
      if (q.mine || p.color === this.side) return false; // they are simply picking up a piece to move
      this.setQuiz(q.no, 'warn');
      return true;
    }
    setQuiz(text, tone = '') {
      const box = $('#pQuiz');
      if (!box) return;
      box.className = `feedback-box ${tone}${text ? '' : ' hidden'}`;
      box.textContent = text;
      if (!text) this.quiz = null;
    }
    nudge(fen, uci) {
      const best = tryMove(fen, uci);
      if (!best) return '';
      const f = facts(fen, best, best.fenAfter, { own: 'your', foe: 'my' })[0];
      return f && f.w >= 15 ? `Look for a move that ${f.text}.` : 'Have a look at your least busy piece.';
    }
    async hint() {
      if (!state.mode?.canMove || this.over) return;
      const tick = this.tick, base = await (this.base || this.look()), best = tryMove(this.g.fen(), base.bestMove);
      if (!best || tick !== this.tick) return;
      this.hints++;
      const text = this.hints === 1 ? this.nudge(this.g.fen(), base.bestMove) : this.hints === 2 ? 'This piece here wants to move.' : `${cap(moveWords(best))}. ${told(facts(this.g.fen(), best, best.fenAfter, { own: 'your', foe: 'my' }))}`;
      state.mode.rings = this.hints === 2 ? [[best.from, 'good']] : [];
      state.mode.arrows = this.hints >= 3 ? [[best.from, best.to, 'good']] : [];
      app.render();
      this.setQuiz(text);
      app.say(text);
    }
    back() {
      if (!this.hist.length || this.over) return;
      this.tick++;
      app.stopTalk();
      $('#pKeep').classList.add('hidden');
      do { this.g.undo(); this.hist.pop(); } while (this.hist.length && this.g.turn() !== this.side);
      if (this.g.turn() !== this.side) return this.his();
      this.tries = 0;
      this.setQuiz('');
      app.card({ title: 'Your move again', body: 'No harm done. Have another look.' });
      this.ready();
    }
    finish(quit = false) {
      this.tick++;
      this.over = true;
      const won = this.g.isCheckmate() && this.g.turn() !== this.side, lost = this.g.isCheckmate() && !won;
      if (this.liveCpls?.length >= 3) {
        const avg = this.liveCpls.reduce((a, b) => a + b, 0) / this.liveCpls.length;
        const adj = won ? -7 : lost ? 7 : 0;
        const nextCpl = Math.round(Math.max(16, Math.min(175, 0.6 * (this.baseCpl || 72) + 0.4 * avg + adj)));
        save('coach_calico_cpl_v1', nextCpl);
      }
      const text = won ? salty('Well, bugger me. You got me. Proper good game, that.', 'Well, you got me. Proper good game, that.')
        : lost ? salty('That\'s checkmate, mate. Don\'t sulk, we\'ll go over it and you\'ll give me hell next time.', 'That\'s checkmate. We\'ll go over it, and you\'ll get me next time.')
        : quit ? 'Calling it there. Let\'s see how you did.' : 'A draw. Nobody drowns today.';
      this.mode({ canMove: false, quiet: true });
      app.card({ badge: won ? 'You won' : lost ? 'I won' : 'Done', tone: won ? 'great' : 'good', title: won ? 'You beat Calico' : lost ? 'Checkmate' : quit ? 'Game ended' : 'A draw', body: text });
      const result = won ? (this.side === 'w' ? '1-0' : '0-1') : lost ? (this.side === 'w' ? '0-1' : '1-0') : this.g.isGameOver() ? '1/2-1/2' : '*';
      const n = names(this.side), moves = this.g.history().map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ');
      const pgn = `[Event "Practice with Calico"]\n[White "${n.whiteUser.replace(/["\\]/g, '')}"]\n[Black "${n.blackUser.replace(/["\\]/g, '')}"]\n[Result "${result}"]\n\n${moves} ${result}`;
      pane.innerHTML = `<div class="coach-card"><h3>${won ? 'You beat him!' : 'Game over'}</h3><div class="coach-actions">${this.hist.length > 1 ? '<button id="pReview" class="btn btn-primary">Go over it move by move</button>' : ''}<button id="pAgain" class="btn btn-ghost">New game</button></div></div>`;
      on('#pReview', () => app.review(pgn));
      on('#pAgain', () => this.open());
      app.say(text, won ? 'hype' : null);
    }
  }

  // ==================================================================== Openings
  class Openings {
    constructor() { this.tick = 0; this.group = 'all'; this.find = ''; }
    close() { this.tick++; }
    open() {
      state.flipped = false;
      app.setMode({ fen: new Chess().fen(), canMove: false, names: { whiteUser: 'White', blackUser: 'Black' } });
      app.card({ badge: 'Openings', title: 'Pick a line', body: 'Fifty openings, and every named line that comes off them. Watch one through, then play it from memory.' });
      app.render();
      pane.innerHTML = `<div class="coach-card"><div class="deck-row"><input id="oFind" type="search" placeholder="Search openings and lines..." />
        <select id="oGroup"><option value="all">All 50</option><option value="w">For White</option><option value="b">For Black</option><option value="e4">After e4</option><option value="d4">After d4</option><option value="other">Other starts</option></select></div>
        <div id="oList" class="opening-list"></div></div>`;
      $('#oFind').value = this.find; $('#oGroup').value = this.group;
      $('#oFind').addEventListener('input', (e) => { this.find = e.target.value; this.list(); });
      $('#oGroup').addEventListener('change', (e) => { this.group = e.target.value; this.list(); });
      this.list();
    }
    list() {
      const learnt = load(LEARNT, {}), q = this.find.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const hit = (s) => !q || s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q);
      const main = OPENINGS.filter((o) => (this.group === 'all' || o.side === this.group || o.group === this.group) && hit(o.name));
      const more = q.length >= 3 ? LINES.filter((l) => hit(l.name)).slice(0, 60) : [];
      $('#oList').innerHTML = main.map((o) => `<button class="opening-row" data-o="${OPENINGS.indexOf(o)}"><b>${esc(o.name)}</b><span class="side-tag ${o.side}">${o.side === 'w' ? 'White' : 'Black'}</span><i>${learnt[o.name] ? `✓ ${learnt[o.name]}` : ''}</i><small>${esc(o.moves.split(' ').slice(0, 6).join(' '))}</small></button>`).join('')
        + (more.length ? `<div class="muted list-head">Named lines</div>${more.map((l) => `<button class="opening-row" data-l="${LINES.indexOf(l)}"><b>${esc(l.name)}</b><small>${esc(l.moves)}</small></button>`).join('')}` : '')
        || '<p class="muted pad">Nothing by that name.</p>';
      $('#oList').querySelectorAll('[data-o]').forEach((b) => b.addEventListener('click', () => this.show(OPENINGS[b.dataset.o])));
      $('#oList').querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => {
        const l = LINES[b.dataset.l], home = OPENINGS.find((o) => o.families.some((f) => l.name.startsWith(f)));
        this.show(home || { name: l.name.split(':')[0], side: l.moves.split(' ').length % 2 ? 'w' : 'b', families: [l.name.split(':')[0]], moves: l.moves, idea: '', plan: '', loose: true }, l);
      }));
    }
    show(o, line = null) {
      this.o = o;
      const more = LINES.filter((l) => o.families.some((f) => l.name.startsWith(f)));
      pane.innerHTML = `<div class="coach-card"><button id="oBack" class="btn btn-ghost btn-sm">← All openings</button>
        <h3 class="opening-title">${esc(o.name)} <span class="side-tag ${o.side}">${o.side === 'w' ? 'White' : 'Black'}</span></h3>
        <p class="coach-body">${esc(o.idea)} ${esc(o.plan)}</p>
        <label class="field"><span>Line (${more.length + (o.loose ? 0 : 1)})</span><select id="oLine">${o.loose ? '' : '<option value="-1">Main line</option>'}${more.map((l) => `<option value="${LINES.indexOf(l)}">${esc(l.name.replace(/^[^:]+: /, ''))} (${Math.ceil(l.moves.split(' ').length / 2)})</option>`).join('')}</select></label>
        <div class="coach-actions deck-gap"><button id="oWatch" class="btn btn-ghost">▶ Watch it</button><button id="oDrill" class="btn btn-primary">Play it yourself</button>${o.loose ? '' : '<button id="oFight" class="btn btn-ghost">⚔️ Try it on Calico</button>'}</div>
        <div id="oSteps" class="line-bar"></div><div id="oSay" class="feedback-box hidden"></div>
        <div class="coach-actions"><button id="oPrev" class="btn btn-ghost btn-sm">◀ Back</button><button id="oNext" class="btn btn-ghost btn-sm">Next ▶</button><button id="oHint" class="btn btn-ghost btn-sm hidden">💡 Hint</button></div></div>`;
      if (line) $('#oLine').value = String(LINES.indexOf(line));
      on('#oBack', () => { this.tick++; this.open(); });
      on('#oWatch', () => this.watch());
      on('#oDrill', () => this.drill());
      on('#oFight', () => { this.tick++; openWith('play', o); });
      on('#oPrev', () => this.go(this.i - 1));
      on('#oNext', () => this.go(this.i + 1));
      on('#oHint', () => this.hint());
      $('#oLine').addEventListener('change', () => this.pick());
      state.flipped = o.side === 'b';
      this.pick();
    }
    pick() {
      this.tick++;
      const l = LINES[$('#oLine').value];
      this.name = l ? l.name : this.o.name;
      const c = new Chess();
      this.moves = (l ? l.moves : this.o.moves).split(' ').map((san, i, all) => {
        const fenBefore = c.fen(), mv = c.move(san), side = mv.color === this.o.side;
        return { ...mv, fenBefore, fenAfter: c.fen(), n: i };
      });
      let prev = null;
      for (const m of this.moves) {
        const mine = m.color === this.o.side;
        m.text = `${cap(moveWords(m))}. ${told(facts(m.fenBefore, m, m.fenAfter, { own: mine ? 'your' : 'their', foe: mine ? 'their' : 'your', prev, moveNumber: Math.floor(m.n / 2) + 1 }))}`;
        prev = m;
      }
      this.drilling = false;
      this.go(0);
    }
    board(anim = null, extra = {}) {
      const m = this.moves[this.i - 1];
      app.setMode({ fen: m ? m.fenAfter : new Chess().fen(), last: m, canMove: false, names: { whiteUser: 'White', blackUser: 'Black' }, ...extra });
      app.render(anim ? app.anim(anim) : null);
      $('#oSteps').innerHTML = this.moves.map((x, i) => `${i % 2 ? '' : `<span class="muted">${i / 2 + 1}.</span>`}<button class="line-chip${i === this.i - 1 ? ' active' : ''}" data-i="${i + 1}">${this.drilling && i >= this.i ? '·' : esc(x.san)}</button>`).join('');
      $('#oSteps').querySelectorAll('.line-chip').forEach((b) => b.addEventListener('click', () => { if (!this.drilling) this.go(Number(b.dataset.i)); }));
      $('#oHint').classList.toggle('hidden', !this.drilling);
      $('#oPrev').classList.toggle('hidden', this.drilling);
      $('#oNext').classList.toggle('hidden', this.drilling);
    }
    go(i, quiet = true) {
      if (quiet) { this.tick++; this.drilling = false; }
      const was = this.i;
      this.i = Math.max(0, Math.min(this.moves.length, i));
      const m = this.moves[this.i - 1];
      this.board(m && this.i === was + 1 ? m : null);
      if (m) app.sound(m.captured ? 'capture' : 'move');
      app.card({ badge: 'Openings', title: this.name, tag: m ? `Move ${Math.ceil(this.i / 2)}` : '', body: m ? m.text : this.o.idea || 'Step through it, or play it yourself.' });
    }
    async watch() {
      const tick = ++this.tick;
      this.drilling = false;
      if (this.i >= this.moves.length) this.i = 0;
      if (!this.i) { this.go(0, false); await Promise.all([app.say(`${this.name}. ${this.o.idea}`), wait(1500)]); }
      while (this.i < this.moves.length) {
        if (tick !== this.tick) return;
        this.go(this.i + 1, false);
        app.warmUp(this.moves[this.i]?.text);
        await Promise.all([app.say(this.moves[this.i - 1].text), wait(1600)]);
      }
      if (tick === this.tick && this.o.plan) { app.card({ badge: 'Openings', title: 'From here', body: this.o.plan }); app.say(`From here: ${this.o.plan}`); }
    }
    drill() {
      this.tick++;
      this.drilling = true;
      this.i = 0; this.misses = 0; this.wrong = 0;
      this.say('Your turn to remember it.', '');
      app.card({ badge: 'From memory', title: this.name, body: `You're ${this.o.side === 'w' ? 'White' : 'Black'}. Play the line.` });
      this.turn();
    }
    say(text, tone = '') { const b = $('#oSay'); b.className = `feedback-box ${tone}${text ? '' : ' hidden'}`; b.textContent = text; }
    async turn(anim = null) {
      const tick = this.tick, next = this.moves[this.i];
      if (!next) return this.done(anim);
      const mine = next.color === this.o.side;
      this.board(anim, { canMove: mine, onMove: (mv) => this.played(mv) });
      if (mine) return;
      await wait(650);
      if (tick !== this.tick) return;
      this.i++;
      app.sound(next.captured ? 'capture' : 'move');
      this.turn(next);
    }
    played(mv) {
      const want = this.moves[this.i];
      if (mv.san === want.san) {
        this.i++; this.wrong = 0;
        app.sound(mv.captured ? 'capture' : 'move');
        this.say(want.text, 'good');
        return this.turn();
      }
      this.wrong++; this.misses++;
      this.say(`${mv.san} isn't the line. ${this.wrong > 1 ? 'Here it is.' : 'Try again.'}`, 'warn');
      if (this.wrong > 1) state.mode.arrows = [[want.from, want.to, 'good']];
      app.render();
    }
    hint() {
      const want = this.moves[this.i];
      if (!want || !state.mode?.canMove) return;
      this.misses++;
      const asked = state.mode.rings?.length;
      state.mode.rings = [[want.from, 'good']];
      if (asked) state.mode.arrows = [[want.from, want.to, 'good']];
      app.render();
    }
    done(anim) {
      this.drilling = false;
      this.board(anim);
      const clean = !this.misses;
      if (clean) { const l = load(LEARNT, {}); if (this.name === this.o.name) l[this.o.name] = (l[this.o.name] || 0) + 1; save(LEARNT, l); }
      const text = `${clean ? any(['Every move, from memory. Good.', 'Spot on, start to finish.']) : `That's the line, with ${this.misses} slip${this.misses > 1 ? 's' : ''}. Run it again.`}${this.o.plan ? ` From here: ${this.o.plan}` : ''}`;
      this.say(text, clean ? 'good' : 'warn');
      app.say(text, clean ? 'hype' : null);
    }
  }

  // ==================================================================== Puzzles
  class Puzzles {
    constructor() { this.tick = 0; this.kind = 'fork'; }
    close() { this.tick++; }
    open() {
      const own = load(MISTAKES, []);
      if (this.kind === 'own' && !own.length) this.kind = 'fork';
      app.card({ badge: 'Puzzles', title: 'Find the move', body: 'No chatter. Just find it.' });
      pane.innerHTML = `<div class="coach-card"><div class="drill-pills" id="zKinds"><button class="drill-pill" data-k="own" ${own.length ? '' : 'disabled'}>From your games (${own.length})</button>${Object.entries(KINDS).map(([k, v]) => `<button class="drill-pill" data-k="${k}">${v}</button>`).join('')}<button class="drill-pill" data-k="mix">Mixed</button></div>
        <h3 id="zTitle" class="opening-title"></h3><div id="zSay" class="feedback-box hidden"></div>
        <div class="coach-actions"><button id="zHint" class="btn btn-ghost btn-sm">💡 Hint</button><button id="zShow" class="btn btn-ghost btn-sm">Show me</button><button id="zNext" class="btn btn-primary btn-sm">Next puzzle →</button></div>
        <p class="muted" id="zScore"></p></div>`;
      pane.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => { this.kind = b.dataset.k; this.next(); }));
      on('#zHint', () => this.hint()); on('#zShow', () => this.reveal()); on('#zNext', () => this.next());
      this.next();
    }
    book() { return load(RATED, { rating: 700, solved: 0, tried: 0, seen: [] }); }
    say(text, tone = '') { const b = $('#zSay'); b.className = `feedback-box ${tone}${text ? '' : ' hidden'}`; b.textContent = text; }
    async next() {
      const tick = ++this.tick, b = this.book();
      Object.assign(this, { slips: 0, hints: 0, scored: false, over: false });
      pane.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('active', x.dataset.k === this.kind));
      this.say('');
      if (this.kind === 'own') {
        const own = load(MISTAKES, []), m = own[(this.at = ((this.at ?? -1) + 1) % own.length)];
        Object.assign(this, { p: null, own: m, fen: m.fen, line: [m.best], i: 0 });
        this.side = m.fen.split(' ')[1];
        $('#zTitle').textContent = `Move ${m.move} against ${m.vs}. You went wrong here.`;
        this.board();
      } else {
        const pool = PUZZLES.filter((p) => (this.kind === 'mix' || p.kind === this.kind) && !b.seen.includes(p.fen));
        const near = (pool.length ? pool : PUZZLES).slice().sort((x, y) => Math.abs(x.rating - b.rating) - Math.abs(y.rating - b.rating)).slice(0, 12);
        const p = any(near);
        Object.assign(this, { p, own: null, fen: p.fen, line: p.moves, i: 0 });
        this.side = other(p.fen.split(' ')[1]);
        $('#zTitle').textContent = `${this.side === 'w' ? 'White' : 'Black'} to move`;
        this.board({ canMove: false });
        await wait(600);
        if (tick !== this.tick) return;
        this.push(this.line[this.i++]);
      }
      this.score();
    }
    score() { const b = this.book(); $('#zScore').textContent = `Your puzzle rating: ${b.rating}. Solved ${b.solved} of ${b.tried}.`; }
    board(extra = {}) {
      state.flipped = this.side === 'b';
      app.setMode({ fen: this.fen, last: this.last, canMove: true, names: names(this.side), onMove: (mv) => this.played(mv), ...extra });
      app.render(extra.anim ? app.anim(extra.anim) : null);
    }
    push(uci) {
      const mv = tryMove(this.fen, uci);
      this.fen = mv.fenAfter; this.last = mv;
      app.sound(mv.captured ? 'capture' : 'move');
      this.board({ anim: mv });
    }
    async played(mv) {
      const uci = mv.from + mv.to + (mv.promotion || ''), want = this.line[this.i], tick = this.tick;
      let right = uci === want || mv.san.includes('#');
      const got = tryMove(this.fen, uci);
      if (!right && this.own && uci !== this.own.played) {
        this.board({ canMove: false, fen: got.fenAfter, last: got });
        const a = await brain().analyze(got.fenAfter, { depth: 12 });
        if (tick !== this.tick) return;
        right = (this.own.cp - a.whiteCp) * (this.side === 'w' ? 1 : -1) < 60;
      }
      if (!right) {
        this.slips++;
        this.rate(false);
        this.say(this.own && uci === this.own.played ? 'That\'s what you played last time. Look again.' : any(['Not that one.', 'Nope. Look again.', 'Close, but no.']), 'warn');
        return this.board();
      }
      this.push(uci); this.i++;
      if (this.i >= this.line.length || mv.san.includes('#')) return this.solved(got);
      this.say('Good. Keep going.', 'good');
      state.mode.canMove = false;
      await wait(650);
      if (tick !== this.tick) return;
      this.push(this.line[this.i++]);
    }
    solved(mv) {
      this.over = true;
      this.rate(!this.slips && !this.hints);
      state.mode.canMove = false;
      const f = facts(new Chess(mv.before || this.fen).fen(), mv, mv.fenAfter, { own: 'your', foe: 'their' });
      this.say(`${any(['That\'s it.', 'Got it.', 'Nice.'])} ${told(f, 1)}`, 'good');
      if (this.own && !this.slips && !this.hints) { save(MISTAKES, load(MISTAKES, []).filter((m) => m.fen !== this.own.fen)); this.at--; }
      this.score();
    }
    rate(won) {
      if (this.scored) return;
      this.scored = true;
      const b = this.book();
      b.tried++;
      if (won) b.solved++;
      if (this.p) {
        const expect = 1 / (1 + 10 ** ((this.p.rating - b.rating) / 400));
        b.rating = Math.max(300, Math.round(b.rating + 28 * ((won ? 1 : 0) - expect)));
        b.seen = [...b.seen, this.p.fen].slice(-1200);
      }
      save(RATED, b);
      this.score();
    }
    hint() {
      const want = this.line[this.i];
      if (this.over || !want || !state.mode.canMove) return;
      this.hints++;
      this.rate(false);
      state.mode.rings = [[want.slice(0, 2), 'good']];
      if (this.hints > 1) state.mode.arrows = [[want.slice(0, 2), want.slice(2, 4), 'good']];
      app.render();
    }
    async reveal() {
      if (this.over || !state.mode.canMove) return;
      this.rate(false);
      this.over = true;
      const tick = ++this.tick;
      while (this.i < this.line.length) {
        const mv = tryMove(this.fen, this.line[this.i]);
        this.push(this.line[this.i++]);
        state.mode.canMove = false;
        this.say(`${cap(moveWords(mv))}.`, '');
        await wait(1100);
        if (tick !== this.tick) return;
      }
    }
  }

  const decks = { play: new Play(), openings: new Openings(), puzzles: new Puzzles() };
  function openWith(name, arg) {
    document.body.dataset.deck = name;
    document.querySelectorAll('.deck-btn').forEach((b) => b.classList.toggle('active', b.dataset.deck === name));
    deck?.close();
    deck = decks[name];
    app.setMode({ fen: new Chess().fen(), canMove: false, names: names('w') });
    deck.open(arg);
  }
  return {
    open: (name) => openWith(name),
    close() { deck?.close(); deck = null; pane.innerHTML = ''; app.setMode(null); }
  };
}

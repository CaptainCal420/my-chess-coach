// Stockfish 19 Single-Threaded Lite WASM Web Worker wrapper
// Works on standard GitHub Pages & localhost without SharedArrayBuffer / COOP / COEP headers.

export class StockfishEngine {
  constructor(workerUrl = './vendor/stockfish.js') {
    this.workerUrl = workerUrl;
    this.worker = null;
    this.ready = false;
    this._initPromise = null;
    this._queue = Promise.resolve();
    this._activeResolve = null;
    this._listeners = new Set();
    this.engineName = 'Stockfish 19 NNUE';
  }

  async init() {
    if (this.ready) return;
    if (this._initPromise) return this._initPromise;

    this._initPromise = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(this.workerUrl);
      } catch (err) {
        reject(new Error(`Could not start Stockfish Web Worker: ${err.message}`));
        return;
      }

      const timeout = setTimeout(() => {
        reject(new Error('Stockfish engine timed out while initializing.'));
      }, 25000);

      let uciOk = false;
      const onMsg = (e) => {
        const line = typeof e.data === 'string' ? e.data.trim() : '';
        if (!line) return;

        if (line.startsWith('id name ')) {
          this.engineName = line.slice(8).trim();
        }
        if (line === 'uciok' && !uciOk) {
          uciOk = true;
          this.worker.postMessage('setoption name Hash value 32');
          this.worker.postMessage('isready');
          return;
        }
        if (line === 'readyok' && !this.ready) {
          this.ready = true;
          clearTimeout(timeout);
          resolve();
          return;
        }

        for (const fn of this._listeners) {
          try {
            fn(line);
          } catch (_) {
            // ignore listener error
          }
        }
      };

      this.worker.onmessage = onMsg;
      this.worker.onerror = (err) => {
        clearTimeout(timeout);
        reject(new Error(`Stockfish worker error: ${err.message || 'unknown error'}`));
      };

      this.worker.postMessage('uci');
    });

    return this._initPromise;
  }

  newGame() {
    if (this.worker && this.ready) {
      this.worker.postMessage('ucinewgame');
    }
  }

  stop() {
    if (this.worker && this.ready) {
      this.worker.postMessage('stop');
    }
  }

  /**
   * Evaluate a FEN position. Returns score normalized to WHITE's perspective.
   * { cp: number|null, mate: number|null, whiteCp: number, bestMove: string, pv: string[], depth: number }
   */
  analyze(fen, { depth = 12, movetime = null } = {}) {
    const task = async () => {
      await this.init();
      const sideToMove = (fen.split(' ')[1] || 'w') === 'w' ? 1 : -1;

      return new Promise((resolve) => {
        let bestInfo = {
          cp: 0,
          mate: null,
          pv: [],
          depth: 0
        };
        let done = false;

        const finish = (bestMove) => {
          if (done) return;
          done = true;
          this._listeners.delete(onLine);
          clearTimeout(guard);

          let whiteCp;
          let whiteMate = null;
          if (bestInfo.mate !== null) {
            whiteMate = bestInfo.mate * sideToMove;
            whiteCp = whiteMate > 0 ? 10000 - Math.min(99, Math.abs(whiteMate)) * 10
                                    : -10000 + Math.min(99, Math.abs(whiteMate)) * 10;
          } else {
            whiteCp = (bestInfo.cp || 0) * sideToMove;
          }

          resolve({
            whiteCp,
            whiteMate,
            bestMove: bestMove && bestMove !== '(none)' ? bestMove : (bestInfo.pv[0] || ''),
            pv: bestInfo.pv,
            depth: bestInfo.depth
          });
        };

        const onLine = (line) => {
          if (line.startsWith('info ') && line.includes(' score ')) {
            const depthMatch = line.match(/\bdepth (\d+)/);
            const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
            const pvMatch = line.match(/\bpv (.+)$/);
            const multiPvMatch = line.match(/\bmultipv (\d+)/);
            if (multiPvMatch && Number(multiPvMatch[1]) > 1) return;

            if (scoreMatch) {
              const d = depthMatch ? Number(depthMatch[1]) : bestInfo.depth;
              if (d >= bestInfo.depth) {
                bestInfo.depth = d;
                if (scoreMatch[1] === 'cp') {
                  bestInfo.cp = Number(scoreMatch[2]);
                  bestInfo.mate = null;
                } else {
                  bestInfo.mate = Number(scoreMatch[2]);
                  bestInfo.cp = null;
                }
                if (pvMatch) {
                  bestInfo.pv = pvMatch[1].trim().split(/\s+/);
                }
              }
            }
          } else if (line.startsWith('bestmove ')) {
            const parts = line.split(/\s+/);
            finish(parts[1] || '');
          }
        };

        const guard = setTimeout(() => {
          this.stop();
          finish(bestInfo.pv[0] || '');
        }, 18000);

        this._listeners.add(onLine);
        this.worker.postMessage(`position fen ${fen}`);
        if (movetime) {
          this.worker.postMessage(`go movetime ${movetime}`);
        } else {
          this.worker.postMessage(`go depth ${depth}`);
        }
      });
    };

    const run = this._queue.then(task, task);
    this._queue = run.catch(() => {});
    return run;
  }

  /** The n best moves with White's score for each, best first. Used to pick a move that is good but human. */
  candidates(fen, { n = 5, depth = 8 } = {}) {
    const task = async () => {
      await this.init();
      const sign = (fen.split(' ')[1] || 'w') === 'w' ? 1 : -1;
      return new Promise((resolve) => {
        const found = new Map();
        const finish = () => {
          this._listeners.delete(onLine);
          clearTimeout(guard);
          this.worker.postMessage('setoption name MultiPV value 1');
          resolve([...found.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v));
        };
        const onLine = (line) => {
          const m = line.match(/\bdepth (\d+).*\bmultipv (\d+).*\bscore (cp|mate) (-?\d+).*\bpv (\S+)/);
          if (m) {
            const v = Number(m[4]);
            found.set(Number(m[2]), { uci: m[5], score: m[3] === 'cp' ? v : (v > 0 ? 10000 - v * 10 : -10000 - v * 10), whiteCp: (m[3] === 'cp' ? v : (v > 0 ? 10000 : -10000)) * sign });
          } else if (line.startsWith('bestmove ')) finish();
        };
        const guard = setTimeout(() => { this.stop(); finish(); }, 9000);
        this._listeners.add(onLine);
        this.worker.postMessage(`setoption name MultiPV value ${n}`);
        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go depth ${depth}`);
      });
    };
    const run = this._queue.then(task, task);
    this._queue = run.catch(() => {});
    return run;
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.ready = false;
      this._initPromise = null;
    }
  }
}

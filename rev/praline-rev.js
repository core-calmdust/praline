// SPDX-License-Identifier: Apache-2.0
// Praline REV — the browser side: the engine (engine.js) in a Web Worker, with its weights and opening book, behind promises.
//
//   <script src="praline-rev.js"></script>
//   const ai = new PralineRev({ base: 'path/to/rev/' });     // the folder that holds engine.js, engine-wasm.js, weights.bin.gz, book.bin
//   await ai.ready();
//   const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 28 });
//   // r.move: 0-63 (a1 = 0, h1 = 7, a8 = 56, h8 = 63), -1 = pass;  r.score: discs for the side to move
//
// The rules (PralineRev.legalMoves / play / …) are plain JavaScript, so a board can be built without the engine.
// Manual: MANUAL.md (English), MANUAL.ja.md (日本語).
(function (root) {
  'use strict';
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // ------------------------------------------------------------------ rules
  const initialBoard = () => { const b = new Array(64).fill(EMPTY); b[27] = WHITE; b[28] = BLACK; b[35] = BLACK; b[36] = WHITE; return b; };
  const opponent = c => (c === BLACK ? WHITE : BLACK);
  function flipsOf(board, color, sq) {
    if (sq < 0 || sq > 63 || board[sq] !== EMPTY) return [];
    const out = [], o = opponent(color), x0 = sq & 7, y0 = sq >> 3;
    for (const [dx, dy] of DIRS) {
      const line = []; let x = x0 + dx, y = y0 + dy;
      while (x >= 0 && x < 8 && y >= 0 && y < 8 && board[y * 8 + x] === o) { line.push(y * 8 + x); x += dx; y += dy; }
      if (line.length && x >= 0 && x < 8 && y >= 0 && y < 8 && board[y * 8 + x] === color) out.push(...line);
    }
    return out;
  }
  const legalMoves = (board, color) => { const m = []; for (let s = 0; s < 64; s++) if (flipsOf(board, color, s).length) m.push(s); return m; };
  function play(board, color, sq) {   // a new board (the old one is not changed); throws on an illegal move
    const f = flipsOf(board, color, sq);
    if (!f.length) throw new Error('illegal move: ' + squareName(sq));
    const b = board.slice(); b[sq] = color; for (const s of f) b[s] = color; return b;
  }
  const count = board => { let black = 0, white = 0; for (const v of board) { if (v === BLACK) black++; else if (v === WHITE) white++; } return { black, white, empty: 64 - black - white }; };
  const isGameOver = board => !legalMoves(board, BLACK).length && !legalMoves(board, WHITE).length;
  const squareName = sq => (sq < 0 ? 'pass' : 'abcdefgh'[sq & 7] + ((sq >> 3) + 1));
  const squareIndex = name => { const m = /^([a-h])([1-8])$/i.exec(String(name).trim()); return m ? (m[2] - 1) * 8 + (m[1].toLowerCase().charCodeAt(0) - 97) : -1; };

  // ------------------------------------------------------------------ the engine in a worker
  class PralineRev {
    constructor(options) {
      const o = options || {};
      this.base = o.base == null ? '' : String(o.base).replace(/([^/])$/, '$1/');
      this.useBook = o.book !== false;
      this._jobs = new Map(); this._id = 0; this._ready = null; this.worker = null;
    }
    // loads the engine, the weights (9.6 MB) and the book (0.75 MB); resolves when the engine can think at full strength
    ready() {
      if (this._ready) return this._ready;
      this._ready = (async () => {
        const w = this.worker = new Worker(this.base + 'engine.js');
        w.onmessage = ev => this._onMessage(ev.data);
        w.onerror = ev => { for (const j of this._jobs.values()) j.reject(new Error(ev.message || 'engine error')); this._jobs.clear(); };
        const [wres, bres] = await Promise.all([fetch(this.base + 'weights.bin.gz'), this.useBook ? fetch(this.base + 'book.bin') : null]);
        if (!wres.ok) throw new Error('weights.bin.gz: ' + wres.status);
        const loaded = new Promise((resolve, reject) => { this._weights = { resolve, reject }; });
        w.postMessage({ type: 'weights', gz: await wres.blob(), nphase: 60 });
        await loaded;
        if (bres && bres.ok) w.postMessage({ type: 'book', book: await bres.arrayBuffer() });
      })();
      return this._ready;
    }
    _onMessage(m) {
      if (m.type === 'weightsLoaded') { const h = this._weights; this._weights = null; if (h) m.failed ? h.reject(new Error('weights: ' + m.failed)) : h.resolve(); return; }
      const j = this._jobs.get(m.id); if (!j) return;
      if (m.type === 'progress' || m.type === 'analysisProgress') { if (j.onProgress) j.onProgress(m.type === 'progress' ? m : m.list); return; }
      if (m.type === 'result' || m.type === 'analysis') { this._jobs.delete(m.id); const { type, id, ...r } = m; j.resolve(m.type === 'analysis' ? m.list : r); }
    }
    _send(type, board, toMove, opts, onProgress) {
      return this.ready().then(() => new Promise((resolve, reject) => {
        const id = ++this._id; this._jobs.set(id, { resolve, reject, onProgress });
        this.worker.postMessage({ type, id, cells: Array.from(board), toMove, opts: Object.assign({}, opts) });
      }));
    }
    // the engine's move: { move, score, depth, nodes, ms, exact?, book? } — opts: { level: 1-36 } or { time: ms } or { clock: {…} } (MANUAL.md)
    think(board, toMove, opts, onProgress) { return this._send('think', board, toMove, Object.assign({ level: 22 }, opts), onProgress); }
    // every legal move with its value (in the engine's order; sort by score): [{ move, score, depth?, exact?, book?, pv? }] — opts: { time: ms, exact: empties, pv: n }
    analyze(board, toMove, opts, onProgress) { return this._send('analyze', board, toMove, Object.assign({ time: 1500 }, opts), onProgress); }
    clear() { if (this.worker) this.worker.postMessage({ type: 'clear' }); }   // forget the transposition table (e.g. at a new game)
    // stops at once: the worker is ended (pending promises are rejected); the next call starts a new one and loads the data again
    terminate() {
      if (this.worker) this.worker.terminate();
      for (const j of this._jobs.values()) j.reject(new Error('terminated'));
      this._jobs.clear(); this.worker = null; this._ready = null;
    }
  }
  Object.assign(PralineRev, { EMPTY, BLACK, WHITE, LEVELS: 36, initialBoard, opponent, flipsOf, legalMoves, play, count, isGameOver, squareName, squareIndex });
  root.PralineRev = PralineRev;
  if (typeof module !== 'undefined' && module.exports) module.exports = PralineRev;
})(typeof self !== 'undefined' ? self : globalThis);

// SPDX-License-Identifier: Apache-2.0
// Praline REV — the engine (engine.js) in workers, with its weights and opening book, behind promises. Browser and Node.js.
// With shared memory (Node; a cross-origin isolated page) it searches on several threads (engine_mt.wasm, mt-worker.js).
//
//   <script src="praline-rev.js"></script>                   (Node: const PralineRev = require('./praline-rev.js'))
//   const ai = new PralineRev({ base: 'path/to/rev/' });     // the folder of the rev/ files (engine.js, weights.bin.gz, …)
//   await ai.ready();
//   const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 28 });
//   // r.move: 0-63 (a1 = 0, h1 = 7, a8 = 56, h8 = 63), -1 = pass;  r.score: discs for the side to move
//
// The rules (PralineRev.legalMoves / play / …) are plain JavaScript, so a board can be built without the engine.
// Manual: MANUAL.md (English), MANUAL.ja.md (日本語).
(function (root) {
  'use strict';
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  // this release of the files: added to their URLs in a browser (?v=…) so that a cached older file is never mixed with newer
  // ones (GitHub Pages caches for 10 minutes). Raise it whenever any file of rev/ changes.
  const VERSION = '2026.12.09.3';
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

  // ------------------------------------------------------------------ the engine in workers
  const NODE = typeof process !== 'undefined' && !!(process.versions && process.versions.node) && typeof window === 'undefined' && typeof importScripts !== 'function';
  // the threads this machine has: every logical core the system reports (Node) or the browser reports (navigator.hardwareConcurrency)
  const maxThreads = () => Math.max(1, NODE ? (require('os').availableParallelism ? require('os').availableParallelism() : require('os').cpus().length) : (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 1);
  // the default ('auto'): the cores worth a search thread — the performance cores, as on the site (shared/mtengine.js perfThreads).
  // On an Apple chip a thread on an efficiency core runs at about 0.3–0.4 of the speed, and 14 threads on an M4 Pro (10 + 4) were
  // no faster than 10. A browser tells only the logical cores, so on a Mac the chip's name (WebGL's renderer, "Apple M4 Pro")
  // gives the efficiency cores; a phone or tablet: at most 4. Node on macOS: the cores of the higher clock in os.cpus(); elsewhere every core.
  let PERF = 0;
  function perfThreads() {
    if (PERF) return PERF;
    const HC = maxThreads();
    if (NODE) {
      const os = require('os');
      if (os.platform() !== 'darwin' || HC < 4) return (PERF = HC);
      let e = 0;
      try { const m = /Apple M(\d+)(?: (Pro|Max|Ultra))?/.exec(os.cpus()[0].model || ''); if (m) e = effCores(+m[1], m[2] || '', HC); } catch (err) {}
      return (PERF = Math.max(Math.min(HC, 2), HC - e));
    }
    const touch = typeof matchMedia === 'function' && !matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (touch) return (PERF = Math.min(HC, 4));
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const mac = /Mac/.test(nav.platform || '') || /Macintosh/.test(nav.userAgent || '') || (nav.userAgentData && nav.userAgentData.platform === 'macOS');
    if (!mac || HC < 4) return (PERF = HC);
    let gpu = '';
    try {
      const cv = document.createElement('canvas'), g = cv.getContext('webgl');
      if (g) { const x = g.getExtension('WEBGL_debug_renderer_info'); gpu = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''); const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); }
    } catch (err) {}
    if (/Intel|AMD|Radeon|NVIDIA|GeForce/i.test(gpu)) return (PERF = HC);   // (an Intel Mac: no efficiency cores)
    const m = /Apple M(\d+)(?: (Pro|Max|Ultra))?/.exec(gpu);
    const e = m ? effCores(+m[1], m[2] || '', HC) : HC >= 10 ? 4 : Math.floor(HC / 2);   // (an Apple chip not named: the usual 4)
    return (PERF = Math.max(Math.min(HC, 2), HC - e));
  }
  function effCores(gen, tier, HC) {   // an Apple chip's efficiency cores
    if (!tier) return gen >= 4 ? (HC >= 9 ? 6 : 4) : 4;   // M1–M3: 4 + 4; M4 / M5: 4 + 6, 4 + 4
    if (tier === 'Ultra') return gen === 1 ? 4 : 8;
    if (gen === 1) return 2;                               // M1 Pro / Max
    if (gen === 3 && tier === 'Pro') return 6;             // M3 Pro
    return 4;                                              // M2 Pro / Max, M3 Max, M4 Pro / Max
  }
  // can threads share memory here? (Node: always; a browser page: only when it is cross-origin isolated — MANUAL.md "Threads")
  const canShare = () => typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object' && (NODE || (typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated === true));
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  async function loadBytes(base, name) {
    if (NODE) return new Uint8Array(await require('fs').promises.readFile(require('path').resolve(base || __dirname, name)));
    const r = await fetch(base + name + '?v=' + VERSION); if (!r.ok) throw new Error(name + ': ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }
  // a Web Worker, or in Node a worker thread running the same script (node-worker.js gives it self / postMessage / importScripts)
  function startWorker(base, script) {
    if (!NODE) return new Worker(base + script + '?v=' + VERSION);
    const { Worker: NW } = require('worker_threads'), path = require('path');
    const t = new NW(path.join(base ? path.resolve(base) : __dirname, 'node-worker.js'), { workerData: { script } });
    const w = { onmessage: null, onerror: null, _ls: [],
      postMessage: (m, tr) => t.postMessage(m, tr), terminate: () => t.terminate(), hold: on => (on ? t.ref() : t.unref()),
      addEventListener: (k, f) => { if (k === 'message') w._ls.push(f); }, removeEventListener: (k, f) => { const i = w._ls.indexOf(f); if (i >= 0) w._ls.splice(i, 1); } };
    t.on('message', data => { const ev = { data }; for (const f of w._ls.slice()) f(ev); if (w.onmessage) w.onmessage(ev); });
    t.on('error', e => { if (w.onerror) w.onerror({ message: e && e.message || String(e) }); });
    t.unref();   // (a Node program may end while the threads wait for work; a job holds them: hold)
    return w;
  }
  // posts msg and waits for the first reply of the given type
  const ask = (w, msg, type, ms) => new Promise((res, rej) => {
    const f = e => { if (e.data && e.data.type === type) { w.removeEventListener('message', f); clearTimeout(t); res(e.data); } };
    const t = setTimeout(() => { w.removeEventListener('message', f); rej(new Error(type + ': no answer')); }, ms || 60000);
    w.addEventListener('message', f); w.postMessage(msg);
  });
  // the helpers' settings for the levels of the threads (the same as the lead's; engine.js LEVELS)
  const MT_CFG = { 25: { exact: 18, wld: 20 }, 26: { exact: 18, wld: 20 }, 27: { exact: 18, wld: 20 }, 28: { exact: 20, wld: 22 }, 29: { exact: 22, wld: 24 }, 30: { exact: 22, wld: 24 }, 31: { exact: 22, wld: 24 }, 32: { exact: 23, wld: 24, wtry: 27, xtry: 25 }, 33: { exact: 23, wld: 25, wtry: 28, xtry: 25 }, 34: { exact: 23, wld: 25, wtry: 28, xtry: 25 }, 35: { exact: 24, wld: 26, wtry: 29, xtry: 26 }, 36: { exact: 23, wld: 25, wtry: 32, xtry: 28 } };
  const MT_MIN_LEVEL = 25;   // below this a level reads to a fixed depth in well under a second: one thread is used
  const SLOT = 2 << 20;      // each thread's stack and thread-local data in the shared memory
  function helpCfg(type, o) {
    const L = o.cfg ? { exact: o.cfg.exact, wld: o.cfg.wld || o.cfg.exact + 2 } : MT_CFG[o.level];
    const ex = L ? L.exact : o.exact || 18;
    return { depth: 60, exact: ex, wld: L ? L.wld : ex + 2, mpc: 1, ...(L && L.wtry ? { wtry: L.wtry, xtry: L.xtry } : {}) };
  }

  class PralineRev {
    // options: { base: the folder of these files (browser: a URL; Node: a path, default this file's folder), book: false = no
    //            opening book, threads: 'auto' (default: perfThreads()) | a number up to maxThreads() — 1 = one thread }
    constructor(options) {
      const o = options || {};
      this.base = o.base == null ? '' : String(o.base).replace(/([^/])$/, '$1/');
      this.useBook = o.book !== false;
      this.want = o.threads == null || o.threads === 'auto' ? 'auto' : Math.max(1, Math.floor(+o.threads) || 1);
      this.threads = 0;   // the threads in use (after ready())
      this._jobs = new Map(); this._id = 0; this._ready = null; this._chain = Promise.resolve();
      this.worker = null; this._helpers = []; this._X = null; this._ctl = null; this._cnt = null; this.mtError = '';
    }
    // loads the engine, the weights (9.6 MB) and the book (0.75 MB) and starts the threads; resolves when the engine can think at
    // full strength. Threads that cannot start (no shared memory: a page that is not cross-origin isolated) leave one thread.
    ready() {
      if (this._ready) return this._ready;
      this._ready = (async () => {
        const n = !canShare() ? 1 : this.want === 'auto' ? perfThreads() : Math.min(this.want, maxThreads());   // (no more than the machine has)
        const [wz, bk] = await Promise.all([loadBytes(this.base, 'weights.bin.gz'), this.useBook ? loadBytes(this.base, 'book.bin').catch(() => null) : null]);
        this._wz = wz; this._bk = bk;
        if (n > 1) {
          try { await this._startMT(n); }
          catch (e) { this.mtError = String(e && e.message || e); this._close(); }
        }
        if (!this.worker) await this._startOne();
        this._wz = null;
        this.levels = await ask(this.worker, { type: 'levels' }, 'levels', 10000).then(m => m.levels, () => null);   // (the PRO settings' defaults)
      })();
      this._ready.catch(() => { this._ready = null; });
      return this._ready;
    }
    _weightsMsg() { return { type: 'weights', gz: new Blob([this._wz]), nphase: 60 }; }
    async _startOne() {
      const w = startWorker(this.base, 'rev-worker.js');
      this._listen(w); this.worker = w;
      const d = await ask(w, this._weightsMsg(), 'weightsLoaded');
      if (d.failed) throw new Error('weights: ' + d.failed);
      if (this._bk) w.postMessage({ type: 'book', book: this._bk.slice().buffer });
      this.threads = 1;
    }
    async _startMT(n) {
      const module = await WebAssembly.compile(await loadBytes(this.base, 'engine_mt.wasm'));
      const mem = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });   // (maximum: engine_mt.wasm's, 1 GiB)
      const X = (await WebAssembly.instantiate(module, { env: { memory: mem, now: () => Date.now() } })).exports;
      const base = Math.ceil(X.mt_heap_base() / 65536) * 65536, need = base + (n + 1) * SLOT;
      if (need > mem.buffer.byteLength) mem.grow(Math.ceil((need - mem.buffer.byteLength) / 65536));
      X.mt_stack(base + n * SLOT + SLOT - 16); X.mt_thread(base + n * SLOT, 999);   // this side's own slot (mt_stop)
      if (X.w_defer) X.w_defer();
      X.init();   // the tables in the shared memory, once
      const ctl = new Int32Array(new SharedArrayBuffer(512)), cnt = new Float64Array(new SharedArrayBuffer(8 * (n + 2)));
      this._X = X; this._ctl = ctl; this._cnt = cnt;
      const ws = [];
      for (let id = 0; id < n; id++) {
        const w = startWorker(this.base, 'mt-worker.js'); ws.push(w);
        if (id === 0) this.worker = w; else this._helpers.push(w);
        const r = await ask(w, { type: 'mtinit', module, mem, id, tls: base + id * SLOT, top: base + id * SLOT + SLOT - 16, ctl, cnt }, 'mtready');
        if (r.error) throw new Error(r.error);
      }
      // the lead unpacks the weights into the shared memory; the helpers are told where they are
      const d = await ask(ws[0], this._weightsMsg(), 'weightsLoaded');
      if (d.failed) throw new Error('weights: ' + d.failed);
      await Promise.all(ws.slice(1).map(async w => {
        if (d.at) { const a = await ask(w, { type: 'weightsAt', ptr: d.at, len: d.len }, 'weightsLoaded'); if (!a.failed) return; }
        const b = await ask(w, this._weightsMsg(), 'weightsLoaded'); if (b.failed) throw new Error('weights: ' + b.failed);
      }));
      if (this._bk) ws.forEach(w => w.postMessage({ type: 'book', book: this._bk.slice().buffer }));
      this._listen(ws[0]);
      this.threads = n;
    }
    _listen(w) {
      w.onmessage = ev => {
        const m = ev.data, j = m && this._jobs.get(m.id); if (!j) return;
        if (m.type === 'progress' || m.type === 'analysisProgress') {
          if (!j.onProgress) return;
          if (m.type === 'analysisProgress') { j.onProgress(m.list); return; }
          let h = 0; if (j.mt) for (let i = 1; i <= this._helpers.length; i++) h += this._cnt[i];
          j.onProgress(h ? Object.assign({}, m, { nodes: (m.nodes || 0) + h }) : m); return;
        }
        if (m.type === 'result' || m.type === 'analysis') { this._jobs.delete(m.id); j.done(m); }
      };
      w.onerror = ev => { const e = new Error(ev && ev.message || 'engine error'); for (const j of this._jobs.values()) j.reject(e); this._jobs.clear(); };
    }
    _send(type, board, toMove, opts, onProgress, ponder) {
      if (!ponder) this.stopPonder();   // (the threads go to this job: pondering stops, what it read stays in the shared table)
      const run = () => this.ready().then(() => new Promise((res0, rej0) => {
        const w = this.worker; if (!w) { rej0(new Error('terminated')); return; }
        if (ponder && ponder !== this._pg) { res0(null); return; }   // (a ponder stopped before it started)
        const all = [w].concat(this._helpers), hold = on => all.forEach(x => x.hold && x.hold(on));   // (Node: keep the program alive while the job runs)
        hold(true);
        const resolve = v => { hold(false); res0(v); }, reject = e => { hold(false); rej0(e); };
        const id = ++this._id, o = Object.assign({}, opts);
        if (o.pro) { const q = this.proOptions(o.level, o.pro); delete o.pro; Object.assign(o, q.opts); if (o.threads == null) o.threads = q.threads; }
        const nt = o.threads == null ? 1 + this._helpers.length : Math.max(1, Math.floor(+o.threads) || 1); delete o.threads;
        const useMT = this._helpers.length > 0 && nt > 1 && (type === 'analyze' || o.clock || o.cfg || o.time != null || (o.level || 0) >= MT_MIN_LEVEL);
        const hs = useMT ? this._helpers.slice(0, nt - 1) : [], t0 = now();
        this._cur = { id, ponder: !!ponder };
        let left = hs.length, hNodes = 0, hDone = Promise.resolve();
        // (the lead is engine_mt.wasm even when it reads alone: the stop flag that ended the last job is cleared before every job —
        // left set, the lead's search was cut at once and engine.js, which does not expect that outside the threads' jobs, failed)
        if (this._X) { Atomics.store(this._ctl, 0, 0); this._X.mt_stop(0); this._cnt.fill(0); }
        if (useMT) {
          const X = this._X, ctl = this._ctl;
          const help = { type: 'help', job: id, cells: Array.from(board), toMove, cfg: helpCfg(type, o) };
          hDone = new Promise(res => hs.forEach(h => {
            const f = e => { const m = e.data; if (m && m.type === 'done' && m.job === id) { h.removeEventListener('message', f); hNodes += m.nodes || 0; if (--left === 0) res(); } };
            h.addEventListener('message', f); h.postMessage(help);
          }));
        }
        const done = async m => {
          const { type: _t, id: _i, ...r } = m;
          if (this._cur && this._cur.id === id) this._cur = null;
          if (useMT) {
            Atomics.store(this._ctl, 0, 1); this._X.mt_stop(1);   // every thread stops
            let tm; await Promise.race([hDone, new Promise(z => { tm = setTimeout(z, 8000); })]); clearTimeout(tm);
            if (left > 0) console.warn('[praline-rev] a helper thread did not stop');
          }
          if (m.type === 'analysis') resolve(m.list);
          else resolve(Object.assign(r, { nodes: (r.nodes || 0) + hNodes, threads: 1 + hs.length }, useMT ? { helperNodes: hNodes, ms: Math.round(now() - t0) } : {}));
        };
        this._jobs.set(id, { done, reject, onProgress, mt: useMT });
        w.postMessage({ type, id, cells: Array.from(board), toMove, opts: o });
      }));
      const p = this._chain.then(run, run);   // (one job at a time: the threads work on one search)
      this._chain = p.catch(() => {});
      return p;
    }
    // ---- PRO: the site's PRO settings for a level (MANUAL.md "PRO settings")
    // the level's own settings in PRO's terms: { limit: { time: s } | { depth }, exact, wld, book, variety: 0-2, threads, ponder: false }
    proDefaults(level) {
      const L = (this.levels && this.levels[level]) || (this.levels && this.levels[15]) || {};
      return { limit: L.time && L.depth >= 60 ? { time: L.time / 1000 } : { depth: L.depth || 10 }, exact: L.exact || 0, wld: L.wld || 0,
        book: !!L.mpc, variety: !L.noise ? 0 : L.noise >= 400 ? 2 : 1, threads: MT_CFG[level] ? 1 + this._helpers.length : 1, ponder: false };
    }
    // PRO settings (any of proDefaults' fields; the rest: the level's) → { opts: think's options, threads, ponder } (as the site's proCfg)
    proOptions(level, pro) {
      level = level || 22;
      const D = this.proDefaults(level), e = Object.assign({}, D, pro || {}), L = (this.levels && this.levels[level]) || {};
      const lim = e.limit || D.limit, c = { depth: 60, exact: e.exact | 0, mpc: L.mpc ? 1 : 0 }, o = { cfg: c };
      if (e.wld > e.exact) c.wld = e.wld | 0;
      if (lim.depth != null) c.depth = lim.depth | 0; else if (lim.nodes != null) c.nodes = Math.round(lim.nodes); else c.time = Math.max(10, Math.round((lim.time || 1) * 1000));
      if (c.time && c.time === L.time && L.max) { c.max = L.max; c.use = L.use; }   // (the level's own time: its hard limit and time use too)
      if (e.variety && e.variety === D.variety && L.noise) { c.noise = L.noise; if (L.rnd) c.rnd = L.rnd; if (L.greedy) c.greedy = L.greedy; c.depth = lim.depth != null ? lim.depth | 0 : L.depth; }   // (the level's own randomness and slips)
      else if (e.variety) { o.variety = true; o.varietyMargin = e.variety === 1 ? 150 : 400; }
      if (e.book) o.book = true; else o.noBook = true;
      return { opts: o, threads: Math.max(1, e.threads | 0 || 1), ponder: !!e.ponder };
    }
    // 先読み (ponder): while the other side thinks, the threads read this position (the side to move = the other side) into the
    // shared transposition table, so the engine's next move finds the work done. Stops by itself at the next think / analyze /
    // clear, at stopPonder(), or after 3 minutes. Only with threads (on one thread it does nothing). opts: { level, pro }
    ponder(board, toMove, opts) {
      if (!this._helpers.length) return Promise.resolve(null);
      const o = opts || {}, q = this.proOptions(o.level, o.pro), cfg = Object.assign({}, q.opts.cfg, { depth: 60, time: 180000 });
      ['nodes', 'max', 'use', 'noise', 'rnd', 'greedy'].forEach(k => delete cfg[k]);
      this.stopPonder();
      return this._send('think', board, toMove, { level: o.level || 22, cfg, noBook: true, threads: q.threads }, null, ++this._pg).then(() => null, () => null);
    }
    stopPonder() {   // (the result of a stopped ponder is not used: the threads stop at once)
      this._pg = (this._pg || 0) + 1;
      const c = this._cur;
      if (c && c.ponder && this._ctl) { Atomics.store(this._ctl, 0, 1); this._X.mt_stop(1); }
    }
    // the engine's move: { move, score, depth, nodes, ms, threads, exact?, book? } — opts: { level: 1-36 } or { time: ms } or { clock: {…} },
    // pro: { … } (PRO settings), threads: n (at most this many of the threads; MANUAL.md)
    think(board, toMove, opts, onProgress) { return this._send('think', board, toMove, Object.assign({ level: 22 }, opts), onProgress); }
    // every legal move with its value (in the engine's order; sort by score): [{ move, score, depth?, exact?, book?, pv? }] — opts: { time: ms, exact: empties, pv: n }
    analyze(board, toMove, opts, onProgress) { return this._send('analyze', board, toMove, Object.assign({ time: 1500 }, opts), onProgress); }
    clear() { this.stopPonder(); if (this.worker) this.worker.postMessage({ type: 'clear' }); }   // forget the transposition table (e.g. at a new game; it is shared by the threads)
    // stops at once: the workers are ended (pending promises are rejected); the next call starts new ones and loads the data again.
    // In Node, call it when the program is done with the engine.
    terminate() {
      for (const j of this._jobs.values()) j.reject(new Error('terminated'));
      this._jobs.clear(); this._close(); this._ready = null; this._chain = Promise.resolve();
    }
    _close() {
      try { if (this._ctl) Atomics.store(this._ctl, 0, 1); if (this._X) this._X.mt_stop(1); } catch (e) {}
      if (this.worker) this.worker.terminate();
      this._helpers.forEach(w => w.terminate());
      this.worker = null; this._helpers = []; this._X = null; this._ctl = null; this._cnt = null; this.threads = 0;
    }
  }
  Object.assign(PralineRev, { EMPTY, BLACK, WHITE, VERSION, LEVELS: 36, MT_MIN_LEVEL, canShare, maxThreads, perfThreads, initialBoard, opponent, flipsOf, legalMoves, play, count, isGameOver, squareName, squareIndex });
  root.PralineRev = PralineRev;
  if (typeof module !== 'undefined' && module.exports) module.exports = PralineRev;
})(typeof self !== 'undefined' ? self : globalThis);

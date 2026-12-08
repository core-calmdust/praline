# Praline REV — manual

**Praline REV** is the reversi (Othello) engine of the game site [core-calmdust.github.io/aicoding](https://core-calmdust.github.io/aicoding/reversi/), released on its own so that anyone can put a strong reversi AI into a web page, a game or a tool. It runs in any modern browser (WebAssembly in Web Workers) and in Node.js, on one thread or several, with no server and no dependencies.

**Play the demo board: [https://core-calmdust.github.io/praline/rev/demo/](https://core-calmdust.github.io/praline/rev/demo/)**

日本語のマニュアル：[MANUAL.ja.md](MANUAL.ja.md)

- [What is in it](#what-is-in-it)
- [Quick start](#quick-start)
- [The board](#the-board)
- [API (`praline-rev.js`)](#api-praline-revjs)
- [Synchronous Node.js API (`node.js`)](#synchronous-nodejs-api-nodejs)
- [`think` options and result](#think-options-and-result)
- [`analyze`](#analyze)
- [Levels](#levels)
- [Playing on a clock](#playing-on-a-clock)
- [PRO settings and pondering](#pro-settings-and-pondering)
- [Threads](#threads)
- [Speed and memory](#speed-and-memory)
- [Building the WebAssembly](#building-the-webassembly)
- [How strong is it](#how-strong-is-it)
- [License and credits](#license-and-credits)

## What is in it

| | |
|---|---|
| Search | Bitboards, principal variation search with iterative deepening, transposition table, Multi-ProbCut (selective search), an exact endgame solver (win/loss/draw and exact disc count) with stability cut-offs and parity ordering |
| Evaluation | A small neural network over 62 board patterns: each pattern state looks up a 32-value vector (8-bit), the vectors are summed, and a small fully connected part (one per 4 plies) gives the expected final disc difference. Trained on about 300 million positions |
| Opening book | Built by the engine itself (`book.bin`, 0.75 MB); the strong levels play from it |
| Levels | 36 strength levels, from a beginner's mistakes (Lv.1) to deep reading (Lv.36), plus a mode for a whole-game clock |
| Runs on | Browsers (Chrome, Edge, Firefox, Safari; WebAssembly SIMD), Node.js 18+. Without WebAssembly it falls back to the same search in JavaScript (slower) |

### Files (`rev/`)

| File | |
|---|---|
| `engine.js` | The engine: the API, the levels, the clock, the book, the worker messages. Works as a Web Worker script and as a Node module |
| `engine.c` | The search core in C, compiled to `engine.wasm` (and `engine-wasm.js`, the same module as base64 for the worker) and to `engine_mt.wasm` (the threads' build) |
| `weights.bin.gz` | The evaluation network (9.6 MB) |
| `book.bin` | The opening book |
| `praline-rev.js` | **The wrapper** (browser and Node.js): the engine in workers behind promises, on several threads where it can, plus the rules of the game in plain JavaScript |
| `rev-worker.js`, `mt-worker.js`, `node-worker.js` | Used by `praline-rev.js`: the one-thread worker; one thread of the multi-thread search; a Web Worker's API on Node's `worker_threads` |
| `coi-sw.js` | A service worker that makes a page cross-origin isolated (needed for threads) on hosts that cannot send the headers |
| `node.js` | **Synchronous Node.js wrapper** (one thread): loads everything and exposes `think` / `analyze` |
| `demo/index.html` | A small board to play against the engine — an example of `praline-rev.js` |
| `examples/` | `node-play.js` (a game between two levels), `node-analyze.js` (values of every move) |
| `build.sh` | Rebuilds the WebAssembly from `engine.c` |
| `../shared/praline/` | Praline's common C headers (the multi-thread machinery, compiled into `engine_mt.wasm`) |

## Quick start

### In a browser

The demo board is online at [https://core-calmdust.github.io/praline/rev/demo/](https://core-calmdust.github.io/praline/rev/demo/). Copy the `rev/` folder to your site and serve it over HTTP(S) (a Web Worker cannot start from `file://`). To try the demo locally:

```sh
cd praline            # this repository
python3 -m http.server 8000
# open http://localhost:8000/rev/demo/
```

In your own page:

```html
<script src="rev/praline-rev.js"></script>
<script>
  const ai = new PralineRev({ base: 'rev/' });      // the folder of the rev/ files
  ai.ready().then(async () => {
    let board = PralineRev.initialBoard();
    const r = await ai.think(board, PralineRev.BLACK, { level: 24 });
    console.log(PralineRev.squareName(r.move), r.score);   // e.g. "f5" 0
    board = PralineRev.play(board, PralineRev.BLACK, r.move);
  });
</script>
```

### In Node.js

```sh
node rev/examples/node-play.js 20 28         # Lv.20 (black) against Lv.28 (white)
node rev/examples/node-analyze.js f5d6c3d3   # every move of a position with its value
```

```js
const PralineRev = require('./rev/praline-rev.js');   // the same API as in the browser, on the performance cores
const ai = new PralineRev();                          // (inside an async function)
const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 32 });
console.log(PralineRev.squareName(r.move), r.score, r.threads);
ai.terminate();                                       // (or leave it: the threads do not keep the program running)
```

Or, synchronously on one thread:

```js
const rev = require('./rev/node.js');
const r = rev.think(rev.initialBoard(), rev.BLACK, { level: 28 });
console.log(rev.squareName(r.move), r.score, r.depth);
```

## The board

- A board is an array of 64 numbers: `0` empty, `1` black, `2` white (`PralineRev.EMPTY / BLACK / WHITE`).
- Square index = `row * 8 + column`: `a1` = 0, `h1` = 7, `a8` = 56, `h8` = 63 (columns a–h left to right, rows 1–8 top to bottom, as in Othello notation). The start position has white on d4 (27) and e5 (36), black on e4 (28) and d5 (35); black moves first.
- `squareName(27)` → `"d4"`, `squareIndex("d4")` → `27`; a move of `-1` means pass.
- The engine needs only the board and the side to move: it keeps no game of its own. Passing is yours to handle — if the side to move has no legal move, give the move to the other side (see the demo).

Rules helpers (in both wrappers; plain JavaScript, no engine needed):

| | |
|---|---|
| `initialBoard()` | The start position |
| `legalMoves(board, color)` | The legal squares, ascending |
| `flipsOf(board, color, sq)` | The squares a move would turn (empty if illegal) |
| `play(board, color, sq)` | A new board after the move (throws if illegal) |
| `opponent(color)`, `count(board)` → `{ black, white, empty }`, `isGameOver(board)` | |

## API (`praline-rev.js`)

The same in a browser (`<script src="rev/praline-rev.js">` → `PralineRev`) and in Node.js (`require('./rev/praline-rev.js')`).

```js
const ai = new PralineRev({ base: 'rev/', book: true, threads: 'auto' });
```

| option | |
|---|---|
| `base` | The folder of the `rev/` files: a URL in a browser, a path in Node (default: the folder of `praline-rev.js`) |
| `book` | `false`: no opening book |
| `threads` | `'auto'` (default: the performance cores, `PralineRev.perfThreads()`), or a number up to every core (`PralineRev.maxThreads()`); `1` = one thread. Threads need shared memory: always there in Node; in a browser only on a cross-origin isolated page ([Threads](#threads)) — elsewhere one thread is used |

| | |
|---|---|
| `ai.ready()` | Starts the workers and loads the weights (and the book unless `book: false`). Resolves when the engine is ready. Every other call waits for it, so calling it first is optional |
| `ai.think(board, toMove, opts, onProgress)` → `Promise<result>` | The engine's move ([options and result](#think-options-and-result)). `onProgress` gets `{ depth, move, score, nodes, ms }` after each finished depth |
| `ai.analyze(board, toMove, opts, onProgress)` → `Promise<list>` | Every legal move with its value ([analyze](#analyze)) |
| `ai.clear()` | Empties the transposition table (e.g. at a new game; optional) |
| `ai.terminate()` | Stops at once: ends the workers and rejects pending calls. The next call starts new ones (in a browser the data comes from the cache) |
| `ai.threads` | The threads in use, after `ready()` (`ai.mtError`: why threads could not start, if they could not) |
| `PralineRev.canShare()` | Whether threads are possible here |
| `PralineRev.maxThreads()`, `PralineRev.perfThreads()` | Every logical core here; the cores worth a search thread (on an Apple chip the efficiency cores are left out — a thread there runs at about a third of the speed; a phone or tablet: at most 4) |
| `ai.proDefaults(level)`, `ai.proOptions(level, pro)`, `ai.ponder(…)`, `ai.stopPonder()` | [PRO settings and pondering](#pro-settings-and-pondering) |
| `ai.worker` | The underlying `Worker` (the lead thread), for advanced use |

The result of `think` also has `threads` (how many searched it) and, with threads, `helperNodes`. Calls on one `PralineRev` run one after another. To think about two things at once, make two instances (each holds its own copy of the weights, about 100 MB of memory with its tables).

## Synchronous Node.js API (`node.js`)

`require('./rev/node.js')` loads `engine.wasm`, the weights and the book (about 0.3 s) and returns:

| | |
|---|---|
| `think(board, toMove, opts, onProgress)` → `result` | Synchronous: returns when the move is chosen |
| `analyze(board, toMove, opts, onProgress)` → `list` | Synchronous |
| `clear()` | Empties the transposition table |
| `engine` | The whole engine API of `engine.js` (below) |
| the rules helpers | as above |

One engine per process, one thread. Set `PRALINE_REV_NOBOOK=1` to load it without the book. For threads, or several engines at once, use `praline-rev.js`.

### Using `engine.js` directly

`engine.js` is the same file in both places. As a Web Worker it answers messages:

| Message to the worker | Answer |
|---|---|
| `{ type: 'weights', gz: Blob \| ArrayBuffer, nphase: 60 }` (the gzip file as it is) | `{ type: 'weightsLoaded' }` (or `{ failed }`) |
| `{ type: 'book', book: ArrayBuffer }` | — |
| `{ type: 'think', id, cells, toMove, opts }` | `{ type: 'progress', id, … }` per depth, then `{ type: 'result', id, move, score, … }` |
| `{ type: 'analyze', id, cells, toMove, opts }` | `{ type: 'analysisProgress', id, list }`, then `{ type: 'analysis', id, list }` |
| `{ type: 'clear' }` | — |

As a Node module it exports `think`, `analyze`, `setWeights(Int16Array, 60)` (the unzipped weights), `setBook(ArrayBuffer)`, `clearTT`, `legalList(pl, ph, ol, oh)`, `childOf(…)`, `LEVELS` and more (see the end of `engine.js`). It looks for `engine.wasm` beside itself.

## `think` options and result

`think(board, toMove, opts)`. Give one of `level`, `time` (with a level) or `clock`:

| Option | |
|---|---|
| `level` | 1–36 ([levels](#levels)). Default 22 in the wrappers |
| `time` | Milliseconds the move should take (soft; the search stops at 2.5 times it at most). Overrides the level's own time |
| `clock` | Plays on a clock for the whole game ([below](#playing-on-a-clock)) |
| `noBook` | `true`: do not play from the opening book |
| `book` | `true`: use the book even at a level that does not (the book is used by Lv.22 and up) |
| `bookMargin` | Book moves within this many discs of the best are chosen at random (default 0.3 at Lv.22+, else 0.8). `0` = always the book's best |
| `random` | A function returning numbers in [0, 1) instead of `Math.random` — for repeatable games (Lv.1–19 add randomness on purpose, and book moves are picked at random) |
| `cfg` | A level of your own instead of `level`: `{ depth, exact, wld, end, mpc: 1, t, time, max }` — depth of the midgame search, the empties from which to solve exactly / win-loss-draw, the empties from which to search to the end, Multi-ProbCut on, its strength (default 1.5), the soft and hard time in ms. See `LEVELS` in `engine.js` for examples |

Result:

| Field | |
|---|---|
| `move` | 0–63, or `-1` when there is no legal move |
| `score` | The value for the side to move, in discs (final disc difference with best play as far as the engine sees; exact when `exact`) |
| `depth` | The depth reached (the number of empties when solved) |
| `exact` | `true` when the value comes from a complete solve |
| `book` | `true` when the move came from the opening book (then `depth` is 0) |
| `nodes`, `ms` | Positions searched and time taken |
| `forced` | `true` when it was the only legal move (a short estimate of its value is given) |
| `slip` | At the gentle levels: `'rnd'` or `'greedy'` when the move was one of the planned mistakes |
| `ck` | With `clock`: the device's measured solving speed — pass it back as `clock.k` next time (optional) |

## `analyze`

`analyze(board, toMove, { time: 1500, exact: 18, pv: 0, noBook })` returns every legal move with its value, `[{ move, score, depth, exact, book, pv }]`, in the engine's order (sort by `score`). With `exact` empties or fewer the values are exact; otherwise the search deepens for about `time` ms. `pv: n` adds the expected line after each of the best `n` moves. In the book, its moves get the book's values.

## Levels

| Levels | What they do | Time per game, one side |
|---|---|---|
| 1–13 | Gentle: shallow reading with random slips and beginner's moves, for people learning the game | under 0.1 s |
| 14–21 | Full-width reading to depth 4–9, solving the last 9–14 empties; up to Lv.19 a little randomness on purpose | up to about 0.5 s |
| 22–24 | Selective search (Multi-ProbCut) to depth 9–10, and the opening book | well under 1 s |
| 25–28 | Depth 10–13, solving from 18–20 empties, reading to the end from 24–26 | about 0.5 s |
| 29–35 | Expert: depth 20–28, solving from 22–24 empties, extra solves where they fit | 2 s (Lv.29) to 44 s (Lv.35) |
| 36 | The strongest: reads by time | about 18 s a move |

(Lv.1–28: an x86 server core at 2.1 GHz, from the start position with the book. Lv.29–35: an Apple M4 Pro core, from balanced openings without the book. One thread, WebAssembly.)

Lv.25–35 read to a fixed depth, so they play the same moves on a fast and a slow device (they only take longer); Lv.22–24 and 36 use time. The exact settings are `LEVELS` in `engine.js`.

## Playing on a clock

Instead of a level, give the time left for the whole game; the engine shares it out over the remaining moves (more for the moves where the endgame solves start):

```js
// you keep the clock: subtract each move's r.ms (or your own measured time) from left
const r = await ai.think(board, toMove, { clock: { left: 45000, total: 60000 } });
```

| `clock` field | |
|---|---|
| `left` | Milliseconds the engine still has for its own moves in this game |
| `total` | What the clock started with (helps plan the endgame reserve) |
| `inc`, `margin` | For a server's Fischer clock: ms added after each move, and ms never to be used (network delay). With either, a move never takes more than what is on the clock less the margin |
| `cap` | The most one move may take (ms) |
| `k` | The `ck` of an earlier result on this device (optional; makes the first game's planning better) |

## PRO settings and pondering

The site's **PRO** mode in the wrapper: a level's settings in plain terms, changed as you like. `ai.proDefaults(level)` gives the level's own settings; pass yours (any of the fields; the rest stay the level's) as `pro`:

```js
const d = ai.proDefaults(28);   // { limit: { depth: 13 }, exact: 20, wld: 22, book: true, variety: 0, threads: 4, ponder: false }
const r = await ai.think(board, toMove, { level: 28, pro: { limit: { time: 3 }, exact: 24 } });
```

| `pro` field | |
|---|---|
| `limit` | One of `{ time: seconds }`, `{ depth: plies }`, `{ nodes: n }` — the limit of the midgame search per move |
| `exact`, `wld` | From how many empties the endgame is solved exactly / for win-loss-draw (up to about 30 is practical) |
| `book` | Play from the opening book |
| `variety` | `0` none, `1` small, `2` large: picks among moves close to the best (at the level's own value, the level's own randomness) |
| `threads` | How many threads to use (at most `ai.threads`) |

`ai.proOptions(level, pro)` returns the `think` options it makes (`cfg`, `book` / `noBook`, `variety`), for use elsewhere. Any `think` / `analyze` can also take `threads: n` directly.

**Pondering (先読み)**: `ai.ponder(board, toMove, { level, pro })` — while the human thinks, the threads read the human's position into the shared transposition table, so the engine's next move finds part of the work done. It stops by itself at the next `think` / `analyze` / `clear()`, at `ai.stopPonder()`, or after 3 minutes; its result is not used. Only with threads (on one thread it does nothing). The demo shows it: open PRO, tick "Ponder".

## Threads

With threads, `praline-rev.js` runs `engine_mt.wasm` on one shared memory (the weights and the transposition table are shared). The first thread leads the search; the others take moves at its split points (Young Brothers Wait, Praline's C headers in `shared/praline/`), and from the 10th thread on they also search the root on their own (Lazy SMP). They are used for Lv.25 and up, `time`, `clock` and `analyze`; the lower levels read to a fixed depth in well under a second, on the lead alone.

Measured on a 4-core x86 server (Node, 4 threads against 1): Lv.30–32 moves 1.6–2.7× faster with the same values; Lv.36 at 26 empties solved the position exactly in 12–20 s, where one thread was stopped by its 30 s limit before that. The values are the same as on one thread; the move may differ between moves of equal value.

**Browsers**: shared memory needs a *cross-origin isolated* page, that is, the page is served with

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Where the server cannot send them (GitHub Pages, for one), use `coi-sw.js`: a service worker that adds them. Register it once and load the page again under it, as `demo/index.html` does at its top (its scope is the folder it is in and below). On a page that is not isolated, `praline-rev.js` uses one thread.

## Speed and memory

- One thread uses about 100 MB of memory with its weights and tables, and one CPU core. Each more thread adds its worker (in Node about 70–90 MB; 8 threads about 0.9 GB in all).
- The weights take 9.6 MB to download; `ready()` resolves when they are in place. Lv.1–21 do not use the book, so you can start with `book: false` if you only use those.
- The times in [Levels](#levels) are for one thread.

## Building the WebAssembly

`engine.wasm`, `engine-wasm.js` and `engine_mt.wasm` are included. To rebuild them after changing `engine.c`:

```sh
cd rev && sh build.sh       # needs clang with the wasm32 target and wasm-ld (LLVM 15+; macOS: brew install llvm lld)
```

Another clang version may give different bytes; the moves, values and node counts are the same (checked).

## How strong is it

Measured with this engine and these weights (December 2026; Elo is the difference for Praline REV, ± one standard error):

| Match | Result |
|---|---|
| Lv.29–32 against Edax 4 level 18 (600 games each, no book) | +81 to +179 Elo |
| Lv.32–35 against Edax 4 level 21 (300 games each, no book) | +74 to +130 Elo |
| Neural Reversi for the browser ("Lite", 36 MB network) at the same time per game, both in WebAssembly, one thread (500 games each) | about even: Praline REV +3 to +21 Elo for 1–13 s a game |

The engine and its tools are developed in [core-calmdust/aicoding](https://github.com/core-calmdust/aicoding) (`reversi/`); the comments in the source refer to the notes there (`reversi/MODEL_CARD.md`, `claude/reversi-mac-verification.md`).

## License and credits

- **License**: the engine, the weights and the opening book are under the [Apache License 2.0](../LICENSE). See also [NOTICE](../NOTICE).
- **Training data**: the evaluation was trained on the training data published by **[Egaroucid](https://www.egaroucid.nyanyan.dev/)** (Takuto Yamana). Thank you. The data itself is not included (its terms do not allow redistribution); only weights trained from it are.

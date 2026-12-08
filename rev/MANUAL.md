# Praline REV — manual

**Praline REV** is the reversi (Othello) engine of the game site [core-calmdust.github.io/aicoding](https://core-calmdust.github.io/aicoding/reversi/), released on its own so that anyone can put a strong reversi AI into a web page, a game or a tool. It runs in any modern browser (WebAssembly in a Web Worker) and in Node.js, with no server and no dependencies.

日本語のマニュアル：[MANUAL.ja.md](MANUAL.ja.md)

- [What is in it](#what-is-in-it)
- [Quick start](#quick-start)
- [The board](#the-board)
- [Browser API (`praline-rev.js`)](#browser-api-praline-revjs)
- [Node.js API (`node.js`)](#nodejs-api-nodejs)
- [`think` options and result](#think-options-and-result)
- [`analyze`](#analyze)
- [Levels](#levels)
- [Playing on a clock](#playing-on-a-clock)
- [Speed, memory, threads](#speed-memory-threads)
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
| `engine.c` | The search core in C, compiled to `engine.wasm` (and `engine-wasm.js`, the same module as base64 for the worker) |
| `weights.bin.gz` | The evaluation network (9.6 MB) |
| `book.bin` | The opening book |
| `praline-rev.js` | **Browser wrapper**: the engine in a worker behind promises, plus the rules of the game in plain JavaScript |
| `node.js` | **Node.js wrapper**: loads everything and exposes `think` / `analyze` |
| `demo/index.html` | A small board to play against the engine — an example of `praline-rev.js` |
| `examples/` | `node-play.js` (a game between two levels), `node-analyze.js` (values of every move) |
| `build.sh` | Rebuilds the WebAssembly from `engine.c` |
| `../shared/praline/` | Praline's common C headers (the multi-thread machinery, compiled only in a multi-thread build) |

## Quick start

### In a browser

Copy the `rev/` folder to your site and serve it over HTTP(S) (a Web Worker cannot start from `file://`). To try the demo locally:

```sh
cd praline            # this repository
python3 -m http.server 8000
# open http://localhost:8000/rev/demo/
```

In your own page:

```html
<script src="rev/praline-rev.js"></script>
<script>
  const ai = new PralineRev({ base: 'rev/' });      // the folder with engine.js, engine-wasm.js, weights.bin.gz, book.bin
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

## Browser API (`praline-rev.js`)

```js
const ai = new PralineRev({ base: 'rev/', book: true });
```

| | |
|---|---|
| `ai.ready()` | Starts the worker and loads the weights (and the book unless `book: false`). Resolves when the engine is ready. Every other call waits for it, so calling it first is optional |
| `ai.think(board, toMove, opts, onProgress)` → `Promise<result>` | The engine's move ([options and result](#think-options-and-result)). `onProgress` gets `{ depth, move, score, nodes, ms }` after each finished depth |
| `ai.analyze(board, toMove, opts, onProgress)` → `Promise<list>` | Every legal move with its value ([analyze](#analyze)) |
| `ai.clear()` | Empties the transposition table (e.g. at a new game; optional) |
| `ai.terminate()` | Stops at once: ends the worker and rejects pending calls. The next call starts a new worker (the data comes from the browser's cache) |
| `ai.worker` | The underlying `Worker`, for advanced use |

Calls on one `PralineRev` run one after another in its worker. To think about two things at once, make two instances (each holds its own copy of the weights, about 100 MB of memory with its tables).

## Node.js API (`node.js`)

`require('./rev/node.js')` loads `engine.wasm`, the weights and the book (about 0.3 s) and returns:

| | |
|---|---|
| `think(board, toMove, opts, onProgress)` → `result` | Synchronous: returns when the move is chosen |
| `analyze(board, toMove, opts, onProgress)` → `list` | Synchronous |
| `clear()` | Empties the transposition table |
| `engine` | The whole engine API of `engine.js` (below) |
| the rules helpers | as above |

One engine per process. Set `PRALINE_REV_NOBOOK=1` to load it without the book. For several engines at once use several processes (`child_process`, `worker_threads`).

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

## Speed, memory, threads

- One `PralineRev` (one worker) uses about 100 MB of memory with its weights and tables, and one CPU core.
- The weights take 9.6 MB to download; `ready()` resolves when they are in place. Lv.1–21 do not use the book, so you can start with `book: false` if you only use those.
- The site also runs the engine on several threads (YBW and Lazy SMP over shared memory, Praline's C headers in `shared/praline/`). That build needs cross-origin isolation and its own page-side code, and is not part of this first release.

## Building the WebAssembly

`engine.wasm` and `engine-wasm.js` are included. To rebuild them after changing `engine.c`:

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
- **Ideas**: many techniques follow the public descriptions of Edax, Egaroucid and Neural Reversi (Multi-ProbCut, endgame ordering, time management, pattern networks). No code of theirs is included.

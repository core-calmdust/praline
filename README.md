# Praline

**Praline** is the thinking engine behind the board-game AIs of [core-calmdust.github.io/aicoding](https://core-calmdust.github.io/aicoding/): fast searches in C compiled to WebAssembly, run in the browser with no server. The name is the confection — nuts (many CPU cores) bound into one by caramel (shared memory).

This repository releases the engines one game at a time, under the Apache License 2.0.

日本語：[README.ja.md](README.ja.md)

## Praline REV — reversi (Othello)

A strong reversi engine for web pages, games and tools: bitboard search with Multi-ProbCut, an exact endgame solver, a pattern-network evaluation (9.6 MB) and an opening book, 36 strength levels and a game-clock mode. Runs in any modern browser (Web Worker + WebAssembly) and in Node.js, on several threads where shared memory is available.

- Manual: [rev/MANUAL.md](rev/MANUAL.md) (English) · [rev/MANUAL.ja.md](rev/MANUAL.ja.md) (日本語)
- **Demo board: [https://core-calmdust.github.io/praline/rev/demo/](https://core-calmdust.github.io/praline/rev/demo/)** (or serve this repository over HTTP and open `/rev/demo/`)
- Play it on the site: [Reversi](https://core-calmdust.github.io/aicoding/reversi/)

```js
// browser (<script src="rev/praline-rev.js">) or Node.js (const PralineRev = require('./rev/praline-rev.js'))
const ai = new PralineRev({ base: 'rev/' });
const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 28 });
```

Strength (Dec 2026): Lv.32–35 score +74 to +130 Elo against Edax 4 at level 21; at the same time per game it plays about even with the browser version of Neural Reversi (36 MB network). Details in the manual.

## Layout

| | |
|---|---|
| `rev/` | Praline REV: the engine, weights, book, wrappers, demo, examples, manuals |
| `shared/praline/` | Praline's common C headers: the multi-thread machinery (Young Brothers Wait split points, busy marks, shared transposition table) that the games' multi-thread builds include |

## License

[Apache License 2.0](LICENSE) — the code, the evaluation weights and the opening book. See [NOTICE](NOTICE). The reversi evaluation was trained on the training data published by [Egaroucid](https://www.egaroucid.nyanyan.dev/); the data itself is not included.

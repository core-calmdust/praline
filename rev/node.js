// SPDX-License-Identifier: Apache-2.0
// Praline REV for Node.js: the engine (engine.js + engine.wasm) with its weights and opening book, ready to call.
//
//   const rev = require('./node.js');            // loads engine.wasm, weights.bin.gz and book.bin from this folder (about 0.3 s)
//   const r = rev.think(rev.initialBoard(), rev.BLACK, { level: 28 });
//   console.log(rev.squareName(r.move), r.score);
//
// think / analyze run in this thread and return when done (no promises). One engine per process: for several engines at once,
// use several processes (child_process / worker_threads). Manual: MANUAL.md, MANUAL.ja.md.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const E = require('./engine.js');
const rules = require('./praline-rev.js');
const gz = fs.readFileSync(path.join(__dirname, 'weights.bin.gz')), w = zlib.gunzipSync(gz);
E.setWeights(new Int16Array(w.buffer, w.byteOffset, w.length >> 1), 60);
const bookFile = path.join(__dirname, 'book.bin');
if (fs.existsSync(bookFile) && !process.env.PRALINE_REV_NOBOOK) { const b = fs.readFileSync(bookFile); E.setBook(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
module.exports = {
  engine: E,                                     // the whole engine API (engine.js)
  think: (board, toMove, opts, onProgress) => E.think(Array.from(board), toMove, Object.assign({ level: 22 }, opts), onProgress),
  analyze: (board, toMove, opts, onProgress) => E.analyze(Array.from(board), toMove, Object.assign({ time: 1500 }, opts), onProgress),
  clear: () => E.clearTT(),
  EMPTY: rules.EMPTY, BLACK: rules.BLACK, WHITE: rules.WHITE, LEVELS: rules.LEVELS,
  initialBoard: rules.initialBoard, opponent: rules.opponent, flipsOf: rules.flipsOf, legalMoves: rules.legalMoves, play: rules.play,
  count: rules.count, isGameOver: rules.isGameOver, squareName: rules.squareName, squareIndex: rules.squareIndex,
};

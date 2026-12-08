// SPDX-License-Identifier: Apache-2.0
// Every legal move of a position with its value (and the best line of the top 3):
//   node examples/node-analyze.js [moves from the start, e.g. f5d6c3d3c4] [ms, default 2000]
const rev = require('../node.js');
const line = (process.argv[2] || '').match(/[a-h][1-8]/gi) || [];
let board = rev.initialBoard(), turn = rev.BLACK;
for (const m of line) {
  if (!rev.legalMoves(board, turn).length) turn = rev.opponent(turn);   // (a pass is not written in the line)
  board = rev.play(board, turn, rev.squareIndex(m)); turn = rev.opponent(turn);
}
if (!rev.legalMoves(board, turn).length) turn = rev.opponent(turn);
const list = rev.analyze(board, turn, { time: +(process.argv[3] || 2000), pv: 3 }).sort((a, b) => b.score - a.score);
console.log(`${turn === rev.BLACK ? 'Black' : 'White'} to move after ${line.length} moves:`);
for (const x of list) console.log(`  ${rev.squareName(x.move)}  ${x.score >= 0 ? '+' : ''}${x.score.toFixed(1)}${x.exact ? ' (exact)' : x.book ? ' (book)' : x.depth ? ` (depth ${x.depth})` : ''}${x.pv ? '  ' + x.pv.map(rev.squareName).join(' ') : ''}`);

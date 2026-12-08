// SPDX-License-Identifier: Apache-2.0
// A game between two levels of Praline REV in Node.js, move by move:
//   node examples/node-play.js [black level] [white level]        (default 20 and 28)
const rev = require('../node.js');
const lv = { [rev.BLACK]: +(process.argv[2] || 20), [rev.WHITE]: +(process.argv[3] || 28) };
let board = rev.initialBoard(), turn = rev.BLACK; const moves = [];
while (!rev.isGameOver(board)) {
  if (!rev.legalMoves(board, turn).length) { console.log(`${turn === rev.BLACK ? 'Black' : 'White'} passes`); turn = rev.opponent(turn); continue; }
  const r = rev.think(board, turn, { level: lv[turn] });
  console.log(`${String(moves.length + 1).padStart(2)}. ${turn === rev.BLACK ? 'Black' : 'White'} ${rev.squareName(r.move)}  ` +
    `${r.score >= 0 ? '+' : ''}${r.score.toFixed(1)}  ${r.book ? 'book' : `${r.exact ? 'exact ' : ''}depth ${r.depth}, ${(r.ms / 1000).toFixed(2)} s`}`);
  board = rev.play(board, turn, r.move); moves.push(rev.squareName(r.move)); turn = rev.opponent(turn);
}
const n = rev.count(board);
console.log(`\n${moves.join('')}\nBlack ${n.black} - White ${n.white}`);

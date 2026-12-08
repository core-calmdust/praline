# Praline REV — マニュアル

**Praline REV** は、ゲームサイト [core-calmdust.github.io/aicoding](https://core-calmdust.github.io/aicoding/reversi/) のリバーシ（オセロ）の思考エンジンを、単体で使えるように切り出したものです。Webページ・ゲーム・道具に強いリバーシAIを組み込めます。最近のブラウザ（Web Worker 上の WebAssembly）と Node.js で、1スレッドでも複数スレッドでも動き、サーバーも依存ライブラリも要りません。

**デモの盤で遊ぶ：[https://core-calmdust.github.io/praline/rev/demo/](https://core-calmdust.github.io/praline/rev/demo/)**

English manual: [MANUAL.md](MANUAL.md)

- [中身](#中身)
- [すぐ使う](#すぐ使う)
- [盤の表し方](#盤の表し方)
- [API（`praline-rev.js`）](#apipraline-revjs)
- [Node.js の同期の API（`node.js`）](#nodejs-の同期の-apinodejs)
- [`think` の指定と結果](#think-の指定と結果)
- [`analyze`](#analyze)
- [レベル](#レベル)
- [持ち時間で打つ](#持ち時間で打つ)
- [PRO 設定と先読み](#pro-設定と先読み)
- [スレッド](#スレッド)
- [速さとメモリ](#速さとメモリ)
- [WebAssembly のビルド](#webassembly-のビルド)
- [強さ](#強さ)
- [ライセンスと謝辞](#ライセンスと謝辞)

## 中身

| | |
|---|---|
| 探索 | ビットボード、反復深化つきの PVS、置換表、Multi-ProbCut（選択的探索）、終盤の完全読み（勝敗読み・石差まで）と確定石による打ち切り・偶奇を使った並べ替え |
| 評価 | 盤上の62個のパターンを入力にした小さなネット。パターンの並びごとに32個の数字（8ビット）を引いて足し合わせ、小さな全結合（4手ごとに1組）が予想最終石差を出す。約3億局面で学習 |
| 定石 | エンジン自身が作った定石（`book.bin`、0.75MB）。強いレベルはここから打つ |
| レベル | 36段階。初心者のような失敗をする Lv.1 から、深く読む Lv.36 まで。ほかに1局の持ち時間で打つモード |
| 動く環境 | ブラウザ（Chrome・Edge・Firefox・Safari。WebAssembly の SIMD）、Node.js 18 以降。WebAssembly が使えないときは同じ探索の JavaScript 版で動く（遅い） |

### ファイル（`rev/`）

| ファイル | |
|---|---|
| `engine.js` | エンジン本体：API・レベル・持ち時間・定石・Worker のメッセージ。Web Worker のスクリプトとしても Node のモジュールとしても動く |
| `engine.c` | C で書いた探索の中心部。`engine.wasm`（と、同じものを base64 にした Worker 用の `engine-wasm.js`）と、複数スレッド用の `engine_mt.wasm` にビルドする |
| `weights.bin.gz` | 評価のネット（9.6MB） |
| `book.bin` | 定石 |
| `praline-rev.js` | **つなぎ**（ブラウザと Node.js 共通）：エンジンを Worker で動かし Promise で返す。使えるところでは複数スレッド。ゲームのルールの関数（素の JavaScript）も入っている |
| `rev-worker.js`・`mt-worker.js`・`node-worker.js` | `praline-rev.js` が使う：1スレッドの Worker／複数スレッドの探索の1スレッド分／Node の `worker_threads` の上に Web Worker の API を用意するもの |
| `coi-sw.js` | ヘッダを送れない配信先で、ページをクロスオリジン分離にする（スレッドに必要）service worker |
| `node.js` | **Node.js 用の同期のつなぎ**（1スレッド）：全部を読み込んで `think`／`analyze` を出す |
| `demo/index.html` | エンジンと対局できる簡易の盤。`praline-rev.js` の使い方の例 |
| `examples/` | `node-play.js`（2つのレベルの対局）、`node-analyze.js`（全部の手の評価値） |
| `build.sh` | `engine.c` から WebAssembly を作り直す |
| `../shared/praline/` | Praline の共通の C ヘッダ（複数スレッドの仕組み。`engine_mt.wasm` に入る） |

## すぐ使う

### ブラウザで

デモの盤は [https://core-calmdust.github.io/praline/rev/demo/](https://core-calmdust.github.io/praline/rev/demo/) で遊べます。`rev/` フォルダをサイトに置き、HTTP(S) で配信してください（Web Worker は `file://` からは起動できません）。手元でデモを試すには：

```sh
cd praline            # このリポジトリ
python3 -m http.server 8000
# http://localhost:8000/rev/demo/ を開く
```

自分のページでは：

```html
<script src="rev/praline-rev.js"></script>
<script>
  const ai = new PralineRev({ base: 'rev/' });      // rev/ のファイルのあるフォルダ
  ai.ready().then(async () => {
    let board = PralineRev.initialBoard();
    const r = await ai.think(board, PralineRev.BLACK, { level: 24 });
    console.log(PralineRev.squareName(r.move), r.score);   // 例："f5" 0
    board = PralineRev.play(board, PralineRev.BLACK, r.move);
  });
</script>
```

### Node.js で

```sh
node rev/examples/node-play.js 20 28         # Lv.20（黒）対 Lv.28（白）
node rev/examples/node-analyze.js f5d6c3d3   # その局面の全部の手と評価値
```

```js
const PralineRev = require('./rev/praline-rev.js');   // ブラウザと同じ API。性能コアの数のスレッドで読む
const ai = new PralineRev();                          // （async 関数の中で）
const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 32 });
console.log(PralineRev.squareName(r.move), r.score, r.threads);
ai.terminate();                                       // （呼ばなくても、スレッドがプログラムの終了を止めることはない）
```

1スレッドで同期的に使うなら：

```js
const rev = require('./rev/node.js');
const r = rev.think(rev.initialBoard(), rev.BLACK, { level: 28 });
console.log(rev.squareName(r.move), r.score, r.depth);
```

## 盤の表し方

- 盤は64個の数の配列です：`0` 空き、`1` 黒、`2` 白（`PralineRev.EMPTY／BLACK／WHITE`）。
- マスの番号 = `行 × 8 + 列`：`a1` = 0、`h1` = 7、`a8` = 56、`h8` = 63（列 a〜h は左から右、行 1〜8 は上から下。オセロの棋譜と同じ）。初期配置は白が d4（27）と e5（36）、黒が e4（28）と d5（35）で、黒が先手です。
- `squareName(27)` → `"d4"`、`squareIndex("d4")` → `27`。手の `-1` はパスです。
- エンジンに渡すのは盤と手番だけで、エンジンは対局の経過を持ちません。パスは呼ぶ側で扱います。手番の側に打てる手がなければ、相手に手番を渡してください（デモを参照）。

ルールの関数（どちらのつなぎにもあり、素の JavaScript なのでエンジンなしで使える）：

| | |
|---|---|
| `initialBoard()` | 初期配置 |
| `legalMoves(board, color)` | 打てるマス（小さい順） |
| `flipsOf(board, color, sq)` | その手で返るマス（打てない手なら空） |
| `play(board, color, sq)` | 打ったあとの新しい盤（打てない手なら例外） |
| `opponent(color)`、`count(board)` → `{ black, white, empty }`、`isGameOver(board)` | |

## API（`praline-rev.js`）

ブラウザ（`<script src="rev/praline-rev.js">` → `PralineRev`）でも Node.js（`require('./rev/praline-rev.js')`）でも同じです。

```js
const ai = new PralineRev({ base: 'rev/', book: true, threads: 'auto' });
```

| 指定 | |
|---|---|
| `base` | `rev/` のファイルのあるフォルダ。ブラウザでは URL、Node ではパス（省略時は `praline-rev.js` のあるフォルダ） |
| `book` | `false`：定石を使わない |
| `threads` | `'auto'`（省略時。性能コアの数、`PralineRev.perfThreads()`）か、全部のコア（`PralineRev.maxThreads()`）までの数。`1` は1スレッド。スレッドには共有メモリが必要で、Node では常に使えます。ブラウザではクロスオリジン分離されたページだけです（[スレッド](#スレッド)）。使えないところでは1スレッドになります |

| | |
|---|---|
| `ai.ready()` | Worker を起動し、重み（`book: false` でなければ定石も）を読み込む。準備ができたら解決。ほかの呼び出しはこれを待つので、先に呼ぶのは任意 |
| `ai.think(board, toMove, opts, onProgress)` → `Promise<結果>` | エンジンの手（[指定と結果](#think-の指定と結果)）。`onProgress` には深さが1つ終わるごとに `{ depth, move, score, nodes, ms }` が来る |
| `ai.analyze(board, toMove, opts, onProgress)` → `Promise<一覧>` | 打てる手すべての評価値（[analyze](#analyze)） |
| `ai.clear()` | 置換表を空にする（新しい対局のときなど。任意） |
| `ai.terminate()` | すぐ止める：Worker を終わらせ、待っている呼び出しは失敗にする。次の呼び出しで新しく起動する（ブラウザではデータはキャッシュから） |
| `ai.threads` | 使っているスレッド数（`ready()` の後）。スレッドを起動できなかったときは `ai.mtError` にその理由 |
| `PralineRev.canShare()` | ここでスレッドが使えるか |
| `PralineRev.maxThreads()`・`PralineRev.perfThreads()` | この端末の全部の論理コア数／探索に向くコア数（Apple のチップでは高効率コアを除く。そこでのスレッドは約3分の1の速さのため。スマホ・タブレットは4まで） |
| `ai.proDefaults(level)`・`ai.proOptions(level, pro)`・`ai.ponder(…)`・`ai.stopPonder()` | [PRO 設定と先読み](#pro-設定と先読み) |
| `ai.worker` | 中の `Worker`（主のスレッド。上級者向け） |

`think` の結果には `threads`（読んだスレッド数）と、複数スレッドのときは `helperNodes` も入ります。1つの `PralineRev` への呼び出しは順番に実行されます。同時に2つ考えさせるなら、2つ作ってください（それぞれが重みを持つので、表を含めて約100MBのメモリを使います）。

## Node.js の同期の API（`node.js`）

`require('./rev/node.js')` で `engine.wasm`・重み・定石を読み込み（約0.3秒）、次のものを返します。

| | |
|---|---|
| `think(board, toMove, opts, onProgress)` → `結果` | 同期：手が決まってから返る |
| `analyze(board, toMove, opts, onProgress)` → `一覧` | 同期 |
| `clear()` | 置換表を空にする |
| `engine` | `engine.js` の API 全体（下） |
| ルールの関数 | 上と同じ |

エンジンは1プロセスに1つ、1スレッドです。定石なしで読み込むには `PRALINE_REV_NOBOOK=1`。複数スレッドや、同時に複数のエンジンを使うときは `praline-rev.js` を使ってください。

### `engine.js` を直接使う

`engine.js` はどちらでも同じファイルです。Web Worker としては次のメッセージに答えます。

| Worker へのメッセージ | 返事 |
|---|---|
| `{ type: 'weights', gz: Blob \| ArrayBuffer, nphase: 60 }`（gzip のファイルのまま） | `{ type: 'weightsLoaded' }`（失敗なら `{ failed }`） |
| `{ type: 'book', book: ArrayBuffer }` | — |
| `{ type: 'think', id, cells, toMove, opts }` | 深さごとに `{ type: 'progress', id, … }`、最後に `{ type: 'result', id, move, score, … }` |
| `{ type: 'analyze', id, cells, toMove, opts }` | `{ type: 'analysisProgress', id, list }`、最後に `{ type: 'analysis', id, list }` |
| `{ type: 'clear' }` | — |

Node のモジュールとしては `think`・`analyze`・`setWeights(Int16Array, 60)`（展開した重み）・`setBook(ArrayBuffer)`・`clearTT`・`legalList(pl, ph, ol, oh)`・`childOf(…)`・`LEVELS` などを出します（`engine.js` の最後を参照）。`engine.wasm` は同じフォルダから読みます。

## `think` の指定と結果

`think(board, toMove, opts)`。`level`、`time`（レベルと一緒に）、`clock` のどれかを指定します。

| 指定 | |
|---|---|
| `level` | 1〜36（[レベル](#レベル)）。つなぎの既定は 22 |
| `time` | その手にかける時間（ミリ秒。目安で、長くても2.5倍で止まる）。レベルの時間より優先 |
| `clock` | 1局の持ち時間で打つ（[下](#持ち時間で打つ)） |
| `noBook` | `true`：定石を使わない |
| `book` | `true`：定石を使わないレベルでも使う（定石を使うのは Lv.22 以上） |
| `bookMargin` | 最善からこの石数以内の定石の手から、ランダムに選ぶ（既定は Lv.22 以上で 0.3、ほかは 0.8）。`0` なら定石の最善だけ |
| `random` | `Math.random` の代わりに [0, 1) の数を返す関数。同じ対局を再現したいとき（Lv.1〜19 はわざとゆらぎを入れ、定石の手もランダムに選ぶため） |
| `cfg` | `level` の代わりの自前のレベル：`{ depth, exact, wld, end, mpc: 1, t, time, max }`＝中盤の読みの深さ、完全読み／勝敗読みを始める空きマス数、終局まで読む空きマス数、Multi-ProbCut を使う、その強さ（既定 1.5）、目安の時間と上限の時間（ミリ秒）。例は `engine.js` の `LEVELS` |

結果：

| 欄 | |
|---|---|
| `move` | 0〜63。打てる手がなければ `-1` |
| `score` | 手番側から見た値（石数）。エンジンが見える範囲で、最善を尽くしたときの最終石差。`exact` なら正確な値 |
| `depth` | 読んだ深さ（完全読みなら空きマス数） |
| `exact` | 完全読みの値なら `true` |
| `book` | 定石の手なら `true`（このとき `depth` は 0） |
| `nodes`、`ms` | 読んだ局面数とかかった時間 |
| `forced` | 打てる手が1つだけだったとき `true`（値は短い読みの見積もり） |
| `slip` | やさしいレベルで、わざとの失敗の手だったとき `'rnd'` か `'greedy'` |
| `ck` | `clock` のとき：測ったこの端末の読み切りの速さ。次回 `clock.k` に渡せる（任意） |

## `analyze`

`analyze(board, toMove, { time: 1500, exact: 18, pv: 0, noBook })` は、打てる手すべての評価値 `[{ move, score, depth, exact, book, pv }]` を返します（並びはエンジンの順なので、`score` で並べ替えてください）。空きマスが `exact` 以下なら正確な値、それより多ければ約 `time` ミリ秒かけて深くしていきます。`pv: n` で、上位 `n` 手のそれぞれに予想手順が付きます。定石の中では、定石の手に定石の値が付きます。

## レベル

| レベル | 中身 | 1局の時間（片方） |
|---|---|---|
| 1〜13 | やさしい：浅い読みに、ランダムな失敗や初心者のような手を混ぜる。覚えたての人向け | 0.1秒未満 |
| 14〜21 | 全部の手を深さ 4〜9 まで読み、最後の 9〜14 マスは完全読み。Lv.19 までは少しだけわざとゆらぐ | 最大 約0.5秒 |
| 22〜24 | 選択的探索（Multi-ProbCut）で深さ 9〜10、定石あり | 1秒よりずっと短い |
| 25〜28 | 深さ 10〜13、残り 18〜20 マスから完全読み、24〜26 マスから終局まで読む | 約0.5秒 |
| 29〜35 | 上級：深さ 20〜28、残り 22〜24 マスから完全読み、間に合う所で追加の読み切り | 2秒（Lv.29）〜44秒（Lv.35） |
| 36 | 最強：時間で読む | 1手 約18秒 |

（Lv.1〜28：x86 サーバー 2.1GHz の1コア、初期局面から定石あり。Lv.29〜35：Apple M4 Pro の1コア、互角の序盤から定石なし。どちらも1スレッド・WebAssembly。）

Lv.25〜35 は決まった深さまで読むので、速い端末でも遅い端末でも同じ手を打ちます（時間が変わるだけ）。Lv.22〜24 と 36 は時間を使います。正確な設定は `engine.js` の `LEVELS` です。

## 持ち時間で打つ

レベルの代わりに1局の残り時間を渡すと、エンジンが残りの手に配分します（読み切りが始まるあたりの手に多めに使います）。

```js
// 時計は呼ぶ側が持つ：手ごとに r.ms（または自分で測った時間）を left から引く
const r = await ai.think(board, toMove, { clock: { left: 45000, total: 60000 } });
```

| `clock` の欄 | |
|---|---|
| `left` | この対局でエンジンの手に残っている時間（ミリ秒） |
| `total` | 最初の持ち時間（終盤のために取っておく分の計算に使う） |
| `inc`、`margin` | サーバーのフィッシャー方式の時計用：1手ごとに足される時間と、使わずに残す時間（通信の遅れ）。どちらかがあると、1手が「時計の残り − margin」を超えない |
| `cap` | 1手の上限（ミリ秒） |
| `k` | この端末での前の結果の `ck`（任意。最初の対局の配分が良くなる） |

## PRO 設定と先読み

サイトの **PRO** と同じものです。レベルの設定をわかりやすい形で出し、好きなように変えられます。`ai.proDefaults(level)` がそのレベルの設定を返します。変えたいもの（どの項目でも。残りはレベルのまま）を `pro` で渡します。

```js
const d = ai.proDefaults(28);   // { limit: { depth: 13 }, exact: 20, wld: 22, book: true, variety: 0, threads: 4, ponder: false }
const r = await ai.think(board, toMove, { level: 28, pro: { limit: { time: 3 }, exact: 24 } });
```

| `pro` の項目 | |
|---|---|
| `limit` | `{ time: 秒 }`・`{ depth: 手数 }`・`{ nodes: 局面数 }` のどれか。1手ごとの中盤の読みの上限 |
| `exact`・`wld` | 空きがいくつから終盤を完全読み／勝敗読みするか（実用は30くらいまで） |
| `book` | 定石を使う |
| `variety` | `0` なし・`1` 小・`2` 大：最善に近い手から選ぶ（レベルと同じ値なら、そのレベル本来のばらつき） |
| `threads` | 使うスレッド数（`ai.threads` まで） |

`ai.proOptions(level, pro)` は、それが作る `think` の指定（`cfg`・`book`／`noBook`・`variety`）を返します。`think`／`analyze` には `threads: n` を直接渡すこともできます。

**先読み**：`ai.ponder(board, toMove, { level, pro })` — 人が考えている間、その局面をスレッドで読んで共有の置換表に入れておき、エンジンの次の手で読みの一部を省けるようにします。次の `think`／`analyze`／`clear()`、`ai.stopPonder()`、または3分で止まり、結果は使いません。複数スレッドのときだけ動きます（1スレッドでは何もしません）。デモでは PRO を開いて「先読み」に印を付けると試せます。

## スレッド

複数スレッドでは、`praline-rev.js` は `engine_mt.wasm` を1つの共有メモリの上で動かします（重みと置換表は共有）。1つ目のスレッドが探索を進め、ほかのスレッドはその分割点で残りの手を受け持ちます（Young Brothers Wait。`shared/praline/` の Praline の C ヘッダ）。10本目からは、根から自分でも読みます（Lazy SMP）。使うのは Lv.25 以上・`time`・`clock`・`analyze` のときです。それより下のレベルは決まった深さを1秒よりずっと短く読むので、主のスレッドだけで読みます。

4コアの x86 サーバー（Node、4スレッド対1スレッド）で測った値：Lv.30〜32 の手が 1.6〜2.7倍速く、評価値は同じ。Lv.36 の空き26の局面は 12〜20秒で完全読みが終わり、1スレッドではその前に30秒の上限で止まりました。評価値は1スレッドと同じで、同じ値の手が複数あるときは選ぶ手が変わることがあります。

**ブラウザ**：共有メモリには、*クロスオリジン分離*されたページが必要です。ページを次のヘッダ付きで配信してください。

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

ヘッダを送れない配信先（GitHub Pages など）では `coi-sw.js` を使ってください。ヘッダを付け足す service worker です。`demo/index.html` の先頭と同じように、一度登録してからページを読み込み直します（効くのは置いたフォルダとその下）。分離されていないページでは、`praline-rev.js` は1スレッドで動きます。

## 速さとメモリ

- 1スレッドは、重みと表で約100MBのメモリと、CPU のコア1つを使います。スレッドを1つ増やすごとに、その Worker の分が増えます（Node で約70〜90MB。8スレッドで全部で約0.9GB）。
- 重みのダウンロードは 9.6MB で、置き終わると `ready()` が解決します。Lv.1〜21 は定石を使わないので、それだけなら `book: false` で始められます。
- [レベル](#レベル)の時間は1スレッドのものです。

## WebAssembly のビルド

`engine.wasm`・`engine-wasm.js`・`engine_mt.wasm` は同梱しています。`engine.c` を変えたら作り直してください。

```sh
cd rev && sh build.sh       # wasm32 に対応した clang と wasm-ld が必要（LLVM 15 以降。macOS は brew install llvm lld）
```

clang の版によってバイト列は変わることがありますが、手・値・局面数は同じです（確認済み）。

## 強さ

このエンジンとこの重みで測った値です（2026年12月。Elo は Praline REV から見た差、± は標準誤差）。

| 対局 | 結果 |
|---|---|
| Lv.29〜32 対 Edax 4 レベル18（各600局、定石なし） | +81〜+179 Elo |
| Lv.32〜35 対 Edax 4 レベル21（各300局、定石なし） | +74〜+130 Elo |
| ブラウザ版の Neural Reversi（Lite、36MB のネット）と1局あたり同じ時間、どちらも WebAssembly・1スレッド（各500局） | ほぼ互角：1局 1〜13秒で Praline REV が +3〜+21 Elo |

エンジンと道具の開発は [core-calmdust/aicoding](https://github.com/core-calmdust/aicoding)（`reversi/`）で行っています。ソースのコメントは、そちらの記録（`reversi/MODEL_CARD.md`、`claude/reversi-mac-verification.md`）を指しています。

## ライセンスと謝辞

- **ライセンス**：エンジン・重み・定石は [Apache License 2.0](../LICENSE) です。[NOTICE](../NOTICE) もご覧ください。
- **学習データ**：評価は **[Egaroucid](https://www.egaroucid.nyanyan.dev/)**（山名琢翔さん）が公開している学習データで学習しました。ありがとうございます。データそのものは含めていません（規約で再配布が禁止されているため）。入っているのは、そこから学習した重みだけです。

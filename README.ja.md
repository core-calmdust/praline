# Praline（プラリネ）

**Praline** は、[core-calmdust.github.io/aicoding](https://core-calmdust.github.io/aicoding/) のボードゲームAIを動かしている思考エンジンです。C で書いた速い探索を WebAssembly にして、サーバーなしでブラウザの中で動かします。名前はお菓子のプラリネから：ナッツ（たくさんの CPU コア）を、キャラメル（共有メモリ）でひとつに固める、という意味です。

このリポジトリでは、ゲームごとのエンジンを順に Apache License 2.0 で公開します。

English: [README.md](README.md)

## Praline REV — リバーシ（オセロ）

Webページ・ゲーム・道具に組み込める強いリバーシの思考エンジンです。Multi-ProbCut つきのビットボード探索、終盤の完全読み、パターンを入力にしたネットの評価（9.6MB）と定石、36段階のレベルと持ち時間のモードを備えます。最近のブラウザ（Web Worker＋WebAssembly）と Node.js で動きます。

- マニュアル：[rev/MANUAL.ja.md](rev/MANUAL.ja.md)（日本語）・[rev/MANUAL.md](rev/MANUAL.md)（English）
- 簡易の盤：[rev/demo/](rev/demo/) — このリポジトリを HTTP で配信して（`python3 -m http.server`）、`/rev/demo/` を開く
- サイトで遊ぶ：[リバーシ](https://core-calmdust.github.io/aicoding/reversi/)

```js
// ブラウザ
const ai = new PralineRev({ base: 'rev/' });
const r = await ai.think(PralineRev.initialBoard(), PralineRev.BLACK, { level: 28 });

// Node.js
const rev = require('./rev/node.js');
const r2 = rev.think(rev.initialBoard(), rev.BLACK, { level: 28 });
```

強さ（2026年12月）：Lv.32〜35 は Edax 4 レベル21 に対して +74〜+130 Elo。1局あたり同じ時間なら、ブラウザ版の Neural Reversi（36MB のネット）とほぼ互角です。詳しくはマニュアルにあります。

## 構成

| | |
|---|---|
| `rev/` | Praline REV：エンジン・重み・定石・つなぎ・簡易の盤・使用例・マニュアル |
| `shared/praline/` | Praline の共通の C ヘッダ：各ゲームの複数スレッド版が読み込む、複数スレッドの仕組み（Young Brothers Wait の分割点、busy marks、共有の置換表） |

## ライセンス

[Apache License 2.0](LICENSE)：コード・評価の重み・定石のすべて。[NOTICE](NOTICE) もご覧ください。リバーシの評価は [Egaroucid](https://www.egaroucid.nyanyan.dev/) が公開している学習データで学習しました（データそのものは含めていません）。

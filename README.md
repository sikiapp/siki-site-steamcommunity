# STEAM Community サイトプラグイン（Siki）

Siki で [Steam コミュニティ](https://steamcommunity.com/)のディスカッション（ゲームごとの掲示板と Steam の公式フォーラム）を閲覧するためのサイトプラグインです。閲覧専用で、書き込みはできません。

> **注意**: サイトプラグインは Siki 本体と同じ権限で動作します。このプラグインが行うのは、steamcommunity.com のディスカッションのページの取得だけです。ログインはせず、表示を英語・1 ページ 50 件にする Cookie だけを送ります。ファイル操作や子プロセスの起動はしません。

## 導入

Siki の「設定 › プラグイン › サイトプラグイン」の「登録一覧」から「STEAM Community」を導入します。

以前の Siki に内蔵されていた Steam コミュニティの対応は、このプラグインに置き換わりました。

## 対応する URL

| URL | 開くもの |
| --- | --- |
| `https://steamcommunity.com/app/<アプリ>/`、`…/discussions/`、`…/discussions/0/` | ゲームの General Discussions（板 `app_<アプリ>`） |
| `https://steamcommunity.com/app/<アプリ>/discussions/<番号>/` | ゲームのほかのフォーラム（板 `app_<アプリ>_<番号>`） |
| `https://steamcommunity.com/discussions/forum/<番号>/` | Steam の公式フォーラム（板 `forum_<番号>`） |
| `https://store.steampowered.com/app/<アプリ>/…` | そのゲームの General Discussions |
| 上の板の `…/<トピック>/` | トピック（スレッド） |
| `…/<トピック>/#c<コメント>` | トピックの指定したコメント |

## 動作

- Steam にはディスカッションの API がないため、ページの HTML を読みます。Steam のページの作りが変わると読めなくなることがあります。
- スレッド一覧は、フォーラムの最初の 2 ページ（100 トピック）です。立った時刻は Steam の表示（分まで）から読みます。表示の時刻を合わせるため、Steam にはこのパソコンの時差を送ります。
- トピックの最初の投稿を 1 番目のレスにして、コメントを Steam の順に並べます。Siki の番号は 1 から振り、Steam の表示の番号（`#1` など）より 1 大きくなります。一度保存したレスの番号は変わりません。サイトでコメントが消えても、保存済みのレスと番号はそのまま残り、新しいコメントは後ろに続きます。コメントの id は Siki のレスの id（`postId`）として持ち、レスへのリンク（`#c<コメント>`）に使います。
- コメントの引用は、引用先のレスの番号（`>>3` など）に書き換えます。Siki のポップアップと返信のツリーがそのまま使えます。引用先がわからない引用（最初の投稿の引用など）は、`> ` を付けた行で表示します。
- リンクは Steam のリンクの確認ページを通さない URL にします。絵文字は名前（`:steamhappy:` など）で、ネタバレ隠しは `||…||` で表示します。
- 更新では、保存済みの最後のコメントがあるページから読みます。一度に読むのは 40 ページ（2,000 件）までで、それより長いトピックは、次の更新で続きを読みます。新しいコメントがなければ「変化なし」として扱います。
- Steam でトピックが消えると、Steam はフォーラムのページを返します。保存済みのトピックは過去ログとして扱い、保存済みのレスは読めます。

## 開発

Node.js 20 以降が必要です。

| コマンド | 内容 |
| --- | --- |
| `npm test` | `test/` の試験を実行します。手で書いた小さな HTML を使い、ネットワークには接続しません。 |
| `npm run typecheck` | TypeScript の型を検査します。 |
| `npm run build` | `dist/index.js` を作ります。 |
| `npm run validate` | ビルドしたうえで、package.json と `dist/index.js` を Siki と同じ規則で検査します。 |
| `npm run pack` | 配布用の `release/steamcommunity-<version>.siki-site.zip` を作り、SHA-256 を表示します。 |

`v1.0.0` のようなタグを push すると、GitHub Actions（`release.yml`）が zip を作って Release に添付します。新しい版は、登録一覧（[sikiapp/siki-site-plugins](https://github.com/sikiapp/siki-site-plugins)）の `index.json` の `versions` に追加します。

SDK は npm の [`@romtenma/siki-site-plugin-sdk`](https://www.npmjs.com/package/@romtenma/siki-site-plugin-sdk) を使います。プラグインが SDK から使うのは型と `numberPosts`（`@romtenma/siki-site-plugin-sdk/numbering`）だけで、`dist/index.js` には `src/index.ts` のコードとその小さなモジュールだけが入ります。

## ライセンス

MIT

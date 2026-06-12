# Taichiro's Habit Tracker 🔥

習慣の継続を記録・可視化し、SNS用のシェア画像を作れる個人用Webアプリです。
記録は Notion に保存され、ログイン不要の公開URLで誰でも閲覧できます。

## 構成

```
[閲覧者のブラウザ] ──読み取り(認証不要)──┐
                                          ├──> [Cloudflare Worker] ──> [Notion API]
[本人のブラウザ]  ──書き込み(合言葉付き)──┘        トークンはWorkerの中だけ
[GitHub Pages]    … このリポジトリのHTML/CSS/JSを配信するだけ
```

- `index.html` … 公開ビューページ（閲覧専用）
- `record.html` … 記録ページ（本人用。合言葉がないと保存できない）
- `worker/worker.js` … Cloudflare Worker（Notion中継。GitHub Pagesには載らない）
- `js/config.js` … Worker URLなどの設定（トークンは置かない）

Notion トークンと合言葉はリポジトリに一切含まれません。

## データの保存先（Notion）

Notion ワークスペース内の「**Habit Tracker（習慣トラッカー）**」ページ配下の2つのデータベースに保存されます（作成済み）。

| DB | 役割 | DB ID |
|---|---|---|
| Habits | 習慣マスタ（名前・表示順・メイン表示・有効フラグ） | `106b8f1521ba4b25ba5873d4f9f31398` |
| Records | 日々の記録（チェック・タイマー秒数・メモ・日記） | `f3a0edc271c046f89703599deaa8309d` |
| Settings | アプリ設定（カスタムタイトルなど） | `df70e4aaaba9497bad02613791fb074c` |

これらのIDは `worker/worker.js` に初期値として埋め込み済みなので、通常は何も設定不要です。
プロパティ名（Name / Order / Featured / Active / Title / Date / Habit / Done / Duration / Note / Type）は変更しないでください。

## セットアップ手順

### ステップ1: Notion インテグレーションの作成（約3分）

1. https://www.notion.so/my-integrations を開く
2. 「新しいインテグレーション」を作成（名前は `habit-tracker` など、種類は「内部」）
3. 表示される **シークレット（トークン）** をコピーして控える（`ntn_` で始まる文字列）
4. Notion で「Habit Tracker（習慣トラッカー）」ページを開く
5. 右上の `…` メニュー → 「接続」（コネクト）→ 作成したインテグレーションを選択
   - これで配下の Habits / Records にもアクセス権が付きます

### ステップ2: Cloudflare Worker のデプロイ（約10分）

1. https://dash.cloudflare.com で無料アカウントを作成
2. 左メニュー「Workers & Pages」→「作成」→「Worker を作成」→ 名前を `habit-tracker` などにしてデプロイ
3. 「コードを編集」を開き、中身を **このリポジトリの `worker/worker.js` の内容に全部置き換えて** デプロイ
4. Worker の「設定」→「変数とシークレット」で以下を追加:
   - `NOTION_TOKEN`（**シークレット**）… ステップ1のトークン
   - `OWNER_PASS`（**シークレット**）… 自分で決めた合言葉（記録ページで使う）
   - `ALLOWED_ORIGIN`（変数・任意）… `https://あなたのユーザー名.github.io`（未設定なら全オリジン許可）
5. Worker のURL（`https://habit-tracker.xxxx.workers.dev`）を控える

### ステップ3: config.js に Worker URL を設定

`js/config.js` の `WORKER_URL` にステップ2のURLを設定します:

```js
WORKER_URL: "https://habit-tracker.xxxx.workers.dev",
```

※ 空文字のままだと localStorage に保存する「モックモード」で動きます（お試し用）。

### ステップ4: GitHub Pages で公開（約5分）

```bash
cd habit-tracker
git init
git add .
git commit -m "初回コミット"
# GitHubで habit-tracker という公開リポジトリを作成してから:
git remote add origin https://github.com/あなたのユーザー名/habit-tracker.git
git branch -M main
git push -u origin main
```

1. GitHubのリポジトリページ → Settings → Pages
2. 「Source」を **Deploy from a branch**、Branch を **main** / **(root)** にして保存
3. 数分後に `https://あなたのユーザー名.github.io/habit-tracker/` で公開されます

- 公開ページ（共有用URL）: `https://…/habit-tracker/`
- 記録ページ（自分用）: `https://…/habit-tracker/record.html`
  - 初回アクセス時に合言葉（`OWNER_PASS` と同じもの）を入力すると、その端末に記憶されます

## 使い方

- **習慣の追加**: record.html でプリセットボタンか入力欄から追加。`✕` で削除（過去の記録は残る）
- **タイトル**: 上部の大タイトルは `✎` ボタンで自由に変更できる（空にするとメイン習慣名に戻る）。公開ページにも反映される
- **チェック**: その日のチェックボックスをタップ
- **習慣ごとのメモ**: 習慣の行（ボタン以外の部分）をタップするとメモ欄がひらき、その習慣のその日の記録に保存される。📝 はメモあり
- **タイマー**: `⏱` で開始 → 「停止して記録」で経過時間を保存（自動でチェックも付く）。ページを閉じてもタイマーは継続
- **日記**: テキストを書いて保存（1日1件、上書き）
- **メイン表示**: `☆` を押した習慣が画面上部の「〇〇日目」に大きく表示される
- **継続日数**: 連続でチェックした日数（日本時間基準）。今日まだチェックしていなくても昨日まで続いていれば途切れない
- **シェア画像**: ボタン1つで 1080×1080 のPNGをダウンロード（X/Instagram向け）

## ローカルでの動作確認

```bash
python3 -m http.server 5556
# → http://localhost:5556/record.html を開く
```

`WORKER_URL` が空ならモックモード（localStorage保存）、設定済みなら本番のNotionに繋がります（localhostは常にCORS許可）。

## トラブルシューティング

| 症状 | 確認すること |
|---|---|
| 「サーバーに接続できません」 | `config.js` の `WORKER_URL` が正しいか。Workerがデプロイされているか |
| 「合言葉が違います」 | Workerの `OWNER_PASS` と入力した合言葉が一致しているか。再読み込みすると再入力できます |
| 「Notion APIエラー」 | Notionページにインテグレーションが「接続」されているか（ステップ1-5）。トークンが正しいか |
| 公開ページに何も出ない | Notion の Habits に Active がオンの習慣があるか |
| タイトルの保存だけ失敗する | Worker が古い可能性。`worker/worker.js` の最新内容を貼り直して再デプロイ |
| 記録の反映が見えない | 公開ページを再読み込み。Notion側で直接編集した場合も再読み込みで反映 |

## セキュリティについて

- Notion トークンは Cloudflare Worker のシークレットにのみ保存され、ブラウザ・リポジトリには出ません
- 書き込みは合言葉（`X-Owner-Pass` ヘッダ）が一致した場合のみ。Worker は決まった5種類の操作しか中継しません
- 読み取りは認証不要＝**記録の内容は誰でも閲覧できます**（このアプリの仕様です）。日記に公開したくないことは書かないでください

# Daily Use Manager

See what to buy before you run out. This Japanese-language web app turns household stock counts and usage history into a shopping list.

日用品の在庫と使用履歴から、次の買い物で補充したいものを見つける日本語の Web アプリです。

![Eight coffee filters at one per day reach the two-filter reorder point in six days](stock-flow.svg)

*Original illustration with fictional stock data / 架空の在庫を使った説明図です。*

## Quick start / 最短起動

Use Node.js 22 and npm at the repository root. Open the URL printed by Vite, usually [localhost:5173](http://localhost:5173). No account or camera is needed for manual entry.

Node.js 22 を推奨します。リポジトリ直下で実行し、表示された URL を開きます。手入力なら会員登録もカメラも不要です。

```sh
npm ci
npm run dev
```

## Try one item / 1品で試す

1. **日用品・在庫** — Add coffee filters with 8 left, a reorder point of 2 and daily use of 1. コーヒーフィルターを在庫8枚、補充ライン2枚、1日1枚で登録します。
2. **買い物リスト** — Look for the filters now. The app suggests items within seven days of the threshold. 補充ラインまであと6日なので、今日の買い物リストに候補として表示されます。
3. **使った / 買った** — Record one used or a new purchase, then check the updated count. 使用や購入を記録し、在庫の変化を確認します。

**Storage / 保存先** — Data stays in this browser’s localStorage. Export JSON before clearing site data or moving devices. 在庫や履歴はこのブラウザに保存されます。端末間の同期はないため、移行やデータ消去の前に JSON を書き出してください。

**Limits / 制限** — Forecasts are estimates. Completed purchase-to-empty cycles take priority over the initial rate. Camera scanning has not been verified here. 補充日は目安です。使い切り周期の実績があれば初期設定より優先されます。今回は実機でのカメラ読み取りは未確認です。

## できること

- 日用品の登録・編集・削除（カテゴリ、管理単位、現在の在庫、補充ライン、日々の使用目安）
- 保管場所・JAN/バーコード文字列の登録と検索、保管場所別フィルタ
- スマートフォンなどの**カメラでJAN・EAN・UPCコードを読み取り**。登録済みなら商品検索、未登録ならコードを引き継いで新規商品を登録
- 最も近い使用期限を登録し、期限切れ・30日以内をアラート表示
- 「使った」「買った」「在庫調整」から在庫を更新し、履歴を残す
- 使用時の「いつもの量」「使い切った」入力補助、複数商品の一括棚卸し（変更分だけ履歴に記録）
- 使用ペースから在庫の残日数と補充ラインまでの日数を推定
- **ゼロから購入 → 使い切り**の実績を学習し、日々の使用量を細かく入力しなくても消費ペースを推定
- **補充ライン以下**、または **7日以内に補充ラインに到達**する商品を通知
- 自動提案＋手動追加による買い物リスト、買い物チェック
- 金額を入力した購入だけを直近30日分集計
- 購入履歴から前回価格・最安単価を確認し、購入予定量から予算参考額を算出
- JSONバックアップのエクスポート／インポート
- 日本語対応、スマートフォン・PC両対応、初回向けサンプルデータ

## 開発用コマンド

```bash
npm test       # 在庫・予測・バックアップ形式のテスト
npm run build  # TypeScriptチェック＋本番ビルド
npm run preview
```

## 補充予測のルール

1. **使い切り周期がある場合は優先**：在庫ゼロから購入した日を開始点、在庫をすべて使用した日を終了点として記録します。直近3周期の `購入数量合計 ÷ 周期日数合計` から1日あたりの消費量を計算します。周期内の追加購入も合計します。
2. 使い切り周期がまだない場合、過去30日以内の通常の「使用」記録が2件以上あり、最初の記録から7日以上経過していれば、`使用量の合計 ÷ 最初の記録日から今日までの日数` を使用します。
3. 実績がない場合、商品登録時に入力した「1日あたりの使用目安」を使います。
4. `残日数 = 現在在庫 ÷ 1日あたりの使用量`、`補充までの日数 = (現在在庫 − 補充ライン) ÷ 1日あたりの使用量` を整数日で概算します。
5. 使用量が未設定の場合、日数は「未設定」と表示しますが、在庫が補充ライン以下なら通知します。

使い切り周期が開始してから終了するまでに棚卸しで数量が修正された場合、その周期は推定から除外します。**最初に登録した時点で既に在庫がある商品は、次に在庫ゼロから購入するまで学習周期を開始しません。** 1周期だけの予測は特に不確実です。過去の日付を入力する場合も操作の時系列に注意してください。

## カメラで商品を探す・登録する

1. 「日用品・在庫」→「バーコード」を開き、カメラの利用を許可します。登録画面のバーコード欄にあるカメラボタンからも読み取れます。
2. JANコード（通常13桁または8桁）などをカメラに映します。コードが登録済みなら、その商品を検索できます。
3. 未登録のコードなら登録画面が開きます。**商品名などは手入力**してください。現在は外部の商品データベースへの問い合わせは行いません。

カメラは **HTTPSまたは`localhost`** で開いたページとブラウザのカメラ許可が必要です。起動できない環境では手入力で検索・登録できます。カメラの画像は `@zxing/browser` により端末内で処理され、アプリのサーバーには送信されません。

**注意**：使用記録や使い切り周期から得られる予測は目安です。購入予算は過去の記録がある商品のみの参考額です。期限は商品につき1日付のみ（ロット別管理ではありません）。レシート自動読取・商品情報のオンライン検索・定期通知・アカウント同期は未実装です。

## データとプライバシー

データはブラウザの `localStorage`（`daily-use-manager:v2`）だけに保存され、サーバーへ送信されません。ほかの端末と同期されません。ブラウザデータの削除やプライベートモードでは失われることがあるため、「データ管理」から定期的にJSONを書き出してください。読み込みは**現在のデータを置き換えます**。取り込む際には形式を検証します。

旧版 `daily-use-manager:v1` のブラウザデータやv1形式のJSONは、保管場所・バーコード・期限を空欄としてv2へ自動移行します。旧データは自動削除しません。

初回は空の状態です。「サンプルで試す」を押すと**架空の在庫**を読み込めます。サンプルが含まれる間は上部に注意表示が出ます。

## 今後の候補

- Open Food Facts等の任意の商品情報検索（利用規約・API制限の確認後）
- ロット別期限と先入れ先出し管理
- レシートOCRと入力補助
- より長期の使い切り周期の分析、適切な購入量の推薦
- ローカルファーストの端末間同期、認証
- PWA化と任意のリマインダー

## 参考にしたオープンソース

各ツールの公開ドキュメントと機能設計を参考に、Daily Use Managerの用途に合わせて**独自に実装**しています。外部リポジトリのソースコードをコピーしたり、そのバックエンドを組み込んだりはしていません。

| 参考リポジトリ | 特に参考にした点 | 今回の対応 |
| --- | --- | --- |
| [Grocy](https://github.com/grocy/grocy) | 在庫下限・場所・買い物の一貫した操作 | 保管場所検索と補充フローを改善 |
| [Stash](https://github.com/eigger/stash) | 保管場所・バーコード・期限のメタデータ | 商品情報に3項目とカメラスキャンを追加 |
| [Stockroom](https://github.com/Timo348/Stockroom) | クイック棚卸し・単価・軽量な操作 | 一括棚卸しと単価表示を追加 |
| [Pantry Rhythm](https://github.com/Sam-ds/pantry-rhythm) | 実際の使い切り周期とプライバシー重視 | 在庫ゼロからの周期学習を追加 |

各プロジェクトのライセンス・運用要件は導入前に個別確認してください。特に外部の商品データベース連携では、APIの利用条件とデータ・画像のライセンスを検討する必要があります。

## 技術構成

Vite + React + TypeScript / Lucide icons / Vitest。フロントエンドだけで実行できます。

カメラでのコード解析には [ZXing for JS Browser](https://github.com/zxing-js/browser)（MITライセンス）を利用しています。依存する `@zxing/library` はApache-2.0ライセンスです。カメラモジュールは起動時に動的読み込みします。

ライセンス本文は [public/third-party-licenses.txt](public/third-party-licenses.txt) に収録し、ビルドしたアプリにも同梱します。

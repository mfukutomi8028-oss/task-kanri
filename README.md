# Matoria（マトリア）

以前の名称は「業務管理ボード」、続いて「Matomia」。病院のシステム課などで、日常業務のタスク・予定・個人ToDo・申し送りを整理する静的Webアプリです。GitHub Pagesで配布し、Firebase Realtime Databaseへの接続時に共有データを同期します。ログインと権限で利用者を分けていますが、データは外部のクラウド（Firebase・Supabase）に保存されます。医療情報を扱うための確認は済んでいないため、**患者情報、要配慮個人情報、パスワードなどの機密情報を入力しないでください**。

本READMEは**現行構成の入口**です。過去Ver.1〜143の詳細な更新履歴は[旧README（Ver.383時点の履歴）](https://github.com/mfukutomi8028-oss/task-kanri/blob/244fb55479a16789e85c3acdd3e2ada4eae976cb/README.md)およびGit履歴に残しています。

## 主な機能

- タスク：すべてのプロジェクトを合わせて毎日の作業を進める画面。一覧・ボード・ガントチャート
- プロジェクト：1つの計画を進める画面。ホーム、タスク（一覧・ボード・ガントチャート）、マイルストーン、資料、設定。「プロジェクト一覧」は計画どうしの進み具合を比べる（Origin）
- ログイン不要の受付フォームと、届いた依頼のタスク化（Origin）、送った人への返信、QRコード付きの案内の印刷
- 業種別のテンプレートとはじめかたの案内、組織・部署ごとに分けたボードの作成
- 今日の確認画面、自分だけのToDo
- 予定登録と繰り返し・複数日コピー、状態・担当者・期限による検索・絞り込み
- コメントと状態・担当・期限の同時保存、書式と箇条書き、お知らせする人の指定、完了の理由、書きかけの保存（Origin）
- 選んだタスクの項目のまとめて変更、Excelの表からの登録（Origin）
- 期間ごとの業務レポート、タスクのCSV取り込みと各データのCSV書き出し（Origin）
- 業務メモ、コメント・返信・リアクション、通知・リマインダー、ワークフロー補助
- PC・スマートフォンへの対応、ローカル保存フォールバックと共有データ同期

実装の詳細は現行ソースと回帰テストを正本とします。画面・保存動作の仕様を旧版リリースノートだけで判断しないでください。

## 構成と公開

| パス | 役割 |
| --- | --- |
| index.html | 画面の初期DOMとエントリ |
| release-manifest.js | 現行Release番号・必要なJS/CSS/画像資産の正本 |
| config.js | ブラウザ側Firebase設定、必要な資産のロードとバージョン同期 |
| app.js | タスク・予定などのアプリ本体 |
| project-core.js / workspace-projects.js / origin-projects.js | プロジェクトの計算 / 保存 / 画面 |
| workspace-intake.js / origin-intake.js / request.html・js・css | 受付の保存 / 画面 / 送る人の画面 |
| qr-code.js / print-sheet.js | QRコードの作成 / 1枚の書類の印刷（レポートと受付の案内が共用） |
| その他のルートJS/CSS・assets/ | 機能別コード・デザイン・画像 |
| test-harness/・tests/ | Protocol・Playwright・Firebase Emulatorテスト |
| .github/workflows/regression-checks.yml | Protocol・Browser・Firebaseを独立実行し最終ゲートで判定 |
| .github/workflows/pages.yml | mainの配布資産を検査・ステージングしてPagesへ公開 |

公開中のバージョンは release-manifest.js の version を正本とします。各ページの `?v=` と release-notes.md も同じ番号にそろえ、テストで一致を確かめます。

GitHub Pagesは test-harness/build-pages-runtime-v382.mjs が生成する .pages-runtime/ を公開します。実行に必要なルートのHTML・JS・CSSと assets/ だけを含め、テスト・開発設定・文書は公開しません。画面の部品は公開時に3つのファイルへまとめます（release-manifest.js の `bundleAssets` を false にすると、まとめずに読み込みます）。

## 開発環境と検証

GitHub ActionsではNode.js 24を使用します。実行環境でNode.js、npm、Chromium、Firebase Emulatorが動くことを確認してください。

~~~bash
npm install --no-audit --no-fund
npx playwright install --with-deps chromium
npm run test:protocol
npm run test:ui
npm run test:firebase
~~~

- Protocol: source/保存契約・リリース整合・資産存在・退役条件などを検査
- UI: Playwrightでデスクトップ/モバイルの操作、画面表示、配布パッケージの実起動を検査
- Firebase Emulator: 本番DBを使用せず、ローカルで競合・保存・復元を検証

Windowsでは `powershell -NoProfile -File .\release-check.ps1`、PowerShell 7環境では `pwsh -NoProfile -File ./release-check.ps1` を使い、現行のNodeリリース契約テストを同じ基準で確認できます（Node.jsが必要です）。

変更の受入は、PRの**exact-head**で3系統のテストと最終regressionゲートを全成功させることです。マージ後もmainのRegressionとPagesの同SHA成功を確認し、復旧用checkpointを作成します。CI成功と実運用環境の利用者確認は別のものです。

npmの直接devDependenciesはpackage.jsonで管理しています。2026年10月に依存先Express 5系の配布エラーが発生したため限定overrideを適用しています。間接依存全体のlockfile固定は未実施であり、再現性改善の継続課題です。

## バックアップと公開前の確認

- [Firebaseデータの手動バックアップ・復元手順](docs/BACKUP_RECOVERY_RUNBOOK_20261106.md)を参照してください。データのJSON、認証キー、暗号化パスワードは**公開リポジトリへ一切保存しません**。
- 公開ワークフローは配布前にProtocolテストを実行し、不合格の場合はPagesへのアップロード・公開を中止します。ただし全ブラウザテスト／Firebase Emulatorテストの完全成功を保証するものではありません。既存の独立Regression CIと結果を併せて確認してください。
- バックアップ保存先の最終決定・実データの取得・復元作業は運用担当者の承認とバックアップ保管基盤の準備後に実施します。

## データとセキュリティ

- Firebase Realtime Databaseのアプリ設定はconfig.jsに配置されています。ブラウザ向け設定値を秘匿認証と誤解しないでください。
- ボードを開くにはログイン（Firebase Authentication のメール／パスワード）が必要です。ログイン、ボードごとの利用者と権限（管理者・編集者・閲覧者）、個人データの分離は、画面の表示だけでなく `firebase-rules.json` で判定します。規則は `security/account-rules.mjs` から生成します。
- 共有データは `roomsV2/{ボード}/shared`、付箋・ToDo・通知・個人設定は `roomsV2/{ボード}/personal/{利用者}` に保存し、個人データは本人だけが読み書きできます。Firebaseプロジェクトの管理権限を持つ人は、コンソールから全データを閲覧できます。
- リポジトリの規則と、本番に適用中の規則は別のものです。切替は [ログイン方式への切替手順](docs/LOGIN_CUTOVER_RUNBOOK.md) に従い、承認後に行います。
- 受付フォームだけは、ログインしていない人が1件ずつ書き込めます。外から読めるのは、推測できない番号を知っている場合のフォームの見出しと、送った依頼の状況と返信だけです。
- 患者情報・医療記録・秘密情報は保存しないでください。医療機関での正式運用には、監査記録、バックアップ／復旧、運用規程を含む独立した検証が別途必要です。
- 本番接続の操作やRules変更は、既存業務データの閲覧・書込範囲へ影響するため、十分な検証と責任者判断を経てください。通常の自動テストはEmulatorで実施します。

## 関連する文書

- [テストの種類と追加のしかた](test-harness/README.md)
- [画面の決まり（言葉・色・配置）](design.md)
- [変更の内容](release-notes.md)

古い版の説明や監査の記録は、Gitの履歴に残っています（[Ver.383時点のREADME](https://github.com/mfukutomi8028-oss/task-kanri/blob/244fb55479a16789e85c3acdd3e2ada4eae976cb/README.md)、[旧画面を撤去する前のVer.809](https://github.com/mfukutomi8028-oss/task-kanri/tree/723ee93c)）。

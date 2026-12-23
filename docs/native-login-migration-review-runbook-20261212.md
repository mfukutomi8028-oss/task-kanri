# 正式ログイン移行・復元確認手順（開発候補）

2026-12-12 JST / 初回移行用 / 本番公開判定: NO_GO

## 目的・対象

本書の1〜6節は、既存データを失わずに正式ログイン環境へ切り替えるための読み取り専用オフライン確認手順。現在は開発・合成データ検証段階であり、本番移行の実行許可ではない。7節は別系統のローカル管理者CLIの運用設計であり、このオフライン確認コマンドから自動実行されるものではない。移行・復元の書き込みやRulesの公開は含まず、7節のCLIも本番での実行承認を意味しない。

## 1. 事前に確認する事項

- 対象Firebaseプロジェクト、データベース、ルーム、開発候補コミット、公開中のバージョンとRulesを管理者が確認・記録する。実データの作業は正式承認後に限る。
- 利用者本人とログインUIDの対応を個別に確認し、名前が一致するだけで本人と判断しない。編集者・閲覧者・管理者の権限も承認記録と照合する。承認済み・停止済みの既存アカウントは上書きしない。
- 実際の移行を行う際は、書き込み停止範囲（古いクライアント、管理者書き込み、関連サービス）を確認し、停止から読み戻しまで同一のデータ境界を維持する。
- 旧システムへ戻す際に、正式ログイン開始後の新規・更新データを失わない手順を別途確定する。旧Rulesの再公開だけをロールバックとしない。

## 2. バックアップの範囲

以下は今後の実作業に必要な保存対象。取得・復元はこのツールの機能ではない。合成データで先に手順を試し、実データを扱う場合は院内で承認された保存場所・アクセス制限・暗号化・保管期限に従う。

| 対象 | 確認事項 |
| --- | --- |
| RTDBの共有・旧データ | rooms/{roomId} 全体。旧パス、履歴、関連付け、設定、削除記録を含む |
| 個人データ | boardPrivateV1/{roomId} 全体。全UID、停止利用者のデータ、ToDo変換の確認記録も含む |
| 承認情報 | boardAccessV1/{roomId} 全体。承認済み・解除済みの両方 |
| Firebase Auth | UID、認証方式、アカウント状態と復元可能性。RTDBの承認情報とは別に管理する |
| Rules・配布物 | 現在のRules、候補Rules、配布コミット、構成・切戻し手順を保全 |
| メッセージ等の別系統 | 既存のperson/device対応、承認、会話・メッセージ、関連バックエンドのバックアップ・復元を別途確認 |

スナップショットの完全性、取得時点、元のデータベース、暗号化保管、AuthのUID維持、別系統の復元は本ツールで保証しない。RTDBのpriority等、通常JSON出力に含まれない属性も必要に応じ別途保全・比較する。パスワード、ハッシュ、認証キー、サービスアカウント鍵、実際のエクスポートJSONをChat/GitHubへ送信しない。

## 3. ローカル入力

Node.js 22以降。開発候補のローカルチェックアウトで実行。追加ライブラリやFirebase接続は不要。以下の4ファイルを、承認されたローカルの保管領域で用意する。1ファイル10,000,000バイトが上限。超過時は省略・分割して合格扱いにせず、対応を保留する。

- before.json: 初回移行前
- staged.json: 旧データを保持した移行直後のスナップショット
- restored.json: 隔離した復元検証環境から独立に読み戻したスナップショット
- mappings.json: 管理者が確認した本人とUIDの1対1の対応表

3つのスナップショットは同一の論理ルームIDで、以下の4キーだけを持つJSONオブジェクトにする。値を省略せず、privateData/accessが存在しないことを確認した場合のみ明示的にnullとする。

```json
{
  "roomId": "synthetic-room",
  "room": { "meta": { "users": ["Alice"] } },
  "privateData": null,
  "access": null
}
```

上記は形式説明用の合成例であり、実際のエクスポートでは各対象ブランチの完全な内容が必要。mappings.jsonも次のような配列（合成例）とする。

```json
[
  { "displayName": "Alice", "uid": "synthetic-uid" }
]
```

## 4. 初回移行前の確認

Windowsのコマンドプロンプトで、リポジトリのルートから実行する。

```cmd
node security/native-login-migration-review-v1.mjs --preflight "C:\ApprovedLocal\before.json" > preflight-summary.json
```

preflightのCLEARは共有データの選択的な互換性確認および移行先が未初期化であることの確認のみ。既存の個人データ、sharedV1、workflowSharedV1、削除記録が移行先に存在する場合はREVIEW。初回移行の再実行や上書きはしない。全所有者の本人確認と移行方式は別途必須。

## 5. 移行・復元の一括照合

現段階では合成データだけで確認する。実際の移行・復元手順の書き込み処理は未承認・未実施。後の隔離環境リハーサルでは、入力ファイルをコピーして「復元後」と見なさず、復元先から独立に読み戻す。実データを未承認の検証クラウドに配置しない。

```cmd
node security/native-login-migration-review-v1.mjs --verify "C:\ApprovedLocal\before.json" "C:\ApprovedLocal\staged.json" "C:\ApprovedLocal\restored.json" "C:\ApprovedLocal\mappings.json" > migration-summary.json
```

一括照合の7項目:

1. preflight: 移行前の共有互換性と既存移行先の有無。
2. roomIdentity: 3時点の論理ルームIDが一致しているか。
3. accessPreservation: 既存承認レコードが削除・変更されず、新規追加が明示した対応表内に収まっているか。
4. migration: 旧データが不変で、共有・個人の移行内容が既存の厳密な照合方式に一致するか。
5. stagedShared: 移行直後の共有データに互換性の要確認事項がないか。
6. stagedPrivate: 個人データの所有者・承認・形式に要確認事項がないか。
7. restore: 移行直後の全3ブランチと復元後が一致するか。削除記録、ToDo変換確認記録の欠落も区別して報告。

CLEAR（終了コード0）はこの選択的なオフライン確認が一致したことのみ。REVIEW（終了コード2）は要確認・不一致、INVALID_INPUT（終了コード2）は不正な入力または読み取り不能。旧付箋のownerUid等が異なる場合は、データを勝手に修正・削除せず別途移行方式を設計する。どの結果でもproductionReadyはfalse。

この初回移行用コマンドは運用開始後のバックアップ更新を判定するものではない。運用開始後の単純な復元前後比較には既存のnative-login-backup-verify-v1.mjs --compare-backupを利用する。

## 6. 正式公開の前に残る確認

- 実際の承認済み利用者/UIDとの照合、独立した暗号化バックアップと復元リハーサル、旧データ不変と全UIDの照合。
- 管理者CLI単体11/11・隔離Admin Emulator成功、候補Rules等のEmulator総合107/107、Windows ChromeでClassic画面のログイン・個人ToDo分離・ログアウト・アカウント切替・承認解除を確認済み（2026-12-13、ブラウザー検証時点の候補コミット a4f18f16c7bd134f32130b55b146b4bf11338c15）。本番利用許可ではない。
- Originの設定画面にも既存の正式ログアウト処理への導線を追加し、正式アカウントでの利用者切替を停止した。縮小した合成画面でのローカルブラウザー検証のみ完了。実際のOrigin/JOURNAL・モバイル表示、正式な本番エントリ、未承認から承認への遷移、保存済みセッション復元・別タブ失効は要確認。
- 複合操作（個別・一括タスク削除、繰り返し系列、関係グラフ）、予定一括作成・コピーの安全な原子的処理、既存メッセージ認証連携は正式公開前の未完了条件。既存機能を削減して完了扱いにしない。
- 候補Rulesと実際に配備するRulesの一致、旧クライアントの拒否、権限解除、キャッシュ分離、実機動作と速度。
- 切替承認、実施担当、復元/ロールバック手順と停止判定を確定する。

集計結果のみ共有する。実データのJSON、対応表、鍵や個人情報を含むログは共有しない。本番変更は未承認のため実施しない。


## 7. 管理者によるアカウント発行・ルーム承認（ローカルCLI）

ブラウザーや公開APIから boardAccessV1 を書き換えない。管理者のローカル端末でFirebase Admin SDKを使い、明示したプロジェクトだけを対象にする。通常はdry-runで差分を確認し、本人確認と権限承認を別経路で完了した後に限り --apply を付ける。サービスアカウント鍵や認証情報をリポジトリ、Chat、ログへ貼り付けない。

### 新規アカウント

1. 本人のメールアドレスを確認し、アカウント作成をdry-runする。
2. 表示結果を確認してから --apply でAuthアカウントを作成する。初期パスワードは作成せず、メール未確認の状態で作成する。
3. 本人にログイン画面の「パスワードを忘れた場合」からパスワードを設定してもらい、続けてメール確認を完了してもらう。
4. AuthのUID、本人、対象ルーム、表示名、viewer/editor/adminの権限を別途確認する。表示名だけで本人確認しない。

~~~cmd
node security/board-access-admin.mjs create-account --project task-kanri-2ad16 --email user@example.invalid
node security/board-access-admin.mjs create-account --project task-kanri-2ad16 --email user@example.invalid --apply
~~~

### ルーム利用の承認・変更・停止

grant-access / change-role / reactivate-access は、Firebase Authでメール確認済みかつ無効化されていないUIDだけを対象にする。Admin SDKの UserRecord.providerData はGoogle等のリンク済みIDプロバイダー一覧であり、メール／パスワード認証の有無を判定する信頼できる情報ではないため、この値から承認可否を推測しない。パスワード認証の実証は、本人が正式ログイン画面でメール／パスワード認証を行い、未承認表示まで到達できることを確認する。実際の業務画面起動とRTDBアクセスは、IDトークンの signInProvider === 'password' とメール確認済みクレームをログインセッションおよびRulesの両方で検証する。OAuth等のトークンでは、承認レコードが存在しても業務画面・承認情報・業務データを読み取れない。passwordHash は listUsers と特別なIAM権限が必要な機微情報のため、認証方式の判定に利用せず、取得・出力・共有しない。表示名は既存データと同じ正規化形式（NFKC、空白なし、12文字以内）を使う。既存UIDの表示名変更や別UIDへの付け替えは行わない。

~~~cmd
node security/board-access-admin.mjs grant-access --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID --name Alice --role editor
node security/board-access-admin.mjs grant-access --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID --name Alice --role editor --apply
node security/board-access-admin.mjs change-role --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID --role viewer --apply
node security/board-access-admin.mjs revoke-access --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID --apply
node security/board-access-admin.mjs reactivate-access --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID --apply
node security/board-access-admin.mjs inspect-access --project task-kanri-2ad16 --room room-a --uid FIREBASE_UID
node security/board-access-admin.mjs list-access --project task-kanri-2ad16 --room room-a
~~~

- 停止は承認レコードを削除せず approved:false にする。UID・表示名・ロールは監査と再確認のため保持する。
- 再承認は同じUID・同じ表示名・同じロールの既存レコードだけを有効化する。別人への再割当てはできない。
- 最後の有効なadminを降格・停止する操作は拒否する。別のadminを先に承認する。
- inspect-access と list-access は読み取り専用。変更系コマンドは --apply がなければ書き込まない。
- アカウント作成後のパスワード設定・メール確認が完了する前にルーム承認しない。本人が正式ログイン画面でメール／パスワード認証を行い、未承認表示まで到達できることも確認する。

### メッセージ機能の既存 personId 引継ぎ

正式ログインのルーム承認とは別に、メッセージの既存 personId と正式Auth UIDの対応を確認する。既存利用者の移行では新しい personId を発行しない。既存の roster に登録済みの personId を指定して approve-device を実行する。新規利用者であることを確認できた場合のみ register-person を行う。

~~~cmd
node security/messaging-device-admin.mjs approve-device --project task-kanri-2ad16 --room room-a --person EXISTING_PERSON_ID --name Alice --uid FIREBASE_UID
node security/messaging-device-admin.mjs approve-device --project task-kanri-2ad16 --room room-a --person EXISTING_PERSON_ID --name Alice --uid FIREBASE_UID --apply
~~~

boardAccessとmessagingAccessの両方が一致して初めて正式メッセージAPIを利用できる。片方だけの登録で公開可能と判断しない。

### 隔離Emulatorでの確認

本番とは別の固定プロジェクト・loopback emulatorのみを利用する。

~~~cmd
npm run test:board-access:admin
~~~

このコマンドは合成Authユーザーと合成RTDBレコードを作成し、終了時に削除する。Emulator以外の環境変数・接続先では実行しない。本番アカウント作成・承認・Rules配備を行うコマンドではない。



## 8. 実行する新規フォーカス検証

古い全体回帰やGitHub Actionsは実行せず、次の新規機能に限定したローカル検証を行う。Node.js 22以降、依存パッケージ導入済み、Firebase CLIが利用可能な開発PCを使用する。

### 管理者CLI

~~~cmd
npm run test:board-access:admin
~~~

管理者サービス/CLIの単体テスト後、固定された隔離Auth/RTDB Emulator上でAdmin SDKによるアカウント作成、Firebase Web SDKによるメール／パスワードサインインとIDトークンの signInProvider 確認、承認、権限変更、停止、再承認、最後の管理者保護を確認する。providerDataからパスワード認証を推測しない。終了時に合成ユーザーと合成ルームを削除する。

### ログイン・Rules・ブラウザー

まずChromium不要のEmulator検証を実行する。

~~~cmd
npm run test:native-login:emulator
~~~

共有Firebase接続、ログイン状態、ログイン操作、候補Rules、ログイン画面、隔離HTTPプレビューの単体・Rules検証を順に確認する。この工程はPlaywrightのChromiumを必要としない。

次に、Chromiumを導入済みのPCで実ブラウザー検証を実行する。

~~~cmd
npm run test:native-login:browser
~~~

PCブラウザーで合成アカウントのログイン、承認済み画面の起動、ログアウト、承認解除後の画面ロックと個人ToDoキャッシュ消去を確認する。Chromiumが起動できない場合は未検証として扱い、合格にしない。

従来の `npm run test:native-login:preview` は上記2工程をまとめて実行する互換コマンドとして残す。

いずれもdemo-task-kanri-native-loginの固定Emulator以外へ接続しない。本番Auth/RTDB、Rules公開、mainブランチには変更を加えない。テストが成功しても本番公開許可にはならない。



### 候補Rulesの対象機能

\`test:native-login:preview\` はログイン本体だけでなく、以下の既存機能の直接RTDBアクセスも同じ候補Rulesで確認する。

- 共有タスクのrevision更新、予定の作成・編集・削除、タスク開始日時
- ナレッジの作成・リンク・解除・削除と削除記録
- 業務メモの編集・削除・用紙色などの個別変更
- 個人付箋、個人ToDo、タスク化レシート、個人ステータス
- 共有ユーザー色・共有メタデータの管理者権限
- viewer/editor/admin、別UID、別ルーム、未承認・匿名・未確認・停止済みの拒否

これらは既存の機能別Emulatorテストを再利用し、candidate Rulesを読み込んで実行する。個別テストは合成データ専用であり、合格しても本番Rulesの公開許可にはならない。



### 認証版の一括変更・削除

認証版の一括状態/担当/分類/完了変更は、編集者・管理者に限り、タスク各レコードへの単一のmulti-location updateで実行する。ルーム全体のread/transactionには戻さない。Rulesが各レコードの現在revisionと次revisionを照合し、1件でも拒否された場合は全体をコミットしない。

認証版の一括削除は、タスク本体と関連予定・ナレッジの削除記録を含む正式な原子的削除境界が完成するまで停止する。個別削除も同じ安全境界が完成するまで停止対象。削除を実行する場合は、現在の画面からローカルデータだけを消して成功扱いにしてはならない。



### 認証版の予定一括コピー

既存予定からの複数コピーと予定フォームからの一括作成は、コピー元revisionの検査と複数の作成先を同時に確定する専用の原子的なRules境界が未整備のため、認証版では実行しない。単一予定の作成・編集は通常のrevision付きレコード書き込みを利用する。コピー操作は確認ダイアログを出す前に停止し、予約IDや部分データを作らない。



### Playwrightブラウザーの初回準備

標準はPlaywright管理のChromium（new headless mode）。Windows PCで追加ブラウザーのダウンロード・展開が停止する場合は、既にインストールされている安定版Google ChromeまたはMicrosoft Edgeを利用できる。既存ブラウザーを再インストールしたり、通常の利用者プロファイルを使ったりする必要はない。

~~~powershell
$env:TASK_KANRI_TEST_BROWSER_CHANNEL = 'chrome'
npm run test:native-login:browser
~~~

Edgeを利用する場合のみ `chrome` を `msedge` に変更する。既定のPlaywright管理Chromiumに戻す場合は `Remove-Item Env:TASK_KANRI_TEST_BROWSER_CHANNEL -ErrorAction SilentlyContinue` を実行する。許可する値は `chromium`、`chrome`、`msedge` のみ。テスト開始時に選択チャネルと実際のブラウザーバージョンを出力する。

Playwright管理Chromiumを新規導入する必要がある場合に限り、`npx playwright install --no-shell chromium` を使用する。`--only-shell` は指定しない。

いずれも専用の一時ブラウザーコンテキストで合成データだけを検証する。本番環境への接続ガードおよび検証項目は変更しない。端末のブラウザー管理ポリシーやバージョン互換性で起動に失敗する場合は未検証として記録し、設定を無断で緩和しない。


### 予定機能の候補版統合（2026-12-14 JST）

#### 検証済みの基盤

- 一括作成・コピーの試験用Rules：10/10成功（2026-12-13）。
- 新規系列削除の試験用Rules：10/10成功（2026-12-13）。
- 既存系列の初回移行CLI：2/2成功（2026-12-14）。
- 既存系列の読み出し・削除の試験用Rules：9/9成功（2026-12-14）。legacy-schedule-series-output.txt は失敗・スキップ0、Emulator終了コード0。ログにコミットSHAは記録されていない。

2026-12-14に、合格したRules生成器の出力を候補Rules本体へ採用した。生成器は0dec18b9d7a2bc6b9c500571566285f0a8aa67cfのGit履歴に保全し、現行の試験コードは候補Rulesを直接読む。変更は schedules、scheduleDeletionV1、scheduleBatchV1、scheduleLegacySeriesV1、scheduleSeriesDeleteV1 のみに限定。開発ブランチでの採用であり、本番Rulesの配備ではない。

ClassicとOriginの共通予定コピー・系列削除処理を既存app.jsへ接続した。新規系列は native-batch-v1- を使用する。既存の確認時semantic/revision照合、日付・競合確認、最大200件、操作ロックを再利用する。削除時に対象1系列のみ読み出し、継続購読・認証ポーリングを追加しない。承認済みeditor/admin以外に新しい読み出しを許可しない。

#### 初回移行（未実施）

完全なルームスナップショット、書き込み停止、復元可能なバックアップを前提とする。既存の予定ID・系列ID・内容を保持する。重複日付、予約ID、200件超、不正revision、既存移行記録を検出した場合は一部だけ移行しない。準備コマンド：

~~~powershell
node security/native-login-migration-review-v1.mjs --prepare-legacy-series before.json legacy-series.json
~~~

新規ファイルだけに roomId と scheduleLegacySeriesV1、および関連タスク付き予定がある場合は taskRefsV1 を出力する。taskRefsV1 は完全な同一ルームの元データから生成し、予定からの関連と、繰り返し系列・重複統合等のタスク間参照を保持する。タスク本文・予定本文は複製しない。空の scheduleLegacySeriesV1 はステージングしない。既存の taskRefsV1 / taskDeletionV1 が元データにある場合は初回移行を中断する。候補Rulesと実際の保存経路の検証・採用前は、この出力をFirebaseへ投入しない。出力は業務上のIDを含むためアクセス権を設定したローカル保存場所で取り扱い、共有・添付しない。実際のステージングと復元は未実施。既存の --verify で旧予定内容、所属情報と復元内容の一致を確認する。

#### 今回の新規ブラウザー統合確認

~~~powershell
$env:TASK_KANRI_TEST_BROWSER_CHANNEL = 'chrome'
npm run test:native-login:schedule-browser
~~~

明示的な opt-in を渡した既存の隔離preview serverと固定demo Auth/RTDB Emulatorだけで保存準備を許可する。通常の正式ログイン文書は従来の formalWrites=blocked を維持する。実際のClassicの予定コピー画面、Originの共通dispatch経由のコピー・新規一括作成・新旧系列削除、関連タスクとコピー元の保持、管理SDKによる読み戻しを確認する新規テスト。全107件の回帰や以前のブラウザーダウンロードは不要。新規統合テストの結果は未確認。

#### 残る公開条件

新規ドラフトの既存タスク関連付け、元メッセージ連携の予約付き一括作成、タスク系列削除は未対応のため停止を維持。予定の原子的な削除・コピーを本番へ開放していない。既存のローカル日付計算を維持し、生成予定が指定した現地日付と一致するか確認するが、Rulesがタイムゾーンや全日時計算を再現するものではない。応答不明時の操作照合、所属・削除記録の保存容量/保管/復元、初回の実データ移行と全体の安全性確認も必要。承認されるまでmain・本番データ・本番配備を変更しない。

### タスク削除に向けた予定逆参照（2026-12-14）

既存の初回移行 preflight / prepare / verify に予定逆参照とタスク間参照の完全一致確認を追加した。--verify では元データ保持、逆参照の欠落・余分・不一致および復元時の taskRefsV1 の相違を確認する。taskDeletionV1 は初回移行では未作成とし、将来の削除記録を含む復元比較では差異を検出する。ローカル合成データでのみ開発を進め、実際のデータ投入は未承認。本体への保存経路組み込みと候補Rulesの実証は別工程とする。

### 繰り返し履歴の初期保護（2026-12-14）

既存の --prepare-legacy-series の排他的なローカル出力に taskRecurrenceHistoryV1 を追加する。元の全タスクIDを protected に登録し、version=1、complete=false とする。元データだけでは過去に削除された系列の有無を証明できないため、空のルームも含め complete=true にしない。既に初期化された履歴、参照索引、削除レシートがある場合は新規初期化を拒否する。保護対象IDを含む出力ファイルは従来と同様にローカルで厳重に扱い、ログに出さない。

--preflight は履歴初期化可能性、--verify は元タスク・予定の保持、保護索引の完全一致、復元時の履歴索引の欠落を確認する。CLEAR/MATCH はオフライン照合結果であり、activationReady=false、productionReady=false を維持する。履歴の有無を保証する新規作成時の証明と削除履歴の原子的保全が完成するまでは、complete の手動変更、実データへの投入、本番配備を行わない。旧データの保護は暫定であり、既存利用者の操作を恒久的に制限する最終仕様ではない。

### 新規タスクの履歴証明候補（2026-12-14）

初回移行で予約ID接頭辞 native-task-v1- / rec-native-task-v1- が既存タスクに含まれる場合は中断する。新規ルートは作成時に未生成証明を同じ更新に含め、最初の後続生成で生成済みに進める。旧データは全件保護したまま complete=false とし、グローバルなフラグを手動で true にして旧タスクを許可しない。証明の削除・巻き戻し・ID再利用を認めない候補Rulesを追加したが、Emulatorによる権限実証と画面側の全作成経路への接続は未完了。既存の通常保存・本番設定・移行データに変更を加えない。

次の新規検証コマンドは npm run test:native-login:recurring-history-proof-probe。固定demoプロジェクトのDatabase Emulatorでのみ実行する。従来の root-edit-probe は今回の新しい証明条件を含むシナリオに置換した。全体回帰や本番への適用は行わない。

### 2026-12-14: 正式公開を最優先とする方針

利用者の明示指示により、ログイン機能の正式公開を第一優先とする。全般的な軽量化、Rulesの構造整理、保守性改善は公開後の別工程へ移す。現在の既存機能・データ・無償運用・応答性を維持し、公開に必須の不具合修正とデータ保全・認可・復元・本番配信確認のみ先行する。既存機能を制限した版を無断で完成扱いしない。

recurring-history-proof-output.txt は 87d29c9e343726bc5006448687a5d3751d433727 の隔離Database Emulatorで8/8合格、終了コード0。対象実証を受理する。公開前に旧回帰を繰り返さない。現状の通常の認証版は formalWrites=blocked であり、mainへの単純マージでは正式公開にならない。実際の書き込み経路、既存操作との互換性、承認済みUID、バックアップと独立復元、配備済みRulesと切替・切戻しを確認してから本番有効化・正式配布を行う。

公開条件の達成状況を既存の計画書で一元管理する。任意の改善を追加の公開条件にしない。安全確認が未達の状態で本番データを投入したり書き込み停止を解除したりしない。


### 2026-12-23: 関連タスクを維持する繰り返し削除・条件変更

凍結した旧ルームから相互関連グラフを検査する。両方向の真値、実在するタスクID、自己参照なしを確認し、既に初期化された共有ワークフロー、関連リビジョン、関連ガードがある場合は初回準備を中断する。既存の排他的なローカル --prepare-legacy-series 出力に workflowRelationGuardV1=true を含める。これは移行用候補であり、単独で書込みや本番稼働を認めるものではない。共有・専用データ全体の移行照合・バックアップと復元比較が必要。--verify は元のタスク内容、旧グラフからの完全な共有グラフ、同ガードの値、復元時の一致を確認する。管理者権限での移行時以外にこの値を作成・変更・削除しない。リビジョンマーカーとミラーは初回移行では未作成。

候補Rulesはガードと元・更新後の対象タスクの関連がないことを確認し、完全な共有索引と既存の履歴・権限判定を維持したまま、無関係な相互関連があるルームでも削除・繰り返し方式変更を許可する。依存・アーカイブ・重複統合がある場合は引き続き保護する。クライアントは明示操作時、共有ワークフローが空でない場合に限りガードを追加で読み取り、相互関連の整合と対象IDを確認する。常時監視や自動再試行を追加しない。ガードは既存の旧データ・本番DBへの単純追加で代替してはならない。

隔離候補への実装・新規実証済み。Classic・Originとも、既存の繰り返しタスクを実画面から週次へ変更し、対象タスクのみ更新され、関連グラフ、履歴・発生回数、開始日と他のデータが維持されることを確認した（新規シナリオ1/1合格、終了コード0）。確認コマンドは npm run test:native-login:relation-scoped-recurrence-mode-browser（隔離demo専用）。本番データ投入、配備、正式公開、旧回帰、Windows実機検証は未実施。依存関係のサーバー側循環防止と残る共有操作・本番移行条件が未達のため、正式公開は引き続きNO_GO。


### 2026-12-23: 前提タスクの循環防止の隔離実証

既存の前提関係（dependencies）を対象に、逆向き索引と厳密な順序番号を使う同一更新内の認可方式を実証した。正常な順序の変更、既存の関係の保持、偽の証明・循環・同時更新・対象外タスクの変更、削除との競合を隔離Database Emulatorで確認（新規3/3合格）。既存のオフライン検査は共通の順序計算を利用する（新規3/3合格）。実行コマンド npm run test:native-login:workflow-dependencies-probe は固定demo専用。

この実証では候補Rules全体から導出した275589バイトの一時Rulesを使用した。現行候補262112バイトは変更していない。既存の容量基準262144バイトへの対応、実際の移行準備・復元照合、保存処理への接続、繰り返し操作との統合が未実施。依存関係の書込みは引き続き禁止し、本番データ・Rules・配備を変更しない。この段階で実証用の索引・マーカーを実データへ追加してはならない。正式公開NO_GO。


### 2026-12-23: 前提タスクの移行準備と保存処理への採用

開発用候補Rulesに実証済み認可を採用。既存Rulesの条件は変更せず、候補容量275589バイトのため開発候補に限り280000バイトを内部基準とする。本番サービスでの配備可能性を証明したものではない。実データ・Rulesの配備は禁止のまま。

凍結された初回移行元の前提関係が空でなければ、準備出力に workflowSharedV1 全体（dependencies と dependencyRevision=0 を含む）、workflowDependencyRevisionV1（初期スロットb）、workflowDependencyOrderV1（逆引きと順序番号）が含まれる。空なら新規の証明・リビジョンは作らない。元の旧データや他の共有・個人データを保存した状態で、初回照合と独立復元の完全一致を確認する。出力を単独で実DBへ書き込むことは禁止。循環、欠落、偽造、既に初期化された前提証明はレビュー対象。

隔離demoで移行2/2、実際の保存処理2/2、Classic・Origin実画面1/1合格。開発候補のみ書込み許可、通常の正式ログインは未有効化。無関係な前提タスクが存在する場合の繰り返し削除・条件変更の保護は次段階で限定的に解除する。旧回帰・本番配備・Windows実機検証は未実施。

### 2026-12-23: 無関係な前提タスクが存在する場合の繰り返し操作

開発候補で繰り返し削除・条件変更の保護をルーム全体から操作対象へ限定した。移行済みの正当な前提関係と逆引き証明の一致が必要。対象が前提を参照、または他タスクから参照される場合は削除・条件変更を引き続き禁止する。証明が欠ける場合・関係更新と同時操作・アーカイブや重複に関する既存の保護条件も維持。管理者によるRules外の直接改変を許容するものではない。

固定demoで新規Rules/SDKテスト3/3、実画面Classic/Originテスト2/2成功。前提関係・関連関係・繰り返し履歴の保持を保存後のデータで確認。候補279757バイト（開発用内部基準280000バイトまで残り243バイト）で、サービス側の配備可否は未確認。旧回帰・CI・Windows実機は未実施。本番データ・Rules・配備に変更なし、正式公開NO_GO。次はアーカイブ・重複処理の認可設計と残る切替条件。

### 2026-12-23: 通常アーカイブと繰り返し操作の保護範囲

開発候補で完了タスクの手動アーカイブ・復元を既存の葉単位CAS保存に接続した。認可済み編集者・管理者、現在のタスク・移行ガード・重複元でないこと、作成のみ／復元のみをサーバーで確認する。明示的な自動アーカイブコマンドは90日経過済みの完了タスクのみ許可するが、正式ログイン側の定期自動実行は未開放。アーカイブ中のタスクは復元せず未完了へ戻せない。無関係な通常アーカイブがあっても削除・繰り返し条件変更を許可し、対象のアーカイブと重複関係の保護は維持する。

開発候補容量278844バイト（前回比913バイト削減、内部基準まで1156バイト）。権限の冗長な役割条件8か所は同値、括弧のみの161式変更は構文木と非括弧トークンで一致を確認。新規Rules/SDKの3ケース成功。重複統合は2タスク・逆引き・アーカイブ・関係付けを同時に保全する必要があり、まだ正式保存経路に採用しない。本番Rules・データは変更なし。正式公開NO_GO。

新規のClassic/Origin実画面3ケース成功（全系列・以降削除、条件変更、手動アーカイブ／復元）。既存の連続再描画により復元ボタンがクリック前にDOMから外れる現象を再現し、表示内容または保存時の照合値が変わった時だけ一覧を更新する方式へ修正。通常クリックで保存後の関係・繰り返し履歴を完全照合した。自動実行の案内は正式ログイン候補のみ実動作に合わせた。旧回帰とActions、Windows実機、本番配備は未実施。重複統合・重複先の保護範囲、個人設定・メッセージ・正式切替は次工程。

### 2026-12-23: 重複タスクの保護範囲と安全な統合

重複統合があるだけでルーム全体の繰り返し削除・条件変更を止めていた保護を、統合元・統合先の2タスクに限定した。無関係なタスクは操作できる。統合は2タスク・重複情報・逆引き・アーカイブ・関連タスクの移動を1回の更新で保存し、一部だけの保存、統合先の偽装、古い内容での上書き、連鎖統合、統合後の取り消しをサーバー側で拒否する。未完了の繰り返しタスクは、今回分を完了またはスキップするまで統合元にできない。

**移行時の注意:** 逆引き索引の重複情報は taskRefsV1/{統合先}/duplicates/{統合元} に置く。以前の形式で準備した移行用コピーは使わず、作り直すこと。移行元の重複情報・タスク側の統合先・重複アーカイブが一致しない場合、事前確認は REVIEW となる。自動補正はしないため、原因を確認してから再実行する。

開発候補278922バイト（内部基準まで1078バイト）。サービス側の配備可否は未確認。隔離demoで新規Rules/SDK 4ケースとClassic/Origin実画面3ケースに成功。Windows実機、全体回帰、本番Rules・データへの反映は未実施。正式公開NO_GO。

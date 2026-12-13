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


### 予定一括作成・コピーの独立検証（開発中）

現時点では既存の認証版一括作成・コピー停止を維持する。候補Rules本体は変更しない。試験専用の生成モジュールで既存候補Rulesから一時的な検証Rulesを生成し、固定demo Emulatorのみに読み込む。

~~~powershell
npm run test:native-login:schedule-batch-probe
~~~

予定各レコードと一括作成確認記録（scheduleBatchV1）を同じmulti-location updateに含め、コピー元の現在revision・同一更新内でのコピー元不変、作成先の未存在、系列情報、確認記録の不変性、権限違反、削除済みID、部分更新拒否を検証する。確認記録は通常の利用者から読み出せない設計案。実際の結果は未確認。既存107件の総合検証をこのコマンドから再実行することはない。

追加した試案では、新しい系列IDを native-batch-v1- で始まる名前空間に限定する。予定IDには同じ接頭辞を使用できない。既存の系列IDや予定IDの変更・再採番はしない。移行前には完全なルームスナップショットを取得する。既存の移行レビューCLIに auditInitialScheduleBatchNamespace(room) を組み込み、移行前および初回ステージング後の両方を検査する。衝突または既存確認記録があれば REVIEW とし、合格扱いにしない。件数のみ出力する。追加したCLI統合テストは未実行。

確認記録の items・slots・days の相互参照により、s0〜s199 の最大200枠と重複しない系列日付ラベルに制限する試験用Rulesに変更した。200件成功・201件拒否・重複枠・重複日付ラベル・旧系列への追加・予約済み予定IDを直接書き込む検証を追加した。2026-12-13、上記専用コマンドのユーザー実行ログ schedule-batch-output.txt で10/10（親テスト1件を含む）、失敗・スキップ0、終了コード0を確認した。これは05ce40e14ab77bc3d82ec2fafd9c39aa52192946を案内した時点の試験用Rulesの結果であり、ログにSHAは記録されていない。200件成功・201件拒否を含む。本番用Rulesの採用・公開確認ではない。追加した共通書き込み関数を用いる統合テストは未実行。既存107件の総合検証やブラウザーの再導入は不要。

残る条件：系列削除時の現在revision・確認記録の完全性、旧系列の扱い、確認記録のバックアップ・復元・保存期間、コピー失敗時の再実行、実際の日時と日付ラベルの整合性。クライアントの日時計算はサーバーで完全には再現していない。200件上限は一つの確認記録に対する制限であり、全書き込み数の制限ではない。未リンクの単独予定作成は既存権限で可能なので、手動作成と単独コピーの意図をサーバーが完全に区別できるわけではない。新規ドラフトから既存タスクへの関連付けも現試案では未対応。正式公開・本番データ・既存環境には影響させない。

共通書き込み関数 commitFormalScheduleBatch は現在の承認済みスコープ、ルーム、接続可能性を確認し、計画済みのレコードと確認記録を一回だけ送信する。SDK応答後もスコープを再確認する。画面のキャッシュへ未確認の結果を適用しない。拒否や応答不明時の自動再送は行わない。現時点で本番候補の呼び出し元は未接続。応答不明時の明示的な再実行には同一操作の照合手順が必要。

確認記録は系列の所属と再利用防止に必要なので、安全な別の防止策が確立するまでは削除・期限切れ処理を実装しない。バックアップ比較はルーム全体を比較するため確認記録も含むが、実データのバックアップ・復元演習は未実施。旧系列を無断変更しない。


### 予定系列削除の独立検証（開発中）

一括作成時の不変の所属記録を根拠に、「この予定のみ」「これ以降」「すべて」に相当する one / following / all を検証する。新規の予約済み系列IDのみを対象とした試験であり、旧系列の削除や画面の制限はまだ解除しない。

~~~powershell
npm run test:native-login:schedule-series-delete-probe
~~~

このコマンドは固定demo RTDB Emulatorで、以前の一括保存試験用Rulesからさらに一時Rulesを生成する。本番用候補Rulesファイルを更新・配備しない。削除対象の予定レコードと削除済みIDの再利用防止記録、変更できない削除操作確認記録を同じmulti-location updateに含める。所属記録の全200枠について、確認時のrevisionと選択範囲、過去に削除済みの予定の既存削除記録、未割当枠を照合する。対象不足・余分な削除、対象外メンバーの変更、別系列・関連タスク・コピー元への意図しない影響、権限違反、再送を拒否する試験を用意した。200件の一括削除試験を含む。

新規クライアント側単体検証6/6成功、4ファイルの構文確認済み。試験用Rules生成コードについて、合成の最小Rulesで200個の必須枠と生成式のJavaScript互換構文を確認した。実際のFirebase Rulesコンパイル・書き込み判定は未実施。既存の107件総合試験やブラウザー導入はこの工程では不要。

残る条件：旧系列の完全な所属データを初回移行時に信頼できる管理側で確定する方法、既存の選択ダイアログのsemantic/revision確認、所属記録の必要最小限の読み出し権限、日付ラベルと実日時、応答不明時の照合、削除操作確認記録・削除防止記録のバックアップと復元・保存量評価。削除時に最大200枠の確認データを送る設計で、通常利用時の新しい購読や定期処理は設けない。既存データの変更や本番公開は行わない。


### 既存予定系列の初回移行（開発中）

2026-12-13の系列削除試験ログ schedule-series-delete-output.txt で10/10（親テストを含む）、失敗・スキップ0、約6.5秒、終了コード0を確認した。これは案内した481b57786ac5bd8b40a6a2f04dae4e0f28fd0781時点の試験用Rulesであり、ログにSHAは含まれない。新規系列の3種類の削除、200件削除、権限・revision・削除対象の拒否を確認した。

既存系列については、完全な初回ルームスナップショットから、元のseriesId、予定ID、系列日付を保持した scheduleLegacySeriesV1 を管理側で生成する。1件だけ残っている系列も対象。200件超、日付重複、不正なID/revision、予約済み名前空間や既存移行記録があれば全体を REVIEW とし、一部だけ準備しない。初回移行前に書き込み停止・完全な元データ取得・復元可能なバックアップが必要。検査関数は取得元やスナップショットの完全性を証明しない。

ローカルの準備コマンド（実データでは未実施）：

~~~powershell
node security/native-login-migration-review-v1.mjs --prepare-legacy-series before.json legacy-series.json
~~~

出力は roomId と scheduleLegacySeriesV1 のみ。新しいファイルに排他的に作成し、既存ファイルや入力を上書きしない。端末の適切なアクセス権を設定した保存場所に置き、実データの出力ファイルを共有・添付しない。空の系列はFirebase上に空コレクションを作成しない。管理側での実際のステージングは未実施。既存の --verify で原本の予定レコードが不変で、生成した所属記録が完全一致し、復元結果も一致することを確認する。

既存系列と新規系列の読み出しは、削除操作時の対象1系列に限る。試験用Rulesでは承認済みeditor/adminの該当ルームだけに許可し、一覧や他ルーム、閲覧者の読み出し、利用者による既存系列の所属記録作成・変更・削除を禁止する。新しい継続購読は設けない。新規単体検証は6件と読取境界1件が成功したが、この追加Rulesと実際の移行CLIは未検証。

新規の移行・Rules確認だけをまとめて実施する：

~~~powershell
npm run test:native-login:legacy-schedule-series
~~~

合格後は本番候補のRules生成・画面接続、既存semantic確認の再利用、関連タスク付き新規ドラフトの互換性、日時整合性、失敗時の照合、確認記録と削除防止記録の保管・復元・容量評価へ進む。候補Rules、app、main、本番データはこの工程で変更しない。

# 第3工程の回帰修復と個人データ保存計画（2026-12-03）

基準: 6b5dc239046d874390e2f0a57c3d807bcab44b02。隔離候補のみ。本番 NO_GO。

## 回帰失敗の根拠
Run 46905638646 / authorization job 143547358798 / test:rules:v568。
security-rules-v568.mjs:245 で expected created, actual unauthenticated。前回の保存境界強化に対し、旧ハーネスの verifyIdToken テストダブルが email_verified と firebase.sign_in_provider を返さず、room fixture に server-owned approval も無かった。
修正はテスト用合成認証情報と合成ルームへの承認追加のみ。認証処理を緩和せず、未確認メール・承認なしの拒否とデータ不変を追加。Ver.568 の Rules 自体は変更しない。実 Emulator の再検証は GitHub Actions で確認する。ローカル git ls-remote は DNS 解決不能。

## 個人データの設計判断
現行 app.js の ToDo は rooms/{roomId}/todos で表示名 owner と revision を使う。todo-sync-v136.js の文字数制約は text 100 / memo 1000。現行個人付箋は rooms/{roomId}/personalStickyNotes/{displayNameKey}、ownerUid は未認証版の表示名由来キー。これらを Firebase Auth UID と誤認してはならない。既存 lossless migration は ToDo の owner を保存したまま personal/{uid}/todos に移すが、ownerUid の明示付与・付箋投影・新旧の検証が必要。
新しい保存契約では正式 UID の personal/{uid}/todos のみ扱う。移行済みレコードで ownerUid が欠落または不一致なら拒否し、表示名から自動紐付けしない。既存 owner 表示ラベルや未知フィールドは保持し、revision 比較・完了状態・順序を維持する。操作IDによる重複/ACK喪失対策と削除後の旧操作の復活防止が必要。共有の閲覧者も本人の個人データは編集可能。
付箋は既存 personal-sticky-core-v659.js の newSticky/updateSticky/canDeleteSticky と書式 codec を再利用し、content/appearance/layout/mobile の独立 revision を維持する。正式 UID への移行の後にのみ書き込みを接続する。所有者/ルーム/ID/不正入力/他人の編集/権限撤回/未確認トークン/競合/履歴保持の負例を必須とする。
管理者承認撤回と既発行トークンの失効、全ルームの本人データ保存、正式UIDとメッセージの連動は独立ゲート。本番Rules・公開資産・現行データを変更しない。

## 個人ToDoの部分実装
- security/staged-personal-todo-write.mjs: 純粋な保存計画関数 planPersonalTodoWrite(room,intent,{uid,now}) を追加。呼び出し元が正式Authを検証し、UIDを導出する前提。実トランザクションやHTTP route・UIは未接続。
- create は kind,requestId,text,memo,completed。update は加えて todoId,expectedRevision、delete は kind,requestId,todoId,expectedRevision。要求のUID・ownerUid・role指定は不可。
- 本人のUIDスコープと現時点の承認/所属を確認。閲覧者でも本人の個人操作は許可。未移行の所有者データは拒否。既存 todo-sync-v136.js の文字数・キー仕様を使用し、旧ラベル、未知フィールド、順序、revisionを保全。
- 新IDは formalTodo_ と requestId の SHA-256。75文字で既存タスク化の80文字制限内。operations.personalTodoWrites/{uid} の履歴は本人データと同一のルームトランザクションに含める設計。再試行は既適用の確認のみ。削除は personalTodoTombstones/{uid} を保持し、ID再使用・復活を拒否する。
- ローカル: 元 todo-sync-v136.js blob SHA 4905cf19200aaa44537b6673b0df6371ab69f189 一致。Node 22.16.0、最初の11テスト RED 0/11、GREEN 11/11。追加の長い操作IDテスト RED 11/12、修正後 GREEN 12/12。全体 npm test は部分取得環境のため実行不可（ローカル仮package.jsonにtest scriptなし）。実Auth/RTDB Emulator、独立レビューは未確認。
- 残課題: 共通 formal writer への接続・承認チェックの重複整理、実Emulatorの原子的保存/空マップのRTDB表現/ACK喪失・同時更新・権限撤回・移行・既存タスク化/並べ替えへの接続。操作履歴の容量/保持期間/削除ID再利用防止の運用を決定する。個人付箋の保存契約、失効、メッセージ連動は別工程。候補Rulesの全クライアント書き込み拒否は維持。

## 個人付箋の保存計画・共通認可（2026-12-03）
- security/staged-personal-sticky-write.mjs の planPersonalStickyWrite(room,intent,{uid,roomId,now})。create(page)、update(noteId,field,expectedRevision,values)、move(noteId,direction,expectedRevision,expectedLayoutRevision)、delete(noteId,expectedRevisions) の全操作に requestId と kind を要求。正式 UID と room は信頼済みサーバーから供給する。personal/{uid}/stickyNotes を候補パスに採用。旧 displayNameKey の自動紐付けや本番データ変更なし。
- 既存 personal-sticky-core-v659.js と note-text-format-v671.js をそのまま使用。本文・書式・色・位置/ページ・モバイル順序の独立 revision、200枚制限、既存配置方式を維持。移動は最新の同一ページ状態で計算。削除は4種類の revision を比較。明示的な書式 envelope は既存 codec の正規形式のみ許可し、不正書式を黙って消さない。作成は既存の自動配置を候補とし、任意座標指定を要する UI 経路があれば接続時に別途確認。
- 操作IDの再試行は digest と historical ACK、削除後の ID 再使用は tombstone により防止する。再試行結果を現時点のレコードとして UI に再描画しないこと。認可は再試行より前に判定。
- security/staged-personal-write-scope.mjs を抽出し、ToDo と付箋の所属・承認・本人パーティション・不正なマップ形式の拒否を共通化。既存 ToDo のテスト12件を維持。
- Node 22.16.0 のローカル単体検証: 新規12件 RED 0/12（関数未実装）、GREEN 12/12。既存 ToDo 12/12、合計24/24。依存元 sticky core / format codec / todo sync / ToDo planner の blob SHA を照合。部分取得環境の npm test は Missing script: test、git ls-remote は DNS エラー。実機、全体回帰、独立レビューは未確認。
- 直前のコミット bb0fc15cf0221deb77931cfbf88a90c3eeeaf34c の CI Run 47004310708 において authorization ジョブの成功を確認。旧 Ver.568 の失敗修復、Ver.577 Rules、Ver.573 Admin Auth/RTDB、Ver.580 UI、Ver.582 migration がすべて成功。総合 CI は取得時点で実行中。
- 今後: 正式トークンを検証する既存 writer に両 planner を接続し、認可・commit/replay・ACK喪失・RTDBでの空 map 消失・同時更新を実Emulatorで検証。付箋の移行・読み取りRules、全操作対応、メッセージ連動、失効手続き、監視・記録、旧クライアント遮断、本番UIは未完。操作記録の容量・保持設計も必要。本番 NO_GO を維持。

## 正式認証と個人保存トランザクションの接続（2026-12-03）
- 既存 security/room-promotion-request-v572.mjs を直接拡張し、handlePersonalTodoWrite(request,service) / handlePersonalStickyWrite(request,service) を追加。署名済みトークン・失効確認・正式password認証・メール確認の既存境界、SDKトランザクション結果の検証を再利用。クライアントがUID/role/時刻を決めない。公開HTTP route・公開UI・本番データ接続は未実装。
- 両保存計画を一つの private-write handler で呼び、毎回最新ルームの所属・本人承認・所有者・revisionを検証する。操作の同一ID再送は現在の認可と保存済み操作記録を再確認し historical ACK を返す。commitの応答が失われた場合は indeterminate と retrySameRequestId=true を返し、成功や失敗と断定しない。ACKに本文や他人のデータを含めない。
- request の上位フィールドは authorizationHeader/roomId/intent のみ。既存の各 intent validator を再利用し、正式付箋の roomId は現行付箋の60文字制限も維持。非同期処理前に intent のJSONスナップショットを確保、131072バイトに制限。この上限は解析済み契約であり、将来のHTTP受信時ストリーム上限は別途必須。
- Node 22.16.0: 新規 test-harness/staged-personal-write-request.test.mjs RED 0/14、GREEN 14/14。既存ToDo/付箋の24件と合計38/38。認証拒否、他人の対象、承認・所属撤回時の再試行、ACK喪失、削除後の再送、確定不能な最終スナップショットを模擬トランザクションで検証。依存・変更ファイルのGit blob SHA照合。npm test は部分取得環境のため Missing script: test、git ls-remote はDNSエラー。全体・実Emulator・独立レビュー未完。
- test-harness/firebase-admin-staging-v573.mjs に既存の demo Auth/RTDB adapter を用いる別ルームの結合シナリオを追加。閲覧者本人の作成・編集・削除、管理者の他人データ操作拒否、実トランザクション後の合成ACK喪失、空コレクションの消滅と再送、付箋の本文/配置の同時更新、書式、承認撤回後の再送と共有/別ユーザー情報の不変、未確認メール拒否を検証する。追加ブロックの node --check 成功。結合試験実行はCIで要確認。
- 前回 commit db2546024a971a318acb16bb3a9e8d1979f1c3e1 の Run 47004931798: Protocol・Scope・Authorizationの成功確認済み。全体は取得時点で実行中。旧runの途中取消は合格扱いしない。
- 残り: アカウント停止の本人承認/所属・メッセージ紐付け/トークン失効連動、正式個人付箋の読み取りRules、移行・ToDo並べ替え・既存UI全操作の対応、公開SDK接続、制限/操作記録の保持、独立レビュー。新しい候補の書き込みはAdmin adapterのみで、クライアント直接書き込みは禁止維持。本番NO_GO。

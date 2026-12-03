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

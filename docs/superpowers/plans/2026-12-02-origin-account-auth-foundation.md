# Origin Account Auth Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 正式アカウントの認証・所属照合を隔離環境で検証できる基盤を整備する。

**Architecture:** 既存の staged identity contract を再利用し、正式アカウント向けの検証を追加する。メッセージの personId は既存の管理者用紐付けサービスと roster を使い、公開画面・本番Rulesにまだ接続しない。

**Tech Stack:** Node.js 24, Firebase Auth/RTDB Emulator, node:test, 既存 Firebase Admin SDK, GitHub Actions.

**Spec:** docs/superpowers/specs/2026-12-02-origin-account-auth-design.md

## Global Constraints
- 基準 Ver.683。main・公開資産・本番認証設定・本番DB・本番Rules・Supabaseを変更しない。
- 新規依存関係なし。実データ、UID、メール、トークン、資格情報をログや公開Gitへ出さない。
- 本番判定 NO_GO。既存匿名メッセージ認証と隔離デモを破壊しない。
- メール所有確認と管理者承認の両方が必要。自己承認不可。
- セッション保持既定は session、明示選択時のみ local。SDK以外でトークンを保存しない。

## Review Focus
- 匿名トークンでボードへ入る試行: 拒否 (Task 1)。
- 正式認証でもメール未確認・失効・所属なし: 拒否 (Task 1)。
- 同名別人・別ルーム・personId衝突: 拒否 (Task 2)。
- 既存の匿名端末の誤失効・重複登録: 防止 (Task 2)。
- 遅い認証応答がログアウト後に到着: 状態復活禁止 (Task 3)。

### Task 1: 正式認証の信頼境界
**Files:** Modify `security/staged-identity-session-v579.mjs`; Test `test-harness/staged-identity-session-v579.test.mjs`.
**Interfaces:** 既存 `inspectStagedIdentityV579(request, service)` とその戻り値を変更しない。新しい正式アカウント用関数 `inspectApprovedAccount(request, service)` は同じ request 形式（authorizationHeader, roomId, optional targetDisplayName）を受け、同じ status/session/clearPrivateState/productionReady 形式を返す。検証済み Firebase claims の sign_in_provider=password と email_verified=true を必須とし、既存の署名・audience・issuer・失効・所属・承認検証を共有する。検証は一回の信頼済みトークン検証結果で行う。
- [ ] RED: 正式 password+verified+approved -> bound; anonymous, unverified, missing claims, disabled/revoked, wrong audience -> unauthenticated; no membership -> forbidden; display name mismatch -> reauthentication-required. 失敗時に session を返さない。
- [ ] Run: `node --test test-harness/staged-identity-session-v579.test.mjs` ; 新テストのみ未実装で失敗すること。
- [ ] GREEN: 既存の verifiedUidV578 の検証契約を調べて共通化し、UIDだけでなく信頼済み claims を取得する。二重verifyによる整合性競合を避ける。既存呼び出し元を保持。
- [ ] 同コマンドで新旧全テストPASS。 `npm run test:admin:v573` と `npm run test:auth:ui:v580` もPASS。
- [ ] Commit: feat(auth): stage approved password identity.

### Task 2: メッセージ本人IDの引継ぎ契約
**Files:** Modify `security/messaging-device-admin-service.mjs`, `test-harness/messaging-device-admin.test.mjs` を確認し既存契約を拡張する。
**Interfaces:** 既存 `createMessagingDeviceAdmin(adapters).run(command,{apply=false})` を再利用。新規正式アカウント紐付けでは管理者確認済みの UID/personId/roomId/displayName を入力し、登録済み roster と正式Authの状態を照合する。既存 `approve-device` の匿名端末用途は維持。新規操作の正確な command schema は Task 1 の検証結果と既存 CLI の調査後、実装前に確定し追記する。
- [ ] RED: 同一personIdの新UID追加、同一操作再試行 -> ok/no change; 異なるpersonIdへの既存UID再割当、別ルーム、未確認メール、無効Auth、名簿不一致 -> denied; 既存bindingの削除・変更なし。
- [ ] Run: `node --test test-harness/messaging-device-admin.test.mjs`。
- [ ] GREEN: 既存transactionを使用。署名検証済みの本人情報とAdmin SDK lookup を区別し、明示承認を強制。既存 CLI の挙動を変更しない。dry-run は書き込みなし。
- [ ] 同テストと `npm run test:messaging:rules` PASS。
- [ ] Commit: feat(auth): stage messaging account association.

### Task 3: 隔離セッションの回帰
**Files:** Modify `test-harness/staged-auth-ui-v580/server.mjs`, `test-harness/staged-auth-ui-v580/emulator-smoke.mjs`, `tests/staged-auth-ui-v580.spec.mjs`。
**Interfaces:** Task 1 の正式認証契約を隔離デモで利用する。架空利用者の verified email を emulator で設定し、実ユーザーは作成しない。既存 preview API を保つ。
- [ ] RED: 未確認メール拒否、別UID切替・失効で画面ロック、遅延応答で旧セッション復活なし。
- [ ] Run: `npm run test:auth:ui:v580` と `npx playwright test tests/staged-auth-ui-v580.spec.mjs`。
- [ ] GREEN: demo-only サーバーに正式認証検証を接続。既存のセッション解放・世代管理を再利用する。
- [ ] 同コマンド、`npm run test:protocol`、`npm run test:ui`、`npm run test:firebase` を実行。全結果を記録し、未実行や失敗を合格としない。
- [ ] Commit: test(auth): exercise isolated account session.

## 後続計画の境界
次の独立計画で権限Rules、公開アプリのFirebase SDKセッション管理、Origin UI、管理者操作、個人付箋を含む移行契約をそれぞれ扱う。この計画だけで本番公開しない。Task 2 のインターフェース確定と本番 SDK の既存接続詳細は未完であり、実装前に明文化する。

## Task 2 実装記録（隔離サービス、2026-12-02）
- 確定した command: `{action:'approve-account',roomId,uid,personId,displayName}`。reactivate は不可。既存 createMessagingDeviceAdmin に任意の trusted readApprovedAccount({roomId,uid}) を追加し、結果の uid/roomId/personId/displayName/role/approved をすべて照合する。Admin SDK UserRecord の disabled=false、emailVerified=true、非空email、password provider を要求する。
- 既存 roster を書き換えず、既存 binding transaction を再利用する。既存匿名端末の binding を変更しない。同一入力の再試行は no-op。独立した本人確認済みの対応表が存在しない場合は拒否。名前だけで personId を決めない。
- 現行 CLI は approve-account を受理せず、既存 Firebase adapter も新しい readApprovedAccount を供給しない。本番接続は未実装であり、この工程では隔離した service contract のみ。
- ローカル Node 22 で対象サービス/既存テストの元 blob SHA 一致を確認。識別子の依存モジュールは取得した該当2関数をそのまま使用。元テスト7件成功、新規5件 RED、実装後12件 GREEN。全 clone は DNS 解決不能のため不可。Emulator 結合、Node 24 CI、独立レビューは未確認。
- **本番ゲート追加:** 正式アカウント用 adapter と実データの対応表は後続工程。アカウント承認と messaging binding の別ノード間の変更競合、失効と再登録を検証する。実行時にアカウントの承認・所属・personId をメッセージAPI/Rulesでも再照合する設計が必要。旧 approve-device CLI は信頼済み管理者専用で残るため、正式アカウント登録の迂回経路にならないよう本番前に統合・廃止条件を定める。実機、会話/添付/リアクションの移行回帰を未実施。本番 NO_GO。

## Task 3 実装記録（隔離プレビュー、2026-12-02）
- `test-harness/staged-auth-ui-v580/server.mjs` を直接修正。ログイン・再検証とも `inspectApprovedAccount` に接続し、架空ユーザーのみ emailVerified=true で seed。新規依存なし。
- GET /api/session は Cookie を変更しない。非同期本人照合後に同一の session object が Map に残っているか、有効期限内か、通信状態が有効かを再確認。ログアウト・切替・期限切れ中に開始済みの認証確認が古い本人を返す競合を防止。
- Node 22 の実 HTTP サーバーで Firebase SDK/通信だけを模擬したローカル検証: 元 server blob b5a292c8256becea433cfcc5e1d081d53e13e6f8 一致、修正前 1/7、修正後 7/7。実装済み test-only pause hook で再検証も 7/7。実 Firebase Emulator ではない。実サーバー用統合テストに未確認メール拒否・3種類の遅延競合を追加し、ブラウザ試験に旧応答による画面復活防止を追加。
- 公開 UI・既存認証デモの client API・本番 Rules・認証プロバイダ設定は変更しない。隔離 Cookie セッションは引き続き15分固定であり、本番 Web SDK の session/local persistence・トークン更新・失効時の全端末連携は後続工程。未確定ログアウトの再試行と複数タブで同時に行う認証変更要求の順序制御も本番設計で検証する。
- 全体 clone は DNS 解決不能。実 Emulator・Playwright CI・独立レビューは未確認。本番 NO_GO。

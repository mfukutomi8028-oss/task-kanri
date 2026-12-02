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

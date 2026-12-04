# 第3工程: 正式アカウントの信頼済み保存処理（部分実装）

2026-12-02 / base c1eaaa1dc9cf4edf22f23633fbcf4c94040e499d / 本番 NO_GO

## 実装
既存 security/room-promotion-request-v572.mjs の2つの候補書き込み処理（個人ToDoの共有タスク化、タスク編集）を直接強化。共通の verifiedIdentityV578 から passwordEmailVerified を要求し、失効確認付きの認証検証を維持。現在の room.internal.identities[uid].approved が boolean true の場合のみ既存 planner を実行。トランザクションの各試行と最終スナップショットで同じ承認判定を行う。従来の所属・役割・所有権・revision・冪等性・ACK喪失時の復旧は既存 planner のまま。候補のブラウザ直接書き込み拒否も維持。旧APIを併設しない。

## 検証
- Node 22.16.0、GitHubの元 writer と依存3ファイルのblob SHA照合済み。
- node --test test-harness/formal-room-write-authorization.test.mjs: RED 3/11、8件期待どおり失敗（未確認トークン、未承認、再試行時の承認撤回、承認撤回後のリプレイ）。GREEN 11/11。
- 実行は本物のwriter/plannerと模擬Auth・模擬RTDBトランザクション。実Firebase Emulatorではない。
- 既存のrequest/APIテストの合成認証fixtureを正式認証・サーバー承認に揃え、Admin SDK Emulatorシナリオにメール未確認・承認取消後の保存拒否と全体スナップショット不変を追加。
- リポジトリの直接cloneはDNSエラー。手元の部分取得環境で既存identityテストを試行: 9/10、1件はapp.js等の未取得によるENOENT。全体CI、実Emulator、独立レビューの結果は未確認。

## 残課題
個人ToDo/付箋等の直接作成・編集・削除、共有の他の保存コマンド、移行後スキーマ、本人確認・所属撤回の管理者手続き、既発行トークン失効の正式運用、メッセージ権限連動、公開UIの接続は未実装。Firebaseの署名済みIDトークンのクレームは発行時点の情報であり、メール確認の取消・Auth無効化とルーム承認撤回を連携させる必要がある。候補の読み取りRulesと信頼済み書き込みの全体設計・実本番Rulesの照合を終えるまでは本番へ適用しない。

# 第3工程: 正式アカウントのRTDB読み取り権限

2026-12-02 / base: 024ebab422f72c3496cc5eba9926a7944ae4f4b7 / 本番 NO_GO。

## 決定
既存の読み取り専用 security/database.rules.v577.candidate.json を直接強化し、同名の隔離 Emulator 構成とテスト:rules:v577 を再利用する。旧候補と新候補を並行運用しない。9か所の .read に auth.token.email_verified === true と auth.token.firebase.sign_in_provider === 'password' をAND条件として追加。従来のサーバー承認・ルーム所属・本人UID・ロール条件を保持する。全ての .write は false のまま。旧 rooms、未定義の個人付箋、親ノード、内部情報、操作履歴は許可しない。Firebase公式仕様: https://firebase.google.com/docs/reference/security/database/ 。

## 検証
- Node 22.16.0、元ファイルの Git blob SHA 1f45a283b4f635ebef09fcde941900daf5c78328 一致を確認。
- test-harness/formal-account-rules-contract.test.mjs を先に追加し、node --test で RED 2/4（共有・個人読み取りの正式認証条件不足）、修正後 GREEN 4/4。静的構造検査であり、Rules エンジン動作の代替ではない。
- 既存 test-harness/security-rules-v577.mjs を拡張。正式認証の合成クレームを用いた正例と、同じ承認済みUIDでも匿名・未確認メール・Google・custom・メール確認クレームなしを拒否する負例、承認されていない所属者、無効な役割、旧 rooms の実データ付き迂回拒否を追加。既存移行データ・役割・所有者・権限撤回・クライアント書き込み拒否テストを維持。
- GitHub Actions の既存 Authorization ジョブで npm run test:rules:v577 を実行する。ローカルは GitHub の DNS 解決不能、依存パッケージと Emulator 本体不在につき実エンジンの RED/GREEN、総合回帰、独立レビューは未実施。
- 既存公開 Rules、メッセージ Rules、公開クライアント、データ、Firebase Auth 設定への変更なし。

## 次のゲート
1. CI で実 Rules エンジンの結果を確認し、合成クレームだけでなく本物の Auth Emulator トークンを用いた接続を検証する。
2. 権限変更・停止・セッション失効は、Auth ユーザーの無効化やリフレッシュトークンの revoke だけで即時反映されると仮定しない。承認/所属のサーバー側撤回と既発行トークンの拒否、必要なら失効時刻による制御を検証する。既に取得済みのクライアントデータ消去はセッション管理と併用。
3. 共有編集/本人個人編集の許可、入力スキーマ・競合・移行時の保全・原子的更新・信頼済み writer の正式認証強制を別工程で実装。未定義の個人付箋等を安全に許可するには全データのスキーマ・所有者対応を確定する。
4. 本番メッセージの継続・正式UID紐付け・旧端末承認の移行と失効の整合を確認。実際に稼働中の Rules を取得し差分を監査するまで、候補を本番に適用しない。

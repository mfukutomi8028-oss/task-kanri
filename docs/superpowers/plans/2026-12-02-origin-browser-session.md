# Origin ブラウザ認証セッション候補 — 実装・接続計画

状態: 隔離候補 / 本番 NO_GO。前提: 既存の 2026-12-02-origin-account-auth-design.md と 2026-12-02-origin-account-auth-foundation.md。
対象: security/staged-browser-account-session.mjs, test-harness/staged-browser-account-session.test.mjs。

## 契約と範囲
- createStagedBrowserAccountSession({auth,sdk,readAccess,watchAccess,watchConnection,clearPrivateState}) は Auth インスタンスにつき一つ。実 Firebase SDK とホストへの接続は次のゲート。
- Firebase modular Auth の onIdTokenChanged / getIdTokenResult / setPersistence / signInWithEmailAndPassword / signOut を依存注入する。SESSION を既定、明示的な remember=true の場合のみ LOCAL。SDK 標準の異なるタブ間挙動を維持する。公式: https://firebase.google.com/docs/auth/web/auth-state-persistence?hl=ja
- readAccess({uid,roomId,token}) は新鮮なサーバー権限確認が必須。キャッシュのみの認可は禁止。watchAccess({uid,roomId},invalidate,error) は失効・権限変化を通知する。接続状態の監視も必須。ホストは locked 中に保護データの描画・取得・操作を停止する。clearPrivateState は同期的に購読・個人データ・表示状態を解放する契約。
- 本モジュールは UI 投影であり認可境界ではない。Firebase Rules とサーバーで独立した検証を必ず行う。既存匿名メッセージ認証、本番設定、公開資産は変更しない。

## 実装済み検証
- [x] 11件の初期 RED を確認、実装後 11/11。
- [x] 追加4件で 13/15（競合・cleanup の2件失敗）、修正後 15/15。
- [x] 追加2件で 15/17（SDK返却UID不一致・旧監視解除）、修正後 17/17。
- [x] Node 22.16.0 / node --test test-harness/staged-browser-account-session.test.mjs。
- [ ] 実 Firebase SDK / Auth・RTDB Emulator / Playwright で接続検証。単体テストは SDK と接続/権限アダプタのテストダブルを用いる。
- [ ] 全体回帰・独立レビュー。ローカルの git ls-remote は DNS エラー、完全 checkout 不可、npm test は package.json 不在で ENOENT。

## 残る本番ゲート（この候補を公開しない）
1. Rules と trusted service で正式 UID・承認・ルーム所属・役割・失効を強制。旧 rooms の迂回、匿名メッセージの段階移行、他人の個人情報、直接 REST/SDK 呼び出しを含む拒否テスト。
2. 実アクセスアダプタ、監視・更新エラー、タイムアウト、フォーカス/再接続時再検証。失効検証は SDK のトークン期限だけに依存しない。
3. ログアウト未確認フラグは現在コントローラー内のみ。リロード/プロセス再起動でも未確認ログアウトから自動復帰しないこと、別タブ/別端末での同時切替、SDK 初期化/遅延イベント、再認証などを本番ホストで検証する。signOut は端末全体のトークン失効を意味しない。
4. 実データ移行・バックアップ復元・メッセージ本人ID連携、実機、全体回帰、本番承認。

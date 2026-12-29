# テストの種類と追加のしかた

どのテストも、本番のFirebase・Supabase・実データには接続しません。合成データだけを使います。

| コマンド | 内容 | 置き場所 |
| --- | --- | --- |
| `npm run test:protocol` | 計算・保存の約束・公開するファイルの整合（画面なし、数十秒） | `test-harness/*.test.mjs` |
| `npm run test:ui` | 画面の操作と見た目（Chromium、端末内だけの保存） | `tests/*.spec.mjs` |
| `npm run test:firebase` | 保存規則、共同編集、ログイン（Firebase Emulator） | `tests/firebase-emulator-*.spec.mjs` と各 `*-emulator.mjs` |

どれも、上の場所へファイルを置くだけで対象になります。登録の一覧はありません。

- 画面の検査は `tests/helpers/local-mode.mjs`、Emulatorの検査は `tests/helpers/board-login.mjs` と `remote-board.mjs` を使います。
- Emulatorの検査は、1ファイルごとに別のプロセスで動きます。`demo-task-kanri` と `test-` で始まるボードだけを使い、本番の宛先への通信は遮断します。
- 検査は、画面に見える言葉と役割で要素を探します。ソースの書き方だけを固定する検査は足しません。

## CI

`.github/workflows/regression-checks.yml` が、変更の範囲に応じて必要な検査を選びます（`ci-scope-v590.mjs`）。範囲を絞れない変更では、すべてを実行します。最後の `regression` が成功したものだけをマージします。失敗した検査は `ci-failure-digest.mjs` が一覧にします。

## 公開するファイル

`build-pages-runtime-v382.mjs` が公開用の `.pages-runtime/` を作り、`pages-bundles.mjs` が画面の部品をまとめ、`pages-payload-fingerprint-v506.mjs` が内容のハッシュを記録します。ルートに JS・CSS を足したときは `release-manifest.js` へ登録します。登録がないファイルは、契約テストが不合格にします。

# Origin Ver.681 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In Chat where those execution facilities are unavailable, use the same test-first and review gates with GitHub CI.

**Goal:** 自由記述メッセージに任意の業務リンクを挿入できる、検索・並び替え・絞り込み・複数選択付きの共通選択画面を提供する。

**Architecture:** 既存 Origin view、draft owner、canonical board bridge、reference resolver、structured refs を再利用する。選択状態の純粋なデータ処理を分離し、本文リンクは認可済み参照の安全な位置表現を介して描画する。従来の日次報告と旧形式は保持する。

**Tech Stack:** ES modules, DOM, CSS, Node.js test harness, Playwright Chromium/WebKit, existing Firebase/Edge adapters.

**Spec:** docs/superpowers/specs/2026-12-01-origin-messaging-inline-business-links-design.md

## Global Constraints
- Ver.680 #1018と混在させない。公開・回帰完了後にmainを取り込み、競合解消と新規差分の確認を実施する。
- body 最大6000文字、refs 最大20件、参照は roomId/type/recordId のみ許可。
- 任意HTML、innerHTMLへの未信頼文字列、リンク先の任意指定、別ルーム参照は不可。
- 未承認・取消・削除・読み取り不可の参照は件名も本文も出さず「参照できない業務データ」を表示。
- 既存の添付・確認依頼・返信・編集・認可・メッセージ送信の制約を変更しない。
- 新規の課金や外部APIを導入しない。

## Review Focus
- 同一IDの異なる種類、日付・担当者欠損、完了済み／更新なしのレコードを誤選択しない。
- 権限の取得中・取消・削除・ルーム切替時に候補・件名・選択が漏れない。
- 選択順、フィルター、カーソル、IME、既存下書きの保持、20件/6000文字超過で本文を破壊しない。
- 参照の移動・削除・再送・編集・旧版読み込みで誤ったレコードを開かない。
- 320px幅、WebKit、タブ・絞り込み・挿入順変更・復帰時に操作不能や横溢れがない。

---

## Task 0: 契約とリリース境界
- [ ] Ver.680 main の統合、公開結果確認、base/head/diff記録。
- [ ] workspace-messaging-core.js の validateMessageInput / validateRoomMessageInput / projectMessagingMessage、workspace-messaging-refs.js、workspace-messaging-store.js、workspace-messaging-api.js と Edge/Firebase Rules の参照順序・同一ID・サイズ・認可を追跡。origin-modern-v372.js の readSnapshot/readMemos/canReadRecord で利用可能な正規化フィールドを確認し、日付・優先度がない場合の表示契約を記録する。
- [ ] 既存refsの配列順保証をテストで確認。順序不変が確認できない場合、位置コーデックの方式を決め直し、誤参照の可能性を排除してからTask 3へ進む。サーバー側の契約変更を必要とする場合は独立して審査する。

## Task 1: 業務データ選択のモデル
**Files:** Create workspace-messaging-reference-picker.js, test-harness/messaging-reference-picker.test.mjs. Inspect existing canonical board projection and workspace-messaging-refs.js.
**Interfaces:** projectPickerRow(item,ref,resolved) -> safe row or null (resolved.status must be available). filterSortPickerRows(rows,{type,query,assignee,status,period,sort},now) -> ordered row array. Key by JSON.stringify([type,recordId]); selection is ordered, independent of filters. Date semantics: task deadline / schedule start with period overlap as appropriate / memo update, all JST, no date not included in date filter. Unknown fields are not inferred.

- [ ] Add failing node:test cases: same recordId for task/memo retains distinct rows; missing update sorts after known, completed/unchanged remains included; assignee/title search; date interval and invalid date; ordered selection retained across kinds/filters; unavailable record never projects; max 20 distinct refs.
- [ ] Run node --test test-harness/messaging-reference-picker.test.mjs, require failures for missing contract rather than broken fixture.
- [ ] Implement pure helpers and test with literal expected sequences from hand-checked fixture. Don't store record text outside in-memory scoped view.
- [ ] Run node --test test-harness/messaging-reference-picker.test.mjs and npm run test:protocol, require exit 0. Commit.

## Task 2: 共通選択画面
**Files:** Modify origin-messaging.js chooseReferences and origin-messaging.css; test test-harness/messaging-preview/preview-fixture.js, tests/origin-messaging-preview.spec.mjs. Use Task 1 interfaces.
- [ ] Extend isolated fixture with old completed and unchanged tasks, future and past schedules, memo, distinct types with same ID, unavailable item, missing date and a high-volume set. Test search by name/assignee; default all; sort/status/date tabs; selection retained across tabs; reorder selected items and cancel leaves draft unchanged; no title before authorization; revoke while selection open; narrow width at 320/390 and keyboard. Assert visible choices and insertion order, not mocked calls alone.
- [ ] RED: npx playwright test tests/origin-messaging-preview.spec.mjs (Chromium, WebKit via repository CI). Verify new assertions fail on the existing picker.
- [ ] Replace chooseReferences directly with a common selector that uses existing resolver.resolve and shareRecord at commit, guards async results by conversation/draft epoch, uses bounded concurrency and paging without dropping candidates. Use type-specific options and a sticky selection footer; no persistent search terms or titles. Save harmless view preferences only if existing identity-scoped storage is available; reset on scope change otherwise.
- [ ] GREEN: repeat browser test; run npm run test:protocol. Commit. Existing attachment-only and sharing flows must remain compatible until Task 4 replaces insertion.

## Task 3: 本文内参照のコーデックと描画
**Files:** Create workspace-messaging-inline-refs.js, test-harness/messaging-inline-refs.test.mjs; modify origin-messaging.js renderMessage, origin-messaging.css, and release asset inventory/importmap for new modules.
**Interfaces:** encodeInlineBody(parts,refs) -> body string; decodeInlineBody(body,refs) -> array of plain text segments / validated reference-index segments; for legacy plain text, returns a single text segment and no consumed refs. Final marker grammar must be documented based on Task 0 contract. Invalid marker/out-of-bounds is inert, never a link. Unconsumed refs retain existing cards.
- [ ] Add failing tests for Japanese text + links at arbitrary positions, repeated reference, escaping marker lookalikes, exact round-trip, malformed markers, deletion and reordering, limits and legacy strings. Verify same ID across type cannot redirect. Assert encoded body contains no business title/HTML copied from ref.
- [ ] RED: node --test test-harness/messaging-inline-refs.test.mjs.
- [ ] Implement codec using existing body/refs validation. Enforce non-ambiguous version recognition, size limit and stable references, safe handling of malformed data. Use text nodes and refButton-like inline link bound to resolver.open, no arbitrary href, no cached business title in body. Preserve scroll, query and focus on return. Update search/quote/outgoing pending preview to display safe plain fallback and not expose raw markers when possible.
- [ ] GREEN: node --test test-harness/messaging-inline-refs.test.mjs; npm run test:protocol; browser test for authorized link and revoked record with no title. Commit.

## Task 4: 入力欄への任意位置挿入・編集
**Files:** Modify origin-messaging.js compose/input/edit/submit, workspace-messaging-store.js draft owner only if needed, origin-messaging.css, tests/origin-messaging-preview.spec.mjs and record-link/browser tests.
- [ ] RED browser tests: enter numbered multiline report with unrelated paragraph, insert two links at different positions, type after each, paste plain text/HTML as text, edit/delete link, preserve keyboard/IME and cursor, undo/cancel, switch conversations, send failure/retry, edit existing plain/card and inline messages, reply/attachment/confirmation coexist. Assert actual send/render/open/restore. Include full draft at 6000 and 20 links; reject extra content atomically.
- [ ] Implement one canonical composer model with text and atomic link segments, and safe display of authorized titles. Use a controlled DOM editor if needed for visible inline labels; do not accept raw pasted HTML or unvalidated nodes. Keep serialization as existing body/refs, editing and draft retention, idempotent send fingerprints, no temporary duplicate production textarea path. Avoid stealing focus during IME. Inserting a selection must revalidate refs and current draft identity, preserve caret, and not silently omit failed selections.
- [ ] GREEN browser tests; npm run test:protocol; verify existing undo/retry/attachments/confirmation and legacy data. Commit.

## Task 5: 日次報告・共有処理の共通化
**Files:** workspace-messaging-report.js, origin-messaging.js reportDialog and share, tests/origin-messaging-preview.spec.mjs, relevant existing report/record-link protocol tests.
- [ ] RED: freely write report not tied to tasks, use shared selector to insert unchanged past item, generate optional daily template without replacing existing draft unexpectedly, link to correct item, no automatic send. Existing daily report calculations stay correct; no data duplication, no loss of attachments.
- [ ] Use daily generator as optional draft/template action; integrate link insert codec and same picker/validation; preserve historical generated messages. For text containing business titles typed manually, treat as ordinary user text, but generated links must resolve names only under current permission. Verify existing report filters remain correct for auto-generation without restricting manual choice.
- [ ] GREEN: targeted browser + protocol, commit.

## Task 6: リリース判定
- [ ] Re-read spec vs diff, check only scoped files; independent code review where available, otherwise disclose direct review. Remove superseded picker and unused styles/event handlers.
- [ ] Synchronize index.html cache tags, release-manifest.js inventory/version, patch-responsibilities.json baseline, release-notes.md; version depends on actual latest main.
- [ ] Execute npm run test:protocol, npm run test:ui, required Firebase and authorization gate (repo CI); confirm exact SHA and all required jobs. Inspect actual Chromium/WebKit logs. No production data or identity changes.
- [ ] Merge only after green, verify deployed exact assets and post-merge regression. Real PC/iPhone checks remain separate; never report them as done without evidence.


---

## 2026-12-02 公開候補の検証記録

実装検証対象: `744a528accf6221c217141a32b9a3cefe048fada`、比較元 `7a9cca3f77a8c0ae9b448fd9dd0c30d7aa37de56` (Ver.680)。PR #1019 の検査用マージコミット `cc71bfe2a5872161a73241921bf1bf80c8a96533` と実装検証対象の tree は同一 (`00ebc53791d46b055903f2beff7d286a35eab58d`)。回帰 run 46723472353 の全10ジョブが成功。

| 項目 | 確認結果 |
| --- | --- |
| Protocol | 1570/1570、補助24/24・32/32 |
| Chromium/WebKit メッセージ | 128/128（再試行なし） |
| 全体ブラウザ | 1319/1319（68件スキップ） |
| Firebase・認可・総合 | 成功 |
| 任意位置挿入・編集・日次報告・従来添付 | 実装済み、回帰合格 |
| 125件の候補、担当者範囲・選択順・狭幅 | 回帰合格 |
| 選択確定時の権限失効・受信リンクのクリック時再認可 | 回帰合格 |
| リンクを含む送信失敗・通信断・再接続・再試行 | 回帰合格 |
| リリース資産 | index/importmap、manifest、patch inventoryの版番号681。新規3モジュールを配信資産に登録済み |
| 差分範囲 | メッセージUI・関連モジュール・正規化メタデータ・テスト・リリース文書のみ。サーバー側認可、Rules、Edge、実データの変更なし |

残る制約: 独立レビュアーを起動できないため直接レビューで確認。実機のIME・タッチは未実施。表示設定は同一利用者の同一マウント中のみ保持し、端末永続化は行わない。権限失効は再確認時に表示へ反映し、常時の即時監視ではない。旧クライアントは本文内形式を平文表示する可能性があり、更新を案内する。全体ブラウザの68件はCIのスキップであり合格件数に含めない。

この記録とリリースノートの確定後、最終候補SHAに対して必須検査を再実行する。mainへの統合、Pagesの実配信資産検査、公開後回帰は、実際の結果を確認してから完了と記録する。元の工程チェックリストは計画時の内容として保持し、実行証跡は本節とPRの履歴を正とする。

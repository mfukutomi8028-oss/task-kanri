# Origin Ver.682 Message Formatting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. In Chat use test-first and GitHub CI gates. Steps use checkbox syntax.

**Goal:** 日次報告自動生成を廃止し、既存の本文内業務リンクと共存する一般的なメール型書式編集を提供する。
**Architecture:** 単一編集モデルと既存body/refsを拡張。許可済み書式状態のみ保存し、受信/入力で安全なDOMへ投影。
**Tech Stack:** ES modules, DOM/CSS, Node test, Playwright Chromium/WebKit, existing Firebase/Edge.
**Spec:** docs/superpowers/specs/2026-12-02-origin-messaging-formatting-design.md

## Global Constraints
- 起点 Ver.681 main b1d49f2c90aa1b346657888b960b9bd5610a8f70。既存の公開後検査と新PRを混同しない。
- body最大6000、refs最大20。同一ルームの参照以外禁止。任意HTML/任意CSS/外部URLの書式化禁止。既存の認可・送信再試行・過去のメッセージ維持。
- 新規外部依存なし。不要コードは同一改修で削除。mainは最終候補全必須CI合格まで変更しない。

## Review Focus
- 未承認参照の表示漏れ、マーカー偽装、書式状態の誤継承、IME中の下書き消失、絵文字分割、旧形式、書式付き送信再試行。各段階で対象テストを追加。

## Task 1: 日次報告撤去
- [ ] 追加ブラウザテスト: 過去の形式1報告は表示・参照可能、日次報告ボタンなし、手動業務リンクと自由記述を送信できる。
- [ ] REDを確認。origin-messaging.js のボタン、reportDialog、import/イベント、origin-messaging.css のreport専用スタイルを削除。
- [ ] workspace-messaging-report.js からbuildDailyReportとその専用処理を除去。prepareBusinessDraftFromMessageは維持（適切なファイル名へ移行、importmap/manifest/参照も整理）。専用生成テストは削除、業務作成テストは維持。
- [ ] 旧日次報告UIテストを削除/新契約に置換、他の権限テストは維持。node test / browser gate。

## Task 2: 書式コーデック・範囲操作
- [ ] test-harness/messaging-inline-refs.test.mjs に形式2 round-trip・旧形式・複合書式・許可外書式・上限・範囲・参照保護を追加、RED。
- [ ] workspace-messaging-inline-refs.js を拡張。partsのtextに任意marks、flags 1/2/4/8、色/サイズ/fontの許可値。encodeInlineBody/decodeInlineBody/readInlineDraft/serializeInlineDraft/replaceInlineDraftRange を維持、formatInlineDraftRange(draft,{start,end,patch},roomId) -> {draft,payload}。patchはflags/removeFlag、color/size/font（nullで解除）、clear。参照は不可分、書式変更対象はtextのみ。既存previewは文字だけ投影。
- [ ] GREEN全Protocol、上限/旧形式を確認。

## Task 3: 書式投影と編集
- [ ] ブラウザRED: 選択した文字の太字・色・サイズ・下線、送信/編集/再送/引用、業務リンク混在、IME/Undo。
- [ ] workspace-messaging-inline-editor.js で検証済みテキスト区間のDOM投影、既知のノードのみから書式を読み、選択境界・書式付きIME入力を保持。origin-messaging.js renderMessageを同じ安全な投影に接続。受信側と入力側の書式スタイルを共通化。
- [ ] compact toolbarとキーボード、折り畳み、標準色への復帰。PC/320px/WebKit/dark。GREEN。

## Task 4: リスト・絵文字
- [ ] RED: 番号/点、Enter継続/空行終了、複数行選択、字下げ・番号整合、絵文字カーソル挿入と削除/貼付。
- [ ] 既存の原子的な範囲編集を利用。行頭の番号/点は平文にも残る方式を優先し、配置が必要な場合は検証済みの段落情報として実装。絵文字はUnicodeとして保存、端末依存の画像/URLなし。
- [ ] GREEN両エンジン、既存機能も検証。

## Task 5: リリース
- [ ] 仕様突合、不要処理/参照の確認、直接または独立レビュー。release-manifest.js/index.html/patch-responsibilities.json/release-notes.mdを682へ同期。
- [ ] 最終SHAの全必須CI、マージtree一致、Pagesと公開後回帰。実機未検証は明記。

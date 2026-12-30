# Origin — Design system and quality contract

Scope: Origin only (product name: Matoria). Baseline Ver.667; first improvement wave Ver.669 (initial candidate Ver.668), 2026-11-24. Origin is the only everyday display since Ver.687; the previous display (Classic) was removed in Ver.811, and a failed load shows a retry message instead. Its last source is in Git at Ver.809.

## 製品名とアイコン（Matoria）

- 利用者に見える製品名は「Matoria」（読みはマトリア）だけ。「業務管理ボード」「Matomia」「Origin」は画面・通知・印刷物・書き出しファイルに出さない。「Origin」は通常の画面を指す内部の呼び名。
- 「ボード」は、ルームごとの作業場所とカード表示を指す言葉として今までどおり使う。
- アイコンの正本は `assets/matoria-icon.svg`。小文字の m の3本の脚がボードの3つの列、黄色い点が片づいた仕事。地の色は #2a3bb7、点は #ffc53d。表示の色（テーマ）を変えてもアイコンの色は変えない。

## Product direction

Daily work, not a marketing landing page. Prioritize finding the next task, checking a schedule, entering a ToDo and returning to work. Keep the restrained neutral surfaces, indigo accent, Japanese-first typography, existing icon language, dark/custom themes, and distinct paper treatment of personal sticky notes. Do not introduce ornamental dashboards, marketing hero sections, speculative statistics or duplicate workflows.

## Visual and interaction rules

- One Japanese `h1` per workspace; use a short explanation only when useful. Record counts and secondary actions must not compete with the title. Prefer the existing shared `head()` renderer.
- Reuse semantic host-scoped CSS tokens (`--paper`, `--bg`, `--ink`, `--ink-soft`, `--muted`, `--line`, `--accent`, `--on-accent`, `--warn`, `--red`, `--blue`), rather than copying color literals. Preserve the existing theme mechanism. Normal text targets at least 4.5:1 contrast, including state text on its paired background. Keep meaningful text/icon states in addition to color.
- Preserve the existing Japanese font fallbacks. Favor 25–30px page titles, 13px secondary labels and tabular numerals for counts. Keep established body/input sizes and allow long Japanese titles to wrap.
- One solid accent treatment for page-local create actions, with a 44px minimum height. Keep global create, cancel and secondary actions semantically distinct. Ensure visible immediate keyboard focus, disabled affordance, and accessible names.
- Task command hierarchy: search and view switch first, then grouping and sort controls; DOM focus order follows reading order. Preserve mobile progressive disclosure, existing filter state and all action IDs. No new stored preferences or data formats.
- Motion is short feedback, not decoration: no hover lift for local primary actions; prefer opacity/transform, immediately visible focus, honor reduced motion. Sticky drag and resize must follow the pointer; Shift snapping stays unchanged.
- Keep fixed dialogs inside the viewport without causing horizontal overflow; verify 320/390/768/1280/1366/1920px where practical, light/dark, keyboard, long text, empty/full data and 200% zoom. Aim for usable 44px targets on mobile.
- Keep existing route, action, form, focus/scroll recovery and canonical bridge contracts. Never change Firebase, auth, authorization, database schemas or unrelated display modes as part of a visual polish. Directly edit the owning code; remove superseded styles rather than layering overrides.

## Screen-specific depth (first wave)

| Surface | Depth | Decision |
|---|---|---|
| Shared header/navigation | Polish | Simplify headings and actions; preserve all six destinations and memo submenu behavior. |
| Today | Polish | Preserve priority work, schedule, ToDo and date selection; align shared heading. |
| Tasks | Redesign (command region only) | Separate search/view selection from sorting/grouping; preserve list, board, timeline and all controls. |
| ToDo | Polish | Shared heading and layout-independent progress motion. |
| Schedule | Polish | Shared heading, create action and control-state consistency; retain calendars and selected date. |
| Business memo | Polish | Shared heading, create action, semantic paper colors and focus. |
| Personal sticky | Polish | Dialog width/disabled state only; keep canvas, layout, Shift gestures and save behavior. |
| Search, other tools, details, inbox | Polish | Shared heading and specific focus/overflow/disabled fixes; preserve operation paths. |

No whole-screen restyle is justified by the first source pass. Further redesign requires evidence from actual rendered screens and prioritization of real usage friction.

## Verification and limitations

The app is generated in a Shadow DOM. The Hallmark static comparison extracts embedded stylesheet strings via the TypeScript AST, with app scope; this is not a full page audit. Before: 216 FAIL / 838 REFLEX / 17 WARN. After: 176 / 825 / 17. Gate 48 includes host-scoped tokens the scanner does not recognize, and app-specific spacing findings require review. Do not interpret the counts as an accessibility score or waive every remaining issue. Native rendered Hallmark checks are incomplete; synthetic Playwright comparisons and a representative manual visual review are now available (see audit report). Use synthetic offline rooms for Playwright and never capture production information. See docs/ORIGIN_HALLMARK_AUDIT_V668.md for evidence, test status and next gate.

## Integration follow-up

PR #1005 was merged first as Ver.668. The Hallmark candidate is therefore Ver.669, reconciled against that main commit. Preserve create-menu keyboard disclosure, search-all focus restoration, accurate current/selected-week counts, and their original regression tests. Progress fill uses `transition:none!important` in reduced-motion mode because the pre-existing universal rule sets a 0.01ms duration with `!important`. Keep the original browser assertion; no weakening of the accessibility gate.

## Interaction continuity (PR #1007)

- Escape dismisses the desktop memo chooser even when opened by hover; keyboard entry and pointer re-entry remain available.
- Re-rendering restores the exact date control and notification identity, not merely a common action or task ID. Search Enter respects the explicit completed-history opt-in.
- Today and Schedule use the same current-week helper. The explicit all-tasks shortcut clears search/status restrictions while ordinary navigation restores them; focus the task heading and keep the layout preference.
- Integrate these behaviors into the existing owner functions. Do not change persistence or duplicate navigation handlers. Retain the original six tests and Hallmark assertions.

## Direct note editing (Ver.672)

- Business memo and personal sticky notes use the same direct rich-text editor. Selected text changes in place; never show a second preview or hide formatting when typing. Keep all seven existing formatting commands (bold, italic, underline, strike, color, size, clear) and 44px controls. Keep the complete toolbar in the sticky expanded editor; the compact card remains editable and transfers its current selection when expanded.
- Canonical plain text and validated range metadata remain the storage and search contract. The backing textarea is a hidden form/constraint owner only; visible contenteditable has an accessible multiline textbox name and invalid-state/focus mapping. Never persist or render arbitrary HTML. Clipboard text is plain, input limits and IME composition boundaries are preserved, undo/redo restores text and formatting, and the caret remains visible in a scrolling field.
- Preserve per-note revision checks, pending-save handling and all canvas layout operations. Test formatting and typing in the same field, selection, reload, conflict, clipboard, mobile controls, and existing views before release.

## Note formatting visibility and selection (Ver.673)

- Origin may disable synthetic faces for its interface typography, but Japanese italic must remain visible in note text. Scope synthetic style/weight to explicit italic marks in the editable note, memo preview card and reader; specify underline and strike decorations on their semantic marks. Check the rendered CSS and the persisted metadata, not just element presence.
- Keep the text range when opening a toolbar control, even if the native selection collapses during focus transfer. Mouse button activation should not blur the editor; native select and keyboard activation remain available. Restore the saved range after focus events have settled. Genuine new text selection must supersede the toolbar snapshot. Keep the single shared editor and all existing storage contracts.

## Origin note formatting discoverability and heading sizes (planned Ver.674)

- Keep one shared direct editor. Label the centered expanded-edit action "書式" without losing its original icon, keyboard operation, or selection transfer; avoid inserting a permanent full toolbar in every small sticky card.
- Preserve existing size keys and multipliers and add xlarge (150%), xxlarge (175%), huge (200%), display (250%); the metadata stays bounded. Users see explicit percentages. Older cached builds may not understand new keys, so synchronize the release identifier and retain the established plain-text fallback.
- Do not include non-selectable field-title options. Put "文字色" and "文字サイズ" outside the native selects; reflect uniform selected styles, with no selected option and an external mixed-state indication for mixed ranges.
- Group common commands and choices on the same toolbar. Integrate the toolbar into the sticky paper surface with a subtle divider rather than a detached floating white panel; use Origin tokens in memo context and readable light-paper colors in sticky context even in dark mode. Keep 44px controls, focus, selection, and autosave. Verify real selected ranges, mixed/default styles, persisted heading size and colors, 320/1366px geometry and existing regressions.

## 画面の役割と言葉（Ver.713）

同じ機能には同じ名前と同じ部品を使う。画面を足すとき、文言を書くときは、この表に合わせる。

| 画面 | 目的 | 置かないもの |
| --- | --- | --- |
| タスク | すべてのプロジェクトを合わせて、毎日の作業を進める | 計画の設定、資料 |
| プロジェクト一覧 | 計画どうしの進み具合を比べる | タスクの一覧・ボード・ガントチャート |
| 1つのプロジェクト | その計画の進み具合、タスク、日程、資料を見る | ほかの計画のタスク |

- 表示の切り替えは、どちらの画面でも「一覧・ボード・ガントチャート」の順に並べる。ボードは `originBoardMarkup`、ガントチャートは `origin-projects.js` の `chart` だけで描き、画面ごとに作り分けない。
- 複数選択は `selectedBulk`、まとめての変更は `origin-bulk-edit.js` に1つだけ置く。
- ページの見出しは、メニューの名前と同じにする（「今日」は日付、「メモ」は業務メモ・個人付箋を出す）。

| 使う言葉 | 使わない言葉 |
| --- | --- |
| 期限超過 | 期限切れ（招待リンクの期限を除く） |
| 担当未設定 | 担当者なし、担当なし |
| 期限なし | 期限が未定 |
| 今日まで | 今日が期限 |
| テンプレート | ひな形 |
| ToDo | 個人ToDo |
| メンバー（ボードの参加者） | 利用者（いま操作している本人を指すときだけ使う） |
| やめる | キャンセル |
| 進行中（完了・予約を除いたもの） | 未完了と混ぜない |

見出しの上に、意味を足さない英語の飾り文字を置かない。

## 企業と部署の言葉（Ver.800）

| 使う言葉 | 意味 | 使わない言葉 |
| --- | --- | --- |
| 企業 | 契約の単位。1つの企業に1つのルーム | 組織、スペース、別のボード |
| 全社 | 企業の全員が使う場所 | 共通、一般 |
| 部署 | 選んだ人だけが使う場所 | チーム、別の部署のボード |
| 限定プロジェクト | 部署や全社の中で、さらに見る人を絞ったプロジェクト | 非公開、秘密 |
| 管理者ボード | Matoria全体の管理者だけが使う、全企業の管理画面 | サイト管理 |
| 企業の管理者／部署の管理者 | 企業の人と部署を管理する人／その部署の人を決める人 | ルームの管理者 |
| 2段階認証 | パスワードの後に、認証アプリの6桁のコードも確かめるログイン | 多要素認証、MFA |
| 会社のMicrosoftアカウント | 会社で使っているMicrosoft 365のIDでのログイン。パスワードのログインと並べて選べる | SSO、シングルサインオン、外部ID連携 |
| 名簿 | 企業の人の一覧。役職、内線、担当業務から探す | 社員一覧、アドレス帳 |
| 不在／代理 | 休みなどで仕事ができない期間／その間、申請を代わりに確認する人 | 休暇設定、委任 |
| 期限（権限） | 部署を使える最後の日 | 有効期間、失効日 |
| 異動の予約 | 決めた日に、部署ごとの権限を切り替える予約 | 権限のスケジュール |
| ひな形（部署） | 新しい部署へ写す、書式や表示の設定。タスクなどの中身は写さない | テンプレート、複製 |
| 予約 | 会議室と備品を、時間を決めて押さえること | 施設予約、スペース |
| 当番表／交代 | 決まった間隔で回す役割の表／その回を代わってもらうこと | シフト、ローテーション |
| 会議の記録／宿題 | 議題と決まったこと／会議で決まった、だれかがすること | 議事録、アクションアイテム |
| 台帳 | 機器・備品と契約の一覧 | 資産管理、インベントリ |
| 返事の目安 | 受付に届いてから返事をするまでの営業日の数 | SLA、応答時間 |
| 自動のきまり | 「いつ、だれに知らせる」を決めておくもの | 自動化ルール、トリガー |
| 使う機能 | 企業で使う機能の選択 | 機能フラグ、モジュール |
| お知らせ専用（会話） | 管理者だけが書き込み、ほかの人は読む会話 | アナウンスチャンネル、読み取り専用 |
| すべての会話から探す | 入っている会話の本文を、期間を決めてまとめて探す | 全文検索、横断検索 |
| 会話の保存期間 | 過ぎたメッセージと添付を自動で消すまでの長さ。企業で1つ | リテンション、保持ポリシー |
| もう一度ログインするまでの日数 | ログインしてからこの日数がたつと、パスワードをもう一度入れる。企業で1つ | セッション有効期限 |
| 書き出せる人 | CSV・印刷・控えを取り出せる人。全員、編集者と管理者、管理者だけ | エクスポート権限 |
| 保存の前に確かめる番号 | 患者番号などの桁数、電話番号、メールアドレス、マイナンバーやカードの番号。端末の中だけで判定する | DLP、機密情報検知 |
| 本人のデータの開示と削除 | 求められたときに、その人の記録を集めて渡し、その人だけの記録を消す | 個人データエクスポート、GDPR対応 |
| 完了したタスクの保存期間 | 過ぎたタスクを集めて見せる年数。自動では消さず、管理者がごみ箱へ移す | アーカイブ、リテンション |
| プラン | 人数、部署数、使える機能の組に付けた名前。管理者ボードで作り、企業へ値を写す | 料金表、エディション |
| 企業のロゴと色 | 全員の画面の左上に出す、企業の印。画面のカラー（個人の設定）とは別 | ブランド、テーマ |
| 変わったこと | 新しい版の内容を、使う人の言葉で書いた知らせ。企業からの「お知らせ」とは別 | リリースノート、更新履歴 |
| 週報 | 場所ごとに、週に1つ残す報告。下書きはタスクから作る | ウィークリーレポート |
| 利用者の管理 | 企業の管理者が、人・招待・きまりを扱う画面。自分の設定は「アカウント」 | メンバー管理、管理者設定 |
| 会社全体の控え | 全社とすべての部署を1つにまとめた控え。1か所だけの控えは「控え」 | フルバックアップ |
| 社外の人 | 企業のメンバーではなく、1つの部署か限定プロジェクトだけを、決めた日まで使う人 | ゲスト、外部ユーザー |
| 運営者に見てもらう／代理確認 | 企業の管理者が許した場所を、決めた時間だけ運営者が読むこと。企業の画面では前、管理者ボードでは後の言い方 | 代理ログイン、なりすまし |
| 端末を外す | ログインしている端末を、もう一度ログインするまで使えなくする | 強制ログアウト、セッションの切断 |

- 場所の切り替えは左メニューの一番上だけに置く。部署を開いても、画面の並びと名前は同じにする。
- 開いている部署の名前は、どの画面でも上の帯に出す（スマホは題名の下）。探して見つからないときは、探した部署の名前を添える。
- 部署の中身を隠すことは、画面ではなくデータの置き場所とRulesで守る。

## パソコンの画面（Ver.822）

幅771px以上の決まり。枠の書式は `origin-desk.js` にまとめる。

- **紙は1枚**：道具（上の帯・左メニュー）は背景の色に沈め、仕事の内容だけを白い面に載せる。面の中で箱を重ねない。まとまりは余白と1本の線で分け、箱は、動かせるカードや表のように枠に意味があるときだけ使う。
- **左メニュー**：選んでいる行だけを白く持ち上げる。折りたたみは、押したときだけ変わり、端末ごとに覚える。幅1199px以下では、はじめから細い帯。
- **上の操作は2段まで**：1段目＝見せ方（表示の切り替え・検索・並び・まとめ方）、2段目＝絞り込み。使えないとき・意味のないときの操作は出さない。
- **1件の行**：同じことを2回書かない。状態は選択欄だけで示し、札は期限超過・今日まで・予約など注意が要るものだけにする。編集のような補助の操作は、行に触れたときかキーボードで移ったときに見せる。
- **完了の丸**：件名の左の丸＝完了、四角＝選ぶ。今日の画面はスマホと同じ丸を使う。1回押すだけで完了にし、途中で何もたずねない。理由とメモは、完了したあとの詳細で付ける。
- **浮く操作**：複数選択の帯は画面の下に浮かせ、出し入れで一覧を動かさない。見た目は `--glass-*`。
- **確かめる幅**：771・1024・1200・1440・1920px。検査は `tests/origin-desk-v822.spec.mjs`。

## スマホの画面（Ver.818）

幅770px以下は、パソコンの縮小ではなく、スマホ用の画面として作る。境目は `(max-width:770px)`、判定は `WorkBoardOriginPhone.isPhone()` だけを使う。

- **書く場所**：スマホの書式と指の操作は `origin-phone.js` にだけ書く。ほかのファイルの `@media(max-width:770px)` に足して重ねない。1件の行は `originPhoneTaskRow`、操作の一覧は `originPhoneMenu`。
- **行き先**：下のタブは 今日・タスク・ToDo・予定・メニュー。ほかの画面と設定は「メニュー」に置く。追加は、下のタブと同じ段の右端にある「＋」。
- **下のタブ（Ver.821）**：画面の端から離して浮かせた、ガラスの帯。押すほかに、帯の上をなぞって離した所を開ける（帯の外で離したら何もしない）。下へ24px送ると低くなって名前を隠し、上へ送る・いちばん上・画面の切り替えで戻る。低くしても5つとも押せて、読み上げの名前は残す。
- **ガラス（Ver.821）**：透けるのは、本文の上に重なる操作だけ（上下の帯、追加の一覧の後ろ）。一覧・詳細・入力の面には使わず、ガラスの上にガラスを重ねない。色とぼかしは `origin-glass.js` の `--glass-*` だけで決める。設定の「重なる部分」と、端末の「透明度を下げる」「コントラストを上げる」で、透けない見た目になる。ぼかし（backdrop-filter）は中の `position:fixed` の基準を変えるため、`.header` 自身には付けず `::before` に付ける。
- **タスクの上部（Ver.821）**：1段目は表示の切り替え・虫めがね・条件、2段目は絞り込み。検索欄は虫めがねで開き、閉じると検索語も消す。件数の段は、絞っているときと選んでいるときだけ出す。
- **1件の行**：左の丸＝完了、件名＝詳細、右の「…」＝そのほかの操作。行にボタンを並べない。
- **指の操作**：右へなぞる＝完了、左へなぞる＝期限（ToDoは「あとで」）、長押し＝操作の一覧（ボードでは運ぶ）、面の上の方を下へ引く＝閉じる、予定を左右になぞる＝前後へ移る。どれも、同じことができるボタンを必ず用意する。意味を画面ごとに変えない。
- **戻せること**：完了と期限の変更は確認をはさまず、すぐ反映して「元に戻す」を出す。削除など戻せない操作だけ確認する。完了メモはたずねず、完了したあとの詳細で書く。
- **文字と大きさ**：件名16px以上、補足14px以上、押すところ44px以上。補足は1行に収め、期限を先頭に置く。
- **動き**：触った場所から始め、0.3秒以内で終える（完了の丸だけ約0.5秒）。`prefers-reduced-motion` では出さない。
- **キーボード**：文字を打つ以外の操作の後に、検索欄や入力欄へカーソルを移さない（画面のキーボードが開くため）。
- **入力中の面（Ver.819）**：iPhoneはキーボードが出ても画面の大きさを変えず、見えている範囲（visualViewport）だけを縮める。面の下端は `--phone-gap`、高さの上限は `--phone-visible` で決め、`100dvh` だけに頼らない。測るのは `origin-phone.js` の `syncKeyboard` だけ。
- **日付（Ver.819）**：端末の日付の欄を、見た目の上に透明で全面に重ねる。`showPicker()` などの命令はiPhoneで働かないため、触れる端末では使わない。
- **作成と編集（Ver.820）**：「書く欄（件名と本文）」「1行に1つの項目」「くわしく入力」の順。並びは `origin-phone.js` の `FORMS` だけで決め、欄そのものはパソコンと同じものを使う。欄の名前は薄い文字で済ませず、いつも見せる。「くわしく入力」に値があれば、開いて出す。新規では「やめる」を出さず、右上の「×」で閉じる。削除は、すべて送ったいちばん下に置く。
- **詳細（Ver.820）**：下のボタンは「編集する」「完了にする」「…」の3つ。ほかの操作は「…」に入れ、外を押すと閉じる。「前へ・次へ」は読み終わった所に置く。書式の道具とコメントの項目は、書いている間だけ出す。
- **予定の日付（Ver.820）**：期間の文字を押すと日付を選べる。何も入っていない日は1行に詰める。
- **確かめる幅**：320・390・768px、横向き、明るい・暗い、文字の大きさ「特大」。指の操作は `tests/origin-phone-v818.spec.mjs`、キーボードと日付は `tests/origin-phone-keyboard-v819.spec.mjs`、作成・編集・詳細は `tests/origin-phone-forms-v820.spec.mjs`、下のタブと検索は `tests/origin-phone-glass-v821.spec.mjs`。画面全体を縮める検査だけでは、iPhoneのキーボードは確かめられない。

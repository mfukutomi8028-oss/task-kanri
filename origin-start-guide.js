// 「はじめかた」の画面。使い始めの手順と、仕事の種類に合わせたテンプレート。
// 手順の済み・未は、実際のデータから判定する（押しただけで済みにはしない）。
(function installOriginStartGuide(root) {
  'use strict';
  const core = root.WorkBoardProjectCore, templates = root.WorkBoardProjectTemplates;
  if (!core || !templates || root.WorkBoardOriginStartGuide) return;

  // tasks の1行は「件名|分類|開始（営業日）|日数|予定時間|チェック項目（；区切り）」。区切りごとにマイルストーンへ入る。
  const TEMPLATES = Object.freeze([
    { id: 'it', field: '情報システム', name: 'システムの導入・入れ替え', color: 'indigo', description: '要件の整理から切り替え後の確認まで。',
      stages: [['準備', ['現状と困りごとを整理する|導入準備|0|3|6|利用部門への聞き取り；現行の契約と費用；連携しているシステム', '必要な条件をまとめる|導入準備|3|3|8|必須の条件；希望の条件；セキュリティの条件', '候補の比較と見積もり|業者対応|6|5|6|見積もりの依頼；比較表の作成；デモの確認']],
        ['構築', ['導入計画と体制を決める|導入準備|11|2|4|連絡先；役割分担；切り戻しの条件', '設定と動作の確認|設定|13|7|20|初期設定；アクセス権限；バックアップと復元の確認', '利用者向け手順書を作る|設定|17|4|8|']],
        ['切り替え', ['利用者への案内と説明会|運用|21|3|6|日時の案内；手順書の配布', '本番へ切り替える|運用|24|1|8|事前バックアップ；切り替え；動作確認', '切り替え後の確認と改善|運用|25|5|6|問い合わせの集計；未解決の確認']]] },
    { id: 'care', field: '医療・介護', name: '業務改善・委員会活動', color: 'teal', description: '課題の整理、試行、定着まで。個人を特定できる情報は書かないでください。',
      stages: [['課題の整理', ['現状の業務の流れを書き出す|業務改善|0|4|4|担当部署；所要時間；困っている点', '目標と確かめ方を決める|業務改善|4|2|2|', '関係部署へ相談する|会議|6|3|3|']],
        ['試行', ['新しい手順の案を作る|手順書|9|4|6|安全面の確認；例外のときの対応', '一部の部署で試す|業務改善|13|10|8|開始の案内；気づきの記録', '試行の結果をまとめる|業務改善|23|3|4|']],
        ['定着', ['手順書を確定して周知する|手順書|26|4|4|承認；掲示・配布；古い手順書の回収', '研修を行う|研修|28|3|4|', '1か月後に実施状況を確認する|業務改善|46|3|3|']]] },
    { id: 'web', field: '制作・デザイン', name: 'Webサイトの制作', color: 'purple', description: '打ち合わせから公開後の確認まで。',
      stages: [['企画', ['目的と対象の聞き取り|打ち合わせ|0|2|4|目的；対象の人；参考サイト', 'ページ構成を決める|企画|2|3|6|', '原稿と写真の依頼|企画|5|7|3|原稿の締め切り；写真の使用許可']],
        ['制作', ['デザイン案を作る|デザイン|5|6|16|トップ；下層ページ；スマートフォン', 'デザインの確認と修正|デザイン|11|3|6|', 'ページを組み立てる|制作|14|8|24|表示速度；読みやすさ；問い合わせフォーム']],
        ['公開', ['表示と動作の確認|確認|22|3|6|リンク切れ；誤字；各ブラウザ', '公開する|確認|25|1|2|旧サイトの控え；公開；検索登録', '公開後の確認と引き渡し|確認|26|3|3|']]] },
    { id: 'construction', field: '建設・設備', name: '工事・設備の更新', color: 'orange', description: '現地調査から引き渡しまで。',
      stages: [['着工前', ['現地調査|現場|0|2|6|寸法；搬入経路；停電・断水の要否', '見積もりと契約|見積・契約|2|6|6|', '工程表と安全計画を作る|安全|8|3|6|近隣への案内；緊急連絡先', '資材を手配する|資材|8|8|4|']],
        ['施工', ['養生と搬入|現場|16|1|8|', '施工|現場|17|8|64|朝礼；危険箇所の確認；日報', '中間の確認|検査|21|1|3|写真の記録']],
        ['引き渡し', ['完了検査と手直し|検査|25|3|8|', '取扱説明と引き渡し|検査|28|1|3|図面；保証書；鍵', '請求と書類の整理|見積・契約|29|2|3|']]] },
    { id: 'shop', field: '小売・飲食', name: '新商品・新メニューの発売', color: 'rose', description: '企画から発売後の振り返りまで。',
      stages: [['企画', ['商品の案と目標を決める|企画|0|3|4|対象のお客さま；価格；目標数', '試作と試食・確認|商品|3|6|10|原価；表示に必要な項目', '仕入れ先と数量を決める|仕入れ|9|3|4|']],
        ['発売準備', ['告知物を作る|販促|12|5|8|店頭表示；SNS；チラシ', 'スタッフへ説明する|店舗|17|2|3|作り方・売り場；よくある質問', '在庫と売り場を整える|店舗|19|2|6|']],
        ['発売後', ['発売日の対応|店舗|21|1|8|', '売れ行きを確認して調整する|販促|22|5|4|', '振り返りをまとめる|企画|31|2|2|']]] },
    { id: 'office', field: '総務・人事', name: '入社の受け入れ', color: 'green', description: '入社前の準備から1か月後の面談まで。',
      stages: [['入社前', ['必要な書類を案内する|手続き|0|2|1|契約書；振込先；扶養の確認', '机・パソコン・入館証を用意する|備品|1|5|3|', 'アカウントを用意する|備品|3|3|2|メール；業務システム；権限の確認', '初日の予定を決める|研修|5|2|1|']],
        ['入社週', ['初日の案内|研修|10|1|4|各部署への紹介；就業のルール；安全と情報の取り扱い', '社会保険などの手続き|手続き|10|5|3|', '担当業務の引き継ぎと研修|研修|11|5|10|']],
        ['1か月後', ['面談を行う|研修|30|1|1|困っていること；今後の予定']]] },
    { id: 'event', field: '催し・セミナー', name: 'イベントの開催', color: 'amber', description: '企画、集客、当日、お礼まで。',
      stages: [['企画', ['目的・日時・予算を決める|企画|0|3|4|', '会場と登壇者を決める|会場|3|6|5|設備；定員；謝礼', '当日の流れを作る|企画|9|3|4|']],
        ['集客', ['案内ページと申込窓口を作る|集客|12|4|6|', '告知する|集客|16|10|5|メール；SNS；チラシ', '参加者へ事前案内を送る|集客|26|2|2|']],
        ['当日とその後', ['資料と備品を用意する|会場|24|4|6|名札；受付名簿；配布資料', '当日の運営|会場|30|1|8|設営；受付；片付け', 'お礼とアンケートの集計|企画|31|3|3|']]] },
    { id: 'client', field: '士業・コンサルティング', name: 'お客さまごとの案件', color: 'slate', description: '受任から報告、請求まで。',
      stages: [['受任', ['初回の聞き取り|顧客対応|0|1|2|相談の内容；期限；必要な資料', '見積もりと契約|契約・請求|1|4|2|', '資料を受け取って確認する|顧客対応|5|5|3|']],
        ['作業', ['調査と整理|作業|10|5|10|', '書類の案を作る|作業|15|6|12|', '内容を点検する|作業|21|2|3|数字；日付；名称']],
        ['納品', ['お客さまへ説明して確認する|顧客対応|23|2|2|', '提出・納品する|作業|25|1|1|', '請求して控えを保管する|契約・請求|26|2|1|']]] }
  ]);
  const ERRORS = Object.freeze({
    busy: '保存処理中です。完了してから操作してください。',
    'permission-denied': '編集する権限がないため、作成できませんでした。',
    'write-not-available': '共同データに接続していないため、作成できませんでした。',
    'invalid-fields': '追加の項目に、いまの決まりに合わない値があるため、作成できませんでした。元のプロジェクトの項目を確認してください。'
  });

  const SAVE_ERRORS = Object.freeze({
    'too-many': `テンプレートに残せるのは、1件以上${templates.LIMITS.tasks}件までのタスクです。`,
    'too-large': '説明が長いため、テンプレートに残せませんでした。タスクを分けてください。',
    limit: `テンプレートは${templates.LIMITS.templates}個までです。新しいプロジェクトの「テンプレートから始める」で、使わないものを消してください。`,
    'invalid-input': 'テンプレートの名前を入力してください。'
  });

  // 土日を除いて数える。祝日は含まれるため、作成後にガントチャートで調整してもらう。
  function workday(start, days) {
    let day = core.toDay(start);
    const weekend = value => [0, 6].includes(new Date(value * 86400000).getUTCDay());
    while (weekend(day)) day += 1;
    for (let left = days; left > 0; left -= 1) do day += 1; while (weekend(day));
    return core.fromDay(day);
  }
  function build(template, name, start) {
    const milestones = {}, tasks = [];
    template.stages.forEach(([stage, rows], index) => {
      const milestoneId = `m-${index + 1}`, items = rows.map(row => {
        const [title, category, from, days, estimate, checks] = row.split('|');
        return { title, category, milestoneId, estimate: Number(estimate), startDate: workday(start, Number(from)), dueDate: workday(start, Number(from) + Number(days) - 1),
          checklist: checks ? checks.split('；').map(text => ({ text, done: false })) : [] };
      });
      milestones[milestoneId] = { name: stage, startDate: items.map(item => item.startDate).sort()[0], dueDate: items.map(item => item.dueDate).sort().at(-1) };
      tasks.push(...items);
    });
    return { values: { name, color: template.color, description: template.description, milestones }, tasks, categories: [...new Set(tasks.map(item => item.category))] };
  }

  const css = `
.start-steps p,.start-steps strong,[id=startPreview] h2,.intake-side h2{margin:0}
.start-steps{list-style:none;margin:0;padding:0;display:grid}
.start-steps li{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:4px 14px;align-items:center;padding:14px 4px;border-bottom:1px solid var(--line-soft)}
.start-steps li:last-child{border-bottom:0}
.start-mark{display:grid;place-items:center;width:28px;height:28px;border:2px solid var(--line);border-radius:50%;font-size:13px;font-weight:700;color:var(--muted)}
.is-done>.start-mark{border-color:var(--success);background:var(--success);color:var(--paper)}
.start-steps strong{display:block;font-size:15px;line-height:1.5}
.start-steps .is-done strong{color:var(--muted);font-weight:500}
.start-templates{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,245px),1fr));gap:12px}
.start-template{display:grid;gap:4px;align-content:start;padding:15px 17px;border:1px solid var(--line);border-left:5px solid var(--p);border-radius:10px;background:var(--paper);color:var(--ink);text-align:left}
.start-template:hover{background:var(--hover)}
.start-template[aria-pressed=true]{border-color:var(--p);box-shadow:inset 0 0 0 1px var(--p)}
.start-template small{font-size:12px;color:var(--muted);line-height:1.6}
.start-template strong{font-size:15px;line-height:1.5}
.start-preview{margin:16px 0;padding:0;list-style:none;display:grid;gap:14px}
.start-preview h3{font-size:14px;margin:0 0 4px}
.start-preview li li{display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:13px;line-height:1.6}
.start-preview ul{list-style:none;margin:0;padding:0}
.start-preview time{flex:none;color:var(--muted);font-variant-numeric:tabular-nums}
.start-own{list-style:none;margin:0 0 18px;padding:0}
.start-own li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:8px 0;border-bottom:1px solid var(--line-soft)}
.start-own li>div{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}
.start-own small{display:block;color:var(--muted);font-size:12px;line-height:1.6}
.start-group{margin:0 0 8px;font-size:13px;color:var(--ink-soft)}
.project-form .start-check{display:flex;align-items:center;gap:9px;min-height:44px;font-weight:500}
.start-check input{flex:none;width:19px;height:19px;min-height:0;accent-color:var(--accent)}
.start-preview .is-child{padding-left:18px}
.start-banner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;margin-bottom:18px;padding:16px 20px;border:1px solid var(--accent);border-radius:12px;background:var(--accent-bg)}
.start-banner p{margin:0;font-size:14px;line-height:1.7}
@media(max-width:560px){.start-steps li{grid-template-columns:30px minmax(0,1fr)}.start-steps li>button{grid-column:2;justify-self:start}}
`;

  function create({ mount, esc, icon, notify, dateLabel, dateControl, today, getData, getSnapshot, dispatch, openView, refresh, isActive, showProject, holidayName, needsOf }) {
    // own は共有のテンプレートの一覧（null は読み込み前）。copy は、選んだテンプレートか複製元から作った写し。
    let chosen = '', draft = {}, error = '', own = null, ownFailed = false, copy = null, creating = false, loading = false;
    const hiddenKey = () => `workboard-start-guide-hidden:${getSnapshot().roomId}:${getSnapshot().currentUser}`;
    const hidden = () => { try { return localStorage.getItem(hiddenKey()) === '1'; } catch { return false; } };
    const canEdit = () => getSnapshot().canEdit;

    function steps() {
      const { users = [], projects = [], tasks = [], intake, canAdmin } = getSnapshot(), company = root.WorkBoardCompany;
      // 部署を作れるのは、企業の管理者が全社を開いているときだけ。
      const divides = company?.kind() === 'company' && company.isCompanyAdmin() && company.company().registered;
      return [
        divides && { done: company.departments().length > 0, title: '部署を作る', note: '部署ごとに、入っている人だけが見られる場所を分けます。部署に分けずに、全員で1つの場所を使うこともできます。', label: '部署と権限を開く', action: 'dept-manage' },
        canAdmin && intake?.state !== 'local' && { done: users.length > 1, title: '一緒に使う人を招く', note: '「利用者の管理」で名前・権限・部署を決めて、招待リンクを作ります。本人に送ると、相手がメールアドレスとパスワードを決めて使い始めます。', label: '利用者の管理を開く', action: 'people-manage' },
        { done: projects.length > 0, title: 'プロジェクトを作る', note: '仕事のまとまりです。下のテンプレートを選ぶと、タスクと日程も一緒に用意できます。', label: '自分で作る', action: 'project-new' },
        { done: tasks.length > 0, title: 'タスクを登録する', note: '担当者と期限を決めると、「今日」とガントチャートに出ます。ほかのサービスから書き出したCSVも取り込めます。', label: 'タスクを作る', action: 'new', kind: 'tasks' },
        { done: getData().tasks.some(task => task.projectId && task.startDate && task.due), title: 'ガントチャートで日程を見る', note: 'タスクに開始日と期限を入れると、棒で表示されます。棒を動かして日程を変えられます。', label: 'プロジェクトを開く', action: 'project-open', id: 'all' },
        canAdmin && intake?.state === 'ready' && { done: Boolean(intake.form), title: '問い合わせの受付フォームを作る', note: 'ログインしていない人からの依頼を受け取り、そのままタスクにできます。使わない場合は飛ばしてかまいません。', label: '受付を開く', action: 'intake-open' }
      ].filter(Boolean);
    }
    function sideLink(activeView) {
      if (!canEdit() || hidden()) return '';
      const left = steps().filter(step => !step.done).length;
      if (!left && activeView !== 'start') return '';
      return `<button type="button" class="side-link" data-action="start-open" ${activeView === 'start' ? 'aria-current="page"' : ''}>${icon('flag', 19)}<span>はじめかた</span>${left ? `<small aria-label="残り${left}項目">残り${left}</small>` : ''}</button>`;
    }
    // まだ何も登録していないボードだけに出す。
    function banner() {
      const { tasks = [], projects = [], todos = [] } = getSnapshot();
      if (!canEdit() || hidden() || tasks.length || projects.length || todos.length) return '';
      return `<section class="start-banner"><p><strong>まずは、仕事の種類に合うテンプレートから始められます。</strong><br>プロジェクト、タスク、日程をまとめて用意します。</p><button type="button" class="primary-button" data-action="start-open">はじめかたを見る</button></section>`;
    }

    const startOf = () => core.isDate(draft.startDate) ? draft.startDate : today();
    function plan() {
      if (copy) {
        const start = startOf(), users = getSnapshot().assignees, me = getSnapshot().currentUser;
        const next = templates.place(copy.body, { name: (draft.name ?? copy.name).trim(), start, isHoliday: date => Boolean(holidayName(date)), keepDays: Boolean(draft.keepDays) });
        // 担当を引き継ぐときも、いまは選べない人の分は作る人の担当にする。
        const tasks = next.tasks.map(task => ({ ...task, assignee: draft.assignee && users.includes(task.assignee) ? task.assignee : me }));
        return { template: { name: copy.name }, start, ...next, tasks };
      }
      const template = TEMPLATES.find(item => item.id === chosen);
      if (!template) return null;
      const start = startOf();
      return { template, start, ...build(template, (draft.name ?? template.name).trim(), start) };
    }
    // 日付の一覧。マイルストーンに入らないタスクも、最後にまとめて示す。
    function scheduleMarkup(next) {
      const known = new Set(next.tasks.map(task => task.key).filter(Boolean)), dates = task => task.startDate || task.dueDate
        ? `${task.startDate ? esc(dateLabel(task.startDate)) : ''}〜${task.dueDate ? esc(dateLabel(task.dueDate)) : ''}` : '日付なし';
      const stages = [...Object.entries(next.values.milestones), ['', { name: Object.keys(next.values.milestones).length ? 'マイルストーンなし' : 'タスク' }]];
      return stages.map(([id, stage]) => [stage, next.tasks.filter(task => (task.milestoneId || '') === id)]).filter(([, tasks]) => tasks.length)
        .map(([stage, tasks]) => `<li><h3>${esc(stage.name)}</h3><ul>${tasks.map(task => `<li${known.has(task.parentKey) ? ' class="is-child"' : ''}><span>${esc(task.title)}</span><time>${dates(task)}</time></li>`).join('')}</ul></li>`).join('');
    }
    const noteOf = next => copy
      ? `タスク${next.tasks.length}件を、すべて未完了で作ります。${copy.body.base ? '一番早い日付が、始める日になります。' : '日付のあるタスクが無いため、日付は入りません。'}コメント、作業時間、完了の記録、繰り返しの設定、文書は引き継ぎません。`
      : `タスク${next.tasks.length}件を、あなたの担当で作ります。日程は土日を除いた目安で、祝日は考慮していません。作成後に変更できます。`;
    const check = (name, label) => `<label class="start-check"><input type="checkbox" name="${name}" value="1"${draft[name] ? ' checked' : ''}>${label}</label>`;
    function previewMarkup() {
      const next = plan();
      if (!next) return '';
      return `<section class="project-panel" id="startPreview"><h2>${copy?.source === 'copy' ? '「' + esc(copy.from) + '」を複製する' : esc(next.template.name)}</h2><form class="project-form" data-start-form style="margin-top:12px"><div class="project-pair"><label>プロジェクト名<input id="startName" name="name" required maxlength="${core.LIMITS.name}" value="${esc(draft.name ?? next.template.name)}"></label><label>始める日${dateControl('startDate', next.start, 'date', true)}</label></div>${copy ? `<div>${copy.source === 'copy' ? check('assignee', '元の担当者のままにする（外すと、すべてあなたの担当になります）') : ''}${check('keepDays', '土日・祝日に当たる日付も、そのままにする（外すと、次の働く日へ動かします）')}</div>` : ''}
<ol class="start-preview">${scheduleMarkup(next)}</ol>
<p class="project-note">${noteOf(next)}</p>${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${creating ? ' disabled' : ''}>${creating ? '作成しています…' : 'この内容で作成'}</button><button type="button" class="secondary-button" data-action="start-choose" data-id="">やめる</button></div></form></section>`;
    }
    function ownMarkup() {
      if (!own && !ownFailed && !loading) loadOwn();
      const row = item => `<li><div><strong>${esc(item.name)}</strong><small>タスク${item.count}件・${esc(item.by)}が保存</small></div><button type="button" class="secondary-button" data-action="start-own" data-id="${esc(item.id)}">このテンプレートを使う</button><button type="button" class="text-button project-danger" data-action="start-own-delete" data-id="${esc(item.id)}" aria-label="テンプレート「${esc(item.name)}」を消す">消す</button></li>`;
      return `<div data-start-own><h3 class="start-group">このボードのテンプレート</h3>${ownFailed ? '<p class="project-error" role="alert">テンプレートを読み込めませんでした。通信を確認して、画面を開き直してください。</p>'
        : !own ? '<p class="project-note" role="status">読み込んでいます…</p>' : own.length ? `<ul class="start-own">${own.map(row).join('')}</ul>`
          : '<p class="project-note" style="margin-bottom:18px">よく行う仕事は、プロジェクトの「設定」から、テンプレートとして残せます。</p>'}</div>`;
    }
    function loadOwn() {
      loading = true;
      templates.list().then(list => { own = list; ownFailed = false; }, failure => { ownFailed = true; console.warn('テンプレートを読み込めませんでした', failure); }).finally(() => {
        loading = false;
        // 下の入力欄を作り直さないよう、一覧の部分だけを直す。
        const box = mount.querySelector('[data-start-own]');
        if (box) box.outerHTML = ownMarkup();
      });
    }
    // プロジェクトの「設定」に出す部分。
    function projectSection(project) {
      const count = getSnapshot().tasks.filter(task => task.projectId === project.id).length, over = count > templates.LIMITS.tasks;
      return `<section class="project-panel"><h2>同じ仕事をもう一度行う</h2><p class="project-note" style="margin:6px 0 12px">${!count ? 'タスクを登録すると、複製とテンプレートの保存を使えます。' : over ? `タスクが${count}件あります。複製とテンプレートにできるのは${templates.LIMITS.tasks}件までです。` : '日付をずらして複製するか、ボードのテンプレートとして残します。前提、親子、追加の項目、マイルストーンの関係も引き継ぎます。'}</p>
${count && !over ? `<div class="project-actions"><button type="button" class="secondary-button" data-action="start-copy" data-id="${esc(project.id)}">日付をずらして複製</button></div><form class="project-form" data-template-form data-id="${esc(project.id)}" style="margin-top:16px"><label>テンプレートの名前<input name="name" required maxlength="${core.LIMITS.name}" value="${esc(project.name)}"></label><div class="project-actions"><button class="secondary-button">テンプレートとして残す</button></div></form>` : ''}</section>`;
    }
    function captureProject(id, withAssignee) {
      const { tasks, projects } = getSnapshot(), project = projects.find(item => item.id === id), starts = new Map(getData().tasks.map(task => [task.id, task.startDate || '']));
      return project && templates.capture(project, tasks.filter(task => task.projectId === id).map(task => ({ ...task, startDate: starts.get(task.id) || '' })), { needs: needsOf, withAssignee });
    }
    async function saveTemplate(form) {
      const name = String(new FormData(form).get('name') || '').trim(), body = captureProject(form.dataset.id, false), button = form.querySelector('button');
      if (!body || button.disabled) return;
      if ((own || []).some(item => item.name === name) && !root.confirm(`テンプレート「${name}」があります。いまの内容に入れ替えますか？`)) return;
      button.disabled = true;
      const result = await templates.save(body, { name, by: getSnapshot().currentUser });
      button.disabled = false; own = null; ownFailed = false;
      notify(result.ok ? `テンプレート「${name}」を${result.replaced ? '入れ替えました' : '残しました'}。新しいプロジェクトの「テンプレートから始める」で使えます。` : SAVE_ERRORS[result.error] || 'テンプレートを保存できませんでした。通信と権限を確認してください。');
    }
    function showPreview() {
      refresh();
      const box = mount.querySelector('#startPreview');
      box?.scrollIntoView({ block: 'start', behavior: 'instant' }); box?.querySelector('#startName').focus({ preventScroll: true });
    }
    function render() {
      const list = steps(), left = list.filter(step => !step.done).length;
      if (!canEdit()) return '<div class="page-heading"><div><h1>はじめかた</h1></div></div><section class="project-panel"><p class="project-note">閲覧だけのメンバーは、左のメニューからタスクやプロジェクトを確認できます。</p></section>';
      return `<div class="page-heading"><div><h1>はじめかた</h1><p class="page-desc">${left ? `あと${left}項目で、ひととおりの準備が終わります。` : '準備はすべて終わっています。'}</p></div><button type="button" class="text-button" data-action="start-hide">${hidden() ? 'メニューに表示する' : 'メニューに表示しない'}</button></div>
<div class="project-stack"><section class="project-panel"><ol class="start-steps">${list.map((step, index) => `<li class="${step.done ? 'is-done' : ''}"><span class="start-mark" ${step.done ? 'role="img" aria-label="済み"' : ''}>${step.done ? icon('check', 15) : index + 1}</span><div><strong>${step.title}</strong>${step.done ? '' : `<p class="project-note">${step.note}</p>`}</div>${step.done ? '' : `<button type="button" class="secondary-button" data-action="${step.action}" ${step.kind ? `data-kind="${step.kind}"` : ''} ${step.id ? `data-id="${step.id}"` : ''}>${step.label}</button>`}</li>`).join('')}</ol></section>
<section class="project-panel"><div class="project-panel-head"><h2>テンプレートから始める</h2></div>${ownMarkup()}<h3 class="start-group">仕事の種類から選ぶ</h3><div class="start-templates">${TEMPLATES.map(item => `<button type="button" class="start-template" style="--p:var(--p-${item.color})" data-action="start-choose" data-id="${item.id}" aria-pressed="${chosen === item.id}"><small>${item.field}</small><strong>${item.name}</strong><small>${item.description}</small></button>`).join('')}</div></section>${previewMarkup()}</div>`;
    }

    async function submit(form) {
      if (creating) return;
      draft = Object.fromEntries(new FormData(form));
      const next = plan();
      error = !next.values.name ? 'プロジェクト名を入力してください。' : !core.isDate(draft.startDate) ? '始める日を入力してください。'
        : getSnapshot().projects.some(project => project.name === next.values.name) ? '同じ名前のプロジェクトがあります。名前を変えてください。' : '';
      if (error) return refresh();
      const { roomId, currentUser } = getSnapshot();
      creating = true; refresh();
      const result = await dispatch({ type: 'project.start', source: copy?.source || '', values: next.values, tasks: next.tasks, categories: next.categories, ownerRoom: roomId, ownerUser: currentUser });
      creating = false;
      if (!result?.ok) { error = ERRORS[result?.error] || '作成できませんでした。通信を確認して、もう一度操作してください。'; return refresh(); }
      chosen = ''; draft = {}; copy = null;
      notify(`プロジェクトとタスク${result.count}件を作成しました`);
      showProject(result.id, 'gantt');
    }
    async function action(element) {
      const { action: name, id } = element.dataset;
      if (creating) return;
      if (name === 'start-copy') {
        const project = getSnapshot().projects.find(item => item.id === id), body = captureProject(id, true);
        if (!body) return;
        copy = { source: 'copy', from: project.name, name: `${project.name}（複製）`.slice(0, core.LIMITS.name), body }; chosen = ''; draft = {}; error = '';
        openView('start');
        return showPreview();
      }
      if (name === 'start-own') {
        const item = own?.find(entry => entry.id === id);
        let body = null;
        try { body = await templates.load(id); } catch (failure) { console.warn('テンプレートを読み込めませんでした', failure); }
        if (!body) return notify('テンプレートを読み込めませんでした。消されたか、通信できない状態です。');
        copy = { source: 'template', name: item.name, body }; chosen = ''; draft = {}; error = '';
        return showPreview();
      }
      if (name === 'start-own-delete') {
        const item = own?.find(entry => entry.id === id);
        if (!item || !root.confirm(`テンプレート「${item.name}」を消しますか？ボードの全員が使えなくなります。作成済みのプロジェクトは変わりません。`)) return;
        const result = await templates.remove(id);
        own = null; refresh();
        return notify(result.ok ? 'テンプレートを消しました。' : 'テンプレートを消せませんでした。通信と権限を確認してください。');
      }
      if (name === 'start-open') { copy = null; own = null; return openView('start'); }
      if (name === 'start-hide') {
        try { if (hidden()) localStorage.removeItem(hiddenKey()); else localStorage.setItem(hiddenKey(), '1'); } catch { return notify('この端末に設定を保存できませんでした。'); }
        return refresh();
      }
      if (name === 'start-choose') {
        chosen = id; draft = {}; error = ''; copy = null;
        if (id) showPreview(); else refresh();
      }
    }
    mount.addEventListener('submit', event => {
      const saving = event.target.closest?.('[data-template-form]');
      if (saving) { event.preventDefault(); event.stopImmediatePropagation(); return void saveTemplate(saving); }
      const form = event.target.closest?.('[data-start-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation(); void submit(form);
    }, true);
    mount.addEventListener('change', event => {
      const form = isActive() && event.target.closest?.('[data-start-form]');
      if (!form) return;
      draft = Object.fromEntries(new FormData(form));
      // 画面全体は描き直さない。入力を終えた直後に押したボタンを失わないため。
      if (event.target.name !== 'name' && core.isDate(draft.startDate)) form.querySelector('.start-preview').innerHTML = scheduleMarkup(plan());
    });
    mount.addEventListener('input', event => { if (isActive() && event.target.id === 'startName') draft.name = event.target.value; });

    return Object.freeze({ render, action, sideLink, banner, projectSection });
  }
  root.WorkBoardOriginStartGuide = Object.freeze({ css, create, TEMPLATES, build });
})(globalThis);

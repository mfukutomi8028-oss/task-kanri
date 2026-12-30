// 各画面の使い方（短い説明と図）と、キー操作の一覧。見出しの横の「?」と、? のキーから開く。
(function installOriginGuide(root) {
  'use strict';
  const keys = root.WorkBoardOriginKeys;
  if (!keys || root.WorkBoardOriginGuide) return;
  // boxes は図の部品 [左, 上, 幅, 高さ, 番号]。320×170の中に描き、番号は points の順に合わせる。番号の無い部品は薄く描く。
  const GUIDES = Object.freeze({
    today: { title: '今日', lead: 'その日の予定と、先に進めたいタスクをまとめて見る画面です。',
      points: ['日付を押すと、その日の内容に変わります。', '期限が近いタスクと、対応中のタスクが上から並びます。「今日やる」を押すと、上の「今日やること」に入り、順番を決められます。', 'その日の予定です。押すと詳細が開きます。', '自分のToDoです。左の□を押すと完了になります。'],
      boxes: [[14, 14, 292, 26, 1], [14, 50, 180, 106, 2], [204, 50, 102, 48, 3], [204, 108, 102, 48, 4]] },
    tasks: { title: 'タスク', lead: 'すべてのプロジェクトのタスクを合わせて、毎日の作業を進める画面です。1つの計画だけを見るときは、左の「プロジェクト」から選びます。',
      points: ['プロジェクト・担当者・状態・期限などで絞り込みます。よく使う条件は名前をつけて残せます。', '一覧・ボード・ガントチャートを切り替えます。', '件名を押すと詳細が開きます。期限や担当は、詳細のまま変えられます。状態は、一覧のまま変えられます。', '左の□で複数を選ぶと、まとめて変更できます。'],
      boxes: [[14, 14, 190, 24, 1], [214, 14, 92, 24, 2], [44, 48, 262, 30, 3], [14, 48, 22, 30, 4], [14, 86, 292, 30], [14, 124, 292, 30]] },
    todos: { title: 'ToDo', lead: '自分だけのやることリストです。ほかの人には見えません。',
      points: ['ここに書いて Enter を押すと、すぐ追加されます。', '左の□を押すと完了、文字を押すとメモや期限を足せます。「あとで」は、選んだ日まで一覧から外します。', '完了したものは履歴に残ります。'],
      boxes: [[14, 14, 292, 26, 1], [14, 50, 292, 60, 2], [14, 120, 292, 36, 3]] },
    calendar: { title: '予定', lead: '会議や訪問などの予定を、日・週・月ごとに見る画面です。',
      points: ['前後の週や月へ移ります。日・週・月・一覧の表示も切り替えられます。', '予定を押すと詳細が開きます。つまんで動かすと日時が変わり、空いた所を押すと予定を足せます。', '担当者や言葉で絞り込みます。'],
      boxes: [[14, 14, 150, 24, 1], [174, 14, 132, 24, 3], [14, 48, 36, 108], [56, 48, 36, 108, 2], [98, 48, 36, 108], [140, 48, 36, 108], [182, 48, 36, 108], [224, 48, 36, 108], [266, 48, 40, 108]] },
    notes: { title: 'メモ', lead: 'みんなで見る業務メモと、自分だけの個人付箋を使い分ける画面です。',
      points: ['業務メモと個人付箋を切り替えます。個人付箋は、ほかの人には見えません。', 'メモを押すと開き、書き直せます。', '言葉や分類で探します。'],
      boxes: [[206, 14, 100, 24, 1], [14, 14, 182, 24, 3], [14, 48, 92, 50, 2], [114, 48, 92, 50], [214, 48, 92, 50], [14, 106, 92, 50], [114, 106, 92, 50]] },
    project: { title: 'プロジェクト', lead: '1つの計画の進み具合、タスク、日程、資料をまとめて見る画面です。毎日の作業を、ほかの計画と合わせて進めるときは「タスク」を使います。',
      points: ['別のプロジェクトへ切り替えます。', 'ホーム（進み具合）、タスク、マイルストーン、資料、設定を切り替えます。', '選んだ項目の中身です。「タスク」では、「タスク」画面と同じ一覧・ボード・ガントチャートを使えます。', 'このプロジェクトにタスクを足します。'],
      boxes: [[118, 14, 88, 24, 1], [216, 14, 90, 24, 4], [14, 48, 292, 20, 2], [14, 78, 292, 78, 3]] },
    projects: { title: 'プロジェクト一覧', lead: 'すべてのプロジェクトの進み具合を並べて比べる画面です。',
      points: ['見たいプロジェクトへ移ります。', '新しいプロジェクトを作ります。', '名前を押すと、そのプロジェクトのホームが開きます。期限超過や次のマイルストーンもここで比べられます。', '最近変わったタスクです。押すと詳細が開きます。'],
      boxes: [[118, 14, 88, 24, 1], [216, 14, 90, 24, 2], [14, 48, 292, 62, 3], [14, 120, 292, 36, 4]] },
    intake: { title: '受付', lead: '受付フォームから届いた依頼を確かめ、タスクにする画面です。',
      points: ['新着・対応中などの段階を切り替えます。', '届いた内容を開き、タスクにするか、返信します。', 'フォームのリンクや案内の紙は、ここから用意します。'],
      boxes: [[14, 14, 180, 24, 1], [14, 48, 180, 108, 2], [204, 14, 102, 142, 3]] },
    departments: { title: '部署と権限', lead: '企業の中を部署に分け、だれがどの部署を見られるかを決める画面です。',
      points: ['部署を作る、名前を変える、しまう操作は、企業の管理者が行います。', '人と部署の交わるところで、権限を選びます。「なし」の人には、部署の名前も中身も見えません。'],
      boxes: [[14, 14, 292, 52, 1], [14, 78, 292, 78, 2]] },
    start: { title: 'はじめかた', lead: '使い始めの準備と、仕事の種類に合わせたテンプレートを選ぶ画面です。',
      points: ['上から順に進めると、ひととおりの準備が終わります。', 'テンプレートを選ぶと、日付の入ったタスクがまとめて作られます。作る前に中身を確かめられます。'],
      boxes: [[14, 14, 292, 62, 1], [14, 86, 92, 70, 2], [114, 86, 92, 70], [214, 86, 92, 70]] },
    tools: { title: 'その他', lead: '報告、取り込みと書き出し、ごみ箱、設定をまとめた画面です。',
      points: ['使いたい機能を選びます。', '選んだ機能の中身です。', '「管理」には、分類・グループ・控え・操作の記録があります。管理者だけに出るものもあります。'],
      boxes: [[14, 14, 212, 34, 1], [236, 14, 70, 34, 3], [14, 58, 292, 98, 2]] },
    search: { title: '詳細検索', lead: 'タスク、予定、メモなどを、まとめて探す画面です。',
      points: ['言葉を入れます。空白で区切ると、すべてを含むものを探します。', '種類や、完了を含めるかを選びます。はじめは未完了だけです。', '結果を押すと詳細が開きます。閉じると、ここへ戻ります。'],
      boxes: [[14, 14, 292, 26, 1], [14, 48, 292, 22, 2], [14, 80, 292, 34, 3], [14, 122, 292, 34]] }
  });
  const PHONE = root.WorkBoardOriginPhone;
  const css = `
.page-heading>div:first-child:has(>.page-help){display:flex;flex-wrap:wrap;align-items:center;column-gap:4px;min-width:0}
.page-heading>div:first-child:has(>.page-help)>.page-desc{flex:1 1 100%}
.page-help{flex:none;display:grid;place-items:center;width:40px;height:40px;margin:-6px 0;padding:0;border:0;background:none;color:var(--muted);cursor:pointer}
.page-help span{display:grid;place-items:center;width:22px;height:22px;border:1px solid var(--line);border-radius:50%;background:var(--paper);font-size:12px;font-weight:700;line-height:1}
.page-help:hover span{border-color:var(--accent);color:var(--accent-dark)}
.status-ask.guide-dialog{width:min(720px,calc(100vw - 28px))}
.guide-screen{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}
.guide-screen svg{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:10px;background:var(--hover)}
.guide-screen rect{fill:var(--paper);stroke:var(--line)}.guide-screen .is-marked rect{stroke:var(--accent);stroke-width:1.5}
.guide-screen circle{fill:var(--accent)}.guide-screen text{fill:var(--on-accent);font-size:11px;font-weight:700;text-anchor:middle}
.guide-screen ol{display:grid;gap:8px;margin:0;padding:0;list-style:none;counter-reset:guide}
.guide-screen li{position:relative;padding-left:28px;font-size:13px;line-height:1.65;counter-increment:guide}
.guide-screen li::before{content:counter(guide);position:absolute;left:0;top:1px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--accent);color:var(--on-accent);font-size:11px;font-weight:700}
.guide-dialog h3{margin:6px 0 0;font-size:15px}
.guide-keys{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;margin:0}
.guide-keys div{display:flex;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid var(--line)}
.guide-keys dt{flex:none;display:flex;gap:4px;min-width:74px}.guide-keys dd{margin:0;font-size:13px;line-height:1.5}
.guide-keys kbd{min-width:26px;padding:3px 7px;border:1px solid var(--line);border-bottom-width:2px;border-radius:6px;background:var(--hover);font:600 12px/1.4 inherit;font-family:inherit;text-align:center}
.guide-gestures dt{width:8.5em}
.guide-keys.is-off .is-single{opacity:.5}
.guide-dialog .guide-switch{display:flex;align-items:center;gap:10px;min-height:44px;font-size:14px;cursor:pointer}
@media(max-width:640px){.guide-screen,.guide-keys{grid-template-columns:minmax(0,1fr)}}`;

  function figure(guide) {
    const parts = guide.boxes.map(([x, y, width, height, mark]) => `<g${mark ? ' class="is-marked"' : ''}><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="5"/>${mark ? `<circle cx="${x + Math.min(width / 2, 14)}" cy="${y + Math.min(height / 2, 14)}" r="8"/><text x="${x + Math.min(width / 2, 14)}" y="${y + Math.min(height / 2, 14) + 4}">${mark}</text>` : ''}</g>`);
    return `<svg viewBox="0 0 320 170" aria-hidden="true">${parts.join('')}</svg>`;
  }

  function create({ mount, notify, getView, openNews }) {
    // 見出しの読み上げを変えないよう、印は見出しの中ではなく隣に置く。
    function mark() {
      // 問い合わせに付ける画面の名前。見出しにはプロジェクト名などの中身が入ることがあるため、使わない。
      mount.host.dataset.screen = GUIDES[getView()]?.title || '';
      const heading = mount.querySelector('#workspace .page-heading h1');
      if (!heading || !GUIDES[getView()] || heading.parentElement.querySelector('.page-help')) return;
      const button = document.createElement('button');
      Object.assign(button, { type: 'button', className: 'page-help', title: 'この画面の使い方' });
      button.dataset.action = 'guide'; button.setAttribute('aria-label', 'この画面の使い方'); button.setAttribute('aria-haspopup', 'dialog');
      button.innerHTML = '<span aria-hidden="true">?</span>';
      heading.after(button);
    }
    function open() {
      if (mount.querySelector('#originGuideDialog[open]')) return;
      const guide = GUIDES[getView()], back = mount.activeElement, dialog = document.createElement('dialog');
      const list = () => `<dl class="guide-keys${keys.isOn() ? '' : ' is-off'}">${keys.KEYS.map(item => `<div class="${item.single ? 'is-single' : ''}"><dt>${item.keys.map(key => `<kbd>${key}</kbd>`).join(item.together ? '＋' : '')}</dt><dd>${item.text}</dd></div>`).join('')}</dl>`;
      dialog.className = 'status-ask guide-dialog'; dialog.id = 'originGuideDialog'; dialog.setAttribute('aria-labelledby', 'originGuideTitle');
      dialog.innerHTML = `<form method="dialog"><h2 id="originGuideTitle">${guide ? `「${guide.title}」の使い方` : '使い方'}</h2>${guide ? `<p>${guide.lead}</p><div class="guide-screen">${figure(guide)}<ol>${guide.points.map(text => `<li>${text}</li>`).join('')}</ol></div>` : ''}
${PHONE.isPhone() ? `<h3>指の操作</h3><dl class="guide-keys guide-gestures">${PHONE.GESTURES.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>` : `<h3>キーだけの操作</h3><div data-guide-keys>${list()}</div><label class="guide-switch"><input type="checkbox" class="todo-check" name="keys"${keys.isOn() ? ' checked' : ''}/>1文字のキー操作を使う（自分だけの設定）</label><p>文字の入力中と、日本語の変換中は動きません。読み上げソフトを使うなど、ほかのキー操作と重なるときは切ってください。</p>`}
<footer><button type="button" class="secondary-button" data-guide-news>変わったこと</button>${root.WorkBoardInquiry?.available() ? '<button type="button" class="secondary-button" data-guide-ask>問い合わせる</button>' : ''}<button type="submit" class="primary-button">閉じる</button></footer></form>`;
      mount.appendChild(dialog);
      for (const type of ['input', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.querySelector('[data-guide-ask]')?.addEventListener('click', () => { dialog.close(); root.WorkBoardInquiry.open(); });
      dialog.querySelector('[data-guide-news]').addEventListener('click', () => { dialog.close(); openNews(); });
      dialog.addEventListener('close', () => { dialog.remove(); (back?.getClientRects().length ? back : mount.querySelector('#workspace .page-help'))?.focus({ preventScroll: true }); });
      dialog.addEventListener('change', async event => {
        event.stopPropagation();
        const box = event.target, wanted = box.checked;
        box.disabled = true;
        if (!await keys.setOn(wanted)) { box.checked = !wanted; notify('設定を保存できませんでした。通信を確認して、もう一度お試しください。'); }
        box.disabled = false;
        dialog.querySelector('[data-guide-keys]').innerHTML = list();
      });
      dialog.showModal();
      dialog.querySelector('[type=submit]').focus({ preventScroll: true }); dialog.scrollTop = 0;
    }
    return Object.freeze({ mark, open });
  }
  root.WorkBoardOriginGuide = Object.freeze({ css, create, GUIDES });
})(window);

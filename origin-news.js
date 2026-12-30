// 使っている人へのお知らせ「変わったこと」。版ごとに、全員向けと企業の管理者向けを分けて書き、「今日」で1回だけ知らせる。
// 読んだ版は本人だけの場所 roomsV2/{企業}/personal/{uid}/newsSeen に置く。あとからは「?」の使い方の画面で読める。
// 版を足すときは、NEWS の先頭に、使う人の言葉で書く。仕組みだけの変更は書かない（それは release-notes.md）。
(function installOriginNews(root) {
  'use strict';
  if (root.WorkBoardOriginNews) return;
  const NEWS = Object.freeze([
    { no: 827, day: '2026-12-30', all: ['会議の記録や申請を書いている途中でほかの画面へ行っても、戻ると続きから書けます。', '「元に戻す」が出ている間も、次の操作の結果が見えます。', '検索から「操作の記録」「控えと復元」などの画面も開けます。'], admin: ['利用を停止した人の一覧に、入っていた部署が出ます。', 'CSVの取り込みで「1/20」のような年のない期限も読めます。'] },
    { no: 826, day: '2026-12-30', all: [], admin: ['運営者が管理者を招いたときも、「操作の記録」に残るようになりました。', '添付ファイルの容量は、1社あたり400MBまでになりました。使っている量は、会話の画面で確かめられます。'] },
    { no: 825, day: '2026-12-30', all: [], admin: ['控えを、毎日夜の間に自動で取るようになりました。「その他」の「管理」にある「控えと復元」で日付と場所を選ぶと、新しい部署へ戻せます。'] },
    { no: 824, day: '2026-12-30', all: ['レポートに、どの部署の分を数えたかを書きました。', '取り込みで使わない列があると、名前を挙げて知らせます。'],
      admin: ['招待や権限などの管理が、「アカウント」から左メニューの「利用者の管理」へ移りました。', '利用を停止した人が一覧に残ります。停止した後でも仕事を引き継げ、押すだけで再開できます。', '会社全体の控えを、1つのファイルに保存できます。「その他」の「管理」にあります。'] },
    { no: 823, day: '2026-12-30', all: ['いま開いている部署の名前を、画面の上に出しました。検索で見つからないときは、探した部署の名前も出ます。', 'タスクの完了は、1回押すだけになりました。完了メモは、完了したあとにタスクを開いて書けます。未完了に戻すと、完了にする前の状態に戻ります。', 'コメントに「@名前」と書くと、その人にお知らせが届きます。', '今日の「優先」に、明日が期限のものと優先度の高いものも出ます。自分の担当が先に並びます。', 'スマートフォンで、点検表・申請・掲示板などを作るボタンが見えなかった不具合を直しました。', 'インターネットが切れている間は、保存したように見せず、つながっていないことを知らせます。'], admin: [] },
    { no: 822, day: '2026-12-30', all: ['パソコンの画面を作り直しました。内容を広く見せ、タスクの一覧がすぐ目に入ります。', '左メニューは、いちばん下の「メニューを折りたたむ」で細くできます。', '今日の画面では、件名の左の丸を押すと完了になります。予定には今の時刻の線が入ります。', 'タスクの編集のボタンは、行にマウスを重ねると出ます。'], admin: [] },
    { no: 821, day: '2026-12-30', all: ['スマートフォンの下のタブを、画面から浮いた透ける帯にしました。帯の上を指でなぞり、離した所の画面を開けます。', 'スマートフォンの「＋」は、下のタブの右に移りました。タスクの検索は虫めがねから開きます。', '透けて見づらいときは、設定の「重なる部分」で「透けない」を選べます。'], admin: [] },
    { no: 820, day: '2026-12-30', all: ['スマートフォンの作成と編集の画面を、件名・期限・担当から順に入れられる並びに直しました。開始日やチェックリストなどは「くわしく入力」にあります。', 'スマートフォンの詳細では、「編集する」と「完了にする」のほかの操作を「…」にまとめました。', 'スマートフォンの予定は、期間の文字を押すと日付を選べます。'], admin: [] },
    { no: 819, day: '2026-12-30', all: ['スマートフォンで文字を入れるとき、入力の画面がキーボードの裏に隠れて見えなくなる不具合を直しました。', 'スマートフォンやタブレットの日付は、欄のどこを押しても選択の画面が開きます。'], admin: [] },
    { no: 818, day: '2026-12-30', all: ['スマートフォンの画面を作り直しました。文字を大きくし、右下の「＋」からタスク・ToDo・予定をすぐに足せます。', 'スマートフォンでは、タスクやToDoの行を右へなぞると完了、左へなぞると期限の変更（ToDoは「あとで」）です。完了は「元に戻す」で取り消せます。行の「…」からも同じ操作ができます。', 'スマートフォンのボードでは、カードを長く押すと、そのまま隣の列へ運べます。'], admin: [] },
    { no: 817, day: '2026-12-30', all: ['「稼働状況」のページを作りました。画面が開けないときや、保存できないときに、どこにつながらないかを確かめられます。'], admin: ['架空の会社で試せる「見本の企業」を作りました。紹介のページから、ログインせずに開けます。'] },
    { no: 816, day: '2026-12-30', all: [], admin: ['メンバー、部署、安全の設定の変更は、必ず「操作の記録」に残るようになりました。記録を残さずに変えることはできません。'] },
    { no: 815, day: '2026-12-30', all: ['取引先など社外の人と、部署や限定プロジェクトを一緒に使えるようになりました。招くのは企業の管理者です。', '「ボードを閉じていても受け取る」を入れた端末に、確認リマインダーも届きます。'],
      admin: ['社外の人は「部署と権限」から招きます。使える場所と最後の日を決めます。', '困ったときは、「利用者の管理」の「きまりと安全」にある「運営者に見てもらう」で、決めた時間だけ画面を見せられます。'] },
    { no: 814, day: '2026-12-30', all: ['レポートに「週報」ができました。その週に終わったこと、遅れていること、次の週の予定が、部署ごとに読めます。', 'レポートの「印刷・PDF」が、会議で配れる形になりました。先月との比較とグラフが入ります。'],
      admin: ['企業のロゴと色を、全員の画面の左上に出せます。「その他」の「管理」で決めます。', '週報は、タスクから下書きを作れます。書けるのは、その場所の管理者です。'] },
    { no: 813, day: '2026-12-30', all: ['患者番号や電話番号らしい数字を書くと、保存の前に確かめる画面が出ることがあります。', '決められた日数が過ぎると、もう一度ログインを求められることがあります。'],
      admin: ['もう一度ログインするまでの日数、書き出せる人、個人の番号の確かめ方を選べます。「利用者の管理」の「きまりと安全」にあります。', '完了したタスクの保存期間を決められます。過ぎたタスクは一覧に集まり、選んで消せます。'] },
    { no: 812, day: '2026-12-30', all: ['入っている会話の中身を、まとめて探せます。', '宛先に「全社の全員」「部署の全員」を選べます。', '会話をCSVに保存できます。'], admin: ['会話を「お知らせ専用」にできます。書けるのは管理者だけになります。', '会話の保存期間を決められます。'] },
    { no: 811, day: '2026-12-30', all: ['担当しているタスクの期限のお知らせが、ボードを閉じていても届きます。使うには、通知の設定で「ボードを閉じていても受け取る」を入れます。', 'ToDoの完了履歴に、前の日までに終えたものも並びます。'] },
    { no: 810, day: '2026-12-30', all: ['会議室や備品の「予約」、「当番表」、「会議の記録」、「台帳」ができました。「その他」から開けます。', '受付で、返事の目安の日と、よくある質問が見られます。'], admin: ['使わない機能を、全員の画面から外せます。「その他」の「管理」にあります。', '「自動のきまり」で、決めた人へ自動で知らせられます。'] },
    { no: 808, day: '2026-12-29', all: ['役職や内線を探せる「名簿」ができました。', '休みを「不在」に入れると、担当を選ぶ画面で知らせます。申請の確認は、代理の人に頼めます。'], admin: ['部署の権限に、使える最後の日を決められます。', '異動の日を予約しておくと、権限が自動で切り替わります。'] },
    { no: 807, day: '2026-12-29', all: ['スマートフォンの6桁のコードも使う「2段階認証」を選べます。', 'ログインしている端末を確かめて、覚えのない端末を外せます。どちらもアカウントの画面にあります。'], admin: ['全員に2段階認証を求められます。'] }
  ]);
  const css = `
.news-banner{margin-bottom:18px;padding:16px 20px;border:1px solid var(--accent);border-radius:12px;background:var(--accent-bg)}
.news-banner h2{margin:0 0 6px;font-size:16px}
.news-list{margin:0;padding-left:1.3em;font-size:14px;line-height:1.75}
.news-for{margin:10px 0 2px;font-size:13px;font-weight:700}
.news-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.status-ask.news-dialog{width:min(640px,calc(100vw - 28px))}
.news-dialog h3{margin:18px 0 6px;padding-top:14px;border-top:1px solid var(--line);font-size:15px}`;
  /** まだ読んでいない版を、新しい順に返す。登録した日までの版は、始めから入っていたものなので知らせない。 */
  function unread(news, seen, since) { const joined = new Date(since || 0); joined.setHours(24, 0, 0, 0); return news.filter(item => item.no > seen && (!since || new Date(`${item.day}T00:00:00`) >= joined)); }

  function create({ mount, esc, notify, render }) {
    let session = null, seen = null, busy = false;
    const path = () => `roomsV2/${session.homeId}/personal/${session.uid}/newsSeen`, admin = () => root.WorkBoardCompany?.isCompanyAdmin() === true;
    void Promise.resolve(root.WorkBoardSession?.ready).then(value => {
      session = value;
      if (!session?.account || session.site || session.outside) return;
      const { ref, onValue } = session.sdk.database;
      onValue(ref(session.db, path()), item => { seen = Number(item.val()) || 0; render(); }, error => console.warn('読んだお知らせの記録を読めませんでした', error));
    });
    const lines = list => !list.length ? '' : `<ul class="news-list">${list.map(text => `<li>${esc(text)}</li>`).join('')}</ul>`;
    const entry = item => `${lines(item.all)}${admin() && item.admin.length ? `<p class="news-for">企業の管理者へ</p>${lines(item.admin)}` : ''}`;
    // 企業の管理者だけに関わる版は、ほかの人には知らせない。
    const mine = () => NEWS.filter(item => item.all.length || admin() && item.admin.length);
    // 何版もたまっていても、「今日」に出すのは最新の1つだけにする。
    function banner() {
      const fresh = seen === null || busy ? [] : unread(mine(), seen, session.since);
      return !fresh.length ? '' : `<section class="news-banner" aria-labelledby="newsTitle"><h2 id="newsTitle">Matoriaが新しくなりました</h2>${entry(fresh[0])}<div class="news-actions"><button type="button" class="primary-button" data-action="news-seen">確認しました</button>${fresh.length > 1 ? '<button type="button" class="secondary-button" data-action="news-open">これまでの変更も見る</button>' : ''}</div></section>`;
    }
    async function keep() {
      const { ref, set } = session.sdk.database;
      busy = true; render();
      try { await set(ref(session.db, path()), NEWS[0].no); }
      catch (error) { console.warn('読んだことを保存できませんでした', error); notify('保存できませんでした。通信を確認して、もう一度お試しください。', true); }
      busy = false; render();
    }
    function open() {
      const back = mount.activeElement, dialog = document.createElement('dialog');
      dialog.className = 'status-ask news-dialog'; dialog.setAttribute('aria-labelledby', 'newsDialogTitle');
      dialog.innerHTML = `<form method="dialog"><h2 id="newsDialogTitle">変わったこと</h2>${mine().map(item => `<h3>${item.day.replaceAll('-', '/')}</h3>${entry(item)}`).join('')}<footer><button type="submit" class="primary-button">閉じる</button></footer></form>`;
      mount.appendChild(dialog);
      dialog.addEventListener('close', () => { dialog.remove(); (back?.isConnected ? back : mount.querySelector('#workspace h1'))?.focus?.({ preventScroll: true }); });
      dialog.showModal(); dialog.scrollTop = 0;
    }
    return Object.freeze({ banner, open, action: name => name === 'news-seen' ? keep() : open() });
  }
  root.WorkBoardOriginNews = Object.freeze({ css, create, unread, NEWS });
})(typeof window === 'undefined' ? globalThis : window);

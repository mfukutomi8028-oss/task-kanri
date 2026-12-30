// 「見本の企業」の内容。すべて架空で、日付は開いた日を基準に作る。保存の形は、本物の企業と同じ（許可の設定 security/account-rules.mjs）。
// 保存場所の代わりをするのは demo-store.js。
(function installDemoCompany(root) {
  'use strict';
  if (root.WorkBoardDemoCompany) return;
  const ROOM = 'demo-minato', SALES = 'd-demosales00000000000', OFFICE = 'd-demooffice0000000000', DAY = 86400000;
  const PEOPLE = { tanaka: ['田中', '管理部長', '101', '人事、契約、社内の決まり'], suzuki: ['鈴木', '営業部長', '201', '大口のお客さま、見積もり'], sato: ['佐藤', '営業', '202', '学校と図書館の担当'], takahashi: ['高橋', '営業', '203', '新しいお客さまの担当'], ito: ['伊藤', '総務', '102', '備品、経費、来客'], watanabe: ['渡辺', '情報システム', '103', 'パソコン、アカウント'] };
  const uid = key => `demo-${key}`, name = key => PEOPLE[key][0], person = key => ({ uid: uid(key), name: name(key) });
  const me = Object.freeze({ uid: uid('tanaka'), email: 'tanaka@example.com' });

  function build() {
    const now = Date.now(), start = new Date(); start.setHours(0, 0, 0, 0);
    const day = shift => { const at = new Date(start); at.setDate(at.getDate() + shift); return at.toLocaleDateString('sv-SE'); };
    const at = (shift, hour) => `${day(shift)}T${hour}`, past = days => now - days * DAY;
    // 予約や点検が休みの日に当たらないよう、次の平日を選ぶ。
    const workday = shift => { let n = shift; while ([0, 6].includes(new Date(`${day(n)}T00:00:00`).getDay())) n += 1; return n; };
    const keyed = (list, prefix) => Object.fromEntries(list.map((item, n) => [`${prefix}${String(n + 1).padStart(10, '0')}`, item]));
    const by = (key, days) => ({ by: name(key), uid: uid(key), at: past(days), updatedAt: past(days) });

    // [件名, 担当, 状態, 期限までの日数, 分類, 優先度, プロジェクト, 説明, 始める日, コメント]
    function work(rows) {
      const tasks = {}, taskStarts = {}, ids = {};
      rows.forEach(([title, who, status, due, category, priority = '中', projectId = '', description = '', from, comments = []], n) => {
        const id = `task-${n + 1}`, made = past(20 - n % 9);
        tasks[id] = { title, assignee: who ? name(who) : '', status, category, priority, description, ...(projectId ? { projectId } : {}), ...(due === null ? {} : { dueDate: day(due) }), createdBy: name('tanaka'), createdAt: made, updatedAt: past(n % 5), updatedBy: name(who || 'tanaka'), revision: 1,
          ...(status === '完了' ? { completedAt: past(Math.max(0, -due)), completedBy: name(who) } : {}),
          ...(comments.length ? { comments: Object.fromEntries(comments.map(([writer, text], c) => [`c${c + 1}`, { id: `c${c + 1}`, user: name(writer), text, createdAt: past(2) + c * 3600000 }])) } : {}) };
        if (from !== undefined) taskStarts[id] = { date: day(from), revision: 1 };
        ids[id] = n + 1;
      });
      return { tasks, taskStarts, numbering: { next: rows.length + 1, ids } };
    }
    const project = (title, color, description, milestones) => ({ name: title, color, description, milestones: Object.fromEntries(milestones.map(([label, due, done], n) => [`m${n + 1}`, { name: label, dueDate: day(due), ...(done ? { doneAt: past(-due) } : {}) }])), createdAt: past(30), updatedAt: past(3), revision: 1 });
    const plan = (title, from, hour, end, who = '', note = '') => ({ title, startAt: at(from, hour), endAt: at(from, end), assignee: who && name(who), note, createdAt: past(5), updatedAt: past(5), revision: 1 });
    const schedules = list => Object.fromEntries(list.map((item, n) => [`plan-${n + 1}`, { id: `plan-${n + 1}`, ...item }]));
    const members = roles => Object.fromEntries(Object.entries(roles).map(([key, role]) => [uid(key), { role, name: name(key) }]));
    const names = keys => keys.map(name);

    const all = Object.keys(PEOPLE), roles = { tanaka: 'admin', suzuki: 'editor', sato: 'editor', takahashi: 'editor', ito: 'editor', watanabe: 'editor' };
    const rooms = {
      [ROOM]: {
        access: { members: Object.fromEntries(all.map((key, n) => [uid(key), { role: roles[key], name: name(key), seat: n + 1 }])), seats: Object.fromEntries(all.map((key, n) => [`s${n + 1}`, uid(key)])),
          departments: { [SALES]: { name: '営業部', slot: 1, createdAt: past(60) }, [OFFICE]: { name: '総務部', slot: 2, createdAt: past(60) } }, departmentSlots: { s1: SALES, s2: OFFICE } },
        shared: { meta: { roomName: '見本の企業 みなと文具', users: names(all), categories: ['会議', '社内行事', 'システム', 'その他'] },
          projects: { 'demo-move': project('事務所の移転', 'teal', '新しい事務所へ移るまでの、全社の計画です。', [['移転先の契約', -10, true], ['レイアウトの決定', 6], ['引っ越し', 34]]) },
          ...work([
            ['移転先の契約書を確かめる', 'tanaka', '完了', -10, 'その他', '高', 'demo-move', '', -20],
            ['席の配置を決める', 'ito', '対応中', 4, 'その他', '高', 'demo-move', '各部署の人数と、必要な机の数を集めてから決めます。', -3, [['ito', '営業部から、打ち合わせ用の机を1つ増やしたいと連絡がありました。'], ['tanaka', '入口の近くなら置けそうです。図面に入れてください。']]],
            ['引っ越し業者の見積もりを比べる', 'ito', '未着手', 9, 'その他', '中', 'demo-move', '3社に頼んで、金額と日程を比べます。', 5],
            ['電話とネットワークの移設を頼む', 'watanabe', '未着手', 14, 'システム', '高', 'demo-move', '', 7],
            ['取引先へ住所の変更を知らせる', 'suzuki', '未着手', 24, 'その他', '中', 'demo-move', '', 15],
            ['全社会議の資料をまとめる', 'tanaka', '対応中', 1, '会議', '高', '', '各部署の先月のまとめを1つにします。'],
            ['パソコンの入れ替えの予定を立てる', 'watanabe', '確認待ち', 2, 'システム'],
            ['防災訓練の日を決める', 'ito', '保留', null, '社内行事', '低', '', '事務所の移転の後に決めます。']
          ]),
          schedules: schedules([plan('全社会議', workday(1), '10:00', '11:00', '', '大会議室'), plan('移転の打ち合わせ', workday(3), '14:00', '15:00', 'ito'), plan('健康診断', workday(8), '09:00', '12:00')]) },
        people: Object.fromEntries(Object.entries(PEOPLE).map(([key, [, title, phone, text]]) => [uid(key), { title, phone, work: text, at: past(30) }])),
        absences: { [uid('takahashi')]: { name: name('takahashi'), from: start.getTime() + 2 * DAY, to: start.getTime() + 4 * DAY, deputy: uid('sato'), deputyName: name('sato') } },
        bulletins: { items: keyed([
          { title: '事務所の移転について', body: '新しい事務所への引っ越しの日が決まりました。\n席の配置は、決まり次第お知らせします。\n移転の間に使えない設備は「事務所の移転」のプロジェクトで確かめてください。', ...by('tanaka', 4), confirm: true },
          { title: '健康診断の受付が始まりました', body: '希望する時間を、総務の伊藤まで知らせてください。', ...by('ito', 1), until: day(10) }], '-Ndemob'),
          reads: { '-Ndemob0000000001': { [uid('suzuki')]: past(3), [uid('ito')]: past(3), [uid('sato')]: past(2) } } },
        bookings: { resources: keyed([{ title: '大会議室', note: '12人まで。画面あり', at: past(50), updatedAt: past(50) }, { title: '小会議室', note: '4人まで', at: past(49), updatedAt: past(49) }, { title: '社用車', at: past(48), updatedAt: past(48) }], '-Ndemor'),
          slots: { '-Ndemor0000000001': { [day(workday(1))]: { s20: { id: 'demo-booking-1', title: '全社会議', by: name('tanaka'), uid: uid('tanaka'), at: past(3) }, s21: { id: 'demo-booking-1', title: '全社会議', by: name('tanaka'), uid: uid('tanaka'), at: past(3) } } },
            '-Ndemor0000000003': { [day(0)]: { s26: { id: 'demo-booking-2', title: '学校へ納品', by: name('sato'), uid: uid('sato'), at: past(1) }, s27: { id: 'demo-booking-2', title: '学校へ納品', by: name('sato'), uid: uid('sato'), at: past(1) }, s28: { id: 'demo-booking-2', title: '学校へ納品', by: name('sato'), uid: uid('sato'), at: past(1) } } } } },
        approvalForms: keyed([{ title: '備品の購入', description: '1万円を超える買い物の前に出してください。', fields: JSON.stringify([{ id: 'item', name: '買うもの', type: 'text', required: true }, { id: 'price', name: '金額', type: 'number', required: true }, { id: 'why', name: '理由', type: 'text' }]), steps: { 1: person('ito'), 2: person('tanaka') }, ...by('tanaka', 40) }], '-Ndemof'),
        desks: { [OFFICE]: { name: '総務部', note: '備品、来客、経費のことを受け付けます。', at: past(40) }, [SALES]: { name: '営業部', note: '見積もりと納品のことを受け付けます。', at: past(40) } },
        meetings: keyed([{ title: '部長会', day: day(-7), people: '田中、鈴木、伊藤', agenda: '・事務所の移転の進み具合\n・来月の売り上げの見込み', decisions: '・席の配置は、今月中に決める\n・移転の費用は、3社の見積もりを比べてから決める', homework: '[]', ...by('tanaka', 7), revision: 1 }], '-Ndemom')
      },
      [SALES]: {
        access: { origin: { from: ROOM, by: uid('tanaka'), company: ROOM }, members: members({ tanaka: 'admin', suzuki: 'admin', sato: 'editor', takahashi: 'editor' }) },
        shared: { meta: { roomName: '営業部', users: names(['tanaka', 'suzuki', 'sato', 'takahashi']), categories: ['見積もり', '納品', '訪問', '資料'] },
          projects: { 'demo-school': project('春の学校向け販売', 'blue', '新学期に向けた、学校と図書館への販売の計画です。', [['案内の送付', 5], ['注文の締め切り', 28], ['納品', 45]]) },
          ...work([
            ['学校向けの案内を作る', 'sato', '対応中', 3, '資料', '高', 'demo-school', '去年の案内を直して使います。新しい商品の写真を入れます。', -4, [['suzuki', '価格の表は、新しいものに差し替えてください。']]],
            ['案内を送る学校の一覧をまとめる', 'takahashi', '確認待ち', 2, '資料', '中', 'demo-school', '', -2],
            ['注文書のひな形を直す', 'sato', '未着手', 8, '見積もり', '中', 'demo-school', '', 4],
            ['みどり小学校の見積もりを出す', 'sato', '対応中', 0, '見積もり', '高'],
            ['北図書館へ納品する', 'sato', '未着手', 1, '納品'],
            ['新しいお客さまへ電話する', 'takahashi', '対応中', -1, '訪問'],
            ['先月の売り上げをまとめる', 'suzuki', '完了', -3, '資料'],
            ['展示会の申し込み', 'suzuki', '未着手', 16, '資料', '低']
          ]),
          schedules: schedules([plan('みどり小学校を訪問', workday(1), '13:30', '14:30', 'sato'), plan('営業の打ち合わせ', workday(2), '09:30', '10:00')]) },
        checks: { sheets: keyed([{ title: '帰る前の確認', cycle: 'weekday', items: JSON.stringify([{ id: 'car', text: '社用車の鍵を戻した' }, { id: 'sample', text: '見本の商品を棚に戻した' }, { id: 'light', text: '照明を消した' }]), start: day(-14), ...by('suzuki', 14) }], '-Ndemoc') }
      },
      [OFFICE]: {
        access: { origin: { from: ROOM, by: uid('tanaka'), company: ROOM }, members: members({ tanaka: 'admin', ito: 'admin', watanabe: 'editor' }) },
        shared: { meta: { roomName: '総務部', users: names(['tanaka', 'ito', 'watanabe']), categories: ['備品', '経費', 'パソコン', '来客'] },
          ...work([
            ['コピー用紙を注文する', 'ito', '未着手', 0, '備品'],
            ['先月の経費を確かめる', 'ito', '対応中', 2, '経費', '高'],
            ['新しい人のアカウントを用意する', 'watanabe', '未着手', 6, 'パソコン', '中', '', '入社の日の前までに、パソコンとメールを使えるようにします。'],
            ['プリンターの修理を頼む', 'watanabe', '確認待ち', 1, 'パソコン'],
            ['来客用のお茶を買い足す', 'ito', '完了', -2, '備品', '低']
          ]),
          schedules: schedules([plan('プリンターの修理', workday(2), '15:00', '16:00', 'watanabe')]) },
        duties: { sheets: keyed([{ title: '電話の当番', cycle: 'week', people: JSON.stringify([person('ito'), person('watanabe')]), note: '9時から17時まで', ...by('ito', 30) }], '-Ndemod'),
          turns: { '-Ndemod0000000001': Object.fromEntries([0, 1, 2, 3].map(n => [day(-((start.getDay() + 6) % 7) + n * 7), person(n % 2 ? 'watanabe' : 'ito')])) } },
        ledger: keyed([
          { kind: 'asset', title: '貸し出し用のノートパソコン', number: 'PC-012', place: '総務の棚', state: 'lent', holder: name('takahashi'), back: day(5), alert: day(5), ...by('watanabe', 9), revision: 1 },
          { kind: 'asset', title: 'プロジェクター', number: 'AV-003', place: '大会議室', state: 'use', ...by('ito', 60), revision: 1 },
          { kind: 'contract', title: 'コピー機の保守', partner: '見本事務機', end: day(40), notice: 60, alert: day(-20), auto: true, ...by('ito', 90), revision: 1 }], '-Ndemol')
      }
    };
    // 見本では「変わったこと」を出さない。
    rooms[ROOM].personal = { [me.uid]: { newsSeen: 99999, todos: { 'todo-1': { id: 'todo-1', text: '部長会の議題を考える', owner: name('tanaka'), completed: false, createdAt: past(1), updatedAt: past(1), revision: 1 } } } };
    return { roomsV2: rooms, userBoards: { [me.uid]: { [ROOM]: true, [SALES]: true, [OFFICE]: true } }, companies: { [ROOM]: { createdAt: past(60), plan: { name: 'みなと文具', seats: 10, departments: 5 } } } };
  }
  root.WorkBoardDemoCompany = Object.freeze({ me, room: ROOM, build });
})(window);

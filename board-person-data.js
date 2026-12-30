// 本人のデータの開示と削除。企業の管理者が、「利用者の管理」から使う。
// 集める計算は person-data-core.js、消すのはサーバー（board-site.mjs の forgetPerson）。付箋・ToDo・メッセージは管理者にも見えないため、集める対象に入らない。
(function installBoardPersonData(root) {
  'use strict';
  const board = root.WorkBoardSession, session = board?.current(), core = root.WorkBoardPersonDataCore, company = root.WorkBoardCompany;
  if (root.WorkBoardPersonData || !session?.account || session.site) return;
  const el = board.element, { ref, get } = session.sdk.database, server = board.service('WORK_BOARD_SITE', 'site');
  // 集める場所。ごみ箱の写しと、受付に届いた外の人の内容は対象にしない。
  const PARTS = Object.freeze(['shared', 'documents/index', 'worklogs', 'meetings', 'weeklies', 'ledger', 'bulletins/items', 'checks', 'approvals', 'desks', 'bookings', 'duties', 'people', 'absences', 'audit']);
  const read = async path => (await get(ref(session.db, path))).val();
  // 使っていない部署の読めない部分は飛ばし、読めなかったことを画面に出す。
  async function gather(person, onProgress) {
    const places = await company.everywhere(), found = [];
    let missed = 0;
    for (const [at, place] of places.entries()) {
      onProgress(at + 1, places.length);
      const parts = [...PARTS, ...(place.kind === 'company' ? ['access/logins'] : [])], values = await Promise.all(parts.map(part => read(`roomsV2/${place.id}/${part}`).catch(() => { missed += 1; return null; })));
      found.push({ name: place.name, rows: core.collect(Object.fromEntries(parts.map((part, index) => [part === 'access/logins' ? 'logins' : part, values[index]])), person) });
    }
    return { places: found, missed };
  }
  function save(name, rows) {
    const d = new Date(), pad = value => String(value).padStart(2, '0');
    const link = el('a', { href: URL.createObjectURL(new Blob([root.WorkBoardTaskCsv.stringify(rows)], { type: 'text/csv;charset=utf-8' })), download: `Matoria_本人のデータ_${name}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.csv` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  const FORGET = Object.freeze({ conflict: 'いま使っている人のデータは消せません。先に「利用を停止」してください。', missing: 'この人の記録は、もう残っていません。', forbidden: '消せませんでした。画面を読み込み直してから、もう一度お試しください。', limit: '今日の回数の上限に達しました。明日もう一度お試しください。' });
  function section(getMembers) {
    const pick = el('select', { id: 'accountPersonData' }), message = el('p', { class: 'account-note', role: 'status' });
    const take = el('button', { type: 'button', class: 'ghost-button' }, '記録を集めて保存'), erase = el('button', { type: 'button', class: 'ghost-button', hidden: true }, 'この人だけの記録を消す');
    const box = el('details', { class: 'account-roles' }, el('summary', {}, '本人のデータの開示と削除'),
      el('p', { class: 'account-note' }, '本人から「自分の情報を見せてほしい」「消してほしい」と求められたときに使います。'),
      el('div', { class: 'account-board' }, el('label', { for: 'accountPersonData' }, '求めた人'), pick), el('div', { class: 'account-row-actions' }, take, erase), message,
      el('p', { class: 'account-note' }, '集めるもの：書いたもの、担当したもの、作業時間、名簿、不在、ログインと操作の記録。付箋、ToDo、メッセージの本文は管理者にも見えないため入りません。渡す前に、ほかの人の情報が混ざっていないか確かめてください。'));
    let people = [];
    const chosen = () => people.find(item => item.uid === pick.value), report = (text, error = false) => { message.textContent = text; message.classList.toggle('is-error', error); };
    const names = item => item.name || '名前の記録がない人';
    async function load() {
      const members = getMembers(), [audit, logins] = await Promise.all([read(`roomsV2/${session.companyId}/audit`), read(`roomsV2/${session.companyId}/access/logins`)]);
      const now = Object.entries(members).map(([uid, item]) => ({ uid, name: item.name, member: true })).sort((a, b) => a.name.localeCompare(b.name, 'ja')), was = pick.value;
      people = [...now, ...core.former(audit, logins, members).map(item => ({ ...item, member: false }))];
      const group = (label, member) => { const list = people.filter(item => item.member === member); return list.length ? el('optgroup', { label }, ...list.map(item => el('option', { value: item.uid }, names(item)))) : null; };
      pick.replaceChildren(...[group('使っている人', true), group('利用を停止した人', false)].filter(Boolean));
      if (people.some(item => item.uid === was)) pick.value = was;
      show();
    }
    function show() { const person = chosen(); erase.hidden = !person || person.member || !server.endpoint(); }
    const failed = error => { console.warn('本人のデータを読めませんでした', error); report('読み込めませんでした。通信を確認して、もう一度お試しください。', true); };
    const during = async work => { take.disabled = erase.disabled = pick.disabled = true; try { await work(); } catch (error) { failed(error); } finally { take.disabled = erase.disabled = pick.disabled = false; } };
    box.addEventListener('toggle', () => { if (box.open) { report(''); void load().catch(failed); } });
    pick.addEventListener('change', () => { report(''); show(); });
    take.addEventListener('click', () => void during(async () => {
      const person = chosen();
      if (!person) return;
      report('集めています…');
      const result = await gather(person, (at, all) => report(`集めています…（${at} / ${all}か所）`)), count = result.places.reduce((sum, place) => sum + place.rows.length, 0);
      await root.WorkBoardAudit.record('member.gather', names(person), `${count}件`);
      save(names(person), core.table(result.places));
      report(`${count}件を保存しました。${result.missed ? 'ただし、見られない部分があったため、すべてではない可能性があります。' : ''}`);
    }));
    erase.addEventListener('click', () => void during(async () => {
      const person = chosen();
      if (!person || !root.confirm(`${names(person)}だけの記録を消しますか？\n付箋、ToDo、受信箱、名簿、不在、ログインの記録、お知らせの届け先、ほかの企業で使っていなければアカウントも消します。戻せません。\n\nタスクの担当、コメント、メッセージ、操作の記録は、企業の仕事の記録として名前のまま残ります。`)) return;
      report('消しています…');
      const result = await root.WorkBoardAudit.around('member.forget', names(person), () => server.ask('forgetPerson', { company: session.companyId, uid: person.uid }, 30000));
      if (result.status !== 'ok') return report(FORGET[result.status] || '消せませんでした。通信を確認して、もう一度お試しください。', true);
      report(`${names(person)}だけの記録を消しました。${result.account ? 'アカウントも消しました。' : 'ほかの企業でも使っているため、アカウントは残しました。'}`);
      await load();
    }));
    return box;
  }
  root.WorkBoardPersonData = Object.freeze({ section });
})(window);

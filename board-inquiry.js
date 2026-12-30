// 使っている人から、Matoria全体の管理者への問い合わせ。送る画面と、自分が送った分の返信の確認を受け持つ。
// 届いた問い合わせに返信する側は site-admin.js。読める人を守るのは許可の設定（security/account-rules.mjs の siteInquiries）。
(function installBoardInquiry(root) {
  'use strict';
  if (root.WorkBoardInquiry) return;
  const KINDS = Object.freeze({ trouble: '困っている', question: '使い方を知りたい', wish: '要望' });
  const SHOWN = 20, SEEN = 'work-board-inquiry-seen:';
  const board = root.WorkBoardSession, el = board.element;
  let dialog = null;

  const available = () => { const now = board.current(); return Boolean(now?.account && !now.site && !now.outside); };
  // どの画面で困っているかを、送る人が書かなくても伝わるようにする。
  const screenName = () => document.getElementById('modernOriginRoot')?.dataset.screen || '不明';
  const version = () => String(root.WORK_BOARD_RELEASE?.version || '不明').slice(0, 20);
  const day = at => { const d = new Date(at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };

  async function mine() {
    const { db, uid, sdk } = board.current(), { ref, get, query, orderByChild, equalTo } = sdk.database;
    const found = (await get(query(ref(db, 'siteInquiries'), orderByChild('uid'), equalTo(uid)))).val() || {};
    return Object.entries(found).map(([id, item]) => ({ id, ...item })).sort((a, b) => b.at - a.at);
  }
  const seenKey = () => SEEN + board.current().uid;
  function seen() { try { return new Set(JSON.parse(localStorage.getItem(seenKey()) || '[]')); } catch { return new Set(); } }
  // まだ読んでいない返信の件数。「今日」の帯（origin-departments.js）で知らせる。
  async function unread() {
    if (!available()) return 0;
    const known = seen();
    return (await mine()).filter(item => item.reply && !known.has(item.id)).length;
  }
  function remember(items) {
    try { localStorage.setItem(seenKey(), JSON.stringify(items.filter(item => item.reply).map(item => item.id).slice(0, 200))); } catch { /* 覚えられない端末では、また知らせる */ }
  }

  function build(screen) {
    const kind = el('select', { id: 'inquiryKind', name: 'kind' }, ...Object.entries(KINDS).map(([value, label]) => el('option', { value }, label)));
    const text = el('textarea', { id: 'inquiryText', name: 'text', maxlength: '2000', rows: '6', required: true });
    const message = el('p', { class: 'account-status', role: 'status' }), history = el('section', { hidden: true });
    const send = el('button', { type: 'submit', class: 'ghost-button' }, '送る');
    const form = el('form', { class: 'account-board inquiry-form', novalidate: true },
      el('label', { for: 'inquiryKind' }, '種類'), kind, el('label', { for: 'inquiryText' }, '内容'), text,
      el('p', { class: 'account-note' }, `あなたの名前と企業、画面の名前「${screen}」、版の番号（Ver.${version()}）も一緒に届きます。お客さまや患者さんの情報、パスワードは書かないでください。`), send);
    const report = (value, error = false) => { message.textContent = value; message.classList.toggle('is-error', error); };
    async function showHistory() {
      try {
        const items = await mine(), known = seen();
        history.hidden = !items.length;
        history.replaceChildren(el('h3', {}, 'これまでの問い合わせ'), ...items.slice(0, SHOWN).map(item => el('details', { open: Boolean(item.reply) && !known.has(item.id) },
          el('summary', {}, `${day(item.at)} ${KINDS[item.kind] || ''}：${item.text.slice(0, 24)}${item.text.length > 24 ? '…' : ''}（${item.reply ? '返信あり' : item.closedAt ? '対応済み' : '確認中'}）`),
          el('p', { class: 'inquiry-text' }, item.text), item.reply ? el('div', { class: 'inquiry-reply' }, el('strong', {}, '返信'), el('p', { class: 'inquiry-text' }, item.reply)) : null)));
        // まだ読んでいない返信があるときは、書く欄より先に見せる。
        if (items.some(item => item.reply && !known.has(item.id))) form.before(history);
        remember(items);
      } catch (error) { console.warn('問い合わせを読めませんでした', error); }
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const value = text.value.trim();
      if (!value) { report('内容を入力してください。', true); return text.focus(); }
      const { db, uid, user, companyId, sdk } = board.current(), { ref, push, set, serverTimestamp } = sdk.database;
      send.disabled = true; report('送っています…');
      try {
        await set(push(ref(db, 'siteInquiries')), { company: companyId, uid, name: user, kind: kind.value, text: value, screen, version: version(), at: serverTimestamp() });
        text.value = ''; report(root.WorkBoardDemo ? '見本のため、運営者には届きません。登録した企業では、ここから送れます。' : '送りました。返信が届くと「今日」の画面で知らせます。');
        await showHistory();
      } catch (error) { console.warn('問い合わせを送れませんでした', error); report('送れませんでした。内容は消えていません。通信を確認して、もう一度お試しください。', true); }
      send.disabled = false;
    });
    const box = el('dialog', { id: 'inquiryDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'inquiryTitle' },
      el('div', { class: 'dialog-head' }, el('h2', { id: 'inquiryTitle' }, '問い合わせ'), el('button', { type: 'button', class: 'icon-button', 'aria-label': '問い合わせを閉じる', onclick: () => box.close() }, '×')),
      el('p', { class: 'account-note' }, '困っていることや要望を、Matoriaの運営者へ送ります。企業のほかの人には見えません。'), form, message, history);
    box.addEventListener('close', () => { box.remove(); dialog = null; });
    document.body.append(box);
    void showHistory();
    return box;
  }
  function open() {
    if (dialog || !available()) return;
    dialog = build(screenName());
    dialog.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    dialog.showModal();
    dialog.querySelector('#inquiryText').focus();
  }
  root.WorkBoardInquiry = Object.freeze({ KINDS, available, open, unread });
})(window);

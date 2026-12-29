// 企業の決まり：もう一度ログインするまでの日数、書き出せる人、書かないほうがよい番号の確認。
// 決めるのは企業の管理者。日数と書き出しは許可の設定（account-rules.mjs）も同じ値で断る。番号の確認はこの端末の中だけで行い、どこへも送らない。
(function installBoardPolicy(root) {
  'use strict';
  const board = root.WorkBoardSession, session = board?.current(), core = root.WorkBoardSensitiveText;
  if (root.WorkBoardPolicy || !session?.account || session.site) return;
  const el = board.element, { ref, get, onValue } = session.sdk.database;
  const path = child => board.accessPath(session.companyId, child);
  const EXPORTERS = Object.freeze({ '': '全員', editor: '編集者と管理者', admin: '管理者だけ' }), DAYS = Object.freeze([1, 7, 30, 90]);
  const state = { exportFrom: '', guard: null }, accepted = new Set();
  const watch = (child, receive) => onValue(ref(session.db, path(child)), value => receive(value.val()), error => console.warn('企業の決まりを読めませんでした', error));

  // ---- 書き出し ----
  const supporting = session.outside === 'support';
  const canExport = () => !supporting && (!state.exportFrom || session.role === 'admin' || state.exportFrom === 'editor' && session.role === 'editor');
  /** 書き出してはいけない人なら、理由を知らせて true を返す。CSV、印刷、控えの入口で呼ぶ。 */
  function refuseExport() {
    if (canExport()) return false;
    root.alert(supporting ? '代理確認では、CSV・印刷・控えの書き出しはできません。' : `この企業では、CSV・印刷・控えの書き出しは「${EXPORTERS[state.exportFrom]}」だけができます。必要なときは、管理者へ頼んでください。`);
    return true;
  }
  // ブラウザーの印刷でも、画面の内容が紙に出ないようにする。
  const showPrint = () => document.documentElement.toggleAttribute('data-no-print', !canExport());
  if (supporting) showPrint();
  else watch('exportFrom', value => { state.exportFrom = Object.hasOwn(EXPORTERS, value || '') ? value || '' : 'admin'; showPrint(); });
  document.head.append(el('style', {}, '@media print{html[data-no-print] body{display:none!important}}'));

  // ---- 番号の確認 ----
  if (!supporting) watch('guard', value => { state.guard = value && typeof value === 'object' ? value : null; });
  /** 番号らしいものがあれば確かめる。続けてよければ true。一度よいとしたものは、画面を閉じるまで聞かない。 */
  function mayWrite(...texts) {
    if (!state.guard) return true;
    const found = texts.flatMap(text => core.find(text, state.guard)).filter(item => !accepted.has(item.text));
    if (!found.length) return true;
    const names = [...new Set(found.map(item => core.KINDS[item.kind]))].join('、'), shown = [...new Set(found.map(item => item.text))];
    if (!root.confirm(`${names}らしいものが入っています。\n${shown.slice(0, 5).join('\n')}${shown.length > 5 ? `\nほか${shown.length - 5}件` : ''}\n\nこのまま保存しますか？`)) return false;
    for (const item of found) accepted.add(item.text);
    return true;
  }
  // 連絡先そのものを書く名簿と、認証アプリのコードの欄では聞かない。
  const PLAIN = '[data-staff-form],[autocomplete="one-time-code"]', FIELDS = 'textarea,input[type="text"],input:not([type]),[contenteditable="true"]';
  const valueOf = field => 'value' in field ? field.value === field.defaultValue ? '' : field.value : field.textContent;
  /** 画面の保存を、ほかの処理より先に受け取って確かめる。 */
  function guardForms(mount) {
    mount.addEventListener('submit', event => {
      const form = event.target;
      if (!state.guard || form.matches(PLAIN) || mayWrite(...[...form.querySelectorAll(FIELDS)].filter(field => !field.closest(PLAIN)).map(valueOf))) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }, true);
  }
  guardForms(document);

  // ---- 決める画面（アカウントの「書き出しと入力のきまり」と「ログインのきまり」）----
  const READ = '読み込めませんでした。通信を確認して、もう一度開いてください。';
  function section(save) {
    const from = el('select', { id: 'accountExportFrom' }, ...Object.entries(EXPORTERS).map(([value, label]) => el('option', { value }, label)));
    const checks = Object.fromEntries(['phone', 'mail', 'number'].map(kind => [kind, el('input', { type: 'checkbox', id: `accountGuard-${kind}` })]));
    const digits = el('select', { id: 'accountGuard-digits' }, el('option', { value: '0' }, '確かめない'), ...[4, 5, 6, 7, 8, 9, 10].map(value => el('option', { value: String(value) }, `数字${value}桁`)));
    const note = el('p', { class: 'account-note' }), box = el('details', { class: 'account-roles' }, el('summary', {}, '書き出しと入力のきまり'),
      el('div', { class: 'account-board' }, el('label', { for: 'accountExportFrom' }, 'CSV・印刷・控えを書き出せる人'), from),
      el('p', { class: 'account-note' }, '画面の写真を撮ることや、添付を開くことまでは防げません。'),
      el('div', { class: 'account-board' }, el('label', { for: 'accountGuard-digits' }, '保存の前に確かめる、患者番号などの桁数'), digits),
      ...Object.entries(checks).map(([kind, input]) => el('label', { class: 'account-require', for: input.id }, input, `${core.KINDS[kind]}も確かめる`)),
      el('p', { class: 'account-note' }, '見つけたら、保存や送信の前に本人へ確かめます。判定はこの端末の中だけで行い、内容はどこへも送りません。見逃しや、番号に見えるだけのものもあります。'), note);
    const show = () => { from.value = state.exportFrom; digits.value = String(state.guard?.digits || 0); for (const [kind, input] of Object.entries(checks)) input.checked = state.guard?.[kind] === true; };
    // 保存している間は次の変更を受け付けない。続けて押した分が、知らせのないまま消えるのを防ぐ。
    const controls = [from, digits, ...Object.values(checks)];
    const store = async (...change) => { for (const input of controls) input.disabled = true; try { await save(...change); } finally { for (const input of controls) input.disabled = false; show(); } };
    box.addEventListener('toggle', () => { if (box.open) show(); });
    from.addEventListener('change', () => void store({ [path('exportFrom')]: from.value || null }, '書き出せる人を変えました。', ['member.export', '全員', EXPORTERS[from.value]]));
    const keep = () => {
      const value = { ...(Number(digits.value) ? { digits: Number(digits.value) } : {}), ...Object.fromEntries(Object.entries(checks).filter(([, input]) => input.checked).map(([kind]) => [kind, true])) }, on = Object.keys(value);
      return store({ [path('guard')]: on.length ? value : null }, on.length ? '保存の前に確かめるようにしました。' : '番号の確認をやめました。', ['member.guard', '全員', on.map(kind => core.KINDS[kind]).join('、') || 'なし']);
    };
    for (const input of controls.slice(1)) input.addEventListener('change', () => void keep());
    return box;
  }
  // 「ログインのきまり」に入れる、もう一度ログインするまでの日数。
  function loginDays(save) {
    const select = el('select', { id: 'accountLoginDays', disabled: true }, el('option', { value: '0' }, '決めない'), ...DAYS.map(value => el('option', { value: String(value) }, `${value}日`)));
    const note = el('p', { class: 'account-note' }, 'ログインしてからこの日数がたつと、どの端末でも、もう一度パスワードを入れるまで使えません。パスワードの長さは、Matoria全体で8文字以上です。');
    const load = async () => { try { select.value = String((await get(ref(session.db, path('loginDays')))).val() || 0); select.disabled = false; } catch (error) { console.warn('ログインの日数を読めませんでした', error); note.textContent = READ; } };
    select.addEventListener('change', async () => {
      const days = Number(select.value);
      if (days && !root.confirm(`ログインしてから${days}日で、もう一度ログインを求めますか？\nすでに${days}日を過ぎている人は、すぐにログイン画面へ戻ります。自分も含みます。`)) return load();
      await save({ [path('loginDays')]: days || null }, days ? `${days}日ごとにログインを求めるようにしました。` : 'ログインの日数を決めない設定にしました。', ['member.login-days', '全員', days ? `${days}日` : '決めない']);
      await load();
    });
    return { nodes: [el('div', { class: 'account-board' }, el('label', { for: 'accountLoginDays' }, 'もう一度ログインするまでの日数'), select), note], load };
  }
  root.WorkBoardPolicy = Object.freeze({ canExport, refuseExport, mayWrite, guardForms, section, loginDays });
})(window);

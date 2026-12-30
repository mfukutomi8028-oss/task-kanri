// 「掲示板」の画面。全社と部署のお知らせを載せ、だれが読んだかを確かめる。会話と違い、掲載の終わりの日まで残る。
(function installOriginBulletin(root) {
  'use strict';
  const store = root.WorkBoardOffice, core = root.WorkBoardOfficeCore;
  if (!store || root.WorkBoardOriginBulletin) return;
  const BOARD = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v12H4zM8 21l2-4M16 21l-2-4M8 9h8M8 13h5"/></svg>';
  const css = `
.office-stack{display:grid;gap:18px;max-width:980px}
.office-stack h2,.office-stack h3,.office-stack p{margin:0}
.office-item{display:grid;gap:10px;padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--paper);min-width:0}
.office-item[data-new=true]{border-left:4px solid var(--accent)}
.office-item h3{font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.office-tags{display:flex;flex-wrap:wrap;gap:6px}
.office-meta{display:flex;flex-wrap:wrap;gap:3px 15px;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.office-body{font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink-soft)}
.office-item summary,.office-past summary{min-height:44px;display:flex;align-items:center;color:var(--accent-dark);font-size:13px;cursor:pointer}
.office-names{display:flex;flex-wrap:wrap;gap:2px 14px;margin:4px 0 0;padding:0;list-style:none;font-size:13px;line-height:1.8}
.office-past>.office-stack{margin-top:8px}
.project-form .office-check{display:flex;align-items:center;gap:9px;min-height:44px}
.office-check input{width:20px;height:20px;min-height:0!important;flex:none;accent-color:var(--accent)}`;
  const ERRORS = { refused: '権限がないか、ほかの人の変更と重なったため、保存できませんでした。画面を読み込み直して、もう一度お試しください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' };

  function create({ mount, esc, icon, notify, dateLabel, dateControl, openView, refresh, sideChanged, isActive }) {
    // form は書いている途中の内容。item が無ければ新しいお知らせ。
    let form = null, error = '', busy = false, people = {}, shownUnread = new Set();
    const when = time => new Date(time).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const waiting = () => store.uses('bulletin') ? store.unread() : [];
    store.subscribe(() => { sideChanged(); if (isActive()) refresh(); });

    function sideLink(activeView) {
      if (!store.uses('bulletin')) return '';
      const count = waiting().length;
      return `<button type="button" class="side-link" data-action="bulletin-open" ${activeView === 'bulletin' ? 'aria-current="page"' : ''}>${BOARD}<span>掲示板</span>${count ? `<small class="is-new" aria-label="未読${count}件">${count}</small>` : ''}</button>`;
    }
    const placesToWrite = () => store.places().filter(store.canWrite);
    function formMarkup() {
      const { item } = form, places = placesToWrite(), value = key => esc(form[key] || '');
      return `<section class="project-panel"><h2>${item ? 'お知らせを直す' : 'お知らせを載せる'}</h2><form class="project-form" data-bulletin-form style="margin-top:14px">
${item ? '' : places.length > 1 ? `<label>載せる場所<select id="bulletinPlace" name="place">${places.map(id => `<option value="${esc(id)}"${form.place === id ? ' selected' : ''}>${esc(store.placeName(id))}</option>`).join('')}</select></label>` : `<p class="project-note">載せる場所：${esc(store.placeName(places[0]))}</p>`}
<label>題名<input id="bulletinTitle" name="title" maxlength="80" required value="${value('title')}"></label><label>内容<textarea id="bulletinBody" name="body" maxlength="3000" required style="min-height:180px">${value('body')}</textarea></label>
<label>掲載の終わり（任意）${dateControl('until', form.until || '')}</label><label class="office-check"><input type="checkbox" name="confirm" id="bulletinConfirm"${form.confirm ? ' checked' : ''}>「読みました」を押してもらう</label>
<p class="project-note">終わりの日を過ぎると、一覧の下の「掲載を終えたお知らせ」へ移ります。お客さまや患者さんなど、個人が分かる情報は書かないでください。${item ? '内容を直すと、読んだ人も未読に戻ります。' : ''}</p>
${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>${item ? '保存' : '載せる'}</button><button type="button" class="secondary-button" data-action="bulletin-cancel">やめる</button></div></form></section>`;
    }
    function readersMarkup(item) {
      if (!store.canChange(item)) return '';
      const list = people[item.place];
      if (!list) return `<button type="button" class="text-button" data-action="bulletin-readers" data-id="${esc(item.place)}">読んだ人を確かめる</button>`;
      const { read, left } = store.readers(item, list), names = rows => `<ul class="office-names">${rows.map(person => `<li>${esc(person.name)}</li>`).join('')}</ul>`;
      return `<details data-keep="${esc(item.id)}"><summary>読んだ人 ${read.length}／${read.length + left.length}人</summary>${left.length ? `<p class="project-note">まだの人</p>${names(left)}` : ''}${read.length ? `<p class="project-note" style="margin-top:8px">読んだ人</p>${names(read)}` : ''}</details>`;
    }
    function itemMarkup(item) {
      const fresh = !item.read || shownUnread.has(item.id), edited = item.updatedAt > item.at + 1000, id = `data-id="${esc(item.id)}"`;
      return `<article class="office-item" data-new="${fresh}"><div class="office-tags"><span class="tag">${esc(item.placeName)}</span>${fresh ? '<span class="tag">未読</span>' : ''}</div><h3>${esc(item.title)}</h3><p class="office-body">${esc(item.body)}</p>
<div class="office-meta"><span>${esc(item.by)}</span><span>${when(item.at)}</span>${edited ? `<span>変更：${when(item.updatedAt)}</span>` : ''}${item.until ? `<span>${dateLabel(item.until)}まで</span>` : ''}</div>
<div class="project-actions">${item.confirm && !item.read ? `<button type="button" class="primary-button" data-action="bulletin-read" ${id}>${icon('check', 16)} 読みました</button>` : ''}${store.canChange(item) ? `<button type="button" class="text-button" data-action="bulletin-edit" ${id}>直す</button><button type="button" class="text-button project-danger" data-action="bulletin-delete" ${id}>削除</button>` : ''}</div>${readersMarkup(item)}</article>`;
    }
    // 「読みました」を求めないお知らせは、この画面を開いたことで読んだものとする。印の「未読」は、開いている間は残す。
    function readShown(items) {
      const quiet = items.filter(item => !item.read && !item.confirm && !shownUnread.has(item.id));
      for (const item of quiet) { shownUnread.add(item.id); void store.markRead(item); }
    }
    function render() {
      const head = `<div class="page-heading"><div><h1>掲示板</h1><p class="page-desc">全社と部署のお知らせを載せます。会話と違い、流れずに残ります。</p></div>${store.enabled() && placesToWrite().length && !form ? `<button type="button" class="primary-button" data-action="bulletin-new">${icon('plus', 16)} お知らせを載せる</button>` : ''}</div>`;
      if (!store.uses('bulletin') || !store.loaded('bulletins')) return `${head}<section class="project-panel"><p class="project-note" role="status">${!store.enabled() ? '掲示板は、共同データに接続しているときに使えます。' : !store.uses('bulletin') ? 'この企業では使わない設定です。' : store.failed() ? '掲示板を読めませんでした。通信を確認して、画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      const all = store.bulletins(), now = all.filter(item => core.posted(item, store.today())), past = all.filter(item => !core.posted(item, store.today()));
      if (isActive()) readShown(now);
      return `${head}<div class="office-stack">${form ? formMarkup() : ''}${now.map(itemMarkup).join('') || '<section class="project-panel"><p class="project-note">いま載っているお知らせはありません。</p></section>'}
${past.length ? `<details class="office-past" data-keep="past"><summary>掲載を終えたお知らせ（${past.length}件）</summary><div class="office-stack">${past.map(itemMarkup).join('')}</div></details>` : ''}</div>`;
    }

    const find = id => store.bulletins().find(item => item.id === id), focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function run(work, done) {
      if (busy) return false;
      busy = true; error = '';
      const result = await work();
      busy = false;
      if (result.ok) { if (done) notify(done); } else { error = ERRORS[result.error]; notify(error, true); }
      return result.ok;
    }
    async function action(element) {
      const { action: name, id } = element.dataset, item = find(id);
      if (name === 'bulletin-open') { shownUnread = new Set(); return openView('bulletin'); }
      if (name === 'bulletin-new') { form = { place: placesToWrite()[0] }; error = ''; refresh(); return focus('#bulletinTitle'); }
      if (name === 'bulletin-edit') { form = { item, title: item.title, body: item.body, until: item.until, confirm: item.confirm }; error = ''; refresh(); mount.querySelector('[data-bulletin-form]')?.scrollIntoView({ block: 'center' }); return focus('#bulletinTitle'); }
      if (name === 'bulletin-cancel') { form = null; error = ''; return refresh(); }
      if (name === 'bulletin-read') { await run(() => store.markRead(item)); return refresh(); }
      if (name === 'bulletin-readers') { try { people = { ...people, [id]: await store.people(id) }; } catch (cause) { console.warn(cause); notify('読んだ人を確かめられませんでした。', true); } return refresh(); }
      if (name === 'bulletin-delete') { if (root.confirm(`「${item.title}」を削除しますか？元に戻せません。`)) { await run(() => store.removeBulletin(item), 'お知らせを削除しました'); refresh(); } }
    }
    mount.addEventListener('input', event => { const box = event.target.closest?.('[data-bulletin-form]'); if (box && form) form = { ...form, confirm: false, ...Object.fromEntries(new FormData(box)) }; });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-bulletin-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      form = { ...form, confirm: false, ...Object.fromEntries(new FormData(box)) };
      const values = { title: form.title.trim(), body: form.body.trim(), until: form.until, confirm: Boolean(form.confirm) }, { item } = form;
      error = !values.title || !values.body ? '題名と内容を入力してください。' : values.until && values.until < store.today() ? '掲載の終わりは、今日より後の日にしてください。' : '';
      if (!error && await run(() => store.saveBulletin(item?.place || form.place || placesToWrite()[0], item, values), item ? 'お知らせを直しました' : 'お知らせを載せました')) form = null;
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, waiting, show: () => { shownUnread = new Set(); openView('bulletin'); } });
  }
  root.WorkBoardOriginBulletin = Object.freeze({ css, create });
})(window);

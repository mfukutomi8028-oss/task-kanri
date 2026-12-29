// 名前を付けて残した検索条件。自分だけの条件は本人の場所、みんなで使う条件はボードの場所に置く。
//   roomsV2/{board}/personal/{uid}/savedFilters/{id} ・ roomsV2/{board}/views/{id}
// 直す・消すのは作った人と管理者だけ（Rules で判定）。条件は task-filter-core.js の文字列で残す。
(function installOriginSavedFilters(root) {
  'use strict';
  const core = root.WorkBoardTaskFilterCore;
  if (!core || root.WorkBoardOriginSavedFilters) return;

  const LIMIT = 30, NAME_MAX = 40, LOCAL_KEY = 'work-board-saved-filters:';
  const css = `
.saved-filter-dialog{width:min(520px,calc(100% - 28px))}
.saved-filter-dialog form{display:grid;gap:16px}
.saved-filter-dialog fieldset{display:grid;gap:4px;margin:0;padding:0;border:0}
.saved-filter-dialog legend{padding:0;margin-bottom:4px;font-size:13px;font-weight:650;color:var(--ink-soft)}
.saved-filter-dialog .saved-filter-choice{display:flex;align-items:center;gap:10px;min-height:44px;font-size:14px;cursor:pointer}
.saved-filter-choice input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--accent)}
.saved-filter-choice small{display:block;color:var(--muted);font-size:12px;line-height:1.5}
.saved-filter-content{margin:0;padding:11px 13px;border-radius:9px;background:var(--bg);font-size:13px;line-height:1.7;overflow-wrap:anywhere}
.saved-filter-error{margin:0;color:var(--red);font-size:13px;font-weight:650}
.saved-filter-error:empty{display:none}
.saved-filter-dialog .origin-bulk-review-footer{flex-wrap:wrap}
.saved-filter-dialog .origin-bulk-review-footer [data-saved=delete]{margin-right:auto;color:var(--red)}
.saved-filter-dialog .origin-bulk-review-footer .is-main{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.condition-tool.is-open{border-color:var(--accent);color:var(--accent-dark)}
.condition-tool span{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side-filters{margin-bottom:6px}
.side-filters .side-heading{padding-top:8px}
.side-filters .side-list{max-height:none}`;

  const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  function normalizeItem(id, value, shared) {
    const name = text(value?.name, NAME_MAX);
    if (!name || typeof value.query !== 'string') return null;
    let view = null;
    try { view = value.view ? JSON.parse(value.view) : null; } catch { /* 読めない並び順は使わず、条件だけを開く。 */ }
    return { id, name, shared, query: core.encode(core.decode(value.query)), view: view && typeof view === 'object' ? view : null,
      by: String(value.by || ''), byName: text(value.byName, 12), updatedAt: Number(value.updatedAt) || 0 };
  }

  // ---- 保存先 --------------------------------------------------------------
  function createStore(onChange) {
    let session = null, items = { mine: {}, shared: {} };
    const ready = { mine: false, shared: false };
    const localKey = part => {
      const room = new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default';
      return `${LOCAL_KEY}${room}${part === 'mine' ? `:${root.localStorage.getItem('systemTaskUser') || 'default'}` : ''}`;
    };
    const path = part => part === 'shared' ? `roomsV2/${session.roomId}/views` : `roomsV2/${session.roomId}/personal/${session.uid}/savedFilters`;
    const receive = (part, value) => { items = { ...items, [part]: value && typeof value === 'object' ? value : {} }; ready[part] = true; onChange(); };

    void root.WorkBoardSession?.ready.then(next => {
      session = next;
      for (const part of ['mine', 'shared']) {
        if (!session.account) {
          let value = {};
          try { value = JSON.parse(root.localStorage.getItem(localKey(part)) || '{}'); } catch { /* 壊れた控えは使わない。 */ }
          receive(part, value);
          continue;
        }
        const { ref, onValue } = session.sdk.database;
        onValue(ref(session.db, path(part)), snapshot => receive(part, snapshot.val()), error => console.warn('保存した条件を読み込めませんでした', error));
      }
    });

    const list = part => Object.entries(items[part]).map(([id, value]) => normalizeItem(id, value, part === 'shared')).filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    async function write(part, id, value) {
      if (!ready[part]) return { ok: false, error: 'not-ready' };
      const uid = session.uid || '', key = id || `f-${root.crypto.randomUUID()}`;
      if (!session.account) {
        const next = { ...items[part] };
        if (value) next[key] = { ...value, by: uid, updatedAt: Date.now() }; else delete next[key];
        try { root.localStorage.setItem(localKey(part), JSON.stringify(next)); } catch { return { ok: false, error: 'storage' }; }
        receive(part, next);
        return { ok: true, id: key };
      }
      const { ref, set, remove, serverTimestamp } = session.sdk.database, target = ref(session.db, `${path(part)}/${key}`);
      try {
        // 管理者が直しても、作った人は変えない。
        const before = items[part][key];
        await (value ? set(target, { ...value, by: before?.by || uid, byName: before?.byName || session.user, updatedAt: serverTimestamp() }) : remove(target));
        return { ok: true, id: key };
      } catch (error) { console.warn('条件を保存できませんでした', error); return { ok: false, error: 'network' }; }
    }
    const canManage = item => !item.shared || !session?.account || (session.canEdit !== false && item.by === session.uid) || session.role === 'admin';
    return { list, write, canManage, isReady: part => ready[part], find: id => [...list('mine'), ...list('shared')].find(item => item.id === id) || null };
  }

  function create({ mount, esc, icon, notify, getSnapshot, getFilter, getView, countOf, describe, open, isActive, refresh }) {
    let openedId = '', editing = null;
    const store = createStore(() => refresh());
    const canShare = () => getSnapshot().canEdit !== false;
    const isDefault = filter => core.encode(filter) === '';

    // いま開いている条件。名前を付けた後に条件を変えたら changed になる。
    function opened() {
      const query = core.encode(getFilter()), item = store.find(openedId);
      if (item) return query ? { item, changed: item.query !== query } : null;
      const same = query && [...store.list('mine'), ...store.list('shared')].find(other => other.query === query);
      return same ? { item: same, changed: false } : null;
    }

    // ---- 左メニューと条件の行 ----
    function sideMarkup() {
      const current = isActive() ? opened() : null, groups = [['自分だけの条件', store.list('mine')], ['みんなで使う条件', store.list('shared')]];
      return groups.filter(([, items]) => items.length).map(([label, items]) => `<div class="side-filters"><div class="side-heading"><span>${label}</span></div><div class="side-list" role="group" aria-label="${label}">${items.map(item => {
        const count = countOf(core.decode(item.query));
        return `<button type="button" class="side-link" data-action="saved-filter-open" data-id="${esc(item.id)}" ${current?.item.id === item.id ? 'aria-current="page"' : ''}>${icon('filter', 17)}<span title="${esc(item.name)}">${esc(item.name)}</span><small aria-label="${count}件">${count}</small></button>`;
      }).join('')}</div></div>`).join('');
    }
    function barMarkup() {
      const current = opened();
      if (current) return `<button type="button" class="condition-tool is-open" id="savedFilterButton" data-action="saved-filter-edit" title="${esc(current.item.name)}">${icon('bookmark', 15)}<span>${esc(current.item.name)}</span>${current.changed ? '（変更あり）' : ''}</button>`;
      return isDefault(getFilter()) ? '' : `<button type="button" class="condition-tool" id="savedFilterButton" data-action="saved-filter-edit">${icon('bookmark', 15)} この条件を保存</button>`;
    }

    // ---- 保存の画面 ----
    const dialog = document.createElement('dialog');
    dialog.id = 'savedFilterDialog';
    dialog.className = 'origin-bulk-review-dialog saved-filter-dialog';
    dialog.setAttribute('aria-labelledby', 'savedFilterTitle');
    mount.appendChild(dialog);

    function describeFilter(filter) { return describe(filter) || '進行中のタスクすべて'; }
    function draw() {
      const { item, copy } = editing, manage = item && !copy && store.canManage(item), filter = getFilter(), changed = item && item.query !== core.encode(filter);
      const locked = item && !copy && !manage;
      const button = (action, label, main = false) => `<button type="button" data-saved="${action}" class="${main ? 'is-main' : ''}">${label}</button>`;
      const choice = (value, label, note, checked) => `<label class="saved-filter-choice"><input type="radio" name="place" value="${value}" ${checked ? 'checked' : ''}/><span>${label}<small>${note}</small></span></label>`;
      dialog.innerHTML = `<header class="origin-bulk-review-head"><h2 id="savedFilterTitle">${item && !copy ? '保存した条件' : '条件に名前を付けて保存'}</h2></header>
<div class="origin-bulk-review-body"><form class="saved-filter-form">
${locked ? `<p class="saved-filter-content"><strong>${esc(item.name)}</strong><br/>${esc(item.byName ? `${item.byName}さんが作った条件です。` : '')}直す・消すのは、作った人と管理者だけができます。</p>`
    : `<label class="form-field">名前<input name="name" maxlength="${NAME_MAX}" required autocomplete="off" placeholder="例：今週が期限の点検" value="${esc(manage ? item.name : '')}"/></label>`}
<p class="saved-filter-content">${esc(describeFilter(manage && !changed ? core.decode(item.query) : filter))}</p>
${item && !copy ? '' : `${canShare() ? `<fieldset><legend>使う人</legend>${choice('mine', '自分だけ', '他の人には見えません。', true)}${choice('shared', 'みんなで使う', 'このボードの全員の左メニューに出ます。担当の「自分」は、開いた人に読み替えます。', false)}</fieldset>` : ''}`}
${locked ? '' : `<label class="saved-filter-choice"><input type="checkbox" name="view" ${!item || copy || item.view ? 'checked' : ''}/><span>並び順と表示方法も残す<small>一覧・ボードなどの表示、並び順、まとめ方、列も一緒に開きます。</small></span></label>`}
<p class="saved-filter-error" role="alert"></p></form></div>
<footer class="origin-bulk-review-footer">${manage ? button('delete', '削除') : ''}${button('close', '閉じる')}${item && !copy && (changed || locked) ? button('copy', '別の条件として保存', locked) : ''}${locked ? '' : button('save', manage && changed ? '今の条件で上書き' : '保存する', true)}</footer>`;
    }
    const part = selector => dialog.querySelector(selector);
    const fail = message => { part('.saved-filter-error').textContent = message; };
    function edit(copy = false) {
      const current = opened();
      editing = { item: current?.item || null, copy, room: getSnapshot().roomId };
      draw();
      if (!dialog.open) dialog.showModal();
      (part('[name="name"]') || part('.is-main'))?.focus({ preventScroll: true });
    }
    function close() {
      editing = null;
      if (dialog.open) dialog.close();
      (mount.querySelector('#savedFilterButton') || mount.querySelector('#taskConditionAdd'))?.focus({ preventScroll: true });
    }
    const ERRORS = { 'not-ready': '保存した条件を読み込めていません。通信を確認して、もう一度お試しください。', storage: 'この端末に保存できませんでした。', network: '保存できませんでした。通信か権限を確認して、もう一度お試しください。' };
    let saving = false;
    async function run(task, done) {
      if (saving) return;
      saving = true;
      for (const button of dialog.querySelectorAll('footer button')) button.disabled = true;
      const result = await task();
      saving = false;
      if (!result.ok) {
        for (const button of dialog.querySelectorAll('footer button')) button.disabled = false;
        return fail(ERRORS[result.error] || ERRORS.network);
      }
      done(result);
      close();
      refresh();
    }
    function save() {
      const form = part('form'), name = form.elements.name.value.normalize('NFC').replace(/\s+/g, ' ').trim(), { item, copy } = editing;
      if (!name) { fail('名前を入力してください。'); return form.elements.name.focus(); }
      const place = item && !copy ? item.shared ? 'shared' : 'mine' : form.elements.place?.value || 'mine', id = item && !copy ? item.id : '';
      const others = store.list(place).filter(other => other.id !== id);
      if (others.some(other => other.name === name)) { fail('同じ名前の条件があります。別の名前にしてください。'); return form.elements.name.focus(); }
      if (!id && others.length >= LIMIT) return fail(`${place === 'shared' ? 'みんなで使う条件' : '自分だけの条件'}は${LIMIT}件までです。使わない条件を削除してください。`);
      const value = { name, query: core.encode(getFilter()), ...(form.elements.view.checked ? { view: JSON.stringify(getView()) } : {}) };
      void run(() => store.write(place, id, value), result => { openedId = result.id; notify(`条件「${name}」を保存しました。`); });
    }
    function removeItem() {
      const { item } = editing;
      if (!root.confirm(`条件「${item.name}」を削除しますか？${item.shared ? '\nこのボードの全員の左メニューから消えます。' : ''}\nタスクは消えません。`)) return;
      void run(() => store.write(item.shared ? 'shared' : 'mine', item.id, null), () => { openedId = ''; notify(`条件「${item.name}」を削除しました。`); });
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('submit', event => { event.preventDefault(); event.stopPropagation(); save(); });
    dialog.addEventListener('click', event => {
      event.stopPropagation();
      const command = event.target === dialog ? 'close' : event.target.closest('[data-saved]')?.dataset.saved;
      if (command === 'close') close();
      else if (command === 'save') save();
      else if (command === 'copy') edit(true);
      else if (command === 'delete') removeItem();
    });
    for (const type of ['input', 'change']) dialog.addEventListener(type, event => event.stopPropagation());

    function action(element) {
      if (element.dataset.action === 'saved-filter-edit') return edit();
      const item = store.find(element.dataset.id);
      if (!item) return notify('この条件は削除されています。');
      openedId = item.id;
      open(core.decode(item.query), item.view);
    }
    return Object.freeze({ sideMarkup, barMarkup, action, forget() { openedId = ''; }, isOpen: () => dialog.open });
  }

  root.WorkBoardOriginSavedFilters = Object.freeze({ css, LIMIT, create });
})(window);

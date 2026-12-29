// 限定プロジェクトの画面。左メニューの一覧、作るときと設定での「見られる人」、元の場所へ戻る入口、全社と部署の間の移動を受け持つ。
// 保存は project-privacy.js、何を移すかは project-privacy-core.js が決める。
(function installOriginProjectPrivacy(root) {
  'use strict';
  const store = root.WorkBoardProjectPrivacy;
  if (!store || root.WorkBoardOriginProjectPrivacy) return;

  const OPEN_KEY = 'work-board-open-private';
  const LOCK = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const ERRORS = {
    conflict: 'ほかの端末の更新と重なったため、何も変えませんでした。画面を読み込み直して、もう一度お試しください。',
    network: '通信を確認できませんでした。プロジェクトがどちらの場所に見えるかを確かめてから、もう一度お試しください。', 'permission-denied': 'この操作は管理者だけが行えます。',
    'has-files': '添付ファイルがあるため、変えられません。ファイルを別の場所へ保存して添付を消すと、変えられるようになります。', 'has-form': '受付フォームの「追加の項目」で使っているため、変えられません。受付フォームの設定から外してください。',
    'parent-admin': '元の場所の管理者だけが、全員に見えるようにできます。', 'one-project': '限定の中にプロジェクトが2つ以上あるため、変えられません。1つにまとめてください。',
    guests: '社外の人が使っているため、変えられません。先に「部署と権限」で、その人の利用を終えてください。',
    'stray-tasks': 'どのプロジェクトにも入っていないタスクがあるため、変えられません。このプロジェクトに入れるか、消してください。',
    'not-found': 'プロジェクトが見つかりません。ほかの端末で変わった可能性があります。', 'already-moved': '同じものがすでに移した先にあるため、変えられませんでした。'
  };
  const css = `
.side-link .side-lock{flex:none;display:grid;place-items:center;width:17px;color:var(--muted)}
.side-link small.is-due{color:var(--red);font-weight:750}
.side-private{margin:0 0 10px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
.side-private strong{display:flex;align-items:center;gap:7px;font-size:13px}
.side-private p{margin:4px 0 8px;color:var(--muted);font-size:12px;line-height:1.6}
.side-private button{width:100%;min-height:44px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--accent-dark);font-size:13px;font-weight:650}
.privacy-scope{display:grid;gap:4px}
.project-form fieldset.privacy-scope label,.privacy-people label{display:flex;align-items:center;gap:9px;min-height:44px;font-size:14px;font-weight:500;cursor:pointer}
.privacy-scope input,.privacy-people input{flex:none;width:19px;height:19px;min-height:0;margin:0;accent-color:var(--accent)}
.privacy-people{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:0 16px;min-width:0;margin:10px 0 0;padding:0;border:0}
.privacy-people legend{padding:0;font-size:13px;font-weight:650}
.privacy-people small{color:var(--muted);font-weight:400}`;

  function create({ mount, esc, notify, getSnapshot, refresh, isShown }) {
    // 場所の呼び名。部署を使っていない企業では、これまでどおり「ボード」と呼ぶ。
    const company = root.WorkBoardCompany, placeName = id => company.departments().find(item => item.id === id)?.name || (company.departments().length ? '全社' : '元のボード');
    const everyone = () => company.kind() === 'department' ? 'この部署の全員' : company.departments().length ? '企業の全員' : 'このボードの全員';
    company.subscribe(() => refresh());
    let people = null, busy = false, chosen = new Set(), scope = 'all', loading = false;
    store.subscribe(() => refresh());
    const go = (id, project = false) => { try { if (project) root.sessionStorage.setItem(OPEN_KEY, '1'); } catch { /* 今日の画面から始まるだけ */ } root.location.assign(store.link(id)); };
    // 限定プロジェクトへ移った直後だけ、そのプロジェクトの画面から始める。
    function takeOpening() { try { const wanted = store.inside() && root.sessionStorage.getItem(OPEN_KEY); if (wanted) root.sessionStorage.removeItem(OPEN_KEY); return Boolean(wanted); } catch { return false; } }
    const available = () => store.state() === 'ready';

    // 選べる人は、欄を出すときに一度だけ読む。
    function loadPeople() {
      if (people || loading) return;
      loading = true;
      (store.inside() ? store.peopleHere().then(value => value.people) : store.candidates()).then(list => {
        people = list; if (store.inside()) chosen = new Set(list.filter(item => item.included).map(item => item.uid));
      }, error => { console.warn('見られる人の一覧を読めませんでした', error); people = []; }).finally(() => { loading = false; if (isShown()) refresh(); });
    }
    function peopleMarkup() {
      loadPeople();
      if (!people) return '<p class="project-note" role="status">メンバーを確かめています…</p>';
      // 全社では、部署の人をまとめて選べる。複数の部署から選んで進めるプロジェクトのため。
      const groups = !store.inside() && company.kind() === 'company' ? company.departments() : [];
      return `${groups.length ? `<div class="people-groups" role="group" aria-label="部署の人をまとめて選ぶ">${groups.map(item => `<button type="button" data-action="privacy-department" data-id="${esc(item.id)}">${esc(item.name)}の人を選ぶ</button>`).join('')}</div>` : ''}<fieldset class="privacy-people"><legend>見られる人</legend>${people.map(item => `<label><input type="checkbox" data-privacy-person="${esc(item.uid)}"${item.fixed || chosen.has(item.uid) ? ' checked' : ''}${item.fixed ? ' disabled' : ''}>${esc(item.name)}${item.role === 'admin' ? '<small>管理者</small>' : ''}</label>`).join('')}</fieldset>
<p class="project-note">管理者は、いつも見られます。ここで選ばない人には、プロジェクトの名前も、中のタスクや文書も見えません。</p>`;
    }
    // ---- 左メニュー ----------------------------------------------------------
    function sideMarkup() {
      if (!available()) return '';
      if (store.inside()) return `<div class="side-private"><strong>${LOCK}限定プロジェクト</strong><p>選んだ人だけが見られます。</p>${store.parent() ? `<button type="button" data-action="privacy-parent">${esc(placeName(store.parent()))}へ戻る</button>` : ''}</div>`;
      const rows = store.list().filter(item => !item.archived);
      return rows.map(item => `<button type="button" class="side-link" data-action="privacy-open" data-id="${esc(item.id)}" title="${esc(`${item.name}（${item.count}人だけが見られます）`)}"><i class="side-lock">${LOCK}</i><span>${esc(item.name)}</span>${item.due ? `<small class="is-due" aria-label="自分の今日までのタスク${item.due}件">${item.due}</small>` : ''}</button>`).join('');
    }
    // ---- 作るとき ------------------------------------------------------------
    function newMarkup() {
      if (!available() || store.inside() || !store.canManage()) return '';
      return `<fieldset class="privacy-scope"><legend>見られる人</legend><label><input type="radio" name="scope" value="all"${scope === 'all' ? ' checked' : ''}>${everyone()}</label><label><input type="radio" name="scope" value="some"${scope === 'some' ? ' checked' : ''}>選んだ人だけ（限定プロジェクト）</label></fieldset>${scope === 'some' ? `${peopleMarkup()}<p class="project-note">限定プロジェクトは、開くと画面が切り替わります。中のタスクは、元の場所の「今日」や検索には出ません。${company.kind() === 'department' ? 'ほかの部署の人も入れるときは、全社を開いて作ってください。' : ''}</p>` : ''}`;
    }
    // ---- 設定 ----------------------------------------------------------------
    function settingsMarkup(project) {
      if (!available() || !store.canManage()) return '';
      if (store.inside()) return `<section class="project-panel"><h2>${LOCK} 見られる人</h2>${peopleMarkup()}<div class="project-actions" style="margin-top:12px"><button type="button" class="primary-button" data-action="privacy-save"${busy ? ' disabled' : ''}>見られる人を保存</button><button type="button" class="secondary-button" data-action="privacy-release"${busy ? ' disabled' : ''}>全員に見えるようにする</button></div></section>`;
      return `<section class="project-panel"><h2>見られる人</h2><p class="project-note" style="margin:6px 0 12px">いまは、${everyone()}が見られます。選んだ人だけに限ると、タスク・予定・文書・作業時間の記録をまとめて別の場所へ移します。</p>${scope === 'some' ? `${peopleMarkup()}<p class="project-note">すでに届いたお知らせや、書き出したファイルに残る件名は消えません。このプロジェクトの外にあるタスクとの「前提」と「関連」は外れます。</p><div class="project-actions" style="margin-top:12px"><button type="button" class="primary-button" data-action="privacy-restrict" data-id="${esc(project.id)}"${busy ? ' disabled' : ''}>選んだ人だけに限る</button><button type="button" class="secondary-button" data-action="privacy-scope" data-value="all">やめる</button></div>` : '<button type="button" class="secondary-button" data-action="privacy-scope" data-value="some">見られる人を限る</button>'}</section>${relocateMarkup(project)}`;
    }
    // 全社と部署の間の移動。両方の管理者にだけ出す。
    const destinations = () => [...(company.isCompanyAdmin() ? [{ id: company.companyId(), name: '全社' }] : []), ...company.departments().filter(item => item.role === 'admin')].filter(item => item.id !== company.roomId());
    function relocateMarkup(project) {
      const places = destinations();
      if (!places.length) return '';
      return `<section class="project-panel"><h2>置き場所</h2><p class="project-note" style="margin:6px 0 12px">いまは「${esc(company.kind() === 'department' ? placeName(company.roomId()) : '全社')}」にあります。タスク・予定・文書・作業時間の記録をまとめて移します。移した先に入っていない人には、見えなくなります。</p><div class="project-actions"><select id="privacyPlace" class="select-small" style="min-height:44px" aria-label="移す先">${places.map(item => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select><button type="button" class="secondary-button" data-action="privacy-relocate" data-id="${esc(project.id)}"${busy ? ' disabled' : ''}>移す</button></div></section>`;
    }

    async function run(work, done) {
      if (busy) return null;
      busy = true; refresh();
      const result = await work();
      busy = false;
      if (!result.ok) { notify(ERRORS[result.error] || ERRORS.network, true); refresh(); return null; }
      notify(done(result)); return result;
    }
    const statuses = () => getSnapshot().statuses || [];
    async function submitNew(values) {
      const result = await run(() => store.create({ values, uids: [...chosen], statuses: statuses() }), () => '限定プロジェクトを作成しました。開いています…');
      if (result) go(result.id, true);
    }
    async function action(element) {
      const { action: name, id, value } = element.dataset;
      if (name === 'privacy-open') return go(id, true);
      if (name === 'privacy-parent') return go(store.parent());
      if (name === 'privacy-department') {
        const inside = await company.membersOf(id).catch(error => { console.warn('部署の人を読めませんでした', error); return null; });
        if (!inside) return notify('部署の人を読めませんでした。通信を確認して、もう一度お試しください。', true);
        const uids = people.filter(item => !item.fixed && inside.includes(item.uid)).map(item => item.uid), all = uids.every(uid => chosen.has(uid));
        for (const uid of uids) if (all) chosen.delete(uid); else chosen.add(uid);
        refresh(); return mount.querySelector(`[data-action="privacy-department"][data-id="${id}"]`)?.focus({ preventScroll: true });
      }
      if (name === 'privacy-scope') { scope = value; return refresh(); }
      if (name === 'privacy-restrict') {
        if (!root.confirm('このプロジェクトを、選んだ人だけが見られるようにしますか？\nあとから、全員に見えるように戻せます。')) return;
        const result = await run(() => store.restrict({ projectId: id, uids: [...chosen], statuses: statuses() }), value => `タスク${value.count.tasks}件を限定プロジェクトへ移しました。開いています…`);
        if (result) go(result.id, true);
      }
      if (name === 'privacy-release') {
        if (!root.confirm(`「${placeName(store.parent())}」の全員が見られるようにしますか？\nタスク、予定、文書、作業時間の記録を戻します。`)) return;
        const result = await run(() => store.release(), value => `タスク${value.count.tasks}件を「${placeName(store.parent())}」へ戻しました。開いています…`);
        if (result) go(result.id);
      }
      if (name === 'privacy-relocate') {
        const to = mount.querySelector('#privacyPlace').value, place = destinations().find(item => item.id === to)?.name;
        if (!root.confirm(`このプロジェクトを「${place}」へ移しますか？\nこのプロジェクトの外にあるタスクとの「前提」と「関連」は外れます。`)) return;
        const result = await run(() => store.relocate({ projectId: id, to }), value => `タスク${value.count.tasks}件を「${place}」へ移しました。開いています…`);
        if (result) go(result.id);
      }
      if (name === 'privacy-save') { if (await run(() => store.savePeople([...chosen]), value => value.changed ? '見られる人を保存しました。' : '変更はありません。')) { people = null; refresh(); } }
    }
    function change(target) {
      if (target.name === 'scope' && target.closest('.privacy-scope')) { scope = target.value; refresh(); mount.querySelector(`.privacy-scope [value="${scope}"]`)?.focus({ preventScroll: true }); return true; }
      const uid = target.dataset?.privacyPerson;
      if (uid === undefined) return false;
      if (target.checked) chosen.add(uid); else chosen.delete(uid);
      return true;
    }
    return Object.freeze({ takeOpening, sideMarkup, newMarkup, settingsMarkup, action, change, submitNew, reset() { if (!store.inside()) { chosen = new Set(); scope = 'all'; } }, isPrivateNew: () => scope === 'some' });
  }
  root.WorkBoardOriginProjectPrivacy = Object.freeze({ css, create });
})(window);

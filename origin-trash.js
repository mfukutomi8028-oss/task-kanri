// ごみ箱の画面と、消した直後の「元に戻す」。保存は trash-store.js、戻す計算は trash-core.js。
(function installOriginTrash(root) {
  'use strict';
  const store = root.WorkBoardTrash, core = root.WorkBoardTrashCore, NOTICE_TIME = 10000;
  if (!store || !core || root.WorkBoardOriginTrash) return;
  const css = `
.trash-list{display:grid;margin:14px 0 0;padding:0;list-style:none}
.trash-list li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px 16px;padding:12px 0;border-top:1px solid var(--line)}
.trash-list strong{overflow-wrap:anywhere}
.trash-list small{display:block;margin-top:2px;color:var(--muted);font-size:13px;line-height:1.6}
.trash-list small .is-soon{color:var(--red);font-weight:650}
.trash-list .trash-kind{display:inline-block;margin-right:8px;color:var(--muted);font-size:12px}
.done-notice#originTrashNotice{flex-wrap:nowrap}#originTrashNotice p{flex:1 1 auto}#originTrashNotice button{flex:none}
.trash-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
@media(max-width:600px){.trash-list li{grid-template-columns:1fr}.trash-actions{justify-content:flex-start}}`;
  const ERRORS = {
    exists: '同じものが、すでにボードにあります。', gone: 'ごみ箱にありません。ほかの人が先に戻したか、完全に消しました。', 'project-first': 'この文書のプロジェクトも消されています。先にプロジェクトを戻してください。',
    'project-gone': 'この文書のプロジェクトが無くなっているため、戻せません。', changed: 'ほかの人が先に変更しました。もう一度お試しください。', network: '通信できませんでした。もう一度お試しください。',
    files: '添付を消せなかったため、途中で止めました。時間をおいて、もう一度お試しください。', 'permission-denied': 'この操作をする権限がありません。'
  };

  function create({ mount, esc, notify, refresh }) {
    let items = null, state = 'idle', busy = false, timer = 0, undoKeys = null;
    const pad = value => String(value).padStart(2, '0'), day = at => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${pad(d.getMinutes())}`; };
    async function load() {
      if (state === 'loading') return;
      state = 'loading';
      try { items = await store.list(); state = 'ready'; } catch (error) { console.warn('ごみ箱を読めませんでした', error); state = 'error'; }
      refresh();
    }
    function row(item) {
      const left = core.daysLeft(item, Date.now()), together = items.filter(other => other.group === item.group).length;
      return `<li><div><strong><span class="trash-kind">${core.KINDS[item.kind]?.label || ''}</span>${item.number ? `#${item.number} ` : ''}${esc(item.title)}</strong><small>${esc(item.by)}さんが${day(item.at)}に削除・<span${left <= 3 ? ' class="is-soon"' : ''}>${left ? `あと${left}日` : 'まもなく消えます'}</span>${together > 1 ? `・${together}件を一緒に削除` : ''}</small></div>
<div class="trash-actions">${store.canRestore() ? `<button type="button" class="secondary-button" data-action="trash-restore" data-id="${esc(item.key)}" aria-label="「${esc(item.title)}」を元に戻す">元に戻す</button>${together > 1 ? `<button type="button" class="secondary-button" data-action="trash-restore" data-id="${esc(item.key)}" data-value="group">${together}件とも戻す</button>` : ''}` : ''}${store.canErase() ? `<button type="button" class="danger-button" data-action="trash-erase" data-id="${esc(item.key)}" aria-label="「${esc(item.title)}」を完全に消す">完全に消す</button>` : ''}</div></li>`;
    }
    function markup(match, limit) {
      if (state === 'idle') queueMicrotask(() => void load());
      const intro = `<h2>ごみ箱</h2><p class="quiet-small">消したタスク・予定・業務メモ・ナレッジ・文書・プロジェクトを、${core.DAYS}日以内なら戻せます。過ぎたものは、管理者が開いたときに自動で消えます。</p>`;
      if (!store.available()) return `${intro}<p>ログインして使っているときだけ、ごみ箱を使えます。</p>`;
      if (state === 'error') return `${intro}<p role="alert">読み込めませんでした。</p><button type="button" class="secondary-button" data-action="trash-reload">もう一度読み込む</button>`;
      if (!items) return `${intro}<p role="status">読み込んでいます…</p>`;
      const found = items.filter(item => match([item.title, item.by, core.KINDS[item.kind]?.label, item.number ? `#${item.number}` : '']));
      return `${intro}${found.length ? `<ul class="trash-list">${found.slice(0, limit).map(row).join('')}</ul>${found.length > limit ? '<button type="button" class="secondary-button" data-action="tool-more">さらに表示</button>' : ''}` : `<p class="empty">${items.length ? 'あてはまるものはありません。' : 'ごみ箱は空です。'}</p>`}`;
    }
    async function restore(keys) {
      if (busy) return;
      busy = true;
      try {
        const result = await store.restore(keys), lost = result.lost?.length ? `次のつながりは相手が無いため外しました：${result.lost.join('、')}` : '';
        notify(result.ok ? `${result.done > 1 ? `${result.done}件を` : ''}元に戻しました。${lost}` : `${result.done ? `${result.done}件を戻し、途中で止まりました。` : '戻せませんでした。'}${ERRORS[result.error] || ''}`);
      } finally { busy = false; void load(); }
    }
    async function action(element) {
      const name = element.dataset.action, item = items?.find(other => other.key === element.dataset.id);
      if (name === 'trash-reload') { state = 'idle'; return refresh(); }
      if (!item || busy) return;
      if (name === 'trash-restore') return restore(element.dataset.value === 'group' ? items.filter(other => other.group === item.group).map(other => other.key) : [item.key]);
      if (!root.confirm(`「${item.title}」を完全に消しますか？\n${['task', 'document'].includes(item.kind) ? '付いているファイルも消えます。' : ''}もう戻せません。`)) return;
      busy = true;
      try { const result = await store.erase([item]); notify(result.ok ? '完全に消しました。' : `消せませんでした。${ERRORS[result.error] || ''}`); } finally { busy = false; void load(); }
    }

    // ---- 消した直後の「元に戻す」 ----
    const box = document.createElement('div');
    box.className = 'done-notice'; box.id = 'originTrashNotice'; box.hidden = true; box.setAttribute('role', 'status');
    mount.appendChild(box);
    const hide = () => { clearTimeout(timer); box.hidden = true; box.replaceChildren(); undoKeys = null; };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => { if (box.matches(':hover') || box.contains(mount.activeElement)) wait(); else hide(); }, NOTICE_TIME); };
    // 消したことのお知らせなら、「元に戻す」を付けて代わりに出す。出したら true。
    function offer(message) {
      if (!/削除しました/.test(message)) return false;
      const keys = store.claim();
      if (!keys || !store.canRestore()) return false;
      const done = mount.querySelector('#originDoneNotice'), toast = mount.querySelector('#originToast');
      if (done) done.hidden = true; if (toast) toast.hidden = true;
      // 削除の処理が出す同じ内容のお知らせは重ねない。失敗のお知らせは残す。
      const plain = document.getElementById('toast');
      if (plain && !plain.classList.contains('is-error')) plain.hidden = true;
      box.innerHTML = `<p>${esc(message)}</p><button type="button" data-trash-undo>元に戻す</button><button type="button" class="done-close" data-trash-close aria-label="閉じる">×</button>`;
      undoKeys = keys; box.hidden = false; wait();
      return true;
    }
    box.addEventListener('click', event => {
      event.stopPropagation();
      const keys = undoKeys;
      if (event.target.closest('[data-trash-close]')) return hide();
      if (event.target.closest('[data-trash-undo]') && keys && !busy) { hide(); void restore(keys); }
    });
    store.subscribe(() => { if (state === 'ready') state = 'idle'; });
    return Object.freeze({ markup, action, offer });
  }
  root.WorkBoardOriginTrash = Object.freeze({ css, create });
})(window);

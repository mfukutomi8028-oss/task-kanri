// 検索欄を空のまま開いたときに出す「最近開いたもの」。この端末の中にだけ、種類と番号を残す。
// ログアウトすると、board-session.js がほかの控えと一緒に消す。
(function installOriginRecent(root) {
  'use strict';
  if (root.WorkBoardOriginRecent) return;
  const LOCAL_KEY = 'work-board-recent:', KEPT = 30, SHOWN = 10;
  const KINDS = Object.freeze({ tasks: 'タスク', todos: 'ToDo', events: '予定', memos: 'メモ' });
  const css = `.origin-recent-title{margin:0;padding:10px 12px 6px;color:var(--muted);font-size:12px;font-weight:700}`;

  function create({ esc, getSnapshot, find, detail }) {
    const key = () => `${LOCAL_KEY}${getSnapshot().roomId}:${getSnapshot().currentUser}`;
    function read() {
      try { const value = JSON.parse(root.localStorage.getItem(key()) || '[]'); return Array.isArray(value) ? value.filter(item => KINDS[item?.kind] && item.id) : []; } catch { return []; }
    }
    function remember(kind, id) {
      if (!KINDS[kind] || !id) return;
      const next = [{ kind, id }, ...read().filter(item => item.kind !== kind || item.id !== id)].slice(0, KEPT);
      try { root.localStorage.setItem(key(), JSON.stringify(next)); } catch { /* 残せなくても、開く操作は続ける */ }
    }
    // 消えたものと、見られなくなったものは出さない。
    function markup() {
      const items = read().map(item => ({ ...item, record: find(item.kind, item.id) })).filter(item => item.record).slice(0, SHOWN);
      return items.length ? `<h2 class="origin-recent-title">最近開いたもの</h2><div class="origin-search-list">${items.map(({ kind, id, record }) => `<button type="button" class="search-hit" data-action="search-open" data-kind="${kind}" data-id="${esc(id)}"><strong>${esc(record.title)}</strong><span>${[KINDS[kind], detail(kind, record)].filter(Boolean).map(esc).join(' · ')}</span></button>`).join('')}</div>` : '';
    }
    return Object.freeze({ remember, markup });
  }
  root.WorkBoardOriginRecent = Object.freeze({ css, create });
})(globalThis);

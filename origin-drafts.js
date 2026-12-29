// 書きかけのタスクとコメントを、この端末にだけ残す。
// 7日で消え、ログアウトしたとき（board-session.js）と、別の人がログインしたときも消す。
(function installOriginDrafts(root) {
  'use strict';
  if (root.WorkBoardOriginDrafts) return;
  const PREFIX = 'work-board-draft:', KEEP = 7 * 86400000;

  const css = `
.draft-banner{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 14px;padding:11px 14px;border:1px solid var(--accent);border-radius:10px;background:var(--accent-bg);color:var(--ink);font-size:13px;line-height:1.6}
.draft-banner p{flex:1 1 220px;margin:0}.draft-banner small{display:block;color:var(--ink-soft)}
.draft-banner button{min-height:44px}
#originCommentForm .draft-banner{grid-column:1/-1;margin:0}`;

  const keys = () => Object.keys(localStorage).filter(key => key.startsWith(PREFIX));
  function parse(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }

  function create({ esc, getSnapshot, now = Date.now }) {
    const owner = () => `${PREFIX}${encodeURIComponent(getSnapshot().roomId)}:${encodeURIComponent(getSnapshot().currentUser)}:`;
    const keyOf = (kind, id) => `${owner()}${kind}:${id || 'new'}`;
    // 端末を共用しているとき、前の人の書きかけを残さない。自動ログアウトを使う端末では、戻ってきた本人が続けられるよう、期限まで残す。
    function purge() {
      const user = `:${encodeURIComponent(getSnapshot().currentUser)}:`, shared = Boolean(root.WorkBoardIdle?.minutes());
      try {
        for (const key of keys()) {
          const at = Number(parse(key)?.at) || 0;
          if (!shared && !key.includes(user) || now() - at > KEEP) localStorage.removeItem(key);
        }
      } catch { /* 端末に保存できない設定では、下書きを使わない */ }
    }
    return Object.freeze({
      purge,
      read(kind, id) {
        const draft = parse(keyOf(kind, id));
        return draft && now() - Number(draft.at) <= KEEP ? draft : null;
      },
      write(kind, id, value) { try { localStorage.setItem(keyOf(kind, id), JSON.stringify({ ...value, at: now() })); } catch { /* 同上 */ } },
      clear(kind, id) { try { localStorage.removeItem(keyOf(kind, id)); } catch { /* 同上 */ } },
      banner(draft, kind, note = '') {
        const at = new Date(draft.at), time = `${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
        return `<div class="draft-banner" role="group" aria-label="前回の入力"><p>前回の入力が残っています。<small>${esc(time)}の入力${note ? `。${esc(note)}` : ''}</small></p>
<button type="button" class="primary-button" data-action="draft-restore" data-kind="${esc(kind)}">続ける</button><button type="button" class="secondary-button" data-action="draft-discard" data-kind="${esc(kind)}">破棄する</button></div>`;
      }
    });
  }
  root.WorkBoardOriginDrafts = Object.freeze({ css, create });
})(window);

// コメント欄へ入れる定型文。この端末の中だけに、使う人ごとに残す。
(function installOriginCommentPhrases(root) {
  'use strict';
  if (root.WorkBoardOriginCommentPhrases) return;
  const LIMIT = 20, LENGTH = 200, PREFIX = 'workBoardCommentPhrases:';
  const FIRST = Object.freeze(['確認しました。', '対応を始めます。', '対応が終わりました。ご確認をお願いします。']);
  const css = `
.phrase-menu{position:relative}
.phrase-menu>summary{display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-weight:650;list-style:none;cursor:pointer}
.phrase-menu>summary::-webkit-details-marker{display:none}
.phrase-box{display:grid;gap:4px;margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
.phrase-row{display:grid;grid-template-columns:minmax(0,1fr) 44px;gap:4px}
.phrase-row button{min-height:44px;border:0;border-radius:8px;background:transparent;color:var(--ink);font:inherit}
.phrase-row [data-phrase]{padding:8px 10px;text-align:left;overflow-wrap:anywhere}
.phrase-row [data-phrase-remove]{display:grid;place-items:center;color:var(--muted)}
.phrase-row button:hover{background:var(--accent-bg)}
.phrase-add{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;padding-top:10px;border-top:1px solid var(--line)}
.phrase-add input{flex:1 1 200px;min-width:0;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit}
.phrase-box p{margin:4px 0 0;font-size:12px;color:var(--muted)}`;

  // insert(form, text) は、コメント欄の書いている位置へ文を入れる。
  function create({ mount, esc, icon, notify, getSnapshot, insert }) {
    const key = () => PREFIX + encodeURIComponent(getSnapshot().currentUser);
    function list() {
      try {
        const saved = JSON.parse(localStorage.getItem(key()));
        return Array.isArray(saved) ? saved.filter(text => typeof text === 'string' && text.trim()).slice(0, LIMIT) : [...FIRST];
      } catch { return [...FIRST]; }
    }
    function save(phrases) {
      try { localStorage.setItem(key(), JSON.stringify(phrases)); return true; }
      catch { notify('この端末には定型文を保存できませんでした。'); return false; }
    }
    const boxMarkup = () => {
      const phrases = list();
      return `${phrases.map((text, index) => `<div class="phrase-row"><button type="button" data-phrase="${index}">${esc(text)}</button><button type="button" data-phrase-remove="${index}" aria-label="定型文「${esc(text)}」を消す">${icon('trash', 15)}</button></div>`).join('')}
${phrases.length < LIMIT ? `<div class="phrase-add"><input type="text" maxlength="${LENGTH}" aria-label="新しい定型文" placeholder="よく使う文を入力" data-phrase-text><button type="button" class="secondary-button" data-phrase-add>追加</button></div>` : ''}<p>${LIMIT}件まで。この端末の中だけに保存します。</p>`;
    };
    const markup = () => `<details class="phrase-menu"><summary>定型文</summary><div class="phrase-box">${boxMarkup()}</div></details>`;
    function redraw(menu, focus) {
      menu.querySelector('.phrase-box').innerHTML = boxMarkup();
      (menu.querySelector(focus) || menu.querySelector('summary')).focus({ preventScroll: true });
    }
    function add(menu) {
      const text = menu.querySelector('[data-phrase-text]').value.trim(), phrases = list();
      if (!text) return;
      if (phrases.includes(text)) return notify('同じ定型文があります。');
      if (save([...phrases, text])) redraw(menu, '[data-phrase-text]');
    }
    mount.addEventListener('click', event => {
      const menu = event.target.closest?.('.phrase-menu'), button = menu && event.target.closest('button');
      if (!button) return;
      const { phrase, phraseRemove } = button.dataset;
      if (phrase !== undefined) {
        const text = list()[Number(phrase)];
        menu.open = false;
        if (text) insert(menu.closest('form'), text);
      } else if (phraseRemove !== undefined) {
        if (save(list().filter((_, index) => index !== Number(phraseRemove)))) redraw(menu, '[data-phrase]');
      } else if (button.hasAttribute('data-phrase-add')) add(menu);
    });
    mount.addEventListener('keydown', event => {
      const menu = event.target.closest?.('.phrase-menu');
      if (!menu || event.isComposing) return;
      if (event.key === 'Escape' && menu.open) { event.preventDefault(); event.stopPropagation(); menu.open = false; menu.querySelector('summary').focus(); }
      // この欄のEnterは定型文の追加。コメントは送らない。
      else if (event.key === 'Enter' && event.target.matches('[data-phrase-text]')) { event.preventDefault(); event.stopPropagation(); add(menu); }
    }, true);
    return Object.freeze({ markup });
  }
  root.WorkBoardOriginCommentPhrases = Object.freeze({ css, create });
})(window);

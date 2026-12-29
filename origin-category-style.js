// 分類ごとの色と、説明の書き出しのテンプレート。管理画面の設定欄、一覧などに添える色の印、編集画面への書き込みを受け持つ。
// 決まりは project-core.js、保存は app.js（category.style）にある。
(function installOriginCategoryStyle(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || root.WorkBoardOriginCategoryStyle) return;

  const css = `
.category-dot{flex:none;display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:50%;background:var(--p);vertical-align:.04em}
.origin-tool-row:has(>.category-style){flex-wrap:wrap;gap:4px 12px}
.category-style{flex:1 1 100%;min-width:0}
.category-style>summary{display:flex;align-items:center;gap:8px;min-height:44px;color:var(--ink-soft);font-size:13px;cursor:pointer}
.category-style>summary::before{content:"";width:7px;height:7px;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:rotate(-45deg);transition:transform .15s}
.category-style[open]>summary::before{transform:rotate(45deg)}
.category-style>summary .category-dot{margin-right:0}
.category-style-fields{display:grid;gap:14px;max-width:640px;padding:6px 0 12px}
.category-style-fields fieldset{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;padding:0;border:0;min-width:0}
.category-style-fields legend{padding:0 0 4px;font-size:13px;font-weight:650;color:var(--ink-soft)}
.category-style-fields fieldset label{display:flex;align-items:center;gap:7px;min-height:44px;font-size:13px;cursor:pointer}
.category-style-fields fieldset input{flex:none;width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}
.category-style-fields fieldset .category-dot{width:12px;height:12px;margin-right:0}
.category-style-fields textarea{min-height:132px;line-height:1.7;resize:vertical}
.category-starter{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-top:8px;color:var(--muted);font-size:12px}
.category-starter[hidden]{display:none}`;

  const EXAMPLE = '現象：\n場所：\n確認したこと：';

  function create({ mount, esc, getSnapshot, send, refresh, attach, formatOf, onApplied }) {
    const styleOf = name => core.categoryStyle(getSnapshot()?.categoryStyles, name);
    const dot = name => { const { color } = styleOf(name); return color ? `<i class="category-dot" style="--p:var(--p-${color})" aria-hidden="true"></i>` : ''; };

    // ---- 設定 --------------------------------------------------------------
    // 保存するまでの入力。ほかの操作で画面を描き直しても失わない。
    const drafts = new Map(), opened = new Set();
    const draftOf = name => drafts.get(name) || styleOf(name);
    function settings(name) {
      const saved = styleOf(name), draft = draftOf(name), radio = (value, label) =>
        `<label><input type="radio" name="category-color:${esc(name)}" data-category-color="${esc(name)}" value="${value}" ${draft.color === value ? 'checked' : ''}/>${value ? `<i class="category-dot" style="--p:var(--p-${value})"></i>` : ''}${label}</label>`;
      return `<details class="category-style" data-category-style="${esc(name)}" ${opened.has(name) ? 'open' : ''}><summary>${dot(name)}色とテンプレート${saved.template ? '（テンプレートあり）' : ''}</summary><div class="category-style-fields">
<fieldset><legend>色</legend>${radio('', 'なし')}${core.COLORS.map(color => radio(color, core.COLOR_NAMES[color])).join('')}</fieldset>
<label class="form-field">説明の書き出し（任意）<textarea data-category-template="${esc(name)}" maxlength="${core.LIMITS.categoryTemplate}" placeholder="${esc(EXAMPLE)}">${esc(draft.template)}</textarea><span class="quiet-small">タスクでこの分類を選ぶと、説明が空のときだけ入ります。書いた説明は変わりません。</span></label>
<div><button type="button" class="secondary-button" data-action="category-style-save" data-value="${esc(name)}">色とテンプレートを保存</button></div></div></details>`;
    }
    mount.addEventListener('input', event => {
      const { categoryColor, categoryTemplate } = event.target.dataset || {}, name = categoryColor ?? categoryTemplate;
      if (name === undefined) return;
      drafts.set(name, { ...draftOf(name), ...(categoryColor === undefined ? { template: event.target.value } : { color: event.target.value }) });
    });
    mount.addEventListener('toggle', event => {
      const name = event.target.dataset?.categoryStyle;
      if (name !== undefined) opened[event.target.open ? 'add' : 'delete'](name);
    }, true);
    async function save(name) {
      const { color, template } = draftOf(name), { roomId, currentUser, categoryStyleRevision } = getSnapshot();
      if (await send({ type: 'category.style', name, color, template, revision: categoryStyleRevision, ownerRoom: roomId, ownerUser: currentUser }, `「${name}」の色とテンプレートを保存しました`)) {
        drafts.delete(name); opened.delete(name); refresh();
      }
    }

    // ---- 編集画面 ----------------------------------------------------------
    // 説明が空か、入れたテンプレートのまま手を加えていないときだけ書き換える。
    const inserted = new WeakMap();
    const untouched = form => {
      const last = inserted.get(form), text = form.elements.desc.value;
      return !text.trim() || Boolean(last && text === last.text && JSON.stringify(formatOf(form)) === last.format);
    };
    function insert(form) {
      const text = styleOf(form.elements.category.value).template;
      if (!untouched(form) || form.elements.desc.value === text) return offer(form);
      attach(form, text);
      inserted.set(form, { text, format: JSON.stringify(formatOf(form)) });
      offer(form); onApplied();
    }
    // 最初から選ばれている分類のテンプレートは勝手に入れず、押して入れられるようにする。
    function offer(form) {
      const box = form.querySelector('[data-category-starter]'), name = form.elements.category?.value;
      if (!box) return;
      box.hidden = Boolean(form.elements.desc.value.trim()) || !styleOf(name).template;
      box.innerHTML = box.hidden ? '' : `<button type="button" class="secondary-button" data-action="category-starter">「${esc(name)}」のテンプレートを入れる</button>`;
    }
    return Object.freeze({ dot, color: name => styleOf(name).color || '', settings, save, insert, offer, slot: '<div class="category-starter" data-category-starter hidden></div>' });
  }

  root.WorkBoardOriginCategoryStyle = Object.freeze({ css, create });
})(globalThis);

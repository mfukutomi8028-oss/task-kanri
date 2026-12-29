// チェックリストの並べ替えと、チェックリスト・ToDoの入力欄への複数行の貼り付け。
(function installOriginListEntry(root) {
  'use strict';
  if (root.WorkBoardOriginListEntry) return;
  const PASTE_LIMIT = 50, CHECK_LIMIT = 80, CHECK_LENGTH = 180;
  const css = `
#originTaskChecks .origin-checkrow{grid-template-columns:28px 22px minmax(0,1fr) 42px}
#originTaskChecks .origin-checkrow .check-grip{width:28px;border-color:transparent;background:transparent;color:var(--muted);cursor:grab;touch-action:none}
#originTaskChecks .origin-checkrow .check-grip:hover{border-color:var(--line);color:var(--ink)}
#originTaskChecks .origin-checkrow.is-moving{position:relative;z-index:1;border-radius:9px;background:var(--accent-bg);box-shadow:0 0 0 2px var(--accent)}
#originTaskChecks .origin-checkrow.is-moving .check-grip{cursor:grabbing}
.list-paste{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0;padding:11px 13px;border:1px solid var(--accent);border-radius:10px;background:var(--accent-bg);font-size:13px;line-height:1.6}
.list-paste p{flex:1 1 100%;margin:0}
.list-paste button{min-height:44px}`;
  const grip = '<button type="button" class="check-grip" data-check-grip aria-label="この項目を動かす。上下の矢印キーでも動かせます" title="つまんで並べ替え（Alt＋↑↓）"><svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></svg></button>';

  // 貼り付けた文字を項目に分ける。行の先頭の「・」「-」「1.」「□」は外す。「1.5倍」や「-5度」は外さない。
  function split(text) {
    return String(text || '').replace(/\u00a0/g, ' ').split(/\r\n|\r|\n/)
      .map(line => line.replace(/\t+/g, ' ').trim().replace(/^(?:[・●○■□☐☑✓✔•◦]\s*|\[[ xX]?\]\s*|[-‐–*]\s+|[(（]\d{1,3}[)）]\s*|\d{1,3}[.．)）](?!\d)\s*|[①-⑳]\s*)/, '').trim())
      .filter(Boolean);
  }

  // addTodo は1件を保存し、成功したら true を返す。checkRow はチェックリストの1行のHTML。
  function create({ mount, esc, notify, checkRow, onChecksChanged, addTodo, todoLimit, afterTodos }) {
    let paste = null, moving = null, saving = false;
    const checks = () => mount.querySelector('#originTaskChecks');

    // ---- 複数行の貼り付け ---------------------------------------------------
    function markup(kind) {
      if (paste?.kind !== kind) return '';
      const count = paste.lines.length, long = paste.lines.filter(line => line.length > paste.length).length;
      const notes = [paste.over && `${PASTE_LIMIT}件を超えた${paste.over}行は入りません。`, long && `${long}件は長いため、${paste.length}文字までになります。`].filter(Boolean).join('');
      return `<p>${paste.failed ? `残りの${count}件を登録できませんでした。` : `${count}行を貼り付けました。`}${notes}</p><button type="button" class="primary-button" data-paste="items" ${saving ? 'disabled' : ''}>${paste.failed ? 'もう一度登録する' : `${count}件の項目にする`}</button>${paste.failed ? '' : `<button type="button" class="secondary-button" data-paste="one" ${saving ? 'disabled' : ''}>1件のまま入れる</button>`}<button type="button" class="secondary-button" data-paste="cancel" ${saving ? 'disabled' : ''}>やめる</button>`;
    }
    const slot = kind => { const body = markup(kind); return `<div data-paste-slot="${kind}" role="group" aria-label="貼り付けた行の入れ方" ${body ? 'class="list-paste"' : 'hidden'}>${body}</div>`; };
    function paint() {
      for (const box of mount.querySelectorAll('[data-paste-slot]')) {
        const body = markup(box.dataset.pasteSlot);
        box.innerHTML = body; box.hidden = !body; box.classList.toggle('list-paste', Boolean(body));
      }
    }
    const targetOf = element => element.matches?.('#originTaskChecks [name="checkText"]') ? 'check'
      : element.matches?.('[data-form="quick-todo"] [name="title"]') ? 'todo' : '';
    mount.addEventListener('paste', event => {
      const input = event.target, kind = targetOf(input), text = event.clipboardData?.getData('text/plain') || '';
      if (!kind || saving) return;
      const lines = split(text);
      if (lines.length < 2) return;
      event.preventDefault();
      paste = { kind, lines: lines.slice(0, PASTE_LIMIT), over: Math.max(0, lines.length - PASTE_LIMIT), length: kind === 'check' ? CHECK_LENGTH : todoLimit(), input, at: [input.selectionStart, input.selectionEnd] };
      paint();
      const box = mount.querySelector(`[data-paste-slot="${kind}"]`);
      box?.scrollIntoView({ block: 'nearest' }); box?.querySelector('button')?.focus({ preventScroll: true });
    });
    function pasteOne() {
      const { kind, lines, input, at } = paste;
      const target = input.isConnected ? input : mount.querySelector('[data-form="quick-todo"] [name="title"]');
      finish();
      if (!target) return;
      const value = target.value.slice(0, at[0]) + lines.join(' ') + target.value.slice(at[1]);
      target.value = value.slice(0, target.maxLength > 0 ? target.maxLength : undefined);
      if (target.value !== value) notify(`長いため、${target.maxLength}文字までを入れました。`);
      target.dispatchEvent(new Event('input', { bubbles: true })); target.focus({ preventScroll: true });
      if (kind === 'check') onChecksChanged();
    }
    function pasteChecks() {
      const { lines, input } = paste, list = checks(), row = input.closest('.origin-checkrow'), empty = row && !input.value.trim();
      const room = CHECK_LIMIT - list.children.length + (empty ? 1 : 0);
      if (lines.length > room) return notify(`チェック項目は${CHECK_LIMIT}件までです。あと${room}件入ります。`);
      const html = lines.map(line => checkRow({ text: line.slice(0, CHECK_LENGTH), done: false })).join('');
      if (row) row.insertAdjacentHTML('afterend', html); else list.insertAdjacentHTML('beforeend', html);
      const last = row ? [...list.children][[...list.children].indexOf(row) + lines.length] : list.lastElementChild;
      if (empty) row.remove();
      finish(); onChecksChanged();
      last?.querySelector('[name="checkText"]')?.focus();
    }
    async function pasteTodos() {
      saving = true; paint();
      const total = paste.lines.length, limit = todoLimit();
      // 新しいToDoは一番上に入る。貼った順に並ぶよう、下の行から登録する。
      while (paste.lines.length && await addTodo(paste.lines.at(-1).slice(0, limit))) paste.lines.pop();
      const left = paste.lines.length;
      saving = false;
      if (left) { paste.failed = true; paste.over = 0; } else paste = null;
      paint(); afterTodos();
      notify(left ? `${total - left}件を登録しました。残りの${left}件は登録できていません。` : `ToDoを${total}件追加しました`);
    }
    function finish() { paste = null; paint(); }
    mount.addEventListener('click', event => {
      const action = event.target.closest?.('[data-paste]')?.dataset.paste;
      if (!action || !paste || saving) return;
      if (action === 'one') pasteOne();
      else if (action === 'cancel') { const { input } = paste; finish(); if (input.isConnected) input.focus({ preventScroll: true }); }
      else if (paste.kind === 'check') pasteChecks();
      else void pasteTodos();
    });

    // ---- 並べ替え -----------------------------------------------------------
    function step(row, direction, focus) {
      const other = direction < 0 ? row.previousElementSibling : row.nextElementSibling;
      if (!other) return;
      if (direction < 0) other.before(row); else other.after(row);
      row.querySelector(focus)?.focus(); row.scrollIntoView({ block: 'nearest' });
      onChecksChanged();
    }
    mount.addEventListener('keydown', event => {
      const row = event.target.closest?.('#originTaskChecks .origin-checkrow');
      if (!row || event.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const onGrip = event.target.matches('[data-check-grip]');
      if (event.ctrlKey || event.metaKey || event.shiftKey || (!event.altKey && !onGrip)) return;
      event.preventDefault(); event.stopPropagation();
      step(row, event.key === 'ArrowUp' ? -1 : 1, onGrip ? '[data-check-grip]' : '[name="checkText"]');
    }, true);
    // 行を動かすと入力位置がこの画面から外れることがあるので、中止のキーは全体で受け取る。
    root.addEventListener('keydown', event => {
      if (moving && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); drop(true); }
    }, true);
    mount.addEventListener('pointerdown', event => {
      const handle = event.target.closest?.('[data-check-grip]');
      if (!handle || event.button !== 0) return;
      const row = handle.closest('.origin-checkrow');
      moving = { row, handle, id: event.pointerId, before: [...checks().children], changed: false };
      row.classList.add('is-moving');
      handle.setPointerCapture(event.pointerId);
    });
    mount.addEventListener('pointermove', event => {
      if (event.pointerId !== moving?.id) return;
      const { row } = moving, middle = item => { const box = item.getBoundingClientRect(); return box.top + box.height / 2; };
      let previous = row.previousElementSibling, next = row.nextElementSibling;
      while (previous && event.clientY < middle(previous)) { previous.before(row); previous = row.previousElementSibling; moving.changed = true; }
      while (next && event.clientY > middle(next)) { next.after(row); next = row.nextElementSibling; moving.changed = true; }
      if (!moving.handle.hasPointerCapture(event.pointerId)) moving.handle.setPointerCapture(event.pointerId);
      const body = row.closest('.sheet-body'), area = body?.getBoundingClientRect();
      if (area) body.scrollTop += event.clientY < area.top + 40 ? -12 : event.clientY > area.bottom - 40 ? 12 : 0;
    });
    function drop(cancel = false) {
      const { row, handle, before, changed } = moving;
      row.classList.remove('is-moving'); moving = null;
      if (cancel) checks()?.append(...before.filter(item => item.isConnected));
      else if (changed) onChecksChanged();
      handle.focus({ preventScroll: true });
    }
    for (const type of ['pointerup', 'pointercancel']) mount.addEventListener(type, event => { if (event.pointerId === moving?.id) drop(type === 'pointercancel'); });

    return Object.freeze({ slot, leave: () => { if (paste?.kind === 'check') paste = null; } });
  }

  root.WorkBoardOriginListEntry = Object.freeze({ css, grip, split, create });
})(globalThis);

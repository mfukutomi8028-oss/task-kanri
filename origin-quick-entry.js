// タスクの件名に「明日 @担当 !高 #分類」のように書くと、期限・担当・優先度・分類の欄へ入れる。
// 読み取るのは、前後に空白がある語だけ。「明日の会議」のような件名の一部は、そのまま残す。
(function installOriginQuickEntry(root) {
  'use strict';
  if (root.WorkBoardOriginQuickEntry) return;
  const PRIORITIES = ['緊急', '高', '中', '低'], DAYS = '日月火水木金土';
  const LABELS = { due: '期限', dueTime: '時刻', assignee: '担当', priority: '優先度', category: '分類' };
  const css = `
#editForm .form-field:has(>[data-quick-entry])>label{margin-bottom:0}
.quick-entry{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:7px;font-size:12px;font-weight:500;line-height:1.6;color:var(--muted)}
.quick-entry p{margin:0;flex:1 1 100%}
.quick-entry button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:4px 11px;border:1px solid var(--accent);border-radius:18px;background:var(--accent-bg);color:var(--ink);font:inherit;font-weight:650}
.quick-entry button.is-candidate{border-style:dashed;background:var(--paper)}
.quick-entry button:hover{border-color:var(--accent-dark)}
@media(pointer:coarse){.quick-entry button{min-height:44px;padding-inline:14px}}`;

  const plain = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const pad = value => String(value).padStart(2, '0');
  const iso = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const dayText = date => { const day = new Date(`${date}T00:00`); return `${day.getMonth() + 1}月${day.getDate()}日（${DAYS[day.getDay()]}）`; };

  function readDate(word, today) {
    const day = new Date(`${today}T00:00`), add = count => iso(new Date(day.getFullYear(), day.getMonth(), day.getDate() + count));
    const fixed = { 今日: 0, 本日: 0, 明日: 1, 明後日: 2, あさって: 2 }[word];
    if (fixed !== undefined) return add(fixed);
    if (word === '月末') return iso(new Date(day.getFullYear(), day.getMonth() + 1, 0));
    let match = word.match(/^(\d{1,3})日後$/);
    if (match) return add(Number(match[1]));
    match = word.match(/^(来週の?)?([日月火水木金土])曜日?$/);
    if (match) {
      const target = DAYS.indexOf(match[2]);
      // 「来週」は、次の月曜から始まる週。付けないときは、今日より後で最初のその曜日。
      return add(match[1] ? ((8 - day.getDay()) % 7 || 7) + (target + 6) % 7 : (target - day.getDay() + 7) % 7 || 7);
    }
    if (!/^(\d{4}[/-])?\d{1,2}[/-]\d{1,2}$|^(\d{4}年)?\d{1,2}月\d{1,2}日$/.test(word)) return '';
    // 「3-5」は範囲や番号のことが多いので、年のないハイフンは日付としない。
    if (/^\d{1,2}-\d{1,2}$/.test(word)) return '';
    return root.WorkBoardOriginTaskGrid.readDue(word, day.getTime())?.date || '';
  }
  function readTime(word) {
    const match = word.match(/^(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分|(半))?)$/);
    if (!match) return '';
    const hour = Number(match[1]), minute = match[4] ? 30 : Number(match[2] || match[3] || 0);
    return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : '';
  }
  // 同じ名前があればそれを、なければその文字を含むものを返す。
  function matches(word, values) {
    const wanted = plain(word), exact = values.filter(value => plain(value) === wanted);
    return !wanted ? [] : exact.length ? exact : values.filter(value => plain(value).includes(wanted));
  }

  // 同じ種類の語が2つあるときは、先のものだけを読み取る。ignored は、本人が外した語。
  function parse(text, { today, assignees, categories, ignored = new Set() }) {
    const tokens = [], taken = new Set();
    for (const found of String(text || '').matchAll(/[^\s\u3000]+/g)) {
      const raw = found[0], word = raw.normalize('NFKC'), mark = word[0], rest = word.slice(1);
      let field = '', value = '', options = [];
      if (mark === '@') { field = 'assignee'; options = matches(rest, assignees); }
      else if (mark === '#') { field = 'category'; options = matches(rest, categories); }
      else if (mark === '!') { field = 'priority'; options = PRIORITIES.filter(item => item === rest); }
      else if ((value = readDate(word, today))) field = 'due';
      else if ((value = readTime(word))) field = 'dueTime';
      if (options.length === 1) value = options[0];
      if (!field || (!value && !options.length) || taken.has(field) || ignored.has(raw)) continue;
      taken.add(field);
      tokens.push({ field, raw, value, options: value ? [] : options, start: found.index, end: found.index + raw.length });
    }
    // 時刻は、日付と一緒に書いたときだけ期限とみなす。
    const kept = tokens.filter(token => token.field !== 'dueTime' || taken.has('due'));
    let title = String(text || '');
    for (const token of kept.filter(item => item.value).reverse()) title = title.slice(0, token.start) + title.slice(token.end);
    title = title.replace(/[\s\u3000]+/g, ' ').trim();
    // 件名がなくなるときは、読み取らずに件名とする。
    return title ? { title, tokens: kept } : { title: String(text || '').trim(), tokens: [] };
  }

  function create({ mount, esc, getSnapshot, today }) {
    const states = new WeakMap();
    const stateOf = form => {
      if (!states.has(form)) states.set(form, { ignored: new Set(), chosen: new Map(), applied: new Map(), title: '' });
      return states.get(form);
    };
    const markup = '<div class="quick-entry" data-quick-entry aria-live="polite"><p>件名に続けて「明日 @担当 !高 #分類」と書くと、下の欄にも入ります。</p></div>';
    const control = (form, field) => form.elements.namedItem(field);
    function put(form, field, value) {
      const input = control(form, field);
      if (!input || input.value === value) return;
      if (field === 'due' || field === 'dueTime') root.WorkBoardDateSegments.setValue(input, value); else input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function read(form) {
      const snapshot = getSnapshot(), state = stateOf(form), text = control(form, 'title').value;
      const values = name => [...control(form, name).options].map(option => option.value).filter(Boolean);
      const result = parse(text, { today: today(), assignees: [...new Set([...values('assignee'), snapshot.currentUser])], categories: values('category'), ignored: state.ignored });
      let title = result.title;
      for (const token of result.tokens) {
        if (!token.value && token.options.includes(state.chosen.get(token.raw))) {
          token.value = state.chosen.get(token.raw);
          title = title.split(' ').filter(word => word !== token.raw).join(' ') || title;
        }
        // 担当の欄では、自分の名前は「自分」になっている。
        if (token.field === 'assignee' && token.value === snapshot.currentUser && values('assignee').includes('自分')) token.value = '自分';
      }
      return { title, tokens: result.tokens };
    }
    function update(form) {
      const state = stateOf(form), { title, tokens } = read(form), active = tokens.filter(token => token.value);
      // 語が消えたら、読み取る前の値へ戻す。その後に手で直した欄は、そのままにする。
      for (const [field, item] of state.applied) {
        if (active.some(token => token.field === field)) continue;
        if (control(form, field)?.value === item.value) put(form, field, item.before);
        state.applied.delete(field);
      }
      for (const token of active) {
        const item = state.applied.get(token.field);
        if (item?.value === token.value) continue;
        state.applied.set(token.field, { before: item ? item.before : control(form, token.field)?.value || '', value: token.value });
        put(form, token.field, token.value);
      }
      const box = form.querySelector('[data-quick-entry]');
      if (!box) return;
      const text = token => token.field === 'due' ? dayText(token.value) : token.value;
      const html = tokens.length ? `${active.length ? `<p>件名：${esc(title)}</p>` : ''}${tokens.map(token => token.value
        ? `<button type="button" data-quick-drop="${esc(token.raw)}" aria-label="${LABELS[token.field]} ${esc(text(token))}。件名に戻す">${LABELS[token.field]} ${esc(text(token))}<span aria-hidden="true">×</span></button>`
        : `<span>「${esc(token.raw)}」は</span>${token.options.slice(0, 6).map(option => `<button type="button" class="is-candidate" data-quick-choose="${esc(option)}" data-raw="${esc(token.raw)}">${esc(option)}</button>`).join('')}`).join('')}`
        : '';
      if (state.html !== html) { state.html = html; box.innerHTML = html || markup.replace(/^<div[^>]*>|<\/div>$/g, ''); }
    }
    const formOf = target => { const form = target.closest?.('#editForm'); return form?.querySelector('[data-quick-entry]') ? form : null; };
    let timer = 0;
    mount.addEventListener('input', event => {
      if (event.target.name !== 'title' || event.isComposing) return;
      const form = formOf(event.target);
      if (!form) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (form.isConnected) update(form); }, 250);
    });
    mount.addEventListener('compositionend', event => {
      const form = event.target.name === 'title' && formOf(event.target);
      if (form) { clearTimeout(timer); timer = setTimeout(() => { if (form.isConnected) update(form); }, 250); }
    });
    mount.addEventListener('click', event => {
      const button = event.target.closest?.('[data-quick-drop],[data-quick-choose]'), form = button && formOf(button);
      if (!form) return;
      const state = stateOf(form);
      if (button.dataset.quickDrop) state.ignored.add(button.dataset.quickDrop);
      else state.chosen.set(button.dataset.raw, button.dataset.quickChoose);
      update(form);
      control(form, 'title').focus({ preventScroll: true });
    });
    // 保存する件名。打った直後でも、読み取った値を欄へ入れてから返す。欄に触れていないフォームは、そのまま。
    function finish(form) {
      const input = control(form, 'title');
      if (!formOf(input) || input.value === input.defaultValue) return input.value.trim();
      clearTimeout(timer); update(form);
      return read(form).title;
    }
    return Object.freeze({ markup, finish });
  }

  root.WorkBoardOriginQuickEntry = Object.freeze({ css, parse, create });
})(globalThis);

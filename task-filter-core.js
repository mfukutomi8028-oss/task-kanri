// タスクを絞り込む条件の決まり。一覧・ボード・ガントチャート・CSV・保存した条件が同じ判定を使う。
// 画面にも保存先にも触れない。条件は { words, scope, 項目ごとの値の配列, 日付ごとの期間 } の形で持つ。
(function installTaskFilterCore(root) {
  'use strict';
  if (root.WorkBoardTaskFilterCore) return;

  const ME = '@me', NONE = '@none', MAX_VALUES = 40, MAX_TEXT = 130, MAX_WORDS = 200;
  const REVIEW = '確認待ち';
  // 画面の「進行中」「すべて」など、1つだけ選ぶ大きな区分。task の createdByMe と watching は、開いている人から見た値。
  const SCOPES = Object.freeze({
    active: task => !task.completed,
    all: () => true,
    mine: task => task.assignee === '自分',
    late: (task, today) => !task.completed && Boolean(task.due) && task.due < today,
    done: task => task.completed,
    starred: task => task.favorite,
    reserved: (task, today) => task.startDate > today,
    watching: task => !task.completed && task.watching,
    delegated: task => !task.completed && task.createdByMe && task.assignee !== '自分',
    review: task => task.status === REVIEW && (task.assignee === '自分' || task.createdByMe || task.watching)
  });
  // 開始日より前のタスクを隠す区分。これから始まるものは「予約」で見る。
  const STARTED_ONLY = Object.freeze(['active', 'mine', 'late', 'done', 'starred']);
  // key: 条件の名前、code: 画面のURLで使う短い名前、of: タスクから比べる値を取り出す方法
  const LISTS = Object.freeze([
    { key: 'status', code: 'st', label: '状態', of: task => task.status },
    { key: 'assignee', code: 'as', label: '担当', of: task => task.assignee === '自分' ? ME : task.assignee, empty: '担当未設定' },
    { key: 'category', code: 'ca', label: '分類', of: task => task.category, empty: '分類なし' },
    { key: 'priority', code: 'pr', label: '優先度', of: task => task.priority },
    { key: 'project', code: 'pj', label: 'プロジェクト', of: task => task.projectId, empty: 'プロジェクトなし' },
    { key: 'milestone', code: 'ms', label: 'マイルストーン', of: task => task.milestoneId, empty: 'マイルストーンなし' },
    { key: 'requester', code: 'rq', label: '依頼者', of: task => task.requester, empty: '依頼者なし' },
    // 値は「項目のID:選んだ値」。同じ項目の中はどれか、別の項目どうしは両方に当てはまるものを探す。
    { key: 'field', code: 'xf', label: '追加の項目', tags: true, of: task => task.fieldTags || [] }
  ].map(Object.freeze));
  const DATES = Object.freeze([
    { key: 'due', code: 'du', label: '期限', presets: ['late', 'today', 'week', 'nextWeek', 'next7', 'month', 'none'], of: task => task.due },
    { key: 'created', code: 'cr', label: '登録日', presets: ['today', 'week', 'last7', 'month', 'last30'], of: task => dayOf(task.createdAt) },
    { key: 'updated', code: 'up', label: '更新日', presets: ['today', 'week', 'last7', 'month', 'last30'], of: task => dayOf(task.updatedAt) },
    { key: 'completed', code: 'co', label: '完了日', presets: ['today', 'week', 'last7', 'month', 'last30'], of: task => task.completed ? dayOf(task.completedAt) : '' }
  ].map(Object.freeze));
  const PRESETS = Object.freeze({ late: '期限を過ぎた', today: '今日', week: '今週', nextWeek: '来週', next7: '今日から7日間', last7: '過去7日間', month: '今月', last30: '過去30日間', none: '期限なし' });

  const pad = value => String(value).padStart(2, '0');
  const keyOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  function dayOf(timestamp) { const value = Number(timestamp) || 0; return value > 0 ? keyOf(new Date(value)) : ''; }
  const isDay = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const [y, m, d] = value.split('-').map(Number), date = new Date(y, m - 1, d);
    return y >= 1900 && date.getMonth() === m - 1 && date.getDate() === d;
  };
  const shift = (day, amount) => { const [y, m, d] = day.split('-').map(Number); return keyOf(new Date(y, m - 1, d + amount)); };

  // 「今週」などを、その日の日付の範囲に直す。週は月曜日から始まる。
  function rangeOf(value, today) {
    if (!value) return null;
    if (!value.preset) return { from: value.from || '', to: value.to || '' };
    const [y, m, d] = today.split('-').map(Number), monday = shift(today, -((new Date(y, m - 1, d).getDay() + 6) % 7));
    switch (value.preset) {
      case 'late': return { from: '', to: shift(today, -1), open: true };
      case 'today': return { from: today, to: today };
      case 'week': return { from: monday, to: shift(monday, 6) };
      case 'nextWeek': return { from: shift(monday, 7), to: shift(monday, 13) };
      case 'next7': return { from: today, to: shift(today, 6) };
      case 'last7': return { from: shift(today, -6), to: today };
      case 'last30': return { from: shift(today, -29), to: today };
      case 'month': return { from: keyOf(new Date(y, m - 1, 1)), to: keyOf(new Date(y, m, 0)) };
      default: return { none: true };
    }
  }

  const text = (value, max) => typeof value === 'string' ? value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
  // 保存先やURLから来た値は信用せず、知っている形だけを残す。何も条件が無い項目は持たない。
  function normalize(value) {
    const source = value && typeof value === 'object' ? value : {}, result = {};
    const words = text(source.words, MAX_WORDS);
    if (words) result.words = words;
    result.scope = Object.hasOwn(SCOPES, source.scope) ? source.scope : 'active';
    for (const { key } of LISTS) {
      const raw = source[key], items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
      const list = [...new Set(items.map(item => text(item, MAX_TEXT)).filter(Boolean))].slice(0, MAX_VALUES);
      if (list.length) result[key] = list;
    }
    for (const { key, presets } of DATES) {
      const range = source[key];
      if (!range || typeof range !== 'object') continue;
      if (presets.includes(range.preset)) { result[key] = { preset: range.preset }; continue; }
      let from = isDay(range.from) ? range.from : '', to = isDay(range.to) ? range.to : '';
      if (from && to && from > to) [from, to] = [to, from];
      if (from || to) result[key] = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
    return result;
  }
  // くわしい条件（状態などの複数選択と期間）が1つでもあるか。
  const count = filter => [...LISTS, ...DATES].filter(({ key }) => filter[key]).length;
  const same = (a, b) => encode(a) === encode(b);

  // 担当者の名前は、開いた人自身の名前なら「自分」として比べる。
  function matcher(filter, { today, me = '' }) {
    const groups = new Map();
    for (const item of filter.field || []) { const id = item.split(':')[0]; groups.set(id, [...(groups.get(id) || []), item]); }
    const tagged = task => [...groups.values()].every(items => items.some(item => task.fieldTags?.includes(item)));
    const lists = LISTS.filter(({ key, tags }) => filter[key] && !tags).map(({ key, of }) => ({
      of, wanted: new Set(filter[key].map(value => key === 'assignee' && value === me ? ME : value))
    }));
    const dates = DATES.filter(({ key }) => filter[key]).map(({ key, of }) => ({ of, range: rangeOf(filter[key], today) }));
    return task => tagged(task) && lists.every(({ of, wanted }) => wanted.has(of(task) || NONE)) && dates.every(({ of, range }) => {
      const day = of(task);
      if (range.none) return !day;
      return Boolean(day) && (!range.from || day >= range.from) && (!range.to || day <= range.to) && !(range.open && task.completed);
    });
  }

  const searchable = task => [task.title, task.status, task.priority, task.category, task.assignee, task.requester, task.desc, task.fieldWords, ...(task.tags || [])];
  // 区分・検索の言葉・くわしい条件をすべて合わせた判定。件数を出す場所は、必ずこれを使う。
  // unstarted: 開始日より前のタスクも出す表示（ガントチャート）。くわしい条件で探すときは、どの表示でも出して件数をそろえる。
  function tester(filter, { today, me = '', unstarted = false }) {
    const value = normalize(filter), inScope = SCOPES[value.scope], detail = matcher(value, { today, me });
    const words = value.words || '', matches = root.WorkBoardSearchText.matcher(words), number = Number(/^#(\d+)$/.exec(root.WorkBoardSearchText.fold(words))?.[1] || 0);
    const hideFuture = !unstarted && !count(value) && STARTED_ONLY.includes(value.scope);
    return task => inScope(task, today) && !(hideFuture && task.startDate > today) && detail(task)
      && (!words || (number ? task.number === number : matches(searchable(task))));
  }

  // 画面のURLに残す短い文字列。並びを固定し、同じ条件は必ず同じ文字列になる。
  function encode(filter) {
    const value = normalize(filter), parts = new URLSearchParams();
    if (value.words) parts.set('q', value.words);
    if (value.scope !== 'active') parts.set('s', value.scope);
    for (const { key, code } of LISTS) for (const item of [...(value[key] || [])].sort()) parts.append(code, item);
    for (const { key, code } of DATES) if (value[key]) parts.set(code, value[key].preset || `${value[key].from || ''}~${value[key].to || ''}`);
    return parts.toString();
  }
  function decode(value) {
    let parts;
    try { parts = new URLSearchParams(String(value || '').slice(0, 6000)); } catch { return normalize(null); }
    const source = { words: parts.get('q') || '', scope: parts.get('s') || 'active' };
    for (const { key, code } of LISTS) source[key] = parts.getAll(code);
    for (const { key, code, presets } of DATES) {
      const range = parts.get(code);
      if (!range) continue;
      const [from, to = ''] = range.split('~');
      source[key] = presets.includes(range) ? { preset: range } : { from, to };
    }
    return normalize(source);
  }

  // 分類・担当者・プロジェクトなどが無くなった条件を外し、外したものを返す。
  // known は { status:Set, … }。渡されなかった項目は確かめない。
  function prune(filter, known) {
    const value = normalize(filter), missing = [];
    for (const { key, label } of LISTS) {
      if (!value[key] || !known[key]) continue;
      const kept = value[key].filter(item => item === ME || item === NONE || known[key].has(item));
      for (const item of value[key]) if (!kept.includes(item)) missing.push({ key, label, value: item });
      if (kept.length) value[key] = kept; else delete value[key];
    }
    return { filter: value, missing };
  }

  const shortDay = day => day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : '';
  function dateText(range) {
    if (range.preset) return PRESETS[range.preset];
    const year = range.from && range.to && range.from.slice(0, 4) !== range.to.slice(0, 4), show = day => day && year ? day.replaceAll('-', '/') : shortDay(day);
    return range.from === range.to ? show(range.from) : `${show(range.from)}〜${show(range.to)}`;
  }
  // 札に出す文章。name は (項目, 値) から表示名を返す。
  function describe(filter, name = (key, value) => value) {
    const value = normalize(filter);
    return [
      ...LISTS.filter(({ key }) => value[key]).map(({ key, label, empty }) =>
        ({ key, label, text: value[key].map(item => item === NONE ? empty || 'なし' : item === ME ? '自分' : name(key, item)).join('、') })),
      ...DATES.filter(({ key }) => value[key]).map(({ key, label }) => ({ key, label, text: dateText(value[key]) }))
    ];
  }

  root.WorkBoardTaskFilterCore = Object.freeze({ ME, NONE, SCOPES, LISTS, DATES, PRESETS, normalize, count, same, matcher, tester, rangeOf, encode, decode, prune, describe });
})(globalThis);

// 日付の入力欄の下に置く「今日・明日・3日後…」。押した日を、すぐ上の入力欄へ入れる。
(function installOriginDatePicks(root) {
  'use strict';
  if (root.WorkBoardOriginDatePicks) return;
  const css = `
.date-pick-field{min-width:0}
.date-picks{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
.date-picks button{min-height:36px;padding:4px 11px;border:1px solid var(--line);border-radius:18px;background:var(--paper);color:var(--ink-soft);font:inherit;font-size:12px;font-weight:650;white-space:nowrap}
.date-picks button:hover{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.bulk-fields .date-pick-field{grid-column:1/-1}
@media(pointer:coarse){.date-picks button{min-height:44px;padding-inline:14px}}`;

  const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const CHOICES = Object.freeze([
    ['today', '今日', 0], ['tomorrow', '明日', 1], ['three', '3日後', 3],
    // 今日が月曜でも、7日後の月曜を指す。
    ['monday', '来週の月曜', day => (8 - day.getDay()) % 7 || 7],
    ['month-end', '月末', day => new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate() - day.getDate()],
    ['none', 'なし', null]
  ]);
  function dateFor(key, today) {
    const choice = CHOICES.find(([name]) => name === key);
    if (!choice || choice[2] === null) return '';
    const day = new Date(`${today}T00:00`), add = typeof choice[2] === 'function' ? choice[2](day) : choice[2];
    return iso(new Date(day.getFullYear(), day.getMonth(), day.getDate() + add));
  }
  // name は、押した日を入れる入力欄の名前。
  const markup = (name, today, { none = true } = {}) => `<div class="date-picks" role="group" aria-label="日付の早選び">${CHOICES.filter(([key]) => none || key !== 'none').map(([key, label]) => {
    const date = dateFor(key, today), day = date && new Date(`${date}T00:00`);
    return `<button type="button" data-date-pick="${key}" data-for="${name}"${day ? ` title="${day.getMonth() + 1}月${day.getDate()}日（${'日月火水木金土'[day.getDay()]}）"` : ''}>${label}</button>`;
  }).join('')}</div>`;

  // 入力欄は、同じフォーム（または data-date-scope の範囲）の中から探す。
  function apply(button, today) {
    const input = button.closest('form,[data-date-scope]')?.querySelector(`input[name="${button.dataset.for}"]`);
    if (!input) return null;
    root.WorkBoardDateSegments.setValue(input, dateFor(button.dataset.datePick, today));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input;
  }

  root.WorkBoardOriginDatePicks = Object.freeze({ css, markup, apply, dateFor });
})(globalThis);

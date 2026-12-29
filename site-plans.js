// 管理者ボードの「プラン」。人数・部署数・使える機能の組に名前を付けておき、企業の「上限と契約」へ写す。
// 企業には値そのものを写すため、後でプランを直しても、写し終えた企業は変わらない。読み書きは site-admin.js。
(function installSitePlans(root) {
  'use strict';
  const FEATURES = root.WorkBoardRoutineCore.FEATURES, { LIMITS } = root.WorkBoardCompanyCore, NAME_MAX = 20;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const clean = value => value && typeof value === 'object' ? value : {};
  const list = value => Object.entries(clean(value)).map(([id, item]) => ({ id, ...item, off: clean(item.off) })).sort((a, b) => a.seats - b.seats || a.name.localeCompare(b.name, 'ja'));
  const offOf = values => Object.fromEntries(Object.keys(FEATURES).filter(key => !values[`use-${key}`]).map(key => [key, true]));
  const usedNames = off => Object.keys(FEATURES).filter(key => !clean(off)[key]).map(key => FEATURES[key]);
  const featureText = off => { const used = usedNames(off); return used.length === Object.keys(FEATURES).length ? 'すべての機能' : used.length ? used.join('、') : '基本の機能だけ'; };
  const text = plan => `${plan.label ? `${plan.label}：` : ''}${plan.seats}人・${plan.departments}部署${plan.guests ? `・社外${plan.guests}人` : ''}${Object.keys(clean(plan.off)).length ? '・機能の制限あり' : ''}`;

  const featureFields = off => `<fieldset class="features"><legend>使える機能</legend><p class="note">タスク、予定、ToDo、メモ、プロジェクト、メッセージは、いつでも使えます。外した機能は企業の全員の画面から消え、それまでの内容は残ります。</p>${Object.entries(FEATURES).map(([key, label]) => `<label class="check"><input type="checkbox" name="use-${key}" value="1"${clean(off)[key] ? '' : ' checked'}><span>${label}</span></label>`).join('')}</fieldset>`;
  /** 企業の「上限と契約」に足す欄。プランを選ぶと、下の欄へ値を写す。 */
  const companyFields = (plans, plan) => `${plans.length ? `<label>プランから入れる<select name="preset"><option value="">選んでください</option>${plans.map(item => `<option value="${esc(item.id)}">${esc(item.name)}（${item.seats}人・${item.departments}部署）</option>`).join('')}</select><small>選ぶと、下の人数、部署数、使える機能が入ります。保存するまで変わりません。</small></label>` : ''}
<label>プランの名前（任意）<input name="label" maxlength="${NAME_MAX}" autocomplete="off" value="${esc(plan.label || '')}"></label>`;
  function apply(form, plans, id) {
    const plan = plans.find(item => item.id === id);
    if (!plan) return;
    form.elements.label.value = plan.name; form.elements.seats.value = plan.seats; form.elements.departments.value = plan.departments; form.elements.guests.value = plan.guests || 0;
    for (const key of Object.keys(FEATURES)) form.elements[`use-${key}`].checked = !plan.off[key];
  }
  /** 入力を確かめる。problem があれば保存しない。 */
  function read(values, plans, id) {
    const name = values.name.normalize('NFKC').trim(), seats = Number(values.seats), departments = Number(values.departments), guests = Number(values.guests), whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    const problem = !name ? 'プランの名前を入力してください。' : plans.some(item => item.id !== id && item.name === name) ? '同じ名前のプランがあります。' : !whole(seats, 1, LIMITS.seats) ? `人数は、1〜${LIMITS.seats}で入力してください。` : !whole(departments, 0, LIMITS.departments) ? `部署数は、0〜${LIMITS.departments}で入力してください。` : !whole(guests, 0, LIMITS.guests) ? `社外の人の人数は、0〜${LIMITS.guests}で入力してください。` : '';
    return { problem, plan: { name, seats, departments, ...(guests ? { guests } : {}), off: offOf(values) } };
  }
  const formMarkup = (item, problem) => `<form data-form="preset" data-id="${esc(item?.id || '')}"><label>プランの名前<input name="name" maxlength="${NAME_MAX}" autocomplete="off" required value="${esc(item?.name || '')}"></label>
<div class="pair"><label>人数<input name="seats" type="number" min="1" max="${LIMITS.seats}" step="1" required value="${esc(item?.seats ?? 10)}"></label><label>部署数<input name="departments" type="number" min="0" max="${LIMITS.departments}" step="1" required value="${esc(item?.departments ?? 5)}"></label></div>
<label>社外の人の人数<input name="guests" type="number" min="0" max="${LIMITS.guests}" step="1" required value="${esc(item?.guests ?? 0)}"></label>
${featureFields(item?.off)}${problem ? `<p class="error" role="alert">${esc(problem)}</p>` : ''}<div class="actions"><button class="primary">${item ? '保存' : 'プランを作る'}</button><button type="button" data-action="preset-close">やめる</button></div></form>`;
  /** companies は企業の一覧。使っている企業の数を、プランの名前で数える。 */
  function markup(plans, companies, editing, problem) {
    const count = name => companies.filter(item => item.plan.label === name).length;
    return `<div class="head"><div><h1 tabindex="-1">プラン</h1><p class="note">人数、部署数、使える機能の組に名前を付けておくと、企業を作るときに選べます。プランを後で直しても、すでに選んだ企業は変わりません。</p></div>${editing ? '' : '<button type="button" class="primary" data-action="preset-new">プランを作る</button>'}</div>
${editing === 'new' ? `<section class="panel"><h2>プランを作る</h2>${formMarkup(null, problem)}</section>` : ''}
<section class="panel">${plans.length ? `<ul class="plans">${plans.map(item => editing === item.id ? `<li>${formMarkup(item, problem)}</li>` : `<li><div><strong>${esc(item.name)}</strong><p class="note">${item.seats}人・${item.departments}部署${item.guests ? `・社外${item.guests}人` : ''}・${esc(featureText(item.off))}</p><p class="note">この名前の企業：${count(item.name)}社</p></div><div class="actions"><button type="button" data-action="preset-edit" data-id="${esc(item.id)}" aria-label="「${esc(item.name)}」を直す">直す</button><button type="button" data-action="preset-remove" data-id="${esc(item.id)}" aria-label="「${esc(item.name)}」を消す">消す</button></div></li>`).join('')}</ul>` : '<p class="note">まだプランはありません。</p>'}</section>`;
  }
  root.WorkBoardSitePlans = Object.freeze({ list, offOf, text, featureText, featureFields, companyFields, apply, read, markup });
})(globalThis);

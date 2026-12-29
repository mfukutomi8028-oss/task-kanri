// 「その他」の「管理」に出す、「自動のきまり」と「使う機能」。きまりは決まった組み合わせから選ぶだけで、自由な式は作らない。
(function installOriginAutomation(root) {
  'use strict';
  const office = root.WorkBoardOffice, store = root.WorkBoardRoutine, core = root.WorkBoardRoutineCore, parts = root.WorkBoardOriginRoutineParts;
  if (!store || !parts || root.WorkBoardOriginAutomation) return;
  const TELL = 10, SEEN_KEY = 'workBoardOverdueTold';
  const css = `
.auto-list{list-style:none;margin:10px 0 0;padding:0}
.auto-list li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:10px 0;border-top:1px solid var(--line-soft);font-size:14px;line-height:1.7}
.auto-list li>span{flex:1 1 260px;min-width:0;overflow-wrap:anywhere}
.auto-form{margin-top:12px}`;

  function create({ mount, esc, notify, today, getData, getSnapshot, refresh, isActive }) {
    let form = null, people = null, asked = false;
    const work = parts.runner(notify), manage = () => office.enabled() && office.canManage(office.here());
    store.subscribe(() => { tellOverdue(); if (isActive() && !form) refresh(); });
    function loadPeople() {
      if (asked) return;
      asked = true;
      office.people(office.here()).then(list => { people = list; if (isActive()) refresh(); }, error => { asked = false; console.warn('人の一覧を読めませんでした', error); });
    }
    const nameOf = uid => people?.find(person => person.uid === uid)?.name || (people ? '（いない人）' : '…');
    const projects = () => (getSnapshot().projects || []).filter(project => !project.archived), projectName = id => (getSnapshot().projects || []).find(project => project.id === id)?.name || '（ないプロジェクト）';
    const statuses = () => [...new Set([...getSnapshot().statuses, ...projects().flatMap(project => (project.statuses || []).map(item => typeof item === 'string' ? item : item.name))].filter(Boolean))];
    const kinds = () => String(getSnapshot().intake?.form?.kinds || '').split('\n').filter(Boolean);

    function sentence(rule) {
      const where = rule.project ? `「${projectName(rule.project)}」で、` : '';
      const when = rule.when === 'status' ? `タスクが「${rule.value || ''}」になったら` : rule.when === 'overdue' ? `${rule.days ? `期限を${rule.days}日過ぎても` : '期限を過ぎても'}終わっていなければ` : rule.when === 'intake' ? `${rule.value ? `「${rule.value}」の` : ''}受付をタスクにするとき` : '新しいタスクが登録されたら';
      return `${where}${when}、${rule.assign ? `担当を${nameOf(rule.assign)}さんにする` : `${rule.tell.map(uid => `${nameOf(uid)}さん`).join('、')}に知らせる`}`;
    }
    function formMarkup() {
      const { when, value, project, days, tell, assign } = form, list = people || [];
      const values = when === 'status' ? statuses() : when === 'intake' ? kinds() : [];
      return `<form class="project-form auto-form" data-auto-form><label>いつ<select id="autoWhen" name="when">${parts.options(esc, Object.entries(core.WHEN), when)}</select></label>
${when === 'status' ? `<label>変わったあとの状態<select name="value" required>${parts.options(esc, [...new Set([...values, value].filter(Boolean))].map(item => [item, item]), value, '選んでください')}</select></label>` : when === 'intake' ? `<label>受付の種類<select name="value">${parts.options(esc, [...new Set([...values, value].filter(Boolean))].map(item => [item, item]), value, 'すべて')}</select></label>` : when === 'overdue' ? `<label>何日過ぎたら<input name="days" type="number" min="0" max="60" step="1" required inputmode="numeric" value="${esc(days)}"></label>` : ''}
${when === 'intake' ? `<label>担当にする人<select name="assign" required>${parts.options(esc, list.map(person => [person.uid, person.name]), assign, '選んでください')}</select></label>`
    : `<label>プロジェクト<select name="project">${parts.options(esc, projects().map(item => [item.id, item.name]), project, 'すべて')}</select></label><div><strong style="font-size:13px">知らせる人（${TELL}人まで）</strong><div class="routine-pick">${list.map(person => `<label><input type="checkbox" name="tell" value="${esc(person.uid)}"${tell.includes(person.uid) ? ' checked' : ''}>${esc(person.name)}</label>`).join('')}</div></div>`}
${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="auto-cancel">やめる</button></div></form>`;
    }
    function rulesSection() {
      if (!office.enabled()) return '';
      loadPeople();
      const list = store.rules(), can = manage();
      if (!can && !list.length) return '';
      return `<section class="origin-management" data-group="automation"><h2>自動のきまり</h2><p class="quiet-small">「確認待ちになったら課長に知らせる」のような、いつも同じ対応を任せます。知らせは受信箱に届きます。</p>${list.length ? `<ul class="auto-list">${list.map(rule => form?.id === rule.id ? `<li>${formMarkup()}</li>` : `<li><span>${esc(sentence(rule))}</span>${can ? `<button type="button" class="text-button" data-action="auto-edit" data-id="${esc(rule.id)}" aria-label="「${esc(sentence(rule))}」を変える">変える</button><button type="button" class="text-button project-danger" data-action="auto-remove" data-id="${esc(rule.id)}" aria-label="「${esc(sentence(rule))}」を消す">消す</button>` : ''}</li>`).join('')}</ul>` : ''}
${form && !form.id ? formMarkup() : can && !form ? '<button type="button" class="secondary-button" style="margin-top:12px" data-action="auto-new">きまりを足す</button>' : ''}</section>`;
    }
    // 企業の管理者が、使わない機能を隠す。
    function featuresSection() {
      if (!office.enabled() || !office.canManage(office.home())) return '';
      return `<section class="origin-management" data-group="features"><h2>使う機能</h2><p class="quiet-small">外した機能は、企業の全員の画面から消え、新しく書き込めなくなります。それまでの内容は残り、戻すとまた使えます。</p><div class="routine-pick">${Object.entries(core.FEATURES).map(([key, label]) => `<label class="routine-row" style="min-height:44px"><input type="checkbox" data-feature="${key}"${office.uses(key) ? ' checked' : ''}${work.busy || !office.inPlan(key) ? ' disabled' : ''}><span>${label}${office.inPlan(key) ? '' : '<small class="quiet-small" style="display:block">いまのプランでは使えません</small>'}</span></label>`).join('')}</div></section>`;
    }

    // 期限を過ぎたことは、知らせを受ける人の画面が、開いたときに自分の受信箱へ入れる。同じタスクと期限では1回だけ。
    function tellOverdue() {
      const mine = store.rules().filter(rule => rule.when === 'overdue' && rule.tell.includes(office.uid())), workflow = root.WorkBoardWorkflowV152;
      if (!mine.length || !workflow?.writeInboxEvent || !getData()?.tasks) return;
      const found = core.overdue(mine, getData().tasks, today(), task => !task.completed);
      let seen; try { seen = new Set(JSON.parse(localStorage.getItem(`${SEEN_KEY}:${office.here()}`) || '[]')); } catch { seen = new Set(); }
      const next = new Set();
      for (const { rule, task } of found) {
        const key = `rule_${rule.id}_${task.id}_${task.due}`.replace(/[.#$/[\]]/g, '-');
        next.add(key);
        if (!seen.has(key)) void workflow.writeInboxEvent(office.user(), key, { taskId: task.id, type: 'rule', title: '期限を過ぎたタスクがあります', body: `${task.title}${task.assignee ? `｜担当 ${task.assignee}` : ''}`, actor: '', createdAt: Date.now() });
      }
      try { localStorage.setItem(`${SEEN_KEY}:${office.here()}`, JSON.stringify([...next])); } catch { /* 覚えられないときは、受信箱の側で重なりを防ぐ */ }
    }
    // 受付からタスクにするときの担当。種類まで決めたきまりを優先する。
    const assigneeFor = kind => { const list = store.rules().filter(rule => rule.when === 'intake' && rule.assign && (!rule.value || rule.value === kind)); const rule = list.find(item => item.value) || list[0]; return rule ? root.WorkBoardSession.current().nameOf(rule.assign) : ''; };

    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    const blank = () => ({ when: 'status', value: '', project: '', days: 0, tell: [], assign: '' });
    async function action(element) {
      const { action: name, id } = element.dataset, rule = store.rules().find(item => item.id === id);
      if (name === 'auto-new' || name === 'auto-edit') { form = rule ? { ...blank(), ...rule } : blank(); work.error = ''; refresh(); return focus('#autoWhen'); }
      if (name === 'auto-cancel') { form = null; work.error = ''; refresh(); return focus('[data-action="auto-new"]'); }
      if (name === 'auto-remove' && root.confirm(`このきまりを消しますか？\n${sentence(rule)}`)) { await work.run(() => store.removeRule(rule), 'きまりを消しました'); refresh(); }
    }
    const keep = box => { const data = new FormData(box); form = { ...form, ...Object.fromEntries(['when', 'value', 'project', 'assign', 'days'].filter(key => data.has(key)).map(key => [key, data.get(key)])), ...(form.when === 'intake' ? {} : { tell: data.getAll('tell') }) }; };
    mount.addEventListener('change', async event => {
      const key = event.target.dataset?.feature;
      if (key) { const use = event.target.checked; await work.run(() => office.setFeature(key, use), `「${core.FEATURES[key]}」を${use ? '使います' : '使わない設定にしました'}`); refresh(); return focus(`[data-feature="${key}"]`); }
      const box = event.target.closest?.('[data-auto-form]');
      if (!box || !form) return;
      keep(box);
      if (event.target.name === 'when') { form = { ...form, value: '', tell: [], assign: '' }; refresh(); focus('#autoWhen'); }
    });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-auto-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      keep(box);
      work.error = form.when !== 'intake' && !form.tell.length ? '知らせる人を選んでください。' : form.tell.length > TELL ? `知らせる人は${TELL}人までにしてください。` : '';
      const intake = form.when === 'intake';
      if (!work.error && await work.run(() => store.saveRule(form.id ? store.rules().find(item => item.id === form.id) : null, { ...form, days: Number(form.days) || 0, value: ['status', 'intake'].includes(form.when) ? form.value : '', project: intake ? '' : form.project, tell: intake ? [] : form.tell, assign: intake ? form.assign : '' }), 'きまりを保存しました')) form = null;
      refresh();
    }, true);
    return Object.freeze({ rulesSection, featuresSection, action, assigneeFor, tellOverdue, isEditing: () => Boolean(form) });
  }
  root.WorkBoardOriginAutomation = Object.freeze({ css, create });
})(window);

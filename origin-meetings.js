// 「会議の記録」の画面。議題・決まったこと・宿題を1つの画面に書き、宿題をタスクにする。
(function installOriginMeetings(root) {
  'use strict';
  const office = root.WorkBoardOffice, store = root.WorkBoardRoutine, core = root.WorkBoardRoutineCore, parts = root.WorkBoardOriginRoutineParts;
  if (!store || !parts || root.WorkBoardOriginMeetings) return;
  const ICON = parts.glyph('<path d="M4 5h16v11H9l-5 4zM8 9h8M8 12.500h5"/>');
  const HOMEWORK = 30, STEP = 20;
  const css = `
.meeting-list{list-style:none;margin:12px 0 0;padding:0}
.meeting-list li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;padding:10px 0;border-top:1px solid var(--line-soft)}
.meeting-list li>div{flex:1 1 240px;min-width:0;overflow-wrap:anywhere}
.meeting-list strong{display:block;font-size:15px}
.meeting-list small{color:var(--muted);font-size:13px}
.meeting-search{display:block;width:min(100%,360px);min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.meeting-body h2{margin:18px 0 6px;font-size:16px}
.meeting-body h2:first-child{margin-top:0}
.meeting-homework{list-style:none;margin:0;padding:0}
.meeting-homework li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:9px 0;border-top:1px solid var(--line-soft);font-size:14px}
.meeting-homework li>div{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}
.meeting-homework small{display:block;color:var(--muted);font-size:12px}
.meeting-lines{display:grid;gap:10px}
.meeting-line{display:grid;grid-template-columns:minmax(0,2.4fr) minmax(120px,1fr) minmax(170px,1fr) auto;gap:8px;align-items:start;padding:0;margin:0;border:0}
.meeting-line>button{align-self:center;margin-top:20px}
@media(max-width:770px){.meeting-line{grid-template-columns:minmax(0,1fr) auto;padding-bottom:12px;border-bottom:1px solid var(--line-soft)}.meeting-line>label{grid-column:1/-1}.meeting-line>button{margin-top:0}}`;

  function create({ mount, esc, icon, notify, dateLabel, dateControl, getData, getSnapshot, dispatch, drafts, openView, refresh, sideChanged, isActive }) {
    let opened = '', form = null, words = '', limit = STEP;
    const work = parts.runner(notify), available = () => office.uses('meetings'), can = () => office.canWrite(office.here()), today = () => office.today();
    store.subscribe(() => { sideChanged(); if (isActive() && !form) refresh(); });
    const find = id => store.meetings().find(item => item.id === id), taskOf = item => item.task && getData().tasks.find(task => task.id === item.task);
    const sideLink = active => available() && store.meetings().length ? parts.sideLink({ action: 'meetings-open', active: active === 'meetings', icon: ICON, label: '会議の記録' }) : '';
    const names = () => getSnapshot().users || [], isDone = item => item.task ? taskOf(item)?.completed === true : item.done === true;
    const newId = () => Math.random().toString(36).slice(2, 10);
    const blank = () => ({ id: newId(), text: '', who: '', due: '' });

    // ---- 書く ----------------------------------------------------------------
    function lineMarkup(item, n) {
      const people = [...new Set([...names(), item.who].filter(Boolean))].map(name => [name, name]);
      return `<div class="meeting-line" data-homework="${esc(item.id)}"><label>宿題${n + 1}<input name="text" maxlength="100" value="${esc(item.text)}" placeholder="例：見積もりを取る"></label><label>担当<select name="who">${parts.options(esc, people, item.who || '', '決めない')}</select></label><label>期限${dateControl(`due-${item.id}`, item.due)}</label><button type="button" class="text-button" data-action="meetings-line-remove" data-id="${esc(item.id)}" aria-label="宿題${n + 1}を消す">消す</button></div>`;
    }
    function formMarkup() {
      const value = key => esc(form[key] || ''), area = (key, label, hint) => `<label>${label}<textarea name="${key}" maxlength="5000" style="min-height:130px" placeholder="${hint}">${value(key)}</textarea></label>`;
      return `<section class="project-panel"><h2>${form.id ? '会議の記録を直す' : '会議の記録を書く'}</h2><form class="project-form" data-meetings-form="meeting" style="margin-top:12px"><div class="project-pair"><label>会議の名前<input id="meetingTitle" name="title" required maxlength="80" list="meetingNames" placeholder="例：月次の定例会議" value="${value('title')}"></label><label>日付${dateControl('day', form.day, 'date', true)}</label></div><datalist id="meetingNames">${[...new Set(store.meetings().map(item => item.title))].slice(0, 30).map(title => `<option value="${esc(title)}"></option>`).join('')}</datalist>
<label>出席した人（任意）<input name="people" maxlength="500" value="${value('people')}"></label>${area('agenda', '議題と話したこと', '1. 予算の見直し')}${area('decisions', '決まったこと', '・4月から新しい手順にする')}
<div class="meeting-lines"><strong style="font-size:13px">宿題</strong>${form.homework.map(lineMarkup).join('')}<div class="project-actions" style="margin:0"><button type="button" class="secondary-button" data-action="meetings-line"${form.homework.length < HOMEWORK ? '' : ' disabled'}>${icon('plus', 16)} 宿題を足す</button></div></div>
<p class="project-note">お客さまや患者さんなど、個人が分かる情報は書かないでください。</p>${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="meetings-cancel">やめる</button></div></form></section>`;
    }

    // ---- 読む ----------------------------------------------------------------
    function homeworkMarkup(item, meeting, edit) {
      const task = taskOf(item), done = isDone(item), meta = [item.who, item.due && `期限 ${dateLabel(item.due)}`].filter(Boolean).join('　');
      return `<li><div>${esc(item.text)}${meta ? `<small>${esc(meta)}</small>` : ''}</div>${done ? '<span class="tag done">完了</span>' : ''}${task ? `<button type="button" class="text-button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}" aria-label="「${esc(item.text)}」のタスクを開く">タスクを開く</button>`
        : item.task ? '<small>タスクは消されています</small>' : edit ? `${done ? '' : `<button type="button" class="secondary-button" data-action="meetings-task" data-id="${esc(item.id)}" data-value="${esc(meeting.id)}" aria-label="「${esc(item.text)}」をタスクにする">タスクにする</button>`}<button type="button" class="text-button" data-action="meetings-done" data-id="${esc(item.id)}" data-value="${esc(meeting.id)}" aria-label="「${esc(item.text)}」を${done ? '終わっていないことにする' : '完了にする'}">${done ? '戻す' : '完了にする'}</button>` : ''}</li>`;
    }
    function meetingMarkup(meeting) {
      const list = core.homework(meeting), edit = can(), past = core.carried(meeting, store.meetings(), isDone), section = (title, text) => text ? `<h2>${title}</h2><p class="routine-text">${esc(text)}</p>` : '';
      const left = list.filter(item => !item.task && !item.done);
      return `<div class="office-stack"><section class="project-panel meeting-body">${meeting.people ? `<p class="project-note" style="margin-bottom:14px">出席：${esc(meeting.people)}</p>` : ''}${section('議題と話したこと', meeting.agenda)}${section('決まったこと', meeting.decisions)}${list.length ? `<h2>宿題</h2><ul class="meeting-homework">${list.map(item => homeworkMarkup(item, meeting, edit)).join('')}</ul>${edit && left.length > 1 ? `<div class="project-actions" style="margin-top:10px"><button type="button" class="secondary-button" data-action="meetings-tasks" data-value="${esc(meeting.id)}">残りの宿題${left.length}件をまとめてタスクにする</button></div>` : ''}` : ''}</section>
${past?.items.length ? `<section class="project-panel meeting-body"><h2>前の会議（${dateLabel(past.meeting.day)}）で終わっていない宿題</h2><ul class="meeting-homework">${past.items.map(item => homeworkMarkup(item, past.meeting, edit)).join('')}</ul></section>` : ''}
<p class="project-note">書いた人：${esc(meeting.by)}</p>${edit ? `<div class="project-actions"><button type="button" class="secondary-button" data-action="meetings-edit">直す</button><button type="button" class="secondary-button" data-action="meetings-next">次の会議を書く</button><button type="button" class="secondary-button" data-action="meetings-print">印刷</button><button type="button" class="text-button project-danger" data-action="meetings-remove">削除</button></div>` : '<div class="project-actions"><button type="button" class="secondary-button" data-action="meetings-print">印刷</button></div>'}</div>`;
    }
    function rowsMarkup() {
      const match = root.WorkBoardSearchText.matcher(words), found = store.meetings().filter(item => match([item.title, item.people, item.agenda, item.decisions, ...core.homework(item).map(entry => entry.text)]));
      return `${found.slice(0, limit).map(item => { const left = core.homework(item).filter(entry => !isDone(entry)).length; return `<li><div><strong>${esc(item.title)}</strong><small>${dateLabel(item.day)}　${esc(item.by)}${left ? `　残りの宿題${left}件` : ''}</small></div><button type="button" class="secondary-button" data-action="meetings-show" data-id="${esc(item.id)}" aria-label="${dateLabel(item.day)}の${esc(item.title)}を開く">開く</button></li>`; }).join('') || `<li><p class="project-note">${words ? '当てはまる記録はありません。' : '会議の記録はまだありません。'}</p></li>`}${found.length > limit ? `<li><button type="button" class="secondary-button" data-action="meetings-more">さらに表示（残り${found.length - limit}件）</button></li>` : ''}`;
    }
    function render() {
      const meeting = opened && find(opened);
      const heading = meeting && !form ? `<div class="page-heading"><div><button type="button" class="text-button" data-action="meetings-back">${icon('left', 16)} 会議の記録の一覧</button><h1>${esc(meeting.title)}</h1><p class="page-desc">${dateLabel(meeting.day)}</p></div></div>`
        : `<div class="page-heading"><div><h1>会議の記録</h1><p class="page-desc">議題、決まったこと、宿題を残し、宿題をタスクにします。</p></div>${available() && can() && !form ? `<button type="button" class="primary-button" data-action="meetings-new">${icon('plus', 16)} 記録を書く</button>` : ''}</div>`;
      if (!available() || !store.loaded('meetings')) return `${heading}<section class="project-panel"><p class="project-note" role="status">${!available() ? 'この企業では使わない設定です。' : office.failed() ? '会議の記録を読めませんでした。画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      if (form) return heading + formMarkup();
      return heading + (meeting ? meetingMarkup(meeting) : `<section class="project-panel"><input type="search" id="meetingSearch" class="meeting-search" aria-label="会議の記録を探す" placeholder="名前や内容で探す" autocomplete="off" value="${esc(words)}"><ul class="meeting-list">${rowsMarkup()}</ul></section>`);
    }
    function print(meeting) {
      const section = (title, text) => text ? `<h2>${title}</h2><p>${esc(text)}</p>` : '', list = core.homework(meeting);
      root.WorkBoardPrintSheet.print({ label: '印刷用の会議の記録', title: esc(meeting.title), style: '@page{size:A4 portrait;margin:16mm}h1{font-size:16pt;margin:0 0 2mm}h2{font-size:12pt;margin:6mm 0 1mm;border-bottom:.5pt solid #555}p{margin:0;font-size:10.5pt;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:10pt}th,td{border:.5pt solid #555;padding:1.4mm 2mm;text-align:left}',
        body: `<h1>${esc(meeting.title)}</h1><p>${dateLabel(meeting.day)}${meeting.people ? `　出席：${esc(meeting.people)}` : ''}</p>${section('議題と話したこと', meeting.agenda)}${section('決まったこと', meeting.decisions)}${list.length ? `<h2>宿題</h2><table><tr><th>内容</th><th>担当</th><th>期限</th></tr>${list.map(item => `<tr><td>${esc(item.text)}</td><td>${esc(item.who || '')}</td><td>${item.due ? dateLabel(item.due) : ''}</td></tr>`).join('')}</table>` : ''}` });
    }

    // ---- 操作 ----------------------------------------------------------------
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    const saveHomework = (meeting, list) => store.saveMeeting(meeting, { homework: JSON.stringify(list) });
    // タスクを作ってから、会議の記録へ番号を書く。途中で失敗しても、できた分は記録に残す。
    async function toTasks(meeting, items) {
      const { roomId, currentUser } = getSnapshot(), made = new Map();
      let failed = 0;
      for (const item of items) {
        const result = await dispatch({ type: 'task.create', ownerRoom: roomId, ownerUser: currentUser, revision: 0, title: item.text, description: `会議の記録：${meeting.title}（${dateLabel(meeting.day)}）`, assignee: item.who && names().includes(item.who) ? item.who : currentUser, dueDate: item.due || '' });
        if (result?.ok && result.id) made.set(item.id, result.id); else failed += 1;
      }
      if (made.size) { const saved = await saveHomework(find(meeting.id) || meeting, core.homework(find(meeting.id) || meeting).map(item => made.has(item.id) ? { ...item, task: made.get(item.id) } : item)); if (!saved.ok) return { ok: false, error: 'unlinked' }; }
      return failed ? { ok: false, error: 'part', failed } : { ok: true };
    }
    const explain = result => result.error === 'unlinked' ? 'タスクは作りましたが、会議の記録と結び付けられませんでした。タスクの画面で確かめてください。' : result.error === 'part' ? `${result.failed}件はタスクにできませんでした。もう一度お試しください。` : '';
    async function action(element) {
      const { action: name, id, value } = element.dataset, meeting = find(opened);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'meetings-open' && form) return openView('meetings');
      if (name === 'meetings-open' || name === 'meetings-back') { opened = ''; form = null; work.error = ''; limit = STEP; return openView('meetings'); }
      if (name === 'meetings-show') { opened = id; form = null; work.error = ''; openView('meetings'); return root.scrollTo({ top: 0, behavior: 'instant' }); }
      if (name === 'meetings-more') { limit += STEP; return refresh(); }
      if (name === 'meetings-new' || name === 'meetings-next') { form = { title: name === 'meetings-next' ? meeting.title : '', people: name === 'meetings-next' ? meeting.people || '' : '', day: today(), agenda: '', decisions: '', homework: [blank()] }; if (name === 'meetings-new') resume(); work.error = ''; refresh(); return focus('#meetingTitle'); }
      if (name === 'meetings-edit') { form = { ...meeting, base: meeting, homework: core.homework(meeting) }; resume(); work.error = ''; refresh(); return focus('#meetingTitle'); }
      if (name === 'meetings-cancel') { forget(); form = null; work.error = ''; return refresh(); }
      if (name === 'meetings-line') { form.homework = [...form.homework, blank()]; refresh(); return focus(`[data-homework="${form.homework.at(-1).id}"] [name="text"]`); }
      if (name === 'meetings-line-remove') { form.homework = form.homework.filter(item => item.id !== id); refresh(); return focus('[data-action="meetings-line"]'); }
      if (name === 'meetings-print') return print(meeting);
      if (name === 'meetings-done') { const target = find(value); await work.run(() => saveHomework(target, core.homework(target).map(item => { if (item.id !== id) return item; const { done, ...rest } = item; return done ? rest : { ...rest, done: true }; }))); return refresh(); }
      if (name === 'meetings-task' || name === 'meetings-tasks') { const target = find(value), items = core.homework(target).filter(item => id ? item.id === id : !item.task && !item.done); await work.run(() => toTasks(target, items), items.length > 1 ? `${items.length}件のタスクを作りました` : 'タスクを作りました', explain); return refresh(); }
      if (name === 'meetings-remove') { if (root.confirm(`「${meeting.title}」（${dateLabel(meeting.day)}）を削除しますか？\n元に戻せません。作ったタスクは残ります。`) && await work.run(() => store.removeMeeting(meeting), '会議の記録を削除しました')) opened = ''; return refresh(); }
    }
    // 長い記録を失わないよう、書きかけをこの端末に残す。画面が閉じた後に同じ記録を開くと、続きから始まる。
    const forget = () => drafts.clear('meeting', form?.id);
    function resume() {
      const draft = drafts.read('meeting', form.id);
      if (!draft?.form) return;
      form = { ...form, ...draft.form }; notify('前回の書きかけの続きを開きました。いらないときは「やめる」を押してください。');
    }
    // 入力の途中を form に写す。日付の部品は、値が決まったときに change を出す。
    function keep(box) {
      const values = Object.fromEntries(new FormData(box));
      form = { ...form, title: values.title, day: values.day, people: values.people, agenda: values.agenda, decisions: values.decisions,
        homework: form.homework.map(item => { const line = box.querySelector(`[data-homework="${item.id}"]`); return line ? { ...item, text: line.querySelector('[name="text"]').value, who: line.querySelector('[name="who"]').value, due: line.querySelector(`[name="due-${item.id}"]`).value } : item; }) };
      drafts.write('meeting', form.id, { form });
    }
    for (const type of ['input', 'change']) mount.addEventListener(type, event => {
      const box = event.target.closest?.('[data-meetings-form]');
      if (box && form) return keep(box);
      if (event.target.id === 'meetingSearch') { words = event.target.value; limit = STEP; const list = mount.querySelector('.meeting-list'); if (list) list.innerHTML = rowsMarkup(); }
    });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-meetings-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      keep(box);
      const text = key => form[key]?.trim() || null, homework = form.homework.map(item => ({ ...item, text: item.text.trim() })).filter(item => item.text);
      work.error = !text('title') || !form.day ? '会議の名前と日付を入力してください。' : '';
      if (!work.error) {
        const done = await work.run(() => store.saveMeeting(form.base || null, { title: text('title'), day: form.day, people: text('people'), agenda: text('agenda'), decisions: text('decisions'), homework: JSON.stringify(homework) }), '会議の記録を保存しました',
          result => result.error === 'refused' ? 'ほかの人が先に直したか、権限がないため保存できませんでした。書いた内容をコピーしてから、「やめる」で開き直してください。' : '');
        if (done) { forget(); opened = done.id; form = null; }
      }
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, available });
  }
  root.WorkBoardOriginMeetings = Object.freeze({ css, create, ICON });
})(window);

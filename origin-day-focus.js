// 今日の画面の「今日やること」と、その日のまとめ。選んだものの番号と順番だけを、本人だけが読める場所に置く。
(function installOriginDayFocus(root) {
  'use strict';
  if (root.WorkBoardOriginDayFocus) return;
  const core = root.WorkBoardDayFocus, LOCAL_KEY = 'work-board-day-picks:', KEEP_DAYS = 14;
  // app.js の予定と同じく、全員の予定として扱う担当者。
  const EVERYONE = Object.freeze(['システム', '全員', '共通']);
  const css = `
.day-picks{margin-bottom:14px}
.day-picks ol,.day-picks ul{display:grid;margin:0;padding:0;list-style:none}
.day-pick{display:flex;align-items:center;gap:10px;min-height:52px;padding:5px 0;border-top:1px solid var(--line-soft)}
.day-pick-order{flex:none;width:22px;color:var(--accent-dark);font-weight:750;font-variant-numeric:tabular-nums;text-align:center}
.day-pick-main{display:grid;flex:1;min-width:0;gap:2px}
.day-pick-name{min-width:0;padding:4px 0;border:0;background:transparent;color:var(--ink);font:inherit;font-weight:650;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.day-pick-name:hover{color:var(--accent-dark)}
.day-pick-main small{color:var(--muted);font-size:12px}
.day-pick-main small.is-late{color:var(--red);font-weight:700}
.day-pick-actions{display:flex;flex:none;gap:4px}
.day-pick-actions button{display:inline-flex;align-items:center;justify-content:center;min-width:36px;min-height:36px;padding:4px 9px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font:inherit;font-size:12px;font-weight:650;white-space:nowrap;cursor:pointer}
.day-pick-actions button:hover:not(:disabled){border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.day-pick-actions button:disabled{opacity:.35;cursor:default}
.day-picks-left{margin-top:12px;padding:4px 12px;border-radius:10px;background:var(--accent-bg)}
.day-picks-left>div{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:44px}
.day-picks-left h3{margin:0;font-size:13px}
.focus-actions{gap:6px}
.status-ask.day-summary{width:min(620px,calc(100vw - 28px))}
.day-summary-list{display:grid;gap:2px;max-height:52vh;margin:14px 0;overflow:auto;overscroll-behavior:contain}
.day-summary-list fieldset{min-width:0;margin:0;padding:0 0 8px;border:0;border-bottom:1px solid var(--line-soft)}
.day-summary-list legend{float:left;width:100%;padding:0}
.day-summary-list label{display:flex;align-items:center;gap:9px;min-height:36px;clear:both;font-size:14px;font-weight:400;overflow-wrap:anywhere;cursor:pointer}
.day-summary-list legend label{min-height:42px;font-weight:700}
.day-summary-list legend+*{clear:both}
.day-summary-list fieldset>label,.day-summary-list fieldset>p{padding-left:28px}
.day-summary-list p{margin:0;color:var(--muted);font-size:13px}
.day-summary-list input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--accent)}
.day-summary-list fieldset.is-off>label,.day-summary-list fieldset.is-off>p{opacity:.45}
@media(pointer:coarse){.day-summary-list label{min-height:44px}.day-pick-actions button{min-width:44px;min-height:44px}}
`;

  // find(kind, id) は、まだ終わっていないタスク・ToDoを画面用の値で返す。
  function create({ mount, esc, icon, notify, today, getSnapshot, getEvents, find, dueText, eventTime, refresh }) {
    let session = null, picks = [], dialog = null, summary = null, summaryDay = '';
    const room = () => getSnapshot().roomId;
    const localKey = () => `${LOCAL_KEY}${session.homeId || room()}:${getSnapshot().currentUser}`;
    const path = () => root.WorkBoardSession.personalPath(session.homeId || session.roomId, session.uid, 'dayPicks');
    const readLocal = () => { try { return JSON.parse(root.localStorage.getItem(localKey()) || '{}'); } catch { return {}; } };

    void Promise.resolve(root.WorkBoardSession?.ready).then(value => {
      session = value || {};
      const receive = raw => { picks = core.normalizePicks(raw); refresh(); };
      if (!session.account) return receive(readLocal());
      const { ref, onValue } = session.sdk.database;
      onValue(ref(session.db, path()), snapshot => receive(snapshot.val()), error => console.warn('今日やることを読めませんでした', error));
    });
    // 値が null の項目は消す。何日も前に選んだままのものも、書き込むときに一緒に片付ける。
    async function write(changes) {
      if (!session) return false;
      const oldest = new Date(`${today()}T00:00`); oldest.setDate(oldest.getDate() - KEEP_DAYS);
      const stale = picks.filter(item => item.date < core.localDay(oldest) && !(item.key in changes)).map(item => [item.key, null]);
      const all = { ...Object.fromEntries(stale), ...changes };
      try {
        if (session.account) { const { ref, update } = session.sdk.database; await update(ref(session.db, path()), all); return true; }
        const next = Object.fromEntries(Object.entries({ ...readLocal(), ...all }).filter(([, value]) => value));
        root.localStorage.setItem(localKey(), JSON.stringify(next));
        picks = core.normalizePicks(next); refresh();
        return true;
      } catch (error) { console.warn('今日やることを保存できませんでした', error); notify('今日やることを保存できませんでした。もう一度お試しください。'); return false; }
    }

    const split = () => core.splitPicks(picks, { today: today(), room: room(), find });
    const target = (kind, id) => ({ kind, id, room: kind === 'tasks' ? room() : '' });
    const isPicked = (kind, id) => { const key = core.keyOf(target(kind, id)); return picks.some(item => item.key === key && item.date >= today()); };
    function toggle(kind, item, { className = 'row-choice' } = {}) {
      if (item.done || item.completed) return '';
      const on = isPicked(kind, item.id);
      return `<button type="button" class="${className}" data-day-pick="${kind}" data-day-id="${esc(item.id)}" aria-pressed="${on}" aria-label="${esc(item.title)}を${on ? '今日やることから外す' : '今日やることに入れる'}">${on ? '✓ 今日やる' : '今日やる'}</button>`;
    }

    function row(item, index, count, left) {
      const { kind, id, record, key } = item, due = dueText(kind, record), name = esc(record.title);
      const main = `<div class="day-pick-main"><button type="button" class="day-pick-name" data-action="open" data-kind="${kind}" data-id="${esc(id)}">${name}</button><small${due.late ? ' class="is-late"' : ''}>${kind === 'tasks' ? 'タスク' : 'ToDo'}${due.text ? ` ・ ${esc(due.text)}` : ''}</small></div>`;
      const act = (act, label, text, off = false) => `<button type="button" data-day-act="${act}" data-day-key="${esc(key)}" aria-label="${name}${label}"${off ? ' disabled' : ''}>${text}</button>`;
      const PHONE = root.WorkBoardOriginPhone;
      if (PHONE.isPhone() && !left) return `<li class="day-pick phone-row" data-id="${esc(id)}" data-swipe="${kind}"><div class="phone-face">${PHONE.check({ esc, id, title: record.title, late: due.late, action: kind === 'tasks' ? 'task-done' : 'todo-toggle' })}<div class="phone-main"><button type="button" class="item-name" data-action="open" data-kind="${kind}" data-id="${esc(id)}"><span class="phone-name">${name}</span></button><div class="phone-meta"><span>${kind === 'tasks' ? 'タスク' : 'ToDo'}</span>${due.text ? `<span${due.late ? ' class="is-late"' : ''}>${esc(due.text)}</span>` : ''}</div><div data-phone-actions hidden>${act('up', 'を上へ動かす', '上へ動かす', !index)}${act('down', 'を下へ動かす', '下へ動かす', index === count - 1)}</div></div>${PHONE.more(esc, kind, id, record.title)}</div></li>`;
      if (left) return `<li class="day-pick">${main}<div class="day-pick-actions">${act('keep', 'を今日も続ける', '続ける')}${act('drop', 'を外す', '外す')}</div></li>`;
      const done = `<button type="button" data-action="${kind === 'tasks' ? 'task-done' : 'todo-toggle'}" data-id="${esc(id)}" aria-label="${name}を完了にする">完了</button>`;
      return `<li class="day-pick"><span class="day-pick-order">${index + 1}</span>${main}<div class="day-pick-actions">${act('up', 'を上へ', '↑', !index)}${act('down', 'を下へ', '↓', index === count - 1)}${act('drop', 'を今日やることから外す', '外す')}${done}</div></li>`;
    }
    function markup() {
      const { today: list, left } = split();
      if (!list.length && !left.length) return '';
      const yesterday = new Date(`${today()}T00:00`); yesterday.setDate(yesterday.getDate() - 1);
      const title = left.every(item => item.date === core.localDay(yesterday)) ? '昨日の残り' : '前に選んだ残り';
      return `<section class="surface day-picks" aria-labelledby="originDayPicksTitle"><div class="surface-section"><div class="section-head"><h2 id="originDayPicksTitle" tabindex="-1">今日やること <span class="count">${list.length}</span></h2></div>
${list.length ? `<ol>${list.map((item, index) => row(item, index, list.length)).join('')}</ol>` : ''}
${left.length ? `<div class="day-picks-left"><div><h3>${title} ${left.length}件</h3>${left.length > 1 ? '<button type="button" class="text-button" data-day-act="keep-all">すべて続ける</button>' : ''}</div><ul>${left.map(item => row(item, 0, 0, true)).join('')}</ul></div>` : ''}</div></section>`;
    }
    const keep = items => items.reduce((changes, item, index) => {
      const [[key, value]] = Object.entries(core.addChanges(picks, item, today()));
      return { ...changes, [key]: { ...value, order: value.order + index } };
    }, {});

    async function act(button) {
      const { dayAct: action, dayKey: key } = button.dataset, { today: list, left } = split(), item = [...list, ...left].find(value => value.key === key);
      if (action === 'keep-all') await write(keep(left));
      else if (!item) return;
      else if (action === 'drop') { if (await write({ [key]: null })) notify('今日やることから外しました'); }
      else if (action === 'keep') await write(keep([item]));
      else { const changes = core.moveChanges(list, key, action === 'up' ? -1 : 1); if (changes) await write(changes); }
      // 端に着いて押せなくなったときは、反対側のボタンへ移す。行が消えたときは見出しへ戻す。
      const buttons = [...mount.querySelectorAll('[data-day-act]')].filter(node => node.dataset.dayKey === key && !node.disabled);
      (buttons.find(node => node.dataset.dayAct === action) || buttons.find(node => ['up', 'down'].includes(node.dataset.dayAct)) || mount.querySelector('#originDayPicksTitle'))?.focus({ preventScroll: true });
    }
    async function pick(button) {
      const { dayPick: kind, dayId: id } = button.dataset, item = target(kind, id), on = isPicked(kind, id), inPanel = Boolean(button.closest('#sheet'));
      if (!await write(on ? { [core.keyOf(item)]: null } : core.addChanges(picks, item, today()))) return;
      notify(on ? '今日やることから外しました' : '今日やることに入れました');
      const same = node => node.dataset.dayPick === kind && node.dataset.dayId === id;
      // 詳細は描き直さず、押したボタンだけを新しい表示にする。
      if (inPanel) { const [old] = [...mount.querySelectorAll('#sheet [data-day-pick]')].filter(same), record = find(kind, id); if (old && record) old.outerHTML = toggle(kind, record, { className: old.className }); }
      [...mount.querySelectorAll(`${inPanel ? '#sheet' : '#workspace'} [data-day-pick]`)].find(same)?.focus({ preventScroll: true });
    }

    // ---- まとめ ------------------------------------------------------------
    const hoursText = value => root.WorkBoardTaskWorkLogs.text(value);
    async function openSummary(day) {
      const opened = summaryDay = day;
      let logs = [], logsFailed = false;
      try { logs = (await root.WorkBoardTaskWorkLogs.between(day, day)).filter(root.WorkBoardTaskWorkLogs.isMine); } catch (error) { logsFailed = true; console.warn('作業時間を読めませんでした', error); }
      if (summaryDay !== opened) return;
      const snapshot = getSnapshot();
      summary = core.daySummary({ day, now: Date.now(), me: snapshot.currentUser, everyone: EVERYONE, tasks: snapshot.tasks, todos: snapshot.todos, schedules: getEvents(), logs, clock: item => eventTime(item, day) });
      // 完了したToDoは当日の分しか残らないので、過ぎた日では出さない。
      if (day !== today()) delete summary.todos;
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'status-ask day-summary'; dialog.id = 'originDaySummary'; dialog.setAttribute('aria-labelledby', 'originDaySummaryTitle');
        mount.append(dialog);
        dialog.addEventListener('click', event => {
          if (event.target === dialog || event.target.closest('[data-summary-close]')) dialog.close();
          else if (event.target.closest('[data-summary-copy]')) void copy();
        });
        dialog.addEventListener('change', event => {
          const box = event.target.closest('fieldset');
          if (event.target.name !== 'section' || !box) return;
          box.classList.toggle('is-off', !event.target.checked);
          for (const input of box.querySelectorAll('[name=item]')) input.disabled = !event.target.checked;
        });
      }
      const sections = core.SECTIONS.filter(([key]) => summary[key]).map(([key, label]) => {
        const list = summary[key], on = key !== 'todos', failed = key === 'hours' && logsFailed;
        return `<fieldset data-section="${key}"${on ? '' : ' class="is-off"'}><legend><label><input type="checkbox" name="section"${on ? ' checked' : ''}/>${label}（${list.length}件）</label></legend>${failed ? '<p role="alert">作業時間を読み込めませんでした。</p>' : list.length ? list.map((item, index) => `<label><input type="checkbox" name="item" value="${index}" checked${on ? '' : ' disabled'}/><span>${esc(item.text)}${item.minutes ? `：${hoursText(item.minutes)}` : ''}</span></label>`).join('') : '<p>ありません</p>'}</fieldset>`;
      }).join('');
      dialog.innerHTML = `<form><h2 id="originDaySummaryTitle">${core.dayText(day)}のまとめ</h2><p>チェックを付けたものを、業務報告の文章にしてコピーできます。自動で送ることはありません。${summary.todos ? 'ToDoは本人だけのものなので、初めは外してあります。' : ''}</p>
<div class="day-summary-list">${sections}</div><div class="status-ask-actions"><button type="button" class="primary-button" data-summary-copy>文章をコピー</button><button type="button" class="secondary-button" data-summary-close>閉じる</button></div></form>`;
      dialog.showModal();
    }
    async function copy() {
      const chosen = Object.fromEntries([...dialog.querySelectorAll('fieldset')].filter(box => box.querySelector('[name=section]').checked)
        .map(box => [box.dataset.section, [...box.querySelectorAll('[name=item]:checked')].map(input => summary[box.dataset.section][Number(input.value)])]));
      if (!Object.keys(chosen).length) return notify('入れるものを1つ以上選んでください');
      const text = core.summaryText(summaryDay, chosen, hoursText);
      if (!await root.WorkBoardOriginLinks.copyText(text)) return notify('コピーできませんでした。もう一度お試しください。');
      dialog.close(); notify('まとめをコピーしました');
    }
    const summaryButton = day => day > today() ? '' : `<button type="button" class="secondary-button" data-day-summary="${day}">${day === today() ? '今日' : 'この日'}のまとめ</button>`;

    mount.addEventListener('click', event => {
      const button = event.target.closest?.('[data-day-act],[data-day-pick],[data-day-summary]');
      if (!button) return;
      event.stopPropagation();
      if (button.dataset.dayAct) void act(button);
      else if (button.dataset.dayPick) void pick(button);
      else void openSummary(button.dataset.daySummary);
    }, true);
    return Object.freeze({ markup, toggle, isPicked, summaryButton });
  }
  root.WorkBoardOriginDayFocus = Object.freeze({ css, create });
})(globalThis);

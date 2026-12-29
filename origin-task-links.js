// 前提タスクの線と、日程の連動。ガントチャートの上に線を引き、前のタスクが延びたときに後ろをずらす。
// 前提の保存先と、輪になる結び方の判定は、詳細の「前提タスク」と同じもの（WorkBoardWorkflowV152）を使う。
(function (root) {
  const core = root.WorkBoardProjectCore;
  const ROW = 42, GROUP = 38, SAVE_LIMIT = 200;
  const WEEK = '日月火水木金土';
  const css = `
.gantt-links{position:absolute;top:52px;left:var(--name);z-index:2;overflow:visible;pointer-events:none}
.gantt-links path{fill:none;stroke:var(--ink-soft);stroke-width:1.5;opacity:.42}
.gantt-links path.is-over{stroke-dasharray:4 3}
.gantt-links path.is-near{stroke:var(--accent-dark);stroke-width:2.25;opacity:1}
.gantt-links path.is-draft{stroke:var(--accent-dark);stroke-width:2.25;stroke-dasharray:5 4;opacity:1}
.gantt-link{position:absolute;top:2px;right:-21px;width:20px;height:20px;border-radius:50%;cursor:crosshair;opacity:0}
.gantt-link::after{content:"";position:absolute;inset:5px;border:2px solid var(--accent-dark);border-radius:50%;background:var(--paper)}
@media(hover:hover){.gantt-row:hover .gantt-link,.gantt-link.is-held{opacity:1}}
@media(hover:none){.gantt-link{display:none}}
.gantt-row.is-target .gantt-track{background:var(--accent-bg)}
.gantt-row.is-linked .gantt-name [data-action=open]{font-weight:700}
.gantt-ask:has(.shift-list){display:grid}
.gantt-ask>div{display:flex;flex-wrap:wrap;gap:9px}
.shift-list{display:grid;max-height:min(260px,36dvh);margin:0;padding:0;overflow:auto;list-style:none;border:1px solid var(--line);border-radius:9px;background:var(--paper)}
.shift-list li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;padding:7px 12px;border-bottom:1px solid var(--line-soft);font-size:13px}
.shift-list li:last-child{border-bottom:0}
.shift-list strong{flex:1 1 180px;min-width:0;font-weight:650;overflow-wrap:anywhere}
.shift-list small{color:var(--muted);font-size:12px}
.shift-list span{font-variant-numeric:tabular-nums;white-space:nowrap}
.origin-workflow-list time{color:var(--muted);font-size:12px}`;

  function create({ mount, esc, notify, getData, getSnapshot, dispatch }) {
    const workflow = () => root.WorkBoardWorkflowV152;
    const depIds = id => workflow()?.depIds(id) || [];
    const canEdit = () => getSnapshot().canEdit !== false;
    const taskOf = id => getData().tasks.find(task => task.id === id);
    let near = '';

    // ---- 線 --------------------------------------------------------------
    // sections は表に出ている行の並び。たたんだ行や絞り込みで隠れた行には線を引かない。
    function lines(sections, { from, days, size, headed }) {
      const spots = new Map();
      let top = 0;
      for (const section of sections) {
        if (headed) top += GROUP;
        for (const { task } of section.rows) {
          const bar = core.barRange(task), start = core.daysBetween(from, bar.start), end = core.daysBetween(from, bar.end) + 1;
          spots.set(task.id, { y: top + ROW / 2, start, end, shown: end > 0 && start < days });
          top += ROW;
        }
      }
      const paths = [];
      for (const [id, to] of spots) for (const before of depIds(id)) {
        const at = spots.get(before);
        if (at?.shown && to.shown) paths.push(`<path data-from="${esc(before)}" data-to="${esc(id)}" class="${to.start < at.end ? 'is-over' : ''}" d="${route(Math.min(at.end, days) * size - 2, at.y, Math.max(to.start, 0) * size + 2, to.y)}"/>`);
      }
      return `<svg class="gantt-links" width="${days * size}" height="${top}" aria-hidden="true">${paths.join('')}</svg>`;
    }
    function route(x1, y1, x2, y2) {
      const out = x1 + 6, into = x2 - 9, head = 'm-5,-4 l5,4 l-5,4', bend = y2 + (y2 > y1 ? -1 : 1) * ROW / 2;
      return into >= out ? `M${x1},${y1} H${out} V${y2} H${x2} ${head}` : `M${x1},${y1} H${out} V${bend} H${into} V${y2} H${x2} ${head}`;
    }
    // 選んだタスクの前後だけを濃くする。
    function light(id) {
      near = id;
      const linked = new Set();
      mount.querySelectorAll('.gantt-links path[data-from]').forEach(path => {
        const on = Boolean(id) && (path.dataset.from === id || path.dataset.to === id);
        path.classList.toggle('is-near', on);
        if (on) linked.add(path.dataset.from).add(path.dataset.to);
      });
      mount.querySelectorAll('.gantt-row[data-row]').forEach(row => row.classList.toggle('is-linked', linked.has(row.dataset.row)));
    }
    const rowAt = target => target.closest?.('.gantt-row[data-row]');
    for (const type of ['pointerover', 'focusin']) mount.addEventListener(type, event => {
      if (drag || !event.target.closest?.('.gantt')) return;
      const id = rowAt(event.target)?.dataset.row || '';
      if (id !== near && (id || type === 'pointerover')) light(id);
    });
    // 前提の有無は、線の見えない利用者にも棒の名前で伝える。
    function spoken(task) {
      const names = depIds(task.id).map(id => taskOf(id)?.title).filter(Boolean);
      return names.length ? ` 前提：${names.join('、')}` : '';
    }

    // ---- 棒の端から引いて結ぶ ----------------------------------------------
    let drag = null;
    const handle = '<b class="gantt-link" data-link title="次のタスクの棒まで引くと、前提として結びます"></b>';
    function grab(event) {
      const svg = mount.querySelector('.gantt-links'), bar = event.target.closest('.gantt-task');
      const draft = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      draft.setAttribute('class', 'is-draft'); svg.appendChild(draft);
      drag = { id: bar.dataset.bar, knob: event.target, svg, draft, row: null };
      event.target.classList.add('is-held'); event.target.setPointerCapture(event.pointerId);
      light(drag.id);
    }
    function pull(event) {
      const box = drag.svg.getBoundingClientRect(), knob = drag.knob.getBoundingClientRect();
      drag.draft.setAttribute('d', `M${knob.left + 10 - box.left},${knob.top + 10 - box.top} L${event.clientX - box.left},${event.clientY - box.top}`);
      const row = rowAt(mount.elementFromPoint(event.clientX, event.clientY) || mount), next = row && row.dataset.row !== drag.id ? row : null;
      if (next !== drag.row) { drag.row?.classList.remove('is-target'); next?.classList.add('is-target'); drag.row = next; }
    }
    async function release(event) {
      const { id, draft, row, knob } = drag;
      drag = null; draft.remove(); row?.classList.remove('is-target'); knob.classList.remove('is-held');
      if (event.type === 'pointerup' && row) await join(id, row.dataset.row);
    }
    async function join(before, after) {
      const store = workflow(), ids = depIds(after), first = taskOf(before), next = taskOf(after);
      if (!first || !next) return;
      if (!store?.dependencyStateReady()) return notify('前提の情報を確認中です。少し待ってから、もう一度操作してください。');
      if (next.completed) return notify('完了したタスクには、前提を付けられません。');
      if (ids.includes(before)) return notify('この2つは、すでに結ばれています。外すときは、後ろのタスクの詳細で「前提・関連タスク」を開いてください。');
      if (root.WorkBoardCompletionGuardV149?.wouldCycle(after, before)) return notify(`「${next.title}」が終わらないと「${first.title}」を始められない関係がすでにあるため、結べません。`);
      const saved = await store.writeDependencies(after, [...ids, before], ids);
      notify(saved?.ok ? `「${first.title}」が終わってから「${next.title}」を始める、として結びました` : '前提を保存できませんでした。通信状態を確認して、もう一度操作してください。');
    }

    // ---- 日程の連動 --------------------------------------------------------
    // 遅れた日数の一覧（タスクID → 日数）から、後ろでずらす対象を求める。
    const followers = delays => core.shiftFollowers(getData().tasks, depIds, delays);
    const dayName = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${WEEK[new Date(date + 'T00:00:00Z').getUTCDay()]}）`;
    const span = (start, end) => start && start !== end ? `${dayName(start)}〜${dayName(end)}` : dayName(end);
    // ずらす前に見せる、対象と日付の一覧。
    const list = items => `<ul class="shift-list" tabindex="0" aria-label="日程が変わるタスク">${items.map(({ task, days, kind }) => {
      const bar = core.barRange(task), next = core.moveBar(task, 'move', days);
      return `<li><strong>${kind ? `<small>${kind}</small> ` : ''}${esc(task.title)}</strong><span>${span(bar.start, bar.end)} → ${span(next.startDate, next.dueDate)}</span></li>`;
    }).join('')}</ul>`;
    const shiftItems = items => items.map(({ task, days }) => ({ id: task.id, revision: Number(task.revision), patch: core.moveBar(task, 'move', days) }));

    // 詳細や一覧で期限を延ばしたあと、後ろのタスクもずらすかを尋ねる。
    async function offer(before) {
      const delays = new Map(before.map(({ id, due }) => [id, due && taskOf(id)?.due ? core.daysBetween(due, taskOf(id).due) : 0]).filter(([, days]) => days > 0));
      // 一緒に変えたタスクは、本人が決めた日付のままにする。
      const chosen = new Set(before.map(item => item.id));
      const items = canEdit() && delays.size ? followers(delays).filter(item => !chosen.has(item.task.id)) : [];
      if (!items.length) return;
      if (items.length > SAVE_LIMIT) return notify(`このタスクを待つタスクが${items.length}件あります。一度にずらせるのは${SAVE_LIMIT}件までのため、日程は変えていません。`);
      if (!await ask(items)) return;
      const { roomId, currentUser } = getSnapshot();
      const saved = await dispatch({ type: 'task.plan', items: shiftItems(items), ownerRoom: roomId, ownerUser: currentUser });
      notify(saved?.ok ? `後ろのタスク${items.length}件の日程をずらしました` : '後ろのタスクの日程は変わっていません。ほかの人が変更した可能性があります。最新の内容を確認してください。');
    }
    function ask(items) {
      return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        let answer = false;
        dialog.className = 'status-ask'; dialog.id = 'originShiftAsk'; dialog.setAttribute('aria-labelledby', 'originShiftAskTitle');
        dialog.innerHTML = `<form method="dialog"><h2 id="originShiftAskTitle">後ろのタスクもずらしますか？</h2><p>期限を延ばしたタスクが終わるのを待つタスクが${items.length}件あります。延ばした日数だけ、次のとおりずらせます。</p>${list(items)}<footer><button type="button" class="secondary-button" data-cancel>そのままにする</button><button type="submit" class="primary-button">${items.length}件をずらす</button></footer></form>`;
        mount.appendChild(dialog);
        for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
        dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
        dialog.addEventListener('submit', event => { event.preventDefault(); event.stopPropagation(); answer = true; dialog.close(); });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });
        dialog.showModal();
        dialog.querySelector('[type=submit]').focus();
      });
    }

    // 詳細に出す、このタスクが終わるのを待っているタスク。
    const before = id => depIds(id).map(taskOf).filter(Boolean);
    const waiting = id => getData().tasks.filter(task => depIds(task.id).includes(id));

    return Object.freeze({ lines, light: () => light(near), spoken, handle, grab, pull, release, isDragging: () => Boolean(drag), followers, list, shiftItems, offer, waiting, before, SAVE_LIMIT });
  }

  root.WorkBoardOriginTaskLinks = Object.freeze({ css, create });
})(globalThis);

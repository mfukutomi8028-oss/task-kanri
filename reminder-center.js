// 予定・確認リマインダー・新しい依頼の「お知らせ」を、利用者が確認するまで画面に残す。
// 何を知らせるかは呼び出し側（app.js・reminders-v152.js）が決め、ここは表示・再通知・Windows通知だけを受け持つ。
// 保存するのは項目のキーと操作時刻だけで、件名や内容は保存しない。

const KIND_NAMES = Object.freeze({ schedule: '予定', intake: '新しい依頼', due: 'タスクの期限', apply: '確認してほしい申請', bulletin: '掲示板のお知らせ' });
const kindName = item => KIND_NAMES[item.kind] || '確認リマインダー';
export const REMINDER_SNOOZE_MS = 5 * 60 * 1000;
const RECORD_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;
const COLLAPSED_COUNT = 3;
const COLLAPSED_COUNT_NARROW = 1; // 狭い画面では作業の場所をふさがない。
const MINUTE_MS = 60 * 1000;
const NOTICE_ICON = 'assets/matoria-notification.svg'; // Windowsは端を切り取るので、余白のある版を使う。

// 残り時間は切り上げる。「0分後」を出さず、開始後は経過が分かる言葉にする。
export function reminderTiming(item, now = Date.now()) {
  const minutes = Math.ceil((Number(item.at) - now) / MINUTE_MS);
  if (item.kind === 'schedule') {
    if (minutes > 0) return { label: `あと${minutes}分で始まります`, tone: 'soon' };
    return { label: '始まっています', tone: 'now' };
  }
  if (item.kind === 'due') return { label: item.key.startsWith('due:morning:') ? '今日まで' : '明日まで', tone: 'soon' };
  const waiting = { intake: '対応を待っています', apply: 'あなたの確認を待っています', bulletin: 'まだ読んでいません' }[item.kind];
  return waiting ? { label: waiting, tone: 'soon' } : { label: '確認の時間です', tone: 'now' };
}

// 確認済み・あとで・期限切れを除いた、いま表示する項目と次に表示が変わる時刻。
export function visibleReminders(items, records, now = Date.now()) {
  const visible = [];
  let nextAt = 0;
  const wake = time => { if (time > now && (!nextAt || time < nextAt)) nextAt = time; };
  for (const item of items) {
    const record = records[item.key] || {};
    if (record.done || (item.until && item.until <= now)) continue;
    if (item.until) wake(item.until);
    if (Number(record.snoozeUntil) > now) { wake(Number(record.snoozeUntil)); continue; }
    visible.push(item);
    if (item.kind === 'schedule' && item.at > now) {
      const left = item.at - now;
      wake(now + (left % MINUTE_MS || MINUTE_MS));
    }
  }
  visible.sort((a, b) => a.at - b.at || String(a.key).localeCompare(String(b.key)));
  return { visible, nextAt };
}

const STYLE = `
:host{all:initial;display:block;position:fixed;inset:auto auto 20px 20px;margin:0;padding:0;border:0;background:none;overflow:visible;width:min(372px,calc(100vw - 24px));z-index:2147483000;font-family:Inter,"Noto Sans JP","Yu Gothic",Meiryo,system-ui,sans-serif;--paper:#fff;--ink:#1f2937;--muted:#5b6678;--line:#d9dfe8;--accent:#2f5bd0;--accent-ink:#fff;--soon:#8a4b00;--now:#b3261e;color:var(--ink)}
:host([hidden]){display:none!important}
:host([data-aside]){visibility:hidden}
:host([data-mode=dark]){--paper:#222a38;--ink:#f1f4fa;--muted:#b5bfcf;--line:#3d485c;--accent:#9db8ff;--accent-ink:#141b2b;--soon:#ffc677;--now:#ffaaa2}
*{box-sizing:border-box}
section{display:flex;flex-direction:column;gap:8px;max-height:min(70dvh,560px);overflow:auto;margin:-20px;padding:20px;scrollbar-width:thin}
article{background:var(--paper);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 18px #0b102033;padding:14px 14px 12px;animation:enter .18s ease-out}
@keyframes enter{from{transform:translateY(8px);opacity:.4}to{transform:none;opacity:1}}
@media(prefers-reduced-motion:reduce){article{animation:none}}
.top{display:flex;justify-content:space-between;gap:10px;font-size:12px;line-height:1.5;color:var(--muted)}
.when{font-weight:700;color:var(--now)}.when[data-tone=soon]{color:var(--soon)}
h2{margin:3px 0 0;font-size:15px;line-height:1.5;font-weight:700;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
p{margin:3px 0 0;font-size:12.5px;line-height:1.6;color:var(--muted);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.actions{display:flex;gap:8px;margin-top:11px}
button{font:inherit;font-size:13px;font-weight:650;min-height:36px;padding:6px 13px;border-radius:9px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer;white-space:nowrap}
button:hover{border-color:var(--accent)}button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button:disabled{opacity:.6;cursor:default}
.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.later{margin-left:auto;border-color:transparent;color:var(--muted)}
.more{background:var(--paper);box-shadow:0 8px 22px #0b102029}
.live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
/* 詳細パネル（右側）の操作に重ならないよう、中間の幅では左上へ出す。 */
@media(max-width:1100px){:host{inset:10px auto auto 12px;width:min(330px,calc(100vw - 24px))}}
/* スマートフォンでは、画面上部の操作と詳細の「閉じる」をふさがない高さに出す。 */
@media(max-width:770px){:host{inset:calc(96px + env(safe-area-inset-top,0px)) 12px auto;width:auto}section{max-height:60dvh}button{min-height:44px}}
`;

export function createReminderCenter({ window: win = globalThis.window, now = () => Date.now() } = {}) {
  const doc = win.document;
  const sources = new Map(), held = new Set();
  let options = { scope: () => '', sound: () => {} };
  // 受け取るか、PCの通知・音を出すか。設定の内容は notice-settings.js が決める。
  const policy = item => options.policy?.(item) || { show: true, desktop: true, sound: true };
  let aside = false, scope = null, records = {}, timer = 0, expanded = false, host = null, root = null, shownSignature = '', announced = new Set();

  const storageKey = () => `workBoardReminderCenter:${scope}`;
  function read() {
    try {
      const saved = JSON.parse(win.localStorage.getItem(storageKey()) || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  }
  function useCurrentScope() {
    const next = String(options.scope());
    if (next === scope) return;
    scope = next; records = read(); expanded = false; announced = new Set(); sources.clear();
  }
  function record(key, patch) {
    // 別タブで確認した内容を上書きしないよう、保存の直前に読み直す。
    records = { ...records, ...read() };
    records[key] = { ...records[key], ...patch, at: now() };
    for (const [name, value] of Object.entries(records)) if (now() - Number(value?.at) > RECORD_LIMIT_MS) delete records[name];
    try { win.localStorage.setItem(storageKey(), JSON.stringify(records)); } catch { /* 保存できない端末でも表示は続ける。 */ }
  }
  const collapsedCount = () => (win.matchMedia?.('(max-width:770px)').matches ? COLLAPSED_COUNT_NARROW : COLLAPSED_COUNT);
  const allItems = () => [...sources].flatMap(([source, items]) => held.has(source) ? [] : items.filter(item => policy(item).show));

  function open(item) {
    // 表示中の画面が自分で開ける場合はその画面に任せる。
    const event = new win.CustomEvent('workboard:open-reminder', { cancelable: true, detail: { kind: item.kind, id: item.id, opened: true } });
    if (win.dispatchEvent(event)) item.open?.();
    return event.detail.opened !== false;
  }
  function openAndSettle(item) {
    if (open(item)) record(item.key, { done: true });
    render();
  }

  // Windows側の通知。消すまで残す指定にし、使えない端末では画面内の表示だけにする。
  function systemNotification(title, body, tag, onclick, item) {
    if (!('Notification' in win) || win.Notification.permission !== 'granted') return false;
    try {
      // 閉じていても受け取る端末では、同じお知らせが二重に並ばないよう、そちらの窓口から出す。
      if (item && options.desktop?.(title, { body, tag, requireInteraction: true }, item)) return true;
      const notification = new win.Notification(title, { body, tag, icon: NOTICE_ICON, renotify: true, requireInteraction: true });
      notification.onclick = () => { win.focus(); onclick?.(); notification.close(); };
      return true;
    } catch { return false; }
  }
  function alertItem(item) {
    const allowed = policy(item);
    const timing = reminderTiming(item, now());
    const title = `${kindName(item)}：${item.title}`;
    if (allowed.desktop) systemNotification(title, [timing.label, item.note].filter(Boolean).join('\n'), item.key, () => openAndSettle(item), item);
    if (allowed.sound) options.sound(title);
  }
  // 同じ項目は、画面を読み込み直しても一度だけ鳴らす。
  function alertOnce(item) {
    useCurrentScope();
    if (records[item.key]?.alerted || !policy(item).show) return;
    record(item.key, { alerted: true });
    alertItem(item);
  }
  // 受信箱に届いたお知らせ。画面には重ねて出さず、選んだ種類だけをPCの通知で一度だけ知らせる。
  function notifyOnce(item) {
    useCurrentScope();
    if (records[item.key]?.alerted) return;
    record(item.key, { alerted: true });
    if (policy(item).desktop) systemNotification(item.title, item.note, item.key, () => open(item), item);
  }

  function ensureHost() {
    if (host) return;
    host = doc.createElement('div');
    host.id = 'workBoardReminderCenter';
    host.hidden = true;
    if ('popover' in host) host.popover = 'manual';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${STYLE}</style><section role="region" aria-label="お知らせ"></section><div class="live" role="status" aria-live="assertive"></div>`;
    root.addEventListener('click', onClick);
    // 開閉でモーダルの前後が変わるため、置き場所を決め直す。
    doc.addEventListener('close', () => win.queueMicrotask(render), true);
    doc.addEventListener('toggle', event => { if (event.target?.localName === 'dialog') place(); }, true);
    win.addEventListener('storage', event => { if (event.key === storageKey()) { records = read(); render(); } });
  }
  function place() {
    if (!host || host.hidden) return;
    // モーダルの外側は操作できないので、開いているモーダルの中へ移す。
    const parent = [...doc.querySelectorAll('dialog[open]')].at(-1) || doc.body;
    if (host.parentNode !== parent) parent.append(host);
    host.dataset.mode = options.darkMode?.() ? 'dark' : 'light';
    host.toggleAttribute('data-aside', aside);
    if (host.showPopover && !host.matches(':popover-open')) host.showPopover();
  }
  function element(name, className, text) {
    const node = doc.createElement(name);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(action, label, className, item) {
    const node = element('button', className, label);
    node.type = 'button'; node.dataset.action = action;
    if (item) { node.dataset.key = item.key; node.setAttribute('aria-label', `${label}：${item.title}`); }
    return node;
  }
  function card(item) {
    const node = element('article'), top = element('div', 'top'), timing = reminderTiming(item, now());
    const when = element('span', 'when', timing.label);
    when.dataset.tone = timing.tone;
    top.append(element('span', '', kindName(item)), when);
    node.append(top, element('h2', '', item.title));
    if (item.note) node.append(element('p', '', item.note));
    const actions = element('div', 'actions');
    actions.append(button('done', '確認した', 'primary', item), button('open', '開く', '', item), button('later', '5分後に再通知', 'later', item));
    node.append(actions);
    node.dataset.key = item.key;
    return node;
  }
  function render() {
    win.clearTimeout(timer); timer = 0;
    const { visible, nextAt } = visibleReminders(allItems(), records, now());
    // あとでの時間が来た項目は、表示と同時にもう一度鳴らす。
    for (const item of visible) if (records[item.key]?.snoozeUntil) { record(item.key, { snoozeUntil: 0 }); alertItem(item); }
    if (nextAt) timer = win.setTimeout(render, Math.min(Math.max(1, nextAt - now()), 2147483647));
    if (!visible.length) {
      expanded = false;
      if (host && !host.hidden) { if (host.hidePopover && host.matches(':popover-open')) host.hidePopover(); host.hidden = true; root.querySelector('section').replaceChildren(); shownSignature = ''; }
      return;
    }
    ensureHost();
    const shown = expanded ? visible : visible.slice(0, collapsedCount());
    const time = now();
    const signature = JSON.stringify([expanded, visible.length, shown.map(item => [item.key, item.title, item.note, reminderTiming(item, time)])]);
    // 購読の更新は頻繁に届く。内容が同じなら作り直さず、押している途中のボタンを守る。
    if (signature !== shownSignature) drawCards(shown, visible.length);
    shownSignature = signature;
    const fresh = visible.filter(item => !announced.has(item.key));
    if (fresh.length) root.querySelector('.live').textContent = fresh.map(item => `${item.title}、${reminderTiming(item, time).label}`).join('。');
    fresh.forEach(item => announced.add(item.key));
    host.hidden = false;
    place();
  }
  function drawCards(shown, total) {
    const list = root.querySelector('section'), active = root.activeElement?.dataset;
    const focused = active ? { action: active.action, key: active.key } : null, scroll = list.scrollTop;
    list.replaceChildren(...shown.map(card));
    if (total > collapsedCount()) list.append(button('more', expanded ? '少なく表示' : `ほか${total - shown.length}件を表示`, 'more'));
    list.scrollTop = scroll;
    if (focused) [...list.querySelectorAll('button')].find(node => node.dataset.action === focused.action && node.dataset.key === focused.key)?.focus({ preventScroll: true });
  }
  async function onClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.action === 'more') { expanded = !expanded; render(); return; }
    const item = allItems().find(entry => entry.key === target.dataset.key);
    if (!item) return;
    if (target.dataset.action === 'open') { openAndSettle(item); return; }
    if (target.dataset.action === 'later') { record(item.key, { snoozeUntil: now() + REMINDER_SNOOZE_MS }); render(); return; }
    target.disabled = true;
    // 確認リマインダーは保存先でも確認済みにする。失敗したらお知らせを残す。
    const settled = item.confirm ? await item.confirm() : true;
    if (settled === false) { target.disabled = false; return; }
    record(item.key, { done: true });
    render();
  }

  return Object.freeze({
    configure(next) { options = { ...options, ...next }; useCurrentScope(); },
    // 1つの出所について、いま知らせるべき項目の全件を渡す。消えた項目は表示からも消える。
    sync(source, items) { useCurrentScope(); sources.set(source, items); render(); },
    // その一覧を開いている間は、同じ内容を重ねて出さない。離れると、未確認のものがまた出る。
    hold(source, on) { if (held.has(source) === Boolean(on)) return; if (on) held.add(source); else held.delete(source); render(); },
    // スマートフォンのメニューを開いている間は、行き先をふさがないように退く。閉じると、未確認のものがまた見える。
    stepAside(on) { aside = Boolean(on); host?.toggleAttribute('data-aside', aside); },
    alertOnce,
    notifyOnce,
    // 閉じているときの通知を押して開いた項目。画面に残っているものなら、確認した扱いにする。
    openKey({ key, kind, id }) {
      const item = [...sources.values()].flat().find(entry => entry.key === key || entry.kind === kind && entry.id === id);
      if (item) openAndSettle(item); else open({ kind, id });
    },
    refresh: render,
    refreshAppearance: place,
    permission: () => ('Notification' in win ? win.Notification.permission : 'unsupported'),
    requestPermission: () => options.requestPermission?.(),
    test: () => systemNotification('お知らせのテスト', '予定やリマインダーは、このように確認するまで残ります。', 'work-board-notification-test')
  });
}

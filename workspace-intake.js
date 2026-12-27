// 外から届く受付（問い合わせ・依頼）の読み書き。
// 送る側は request.js、許可の正本は security/account-rules.mjs にある。
const DAY = 86400000;
// 外から届く件数は制御できないため、開くたびに読む量を新しい順の件数で抑える。
export const INTAKE_LIST_LIMIT = 300;
export const INTAKE_STATUSES = Object.freeze(['new', 'task', 'declined', 'done']);

export function normalizeIntake(id, value) {
  const text = (key, limit) => String(value?.[key] ?? '').slice(0, limit), time = key => Number(value?.[key]) || 0;
  return { id, form: text('form', 40), title: text('title', 80) || '件名なし', body: text('body', 3000), name: text('name', 40), contact: text('contact', 100),
    status: INTAKE_STATUSES.includes(value?.status) ? value.status : 'new', taskId: text('taskId', 80), handledBy: text('handledBy', 12),
    createdAt: time('createdAt'), updatedAt: time('updatedAt') };
}
// 受付から作ったタスクが終わったら、送った人が見る状況も「終わり」にする。やり直したときは戻す。
export function followTask(item, tasks) {
  if (!['task', 'done'].includes(item.status) || !item.taskId) return '';
  const task = tasks.find(entry => entry.id === item.taskId);
  if (!task) return '';
  const next = task.completed ? 'done' : 'task';
  return next === item.status ? '' : next;
}

export function createIntakeStore({ api, account, roomId, sharedPath, role, tasks, currentUser, isOnline, onChange }) {
  const { db, ref, onValue, update, serverTimestamp, query, orderByChild, limitToLast } = api;
  const canEdit = role !== 'viewer', isAdmin = role === 'admin';
  // local: 端末内だけの利用 / loading / ready / unavailable: まだ許可が反映されていない、または読めない
  let state = account ? 'loading' : 'local', items = [], token = '', form = null, stopForm = null, timer = 0;

  function start() {
    if (!account) return;
    onValue(query(ref(db, `roomsV2/${roomId}/intake`), orderByChild('createdAt'), limitToLast(INTAKE_LIST_LIMIT)), snapshot => {
      state = 'ready';
      items = Object.entries(snapshot.val() || {}).map(([id, value]) => normalizeIntake(id, value)).sort((a, b) => b.createdAt - a.createdAt);
      onChange(); follow();
    }, error => { console.warn('Intake is unavailable', error); state = 'unavailable'; onChange(); });
    onValue(ref(db, `${sharedPath}/intakeForm`), snapshot => {
      const next = String(snapshot.val()?.token || '');
      if (next === token) return;
      token = next; form = null; stopForm?.(); stopForm = null;
      if (token) stopForm = onValue(ref(db, `intakeForms/${token}`), value => { form = value.val(); onChange(); }, error => console.warn('Intake form is unavailable', error));
      onChange();
    }, error => console.warn('Intake form is unavailable', error));
  }
  const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), value => 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'[value % 53]).join('');
  async function write(changes) {
    if (!isOnline()) return { ok: false, error: 'write-not-available' };
    try { await update(ref(db), changes); return { ok: true }; }
    catch (error) {
      console.warn('Intake update failed', error);
      return { ok: false, error: /permission/i.test(`${error?.code} ${error?.message}`) ? 'permission-denied' : 'write-failed' };
    }
  }
  const mark = (id, status, extra = {}) => ({
    [`roomsV2/${roomId}/intake/${id}/status`]: status,
    [`roomsV2/${roomId}/intake/${id}/handledBy`]: currentUser().slice(0, 12),
    [`roomsV2/${roomId}/intake/${id}/updatedAt`]: serverTimestamp(),
    ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [`roomsV2/${roomId}/intake/${id}/${key}`, value])),
    [`intakeStatus/${roomId}/${id}`]: { status, updatedAt: serverTimestamp() }
  });
  function follow() {
    if (timer || !canEdit || state !== 'ready') return;
    timer = setTimeout(async () => {
      timer = 0;
      if (!isOnline()) return;
      const list = tasks(), changes = {};
      for (const item of items.slice(0, 200)) { const next = followTask(item, list); if (next) Object.assign(changes, mark(item.id, next)); }
      if (Object.keys(changes).length) await write(changes);
    }, 1500);
  }

  async function dispatch(command) {
    if (!canEdit) return { ok: false, error: 'permission-denied' };
    if (command.type === 'intake.status') {
      const item = items.find(entry => entry.id === command.id);
      if (!item) return { ok: false, error: 'not-found' };
      if (!INTAKE_STATUSES.includes(command.status)) return { ok: false, error: 'invalid-input' };
      return write(mark(item.id, command.status, command.taskId ? { taskId: command.taskId } : command.status === 'new' ? { taskId: null } : {}));
    }
    if (command.type === 'intake.delete') return write({ [`roomsV2/${roomId}/intake/${command.id}`]: null });
    if (!isAdmin) return { ok: false, error: 'permission-denied' };
    const title = String(command.title ?? form?.title ?? '').trim(), description = String(command.description ?? form?.description ?? '').trim();
    if (!title || title.length > 60 || description.length > 500) return { ok: false, error: 'invalid-input' };
    if (command.type === 'intake.form.save' && token && form) {
      return write({ [`intakeForms/${token}/title`]: title, [`intakeForms/${token}/description`]: description, [`intakeForms/${token}/enabled`]: command.enabled ?? form.enabled });
    }
    // 新しいリンクを作ると、前のリンクは使えなくなる。届いた受付は残る。
    if (command.type === 'intake.form.save' || command.type === 'intake.form.renew') {
      const next = newToken();
      return write({ ...(token && form ? { [`intakeForms/${token}`]: null } : {}),
        [`intakeForms/${next}`]: { board: roomId, enabled: true, title, description, createdAt: serverTimestamp() }, [`${sharedPath}/intakeForm`]: { token: next } });
    }
    return { ok: false, error: 'unsupported-action' };
  }

  return Object.freeze({
    start, dispatch, follow,
    snapshot: () => ({ state, isAdmin, canEdit, full: items.length >= INTAKE_LIST_LIMIT, items: items.map(item => ({ ...item })),
      form: form ? { title: String(form.title || ''), description: String(form.description || ''), enabled: Boolean(form.enabled), token,
        today: Number(form.gate?.from) + DAY > Date.now() ? Number(form.gate?.count) || 0 : 0 } : null })
  });
}

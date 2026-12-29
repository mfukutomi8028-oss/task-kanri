// 外から届く受付（問い合わせ・依頼）の読み書き。
// 送る側は request.js、許可の正本は security/account-rules.mjs にある。
const DAY = 86400000;
// 外から届く件数は制御できないため、開くたびに読む量を新しい順の件数で抑える。
export const INTAKE_LIST_LIMIT = 300;
// 受付フォームで尋ねる種類。改行区切りで保存し、空行と重複は捨てる。
export const KIND_LIMIT = 12;
export const parseKinds = value => [...new Set(String(value ?? '').split(/\r?\n/).map(item => item.trim()).filter(Boolean))];
export const INTAKE_STATUSES = Object.freeze(['new', 'task', 'declined', 'done']);

// プロジェクトに足した項目のうち、フォームで尋ねるもの。定義と答えはどちらも文字列（JSON）で保存する。
// 答えは外から届くため、形を確かめてから使う。
export const ASK_LIMIT = 10;
const ASKS_MAX = 6000;
const ASK_TYPES = ['text', 'long', 'number', 'date', 'select', 'multi', 'check'];
function parseList(value) {
  try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list.filter(item => item && typeof item === 'object').slice(0, ASK_LIMIT) : []; }
  catch { return []; }
}
export const normalizeAsks = list => (Array.isArray(list) ? list : []).filter(item => /^[A-Za-z0-9_-]{1,80}$/.test(item?.id) && ASK_TYPES.includes(item.type) && item.name)
  .map(({ id, name, type, options, required }) => ({ id, name: String(name), type, options: (Array.isArray(options) ? options : []).map(String), required: Boolean(required) }));
const parseAsks = value => normalizeAsks(parseList(value));
const parseExtra = value => parseList(value).filter(item => typeof item.id === 'string' && typeof item.name === 'string')
  .map(item => ({ id: item.id.slice(0, 80), name: item.name.slice(0, 30), value: Array.isArray(item.value) ? item.value.slice(0, 30).map(entry => String(entry).slice(0, 40)) : String(item.value ?? '').slice(0, 500) }));

export function normalizeIntake(id, value) {
  const text = (key, limit) => String(value?.[key] ?? '').slice(0, limit), time = key => Number(value?.[key]) || 0;
  // inside は、社内のほかの部署からの依頼。
  return { id, inside: value?.form === 'internal', form: text('form', 40), title: text('title', 80) || '件名なし', body: text('body', 3000), name: text('name', 40), contact: text('contact', 100),
    dept: text('dept', 40), kind: text('kind', 40), due: /^\d{4}-\d{2}-\d{2}$/.test(value?.due) ? value.due : '', reply: text('reply', 500), extra: parseExtra(value?.extra),
    status: INTAKE_STATUSES.includes(value?.status) ? value.status : 'new', taskId: text('taskId', 80), handledBy: text('handledBy', 12),
    createdAt: time('createdAt'), updatedAt: time('updatedAt'), repliedAt: time('repliedAt') };
}
// 受付から作ったタスクが終わったら、送った人が見る状況も「終わり」にする。やり直したときは戻す。
export function followTask(item, tasks) {
  if (!['task', 'done'].includes(item.status) || !item.taskId) return '';
  const task = tasks.find(entry => entry.id === item.taskId);
  if (!task) return '';
  const next = task.completed ? 'done' : 'task';
  return next === item.status ? '' : next;
}

export function createIntakeStore({ audited = (action, target, operation) => operation(), api, account, roomId, sharedPath, role, tasks, currentUser, isOnline, onChange }) {
  const { db, ref, onValue, update, serverTimestamp, query, orderByChild, limitToLast } = api;
  const canEdit = role !== 'viewer' && role !== 'contributor', isAdmin = role === 'admin';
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
  // 送った人が見る状況。返信があれば必ず添え、状況だけを変えたときに消えないようにする。
  const publicStatus = (status, reply) => ({ status, updatedAt: serverTimestamp(), ...(reply ? { reply } : {}) });
  // repliedAt は、はじめて返事をしたか、未対応でなくした時刻。
  const mark = ({ id, reply, repliedAt }, status, extra = {}) => ({
    [`roomsV2/${roomId}/intake/${id}/status`]: status,
    ...(!repliedAt && (extra.reply || status !== 'new') ? { [`roomsV2/${roomId}/intake/${id}/repliedAt`]: serverTimestamp() } : {}),
    [`roomsV2/${roomId}/intake/${id}/handledBy`]: currentUser().slice(0, 12),
    [`roomsV2/${roomId}/intake/${id}/updatedAt`]: serverTimestamp(),
    ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [`roomsV2/${roomId}/intake/${id}/${key}`, value])),
    [`intakeStatus/${roomId}/${id}`]: publicStatus(status, extra.reply === undefined ? reply : extra.reply)
  });
  function follow() {
    if (timer || !canEdit || state !== 'ready') return;
    timer = setTimeout(async () => {
      timer = 0;
      if (!isOnline()) return;
      const list = tasks(), changes = {};
      for (const item of items.slice(0, 200)) { const next = followTask(item, list); if (next) Object.assign(changes, mark(item, next)); }
      if (Object.keys(changes).length) await write(changes);
    }, 1500);
  }

  async function dispatch(command) {
    if (!canEdit) return { ok: false, error: 'permission-denied' };
    const item = items.find(entry => entry.id === command.id);
    if (command.type === 'intake.reply') {
      const reply = String(command.reply ?? '').trim();
      if (!item) return { ok: false, error: 'not-found' };
      if (reply.length > 500) return { ok: false, error: 'invalid-reply' };
      return write(mark(item, item.status, { reply: reply || null }));
    }
    if (command.type === 'intake.status') {
      if (!item) return { ok: false, error: 'not-found' };
      if (!INTAKE_STATUSES.includes(command.status)) return { ok: false, error: 'invalid-input' };
      return write(mark(item, command.status, command.taskId ? { taskId: command.taskId } : command.status === 'new' ? { taskId: null } : {}));
    }
    // 削除すると、送った人の画面には最後の状況だけが残る。返信も消す。
    if (command.type === 'intake.delete') return audited('delete.intake', command.id, () => write({ [`roomsV2/${roomId}/intake/${command.id}`]: null, ...(item ? { [`intakeStatus/${roomId}/${item.id}`]: publicStatus(item.status) } : {}) }), { refused: { ok: false, error: 'audit-failed' } });
    if (!isAdmin) return { ok: false, error: 'permission-denied' };
    const title = String(command.title ?? form?.title ?? '').trim(), description = String(command.description ?? form?.description ?? '').trim();
    const kinds = parseKinds(command.kinds ?? form?.kinds), askDept = Boolean(command.askDept ?? form?.askDept), askDue = Boolean(command.askDue ?? form?.askDue);
    if (!title || title.length > 60 || description.length > 500) return { ok: false, error: 'invalid-input' };
    if (kinds.length > KIND_LIMIT || kinds.some(kind => kind.length > 40)) return { ok: false, error: 'invalid-kinds' };
    const asks = normalizeAsks(command.asks ?? parseAsks(form?.asks)), project = asks.length ? String(command.project ?? form?.project ?? '') : '';
    if (asks.length > ASK_LIMIT || (asks.length && !project)) return { ok: false, error: 'invalid-asks' };
    const asksText = asks.length ? JSON.stringify(asks) : null;
    if (asksText?.length > ASKS_MAX) return { ok: false, error: 'invalid-asks' };
    // 使わないときは null にして、保存先に残さない。
    const questions = { askDept, askDue, kinds: kinds.join('\n'), project: project || null, asks: asksText };
    if (command.type === 'intake.form.save' && token && form) {
      const values = { title, description, ...questions, enabled: command.enabled ?? form.enabled };
      return write(Object.fromEntries(Object.entries(values).map(([key, value]) => [`intakeForms/${token}/${key}`, value])));
    }
    // 新しいリンクを作ると、前のリンクは使えなくなる。届いた受付は残る。
    if (command.type === 'intake.form.save' || command.type === 'intake.form.renew') {
      const next = newToken();
      return write({ ...(token && form ? { [`intakeForms/${token}`]: null } : {}),
        [`intakeForms/${next}`]: { board: roomId, enabled: true, title, description, ...questions, createdAt: serverTimestamp() }, [`${sharedPath}/intakeForm`]: { token: next } });
    }
    return { ok: false, error: 'unsupported-action' };
  }

  return Object.freeze({
    start, dispatch, follow,
    snapshot: () => ({ state, isAdmin, canEdit, full: items.length >= INTAKE_LIST_LIMIT, items: items.map(item => ({ ...item })),
      form: form ? { title: String(form.title || ''), description: String(form.description || ''),
        askDept: Boolean(form.askDept), askDue: Boolean(form.askDue), kinds: String(form.kinds || ''), project: String(form.project || ''), asks: parseAsks(form.asks), enabled: Boolean(form.enabled), token,
        today: Number(form.gate?.from) + DAY > Date.now() ? Number(form.gate?.count) || 0 : 0 } : null })
  });
}

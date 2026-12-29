// タスクと文書に付けたファイル。画面は origin-files.js が受け持つ。
// 一覧は roomsV2/{board}/files の下にあり、読むだけ。付ける・消すは必ずサーバー（workboard-files）が確かめて行う。
// 中身へのリンクは作らない。開くたびにサーバーがボードの権限を確かめて渡し、この画面を閉じると端末にも残らない。
(function installBoardFiles(root) {
  'use strict';
  if (root.WorkBoardFiles) return;

  const LIMITS = Object.freeze({ bytes: 5000000, edge: 2560, watch: 4, cache: 30000000, name: 200 });
  const TYPES = Object.freeze({
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', csv: 'text/csv'
  });
  const KINDS = Object.freeze({ task: 't_', document: 'd_' });
  const USAGE_AGE = 10 * 60000, UPLOAD_TIME = 90000, CALL_TIME = 30000;
  const clean = value => value && typeof value === 'object' ? value : {};
  const listeners = new Set(), watched = new Map(), cache = new Map();
  let session = null, everything = null, usageAt = 0, usageValue = null;

  const emit = () => { for (const listener of listeners) listener(); };
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || { account: false }; });
  const path = child => `roomsV2/${session.roomId}/files${child ? `/${child}` : ''}`;
  // 自動テストでは、本番のサーバーへ決してつながない。
  function endpoint() {
    const value = root.WORK_BOARD_FILES;
    if (value?.enabled !== true || typeof value.endpoint !== 'string') return null;
    const allowed = root.WORK_BOARD_TEST?.emulator === true ? /^https:\/\/files\.example\.test\/$/ : /^https:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\/workboard-files$/;
    return allowed.test(value.endpoint) ? value.endpoint + (/^[a-z]{2}-[a-z]+-\d$/.test(value.region || '') ? `?forceFunctionRegion=${value.region}` : '') : null;
  }
  const available = () => Boolean(session?.account && endpoint());
  const canEdit = () => available() && session.canEdit !== false;
  const extension = name => /\.([a-z0-9]{1,5})$/i.exec(String(name || ''))?.[1].toLowerCase() || '';

  function list(key, value) {
    const kind = key.startsWith(KINDS.task) ? 'task' : 'document';
    return Object.entries(clean(value)).map(([id, row]) => ({ id, kind, target: key.slice(2), name: String(clean(row).name || 'ファイル'), mime: String(clean(row).mime || ''), bytes: Number(clean(row).bytes) || 0, at: Number(clean(row).at) || 0, by: String(clean(row).by || '') }))
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }
  function listen(key, entry, take) {
    void ready.then(() => {
      if (entry.closed) return;
      if (!available()) { entry.state = 'off'; return emit(); }
      const { ref, onValue } = session.sdk.database;
      entry.stop = onValue(ref(session.db, path(key)), snapshot => { entry.state = 'ready'; take(snapshot.val()); emit(); },
        error => { console.warn('ファイルの一覧を読み込めませんでした', error); entry.state = 'error'; emit(); });
    });
    return entry;
  }
  const close = entry => { entry.closed = true; entry.stop?.(); };
  // 開いているタスク・文書の分だけを受け取る。離れたものは、古い順に受け取りをやめる。
  function of(kind, target) {
    const key = KINDS[kind] + target;
    let entry = watched.get(key);
    if (entry) { watched.delete(key); watched.set(key, entry); return entry; }
    entry = { state: 'loading', items: [], closed: false, stop: null };
    watched.set(key, entry);
    while (watched.size > LIMITS.watch) { const [oldest, gone] = watched.entries().next().value; watched.delete(oldest); close(gone); }
    return listen(key, entry, value => { entry.items = list(key, value); });
  }
  function all() {
    if (everything) return everything;
    const entry = everything = { state: 'loading', items: [], closed: false, stop: null };
    return listen('', entry, value => { entry.items = Object.entries(clean(value)).flatMap(([key, rows]) => list(key, rows)); });
  }
  function closeAll() { if (everything) close(everything); everything = null; }

  async function call(headers, body, time) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), time);
    try {
      const token = await session.auth.currentUser?.getIdToken();
      if (!token) return { status: 'forbidden' };
      const response = await fetch(endpoint(), { method: 'POST', headers: { Authorization: `Bearer ${token}`, ...headers }, body, mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
      if (response.ok && response.headers.get('Content-Type') === 'application/octet-stream') {
        return { status: 'ok', name: decodeURIComponent(response.headers.get('X-Workboard-Filename') || ''), mime: response.headers.get('X-Workboard-Mime') || '', bytes: new Uint8Array(await response.arrayBuffer()) };
      }
      const value = await response.json();
      return typeof value?.status === 'string' ? value : { status: 'unavailable' };
    } catch (error) { console.warn('ファイルのサーバーに届きませんでした', error); return { status: 'unavailable' }; } finally { clearTimeout(timer); }
  }
  const ask = (action, payload) => call({ 'Content-Type': 'application/json' }, JSON.stringify({ action, payload: { board: session.roomId, ...payload } }), CALL_TIME);

  // ---- 付ける --------------------------------------------------------------
  const stamp = () => { const d = new Date(), two = value => String(value).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`; };
  // 使えない文字を置き換える。画面の写しを貼り付けたときは、いつのものか分かる名前にする。
  function nameOf(file, pasted) {
    const kind = extension(file.name) || Object.keys(TYPES).find(key => TYPES[key] === file.type) || '';
    const base = pasted && /^image\.\w+$/i.test(file.name || 'image.png') ? `貼り付けた画像 ${stamp()}` : String(file.name || 'ファイル').replace(/\.[a-z0-9]{1,5}$/i, '');
    return `${[...base.replace(/[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_').trim() || 'ファイル'].slice(0, LIMITS.name - 6).join('').trim()}${kind ? `.${kind}` : ''}`;
  }
  // 5MBを超える写真は、読める大きさのまま縮めて送る。
  async function shrink(file) {
    const image = await createImageBitmap(file), scale = Math.min(1, LIMITS.edge / Math.max(image.width, image.height)), canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    const pen = canvas.getContext('2d'); pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('shrink')), 'image/jpeg', .85));
  }
  // 送る前に確かめ、送れる形にする。戻り値は、送り直すときもそのまま使える。
  async function prepare(file, { pasted = false } = {}) {
    let name = nameOf(file, pasted), blob = file, shrunk = false;
    const mime = TYPES[extension(name)];
    if (!mime) return { error: 'type', name };
    if (!file.size) return { error: 'empty', name };
    if (file.size > LIMITS.bytes && mime.startsWith('image/')) {
      try { blob = await shrink(file); name = name.replace(/\.\w+$/, '.jpg'); shrunk = true; } catch { return { error: 'size', name }; }
    }
    if (blob.size > LIMITS.bytes) return { error: 'size', name };
    const code = [...crypto.getRandomValues(new Uint8Array(16))].map(value => value.toString(16).padStart(2, '0')).join('');
    return { name, blob, mime: TYPES[extension(name)], shrunk, requestId: `q_${code}` };
  }
  async function add(kind, target, item) {
    await ready;
    if (!canEdit()) return { status: 'forbidden' };
    const metadata = { board: session.roomId, kind, target, requestId: item.requestId, filename: item.name, mime: item.mime, declaredBytes: item.blob.size };
    const result = await call({ 'Content-Type': 'application/octet-stream', 'X-Workboard-Upload': encodeURIComponent(JSON.stringify(metadata)) }, item.blob, UPLOAD_TIME);
    if (result.status === 'ok' && usageValue) usageValue = { ...usageValue, usedBytes: usageValue.usedBytes + item.blob.size, boardBytes: usageValue.boardBytes + item.blob.size, todayBytes: usageValue.todayBytes + item.blob.size };
    return result;
  }
  async function remove(item) {
    const result = await root.WorkBoardAudit.around('delete.file', item.id, () => ask('remove', { kind: item.kind, target: item.target, id: item.id }), { refused: { status: 'unavailable' } });
    if (result.status === 'ok') { forget(item.id); usageAt = 0; }
    return result;
  }

  // 完全に消すタスク・文書に付いているものを、全部消す。1つでも残ったら false。
  async function clear(kind, target) {
    await ready;
    const { ref, get } = session.sdk.database, key = KINDS[kind] + target;
    for (const id of Object.keys(clean((await get(ref(session.db, path(key)))).val()))) if ((await remove({ kind, target, id })).status !== 'ok') return false;
    return true;
  }

  // ---- 開く ----------------------------------------------------------------
  function forget(id) { const hit = cache.get(id); if (hit?.url) URL.revokeObjectURL(hit.url); cache.delete(id); }
  // 同じファイルを続けて開いても、通信は1回だけにする。
  async function open(item) {
    const known = cache.get(item.id);
    if (known) { cache.delete(item.id); cache.set(item.id, known); return known.promise; }
    const entry = { size: item.bytes || 0, url: '', promise: null };
    entry.promise = ready.then(() => available() ? ask('download', { kind: item.kind, target: item.target, id: item.id }) : { status: 'unavailable' }).then(result => {
      if (result.status !== 'ok') { if (cache.get(item.id) === entry) cache.delete(item.id); return result; }
      entry.size = result.bytes.byteLength;
      // 種類は、サーバーが中身と照らして確かめたものだけを使う。
      const mime = Object.values(TYPES).includes(result.mime) ? result.mime : 'application/octet-stream';
      entry.url = URL.createObjectURL(new Blob([result.bytes], { type: mime }));
      return { status: 'ok', name: result.name, mime, bytes: result.bytes, url: entry.url };
    });
    cache.set(item.id, entry);
    let total = [...cache.values()].reduce((sum, value) => sum + value.size, 0);
    for (const [id, value] of cache) { if (total <= LIMITS.cache || id === item.id) break; total -= value.size; forget(id); }
    return entry.promise;
  }

  // 使っている量。続けて聞かないよう、10分は前の答えを使う。
  async function usage({ fresh = false } = {}) {
    await ready;
    if (!available()) return null;
    if (!fresh && usageValue && Date.now() - usageAt < USAGE_AGE) return usageValue;
    const result = await ask('usage', {});
    if (result.status === 'ok') { usageValue = result; usageAt = Date.now(); emit(); }
    return usageValue;
  }

  void ready.then(emit);
  root.WorkBoardFiles = Object.freeze({ LIMITS, TYPES, available, canEdit, of, all, closeAll, prepare, add, remove, clear, open, usage, usageNow: () => usageValue, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(typeof window === 'undefined' ? globalThis : window);

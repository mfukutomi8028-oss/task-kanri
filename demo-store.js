// 「見本の企業」の土台。Firebase の代わりに、このタブの中だけで動く小さな保存場所を用意する。
// 読み込むのは index.html の先頭で、アドレスに ?demo=1 があるときだけ。本番のデータにも、この端末に残る本物の控えにも触れない。
// 中身は sessionStorage に置き、タブを閉じるか、日付が変わるか、「最初に戻す」を押すと元に戻る。見本の内容は demo-company.js。
(function installDemoStore(root) {
  'use strict';
  if (root.WorkBoardDemo) return;
  const DATA = 'matoria-demo-data', LOCAL = 'matoria-demo-local', FLAG = 'matoria-demo', kept = root.sessionStorage;
  const load = key => { try { return JSON.parse(kept.getItem(key)); } catch { return null; } };
  const save = (key, value) => { try { kept.setItem(key, JSON.stringify(value)); } catch (error) { console.warn('見本の内容を残せませんでした。読み込み直すと、最初に戻ります。', error); } };
  const today = () => new Date().toLocaleDateString('sv-SE');

  // ---- 端末の控え。本物の控えと混ざらないよう、localStorage を見本用のものに差し替える ----
  function storage(initial) {
    const items = new Map(Object.entries(initial || {})), keep = () => save(LOCAL, Object.fromEntries(items));
    const api = {
      getItem: key => items.has(String(key)) ? items.get(String(key)) : null,
      setItem: (key, value) => { items.set(String(key), String(value)); keep(); },
      removeItem: key => { items.delete(String(key)); keep(); },
      clear: () => { items.clear(); keep(); },
      key: at => [...items.keys()][at] ?? null
    };
    return new Proxy(api, {
      get: (target, key) => key === 'length' ? items.size : key in target ? target[key] : items.get(key),
      set: (target, key, value) => { target.setItem(key, value); return true; },
      deleteProperty: (target, key) => { target.removeItem(key); return true; },
      has: (target, key) => key in target || items.has(key),
      ownKeys: () => [...items.keys()],
      getOwnPropertyDescriptor: (target, key) => items.has(key) ? { value: items.get(key), writable: true, enumerable: true, configurable: true } : undefined
    });
  }

  // ---- 保存場所。Realtime Database と同じ呼び方で使える分だけを作る ----
  const parts = path => String(path || '').split('/').filter(Boolean);
  const isTree = value => value !== null && typeof value === 'object';
  // 連番のキーは、本物と同じように配列で返す。
  function outward(value) {
    if (!isTree(value)) return value ?? null;
    const keys = Object.keys(value), numbers = keys.every(key => /^(0|[1-9]\d*)$/.test(key)), last = numbers ? Math.max(...keys.map(Number)) : 0;
    if (numbers && last < keys.length * 2) {
      // 欠けた番号は、本物と同じ「穴」にする。undefined を入れると、一覧にしたときに空の1件が混ざる。
      const list = [];
      for (const key of keys) list[key] = outward(value[key]);
      return list;
    }
    return Object.fromEntries(keys.map(key => [key, outward(value[key])]));
  }
  // 時刻や足し算の印を値に直し、空のものを取り除く。
  function inward(value, before) {
    if (!isTree(value)) return value === undefined ? null : value;
    if (value['.sv'] === 'timestamp') return Date.now();
    if (value['.sv']?.increment !== undefined) return (Number(before) || 0) + value['.sv'].increment;
    const entries = Object.entries(value).map(([key, item]) => [key, inward(item, isTree(before) ? before[key] : null)]).filter(([, item]) => item !== null);
    return entries.length ? Object.fromEntries(entries) : null;
  }
  const typeOrder = value => value === null || value === undefined ? 0 : value === false ? 1 : value === true ? 2 : typeof value === 'number' ? 3 : typeof value === 'string' ? 4 : 5;
  const compareKeys = (a, b) => { const x = /^-?\d+$/.test(a), y = /^-?\d+$/.test(b); return x && y ? a - b : x ? -1 : y ? 1 : a < b ? -1 : a > b ? 1 : 0; };
  const compareValues = (a, b) => typeOrder(a) - typeOrder(b) || (typeOrder(a) < 3 || typeOrder(a) > 4 ? 0 : a < b ? -1 : a > b ? 1 : 0);

  function memory(initial) {
    let tree = inward(initial) || {}, timer = 0, count = 0;
    const watchers = new Set();
    const flush = () => { clearTimeout(timer); timer = 0; save(DATA, { day: today(), tree }); };
    const at = path => parts(path).reduce((node, key) => isTree(node) && Object.hasOwn(node, key) ? node[key] : null, tree) ?? null;
    function put(path, value) {
      const keys = parts(path), next = inward(value, at(path));
      if (!keys.length) { tree = next || {}; return; }
      const steps = [tree];
      for (const key of keys.slice(0, -1)) { const node = steps.at(-1); if (!isTree(node[key])) node[key] = {}; steps.push(node[key]); }
      if (next === null) delete steps.at(-1)[keys.at(-1)]; else steps.at(-1)[keys.at(-1)] = next;
      for (let n = steps.length - 1; n > 0 && !Object.keys(steps[n]).length; n -= 1) delete steps[n - 1][keys[n - 1]];
    }

    const reference = path => ({ path, key: parts(path).at(-1) ?? null, get parent() { const keys = parts(path); return keys.length ? reference(keys.slice(0, -1).join('/')) : null; }, get root() { return reference(''); }, toString: () => `demo://${path}` });
    const ref = (db, path = '') => reference(parts(path).join('/'));
    const child = (target, path) => reference([...parts(target.path), ...parts(path)].join('/'));
    function snapshot(target, value, order) {
      const keys = () => order || (isTree(value) ? Object.keys(value).sort(compareKeys) : []);
      return { key: target.key, ref: reference(target.path), size: keys().length, val: () => outward(value), toJSON: () => outward(value), exists: () => value !== null, hasChildren: () => keys().length > 0,
        hasChild: path => this_child(path) !== null, child: path => snapshot(child(target, path), this_child(path)),
        forEach: visit => keys().some(key => visit(snapshot(child(target, key), value[key])) === true) };
      function this_child(path) { return parts(path).reduce((node, key) => isTree(node) && Object.hasOwn(node, key) ? node[key] : null, value); }
    }
    // 並べ方と範囲を付けた読み方。
    function read(target) {
      const value = target.path === '.info/connected' ? true : target.path.startsWith('.info/') ? 0 : at(target.path), rules = target.rules;
      if (!rules || !isTree(value)) return snapshot(target, value);
      const by = rules.find(rule => rule.order)?.order || { kind: 'key' };
      const rank = key => by.kind === 'key' ? key : by.kind === 'value' ? value[key] : parts(by.path).reduce((node, step) => isTree(node) ? node[step] ?? null : null, value[key]);
      const compare = by.kind === 'key' ? compareKeys : compareValues;
      let rows = Object.keys(value).map(key => ({ key, rank: rank(key) })).sort((a, b) => compare(a.rank, b.rank) || compareKeys(a.key, b.key));
      for (const { edge, limit } of rules) {
        if (edge) rows = rows.filter(row => { const side = compare(row.rank, edge.value) || (edge.key === undefined ? 0 : compareKeys(row.key, edge.key)); return edge.kind === 'equal' ? side === 0 : edge.kind === 'start' ? side >= 0 : edge.kind === 'after' ? side > 0 : edge.kind === 'end' ? side <= 0 : side < 0; });
        if (limit) rows = limit > 0 ? rows.slice(0, limit) : rows.slice(limit);
      }
      return snapshot(target, rows.length ? Object.fromEntries(rows.map(row => [row.key, value[row.key]])) : null, rows.map(row => row.key));
    }

    const textOf = shot => JSON.stringify(shot.val() ?? null);
    function announce() {
      for (const watcher of [...watchers]) {
        if (!watchers.has(watcher)) continue;
        const shot = read(watcher.target), text = textOf(shot);
        if (text === watcher.text) continue;
        watcher.text = text; watcher.receive(shot);
      }
    }
    function changed() { if (!timer) timer = setTimeout(flush, 150); queueMicrotask(announce); }
    root.addEventListener('pagehide', () => { if (timer) flush(); });
    function onValue(target, receive, failed, options) {
      const once = (typeof failed === 'object' ? failed : options)?.onlyOnce === true, watcher = { target, text: null, receive: shot => { if (once) watchers.delete(watcher); receive(shot); } };
      watchers.add(watcher);
      queueMicrotask(() => { if (!watchers.has(watcher) || watcher.text !== null) return; const shot = read(target); watcher.text = textOf(shot); watcher.receive(shot); });
      return () => { watchers.delete(watcher); };
    }
    const update = async (target, values) => { for (const [path, value] of Object.entries(values)) put(child(target, path).path, value); changed(); };
    const set = async (target, value) => { put(target.path, value); changed(); };
    // 本物と同じく、作った順に並ぶ20文字の番号。
    const newKey = () => { let time = Date.now(), text = ''; const letters = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz'; for (let n = 0; n < 8; n += 1) { text = letters[time % 64] + text; time = Math.floor(time / 64); } count += 1; return `${text}demo${String(count).padStart(8, '0')}`; };
    function push(target, value) { const made = child(target, newKey()), done = value === undefined ? Promise.resolve() : set(made, value); return Object.assign(made, { then: (ok, no) => done.then(() => ok?.(reference(made.path)), no), catch: no => done.catch(no) }); }
    async function runTransaction(target, change) {
      const next = change(outward(at(target.path)));
      if (next !== undefined) { put(target.path, next); changed(); }
      return { committed: next !== undefined, snapshot: read(target) };
    }
    const edge = kind => (value, key) => ({ edge: { kind, value, key } }), nothing = async () => {};
    return { flush, sdk: { ref, child, get: async target => read(target), set, update, push, remove: target => set(target, null), onValue, runTransaction,
      query: (target, ...rules) => ({ ...target, rules: [...(target.rules || []), ...rules] }),
      orderByChild: path => ({ order: { kind: 'child', path } }), orderByKey: () => ({ order: { kind: 'key' } }), orderByValue: () => ({ order: { kind: 'value' } }),
      equalTo: edge('equal'), startAt: edge('start'), startAfter: edge('after'), endAt: edge('end'), endBefore: edge('before'),
      limitToFirst: limit => ({ limit }), limitToLast: limit => ({ limit: -limit }),
      serverTimestamp: () => ({ '.sv': 'timestamp' }), increment: increment => ({ '.sv': { increment } }),
      onDisconnect: () => ({ set: nothing, update: nothing, remove: nothing, cancel: nothing }) } };
  }

  // ---- 見本の始まりと終わり ----------------------------------------------------
  function leave(address) { [DATA, LOCAL, FLAG].forEach(key => kept.removeItem(key)); store.stop(); root.location.assign(address); }
  const reset = () => leave('./?demo=1'), end = () => leave('about.html');

  const saved = load(DATA), fresh = !saved?.tree || saved.day !== today();
  kept.setItem(FLAG, '1');
  if (fresh) kept.removeItem(LOCAL);
  Object.defineProperty(root, 'localStorage', { configurable: true, value: storage(fresh ? null : load(LOCAL)) });
  // config.js があとから入れる本番の接続先を受け付けない。会話・添付・お知らせのサーバーも使わない。
  for (const [name, value] of Object.entries({ firebaseConfig: { apiKey: 'demo', databaseURL: 'demo:' }, WORK_BOARD_MESSAGING: { enabled: false }, WORK_BOARD_FILES: { enabled: false }, WORK_BOARD_PUSH: { enabled: false }, WORK_BOARD_SITE: { enabled: false }, WORK_BOARD_SIGN_IN: { microsoft: false } }))
    Object.defineProperty(root, name, { configurable: true, get: () => value, set() {} });

  const store = { stop: () => {} };
  function connect() {
    const { me, room, build } = root.WorkBoardDemoCompany;
    const place = new URL(root.location.href);
    if (!place.searchParams.get('room')) { place.searchParams.set('room', room); root.history.replaceState(null, '', place); }
    const base = memory(fresh ? build() : saved.tree), user = { uid: me.uid, email: me.email, emailVerified: true, metadata: { creationTime: new Date(Date.now() - 90 * 86400000).toISOString() }, providerData: [{ providerId: 'password', email: me.email }],
      getIdToken: async () => '', getIdTokenResult: async () => ({ claims: { auth_time: Math.floor(Date.now() / 1000), firebase: {} } }), reload: async () => {} };
    base.flush();
    let stopped = false;
    store.stop = () => { stopped = true; };
    const flush = base.flush; root.addEventListener('beforeunload', () => { if (!stopped) flush(); });
    const refuse = async () => { throw Object.assign(new Error('見本では使えません'), { code: 'auth/operation-not-allowed' }); };
    const auth = { currentUser: user }, sdk = { onAuthStateChanged: (_, receive) => { queueMicrotask(() => receive(user)); return () => {}; }, signOut: async () => end(), multiFactor: () => ({ enrolledFactors: [], getSession: refuse, enroll: refuse, unenroll: refuse }) };
    return { app: {}, auth, db: {}, sdk: { auth: sdk, database: base.sdk } };
  }
  root.WorkBoardDemo = Object.freeze({ connect, reset, end });
})(window);

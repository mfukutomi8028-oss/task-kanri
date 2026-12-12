// Ver.167: shared business memos + future task start dates.
(function installWorkFeaturesV167() {
  'use strict';
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;

  const VERSION = '167';
  const MOBILE_MAX = 860;
  const MEMO_CATEGORIES = ['定型情報', '宛先・連絡先', '手順', 'URL・リンク', 'その他'];
  // Shared per-memo stationery color. Neutral ivory is the legacy default.
  const MEMO_PAPER_COLORS = Object.freeze(['ivory', 'lemon', 'peach', 'mint', 'sky', 'lavender']);
  const MEMO_PAPER_LABELS = Object.freeze(['白', 'レモン', 'ピーチ', 'ミント', 'スカイ', 'ラベンダー']);
  const STALE_DAYS = 7;
  const firebaseModules = {};
  const featureState = {
    roomId: '',
    db: null,
    online: false,
    memos: {},
    memosLoaded: false,
    tasks: {},
    taskStarts: {},
    tasksLoaded: false,
    startsLoaded: false,
    memoMode: false,
    memoSearch: '',
    memoCategory: '',
    memoEditId: '',
    pendingStartSave: null,
    startDateWriteBusy: new Set(),
    domObserver: null,
    taskDialogObserver: null,
    lastSelectedTaskId: '',
    midnightTimer: null,
    firebaseReady: null
  };

  // One lifetime for the existing sidecar, without another Auth observer.
  const featureAccountStore = window.WorkBoardStorageV1;
  const formalFeature = typeof featureAccountStore?.readScope === 'function';
  const featureAccountScope = formalFeature ? featureAccountStore.readScope() : null;
  const featureStops = new Set();
  let featureRetired = false, featureReadsClosed = false, featureStarted = false, featureReadsStarted = false;
  let featureRenderFrame = null;
  function releaseFeatureStop(stop) {
    try { stop(); } catch { console.warn('Feature subscription cleanup failed'); }
  }
  function stopFeatureReads() {
    featureReadsClosed = true;
    const stops = [...featureStops];
    featureStops.clear();
    for (const stop of stops) releaseFeatureStop(stop);
    featureState.online = false;
    featureState.memos = {}; featureState.tasks = {}; featureState.taskStarts = {};
    featureState.memosLoaded = false; featureState.tasksLoaded = false; featureState.startsLoaded = false;
  }
  function retireFeatureData() {
    if (!formalFeature || featureRetired) return;
    featureRetired = true;
    window.removeEventListener('workboard:account-retired', retireFeatureData);
    window.removeEventListener('click', handleMemoNavigationClick, true);
    stopFeatureReads();
    featureState.pendingStartSave = null;
    featureState.startDateWriteBusy.clear();
    featureState.memoEditId = ''; featureState.lastSelectedTaskId = ''; featureState.memoSearch = '';
    featureState.domObserver?.disconnect();
    featureState.taskDialogObserver?.disconnect();
    if (featureRenderFrame !== null) cancelAnimationFrame(featureRenderFrame);
    featureRenderFrame = null;
    clearTimeout(featureState.midnightTimer);
    featureState.midnightTimer = null;
    clearTimeout(showFeatureMessage.timer);
    paletteMemoSubscribersV369.clear();
  }
  function featureScopeCurrent() {
    if (!formalFeature) return true;
    if (!featureRetired && (!featureAccountScope || window.WorkBoardStorageV1 !== featureAccountStore || featureAccountStore.readScope() !== featureAccountScope)) retireFeatureData();
    return !featureRetired;
  }
  function featureReadCurrent() {
    return featureScopeCurrent() && !featureReadsClosed;
  }
  function failFormalFeatureReads() {
    if (!featureScopeCurrent() || featureReadsClosed) return;
    stopFeatureReads();
    if (!featureScopeCurrent()) return;
    boardStorage().removeItem(memoStorageKey());
    boardStorage().removeItem(startStorageKey());
    window.dispatchEvent(new Event('workboard:task-starts-changed'));
    renderMemoView();
    console.warn('Formal feature data unavailable; no local fallback');
  }
  function subscribeScopedFeature(target, receive, failed) {
    if (!featureReadCurrent()) return;
    const stop = firebaseModules.onValue(target,
      snapshot => { if (featureReadCurrent()) receive(snapshot); },
      () => { if (featureReadCurrent()) failFormalFeatureReads(); });
    if (typeof stop !== 'function') throw Error('Feature subscription disposer unavailable');
    if (featureReadCurrent()) featureStops.add(stop);
    else releaseFeatureStop(stop);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function sanitizeRoomId(value) {
    return String(value || 'default').replace(/[.#$/\[\]]/g, '-').slice(0, 60);
  }

  function getRoomId() {
    const store=window.WorkBoardStorageV1;
    if(typeof store?.readScope==='function'){const scope=store.readScope();if(!scope)throw Error('Board account scope expired');return scope.roomId;}
    const query = new URLSearchParams(location.search).get('room');
    return sanitizeRoomId(query || boardStorage().getItem('systemTaskRoomId') || 'default');
  }

  function currentUser() {
    return String(boardStorage().getItem('systemTaskUser') || '').normalize('NFKC').replace(/\s+/g, '').slice(0, 12) || '未選択';
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function nowLabel(timestamp) {
    const d = new Date(Number(timestamp || 0));
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '未設定';
    const d = new Date(`${value}T00:00:00`);
    if (Number.isNaN(d.getTime())) return value;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${['日','月','火','水','木','金','土'][d.getDay()]}）`;
  }

  function finiteRevision(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }

  function generateId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function memoStorageKey() {
    return `system-business-memos:${featureState.roomId}`;
  }

  function memoOrderKeyV531() {
    return `workBoardMemoOrderV531:${featureState.roomId}:${currentUser()}`;
  }

  function readMemoOrderV531() {
    try {
      const saved = JSON.parse(boardStorage().getItem(memoOrderKeyV531()) || '[]');
      return Array.isArray(saved) ? [...new Set(saved.filter(id => typeof id === 'string'))].slice(0, 3000) : [];
    } catch (_) { return []; }
  }
  function taskStorageKey() {
    return `system-task-tasks:${featureState.roomId}`;
  }

  function startStorageKey() {
    return `system-task-start-dates:${featureState.roomId}`;
  }

  function loadLocalMemos() {
    try {
      const value = JSON.parse(boardStorage().getItem(memoStorageKey()) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  function loadLocalTasks() {
    try {
      const list = JSON.parse(boardStorage().getItem(taskStorageKey()) || '[]');
      return Object.fromEntries((Array.isArray(list) ? list : []).filter(Boolean).map(task => [String(task.id || ''), task]).filter(([id]) => id));
    } catch {
      return {};
    }
  }

  function loadLocalStarts() {
    try {
      const value = JSON.parse(boardStorage().getItem(startStorageKey()) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  async function ensureFirebase() {
    if (formalFeature && !featureReadCurrent()) return false;
    if (featureState.firebaseReady) return featureState.firebaseReady;
    featureState.firebaseReady = (async () => {
      try {
        const { connectBoardFirebaseV1 } = await import('./board-firebase-connection-v1.mjs?v=683');
        const { db, sdk } = await connectBoardFirebaseV1({config:window.firebaseConfig,roomId:featureState.roomId,test:window.WORK_BOARD_TEST});
        if (formalFeature && !featureReadCurrent()) return false;
        Object.assign(firebaseModules, sdk);
        featureState.db = db;
        featureState.online = true;
        return true;
      } catch (error) {
        if (formalFeature) { failFormalFeatureReads(); return false; }
        console.warn('Ver.167 feature Firebase unavailable; using local fallback.', error);
        featureState.online = false;
        featureState.memos = loadLocalMemos();
        featureState.tasks = loadLocalTasks();
        featureState.taskStarts = loadLocalStarts();
        featureState.tasksLoaded = true;
        featureState.startsLoaded = true;
      window.dispatchEvent(new Event('workboard:task-starts-changed'));
        renderMemoView();
        applyFutureTaskUi();
        return false;
      }
    })();
    return featureState.firebaseReady;
  }

  async function subscribeFeatureData() {
    if (formalFeature) {
      if (featureReadsStarted || !featureReadCurrent()) return;
      featureReadsStarted = true;
    }
    await ensureFirebase();
    if (!featureState.online || (formalFeature && !featureReadCurrent())) return;
    const { ref, onValue } = firebaseModules;
    const subscribe = formalFeature ? subscribeScopedFeature : onValue;
    try {
      subscribe(ref(featureState.db, `rooms/${featureState.roomId}/businessMemos`), snapshot => {
        featureState.memos = snapshot.val() || {};
        featureState.memosLoaded = true;
        boardStorage().setItem(memoStorageKey(), JSON.stringify(featureState.memos));
        renderMemoView();
      }, error => {
        console.warn('Business memo subscription degraded.', error);
      });
      subscribe(ref(featureState.db, `rooms/${featureState.roomId}/taskStarts`), snapshot => {
        featureState.taskStarts = snapshot.val() || {};
        featureState.startsLoaded = true;
        window.dispatchEvent(new Event('workboard:task-starts-changed'));
        boardStorage().setItem(startStorageKey(), JSON.stringify(featureState.taskStarts));
        applyFutureTaskUi();
        populateStartDateFromCurrentTask();
        renderReservedTaskDialogIfOpen();
        cleanupOrphanStarts();
      });
      subscribe(ref(featureState.db, `rooms/${featureState.roomId}/tasks`), snapshot => {
        featureState.tasks = snapshot.val() || {};
        featureState.tasksLoaded = true;
        applyFutureTaskUi();
        populateStartDateFromCurrentTask();
        renderReservedTaskDialogIfOpen();
        cleanupOrphanStarts();
      });
    } catch (error) {
      if (!formalFeature) throw error;
      failFormalFeatureReads();
    }
  }

  function createMemoNav() {
    if (document.querySelector('[data-work-memo-layout]')) return;
    const schedule = document.querySelector('.nav-item[data-layout="schedule"]');
    if (!schedule) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-item work-memo-nav-v167';
    button.dataset.workMemoLayout = 'true';
    button.innerHTML = `<span class="nav-icon"><img src="assets/nav-memo-v167.svg?v=${VERSION}" alt="" /></span>業務メモ`;
    schedule.insertAdjacentElement('afterend', button);
  }

  // Bind the memo route once to a stable ancestor, rather than the
  // replaceable navigation button. Reload/side-bar reconciliation may replace
  // that button; a direct handler would be lost while the DOM still looks ready.
  // This is the ONLY memo navigation handler; do not bind both pathways.
  function handleMemoNavigationClick(event) {
    if (!featureScopeCurrent()) return;
    const button = event.target?.closest?.('[data-work-memo-layout]');
    if (!button || !document.contains(button)) return;
    enterMemoMode();
  }

  function ensureMemoView() {
    if (document.getElementById('workMemoViewV167')) return;
    const main = document.getElementById('mainContent');
    if (!main) return;
    const section = document.createElement('section');
    section.id = 'workMemoViewV167';
    section.className = 'work-memo-view-v167';
    section.hidden = true;
    main.appendChild(section);

    const dialog = document.createElement('dialog');
    dialog.id = 'workMemoDialogV167';
    dialog.className = 'dialog work-memo-dialog-v167';
    dialog.innerHTML = `
      <form id="workMemoFormV167" method="dialog">
        <div class="dialog-head">
          <div><p class="eyebrow">WORK REFERENCE</p><h2 id="workMemoDialogTitleV167">業務メモ</h2></div>
          <button class="icon-button" type="button" data-memo-close aria-label="閉じる">×</button>
        </div>
        <input id="workMemoIdV167" type="hidden" />
        <input id="workMemoRevisionV167" type="hidden" />
        <div class="work-memo-form-grid-v167">
          <label>タイトル
            <input id="workMemoTitleV167" type="text" maxlength="80" required placeholder="例：稟議メールの宛先" />
          </label>
          <label>分類
            <select id="workMemoCategoryV167">${MEMO_CATEGORIES.map(item => `<option>${item}</option>`).join('')}</select>
          </label>
          <label class="j-memo-editor-color-v385">付箋の色
            <select id="workMemoPaperColorV385" aria-label="付箋の色">${MEMO_PAPER_COLORS.map((color, index) => `<option value="${color}">${MEMO_PAPER_LABELS[index]}</option>`).join('')}</select>
          </label>
        </div>
        <label>タグ
          <input id="workMemoTagsV167" type="text" maxlength="120" placeholder="例：稟議, メール, 宛先" />
        </label>
        <label>内容
          <textarea id="workMemoBodyV167" rows="10" maxlength="6000" required placeholder="例：\n宛先：事務部長\nCC：総務課長、○○さん\n備考：PDFを添付"></textarea>
        </label>
        <label class="check-row work-memo-pin-row-v167"><input id="workMemoPinnedV167" type="checkbox" /> よく使うメモとして上部に固定</label>
        <div class="dialog-actions work-memo-dialog-actions-v167">
          <button class="danger-button" id="workMemoDeleteV167" type="button" hidden>削除</button>
          <span class="work-memo-dialog-spacer-v167"></span>
          <button class="ghost-button" type="button" data-memo-close>キャンセル</button>
          <button class="primary-button" type="submit">保存</button>
        </div>
      </form>`;
    document.body.appendChild(dialog);

    dialog.querySelectorAll('[data-memo-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
    dialog.querySelector('#workMemoFormV167')?.addEventListener('submit', async event => {
      event.preventDefault();
      await saveMemoFromForm();
    });
    dialog.querySelector('#workMemoDeleteV167')?.addEventListener('click', deleteCurrentMemo);
  }

  function enterMemoMode() {
    ensureMemoView();
    featureState.memoMode = true;
    document.body.classList.add('work-memo-mode-v167');
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    document.querySelector('[data-work-memo-layout]')?.classList.add('active');
    document.getElementById('workMemoViewV167').hidden = false;
    const eyebrow = document.querySelector('.hero .eyebrow');
    const title = document.querySelector('.hero h2');
    if (eyebrow) eyebrow.textContent = 'WORK REFERENCE';
    if (title) title.textContent = '業務メモ';
    renderMemoView();
  }

  function exitMemoMode() {
    if (!featureState.memoMode) return;
    featureState.memoMode = false;
    document.body.classList.remove('work-memo-mode-v167');
    const view = document.getElementById('workMemoViewV167');
    if (view) view.hidden = true;
    document.querySelector('[data-work-memo-layout]')?.classList.remove('active');
  }

  function bindCoreNavigationExit() {
    document.querySelectorAll('.nav-item[data-layout], .nav-filter').forEach(button => {
      if (button.dataset.workMemoExitBound) return;
      button.dataset.workMemoExitBound = 'true';
      button.addEventListener('click', exitMemoMode, true);
    });
  }


  // Preserve pinned grouping and per-user memo order in Classic.
  function compareMemoDisplayV555(a, b, order) {
    const pinDifference = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDifference) return pinDifference;
    const aIndex = order.indexOf(a.id);
    const bIndex = order.indexOf(b.id);
    if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
    if (aIndex >= 0) return 1;
    if (bIndex >= 0) return -1;
    return Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
      || String(a.id).localeCompare(String(b.id));
  }

  function memoList({ ignoreFilters = false } = {}) {
    const query = normalizeText(featureState.memoSearch);
    const memoOrder = readMemoOrderV531();
    return Object.entries(featureState.memos || {})
      .map(([id, memo]) => ({ id, ...(memo || {}) }))
      .filter(memo => ignoreFilters || !featureState.memoCategory || memo.category === featureState.memoCategory)
      .filter(memo => {
        if (ignoreFilters || !query) return true;
        return normalizeText([memo.title, memo.body, memo.category, ...(Array.isArray(memo.tags) ? memo.tags : [])].join(' ')).includes(query);
      })
      .sort((a, b) => compareMemoDisplayV555(a, b, memoOrder));
  }

  // Shared filter adapter for JOURNAL's single search location.
  // Uses this canonical view owner; does not introduce a data writer.
  window.WorkBoardMemoSearchBridgeV393 = Object.freeze({
    getPaperColors: () => MEMO_PAPER_COLORS.map((key,index) => ({key,label:MEMO_PAPER_LABELS[index]})),
    getQuery: () => featureState.memoSearch,
    setQuery: value => {
      const next = String(value || '');
      if (next === featureState.memoSearch) return;
      featureState.memoSearch = next;
      renderMemoView();
    }
  });

  function renderMemoView() {
    if (!featureScopeCurrent()) return;
    const root = document.getElementById('workMemoViewV167');
    notifyPaletteMemoPreview();
    if (!root) return;
    const items = memoList();
    root.innerHTML = `
      <section class="work-memo-head-v167">
        <div>
          <span class="work-memo-kicker-v167">SHARED REFERENCE</span>
          <h3>業務メモ</h3>
          <p>「やること」ではない定型情報・宛先・URL・手順を、共有ルーム内で検索してすぐ参照できます。</p>
        </div>
        <button class="primary-button" type="button" data-memo-new>＋ 新しいメモ</button>
      </section>
      <section class="work-memo-tools-v167">
        <label class="work-memo-search-v167"><span>⌕</span><input type="search" data-memo-search value="${escapeHtml(featureState.memoSearch)}" placeholder="タイトル・内容・タグで検索" /></label>
        <select data-memo-category aria-label="業務メモの分類">
          <option value="">すべての分類</option>
          ${MEMO_CATEGORIES.map(category => `<option value="${escapeHtml(category)}" ${featureState.memoCategory === category ? 'selected' : ''}>${escapeHtml(category)}</option>`).join('')}
        </select>
        <span class="work-memo-count-v167">${items.length}件</span>
      </section>
      ${items.length ? `<div class="work-memo-grid-v167">${items.map(renderMemoCard).join('')}</div>` : `
        <div class="work-memo-empty-v167">
          <strong>${featureState.memoSearch || featureState.memoCategory ? '条件に合う業務メモはありません。' : '業務メモはまだありません。'}</strong>
          <p>${featureState.memoSearch || featureState.memoCategory ? '検索条件を変更してください。' : '稟議メールの宛先、定型URL、よく使う手順などから登録すると便利です。'}</p>
          ${featureState.memoSearch || featureState.memoCategory ? '' : '<button class="primary-button" type="button" data-memo-new>最初のメモを追加</button>'}
        </div>`}
    `;

    root.querySelectorAll('[data-memo-new]').forEach(button => button.addEventListener('click', () => openMemoDialog()));
    // Keep the live search field during Japanese IME composition. Recreating
    // the memo view on every intermediate kana event cancels conversion.
    const memoSearchInput = root.querySelector('[data-memo-search]');
    let composingMemoSearch = false;
    const commitMemoSearch = () => {
      if (!memoSearchInput) return;
      const cursor = memoSearchInput.selectionStart ?? memoSearchInput.value.length;
      featureState.memoSearch = memoSearchInput.value;
      renderMemoView();
      requestAnimationFrame(() => {
        const input = root.querySelector('[data-memo-search]');
        if (!input) return;
        input.focus({ preventScroll: true });
        try { input.setSelectionRange(cursor, cursor); } catch (_) {}
      });
    };
    memoSearchInput?.addEventListener('compositionstart', () => { composingMemoSearch = true; });
    memoSearchInput?.addEventListener('compositionend', () => {
      composingMemoSearch = false;
      commitMemoSearch();
    });
    memoSearchInput?.addEventListener('input', event => {
      if (composingMemoSearch || event.isComposing) return;
      commitMemoSearch();
    });
    root.querySelector('[data-memo-category]')?.addEventListener('change', event => {
      featureState.memoCategory = event.target.value;
      renderMemoView();
    });
    root.querySelectorAll('[data-memo-edit]').forEach(button => button.addEventListener('click', () => openMemoDialog(button.dataset.memoEdit)));
    root.querySelectorAll('[data-memo-copy]').forEach(button => button.addEventListener('click', () => copyMemo(button.dataset.memoCopy)));
    root.querySelectorAll('[data-memo-task]').forEach(button => button.addEventListener('click', () => createTaskFromMemo(button.dataset.memoTask)));
    root.querySelectorAll('[data-memo-pin]').forEach(button => button.addEventListener('click', () => toggleMemoPin(button.dataset.memoPin)));
    root.querySelectorAll('[data-memo-paper-color]').forEach(select => select.addEventListener('change', () => changeMemoPaperColor(select.dataset.memoPaperColor, select.value, select)));
    bindMemoSortControlsV531(root, items);
  }

  function memoDropAfterV531(event, target, sourceId) {
    const rect = target.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / Math.max(1, rect.height);
    if (fraction < 0.4) return false;
    if (fraction > 0.6) return true;
    const siblings = [...(target.parentElement?.children || [])].filter(item => item.dataset?.memoSortId);
    return siblings.findIndex(item => item.dataset.memoSortId === sourceId) < siblings.indexOf(target);
  }

  // 表示順は各利用者の端末に保存し、共有メモのデータや更新日時には書き込まない。
  function moveMemoV531(sourceId, targetId, after = false, { ignoreFilters = false } = {}) {
    if (!ignoreFilters && (featureState.memoSearch || featureState.memoCategory)) return false;
    const items = memoList({ ignoreFilters });
    const source = items.find(item => item.id === sourceId);
    const target = items.find(item => item.id === targetId);
    if (!source || !target || sourceId === targetId) return false;
    if (Boolean(source.pinned) !== Boolean(target.pinned)) {
      showFeatureMessage('固定メモと通常メモの間は移動できません。固定設定を変更してから移動してください。', true);
      return false;
    }
    const next = items.map(item => item.id).filter(id => id !== sourceId);
    next.splice(next.indexOf(targetId) + (after ? 1 : 0), 0, sourceId);
    if (next.every((id, index) => id === items[index].id)) return false;
    try { boardStorage().setItem(memoOrderKeyV531(), JSON.stringify(next)); }
    catch (_) { showFeatureMessage('並び順を保存できませんでした。', true); return false; }
    renderMemoView();
    return true;
  }

  function bindMemoSortControlsV531(root, items) {
    const grid = root.querySelector('.work-memo-grid-v167');
    if (!grid) return;
    const filtered = Boolean(featureState.memoSearch.trim() || featureState.memoCategory);
    items.forEach((memo, index) => {
      const card = [...grid.children].find(node => node.dataset.memoSortId === memo.id);
      const pin = card?.querySelector('[data-memo-pin]');
      if (!pin) return;
      const controls = document.createElement('span');
      controls.className = 'work-memo-sort-controls-v531';
      const makeButton = (direction, label) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'work-memo-move-v531';
        button.textContent = label;
        button.title = direction < 0 ? 'このメモを上へ移動' : 'このメモを下へ移動';
        button.setAttribute('aria-label', `${memo.title || '業務メモ'}を${direction < 0 ? '前' : '後'}へ移動`);
        const neighbor = items[index + direction];
        button.disabled = filtered || !neighbor || Boolean(neighbor.pinned) !== Boolean(memo.pinned);
        button.addEventListener('click', () => { if (neighbor) moveMemoV531(memo.id, neighbor.id, direction > 0); });
        return button;
      };
      controls.append(makeButton(-1, '↑'), makeButton(1, '↓'));
      const handle = document.createElement('span');
      handle.className = 'work-memo-drag-v531';
      handle.textContent = '⠿';
      handle.title = filtered ? '検索・分類の絞り込みを解除して並べ替えてください' : 'PCではドラッグして並べ替え';
      handle.setAttribute('aria-hidden', 'true');
      handle.draggable = !filtered;
      handle.addEventListener('dragstart', event => {
        if (filtered) { event.preventDefault(); return; }
        grid.dataset.draggingMemo = memo.id;
        if (event.dataTransfer) { event.dataTransfer.setData('text/plain', memo.id); event.dataTransfer.effectAllowed = 'move'; }
        // Reuse the existing full-card drag snapshot; do not add a cloned memo.
        window.WORK_BOARD_SET_SORT_DRAG_PREVIEW_V338?.(event, card);
      });
      controls.append(handle);
      pin.before(controls);
    });
    const clear = () => grid.querySelectorAll('.work-memo-card-v167').forEach(card => card.classList.remove('memo-drop-before-v531', 'memo-drop-after-v531'));
    grid.addEventListener('dragover', event => {
      const target = event.target?.closest?.('[data-memo-sort-id]');
      const source = grid.dataset.draggingMemo;
      if (filtered || !source || !target || target.dataset.memoSortId === source) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      clear();
      const rect = target.getBoundingClientRect();
      target.classList.add(memoDropAfterV531(event, target, source) ? 'memo-drop-after-v531' : 'memo-drop-before-v531');
    });
    grid.addEventListener('drop', event => {
      const target = event.target?.closest?.('[data-memo-sort-id]');
      const source = grid.dataset.draggingMemo;
      if (!source || !target || source === target.dataset.memoSortId) return;
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      const after = memoDropAfterV531(event, target, source);
      delete grid.dataset.draggingMemo;
      clear();
      moveMemoV531(source, target.dataset.memoSortId, after);
    });
    grid.addEventListener('dragend', () => { delete grid.dataset.draggingMemo; clear(); });
  }
  function renderMemoCard(memo) {
    const tags = Array.isArray(memo.tags) ? memo.tags : [];
    const body = String(memo.body || '');
    const paperColor = MEMO_PAPER_COLORS.includes(memo.paperColor) ? memo.paperColor : 'ivory';
    return `<article class="work-memo-card-v167 ${memo.pinned ? 'is-pinned' : ''}" data-memo-sort-id="${escapeHtml(memo.id)}" data-memo-paper-color="${paperColor}" data-memo-updated-at="${Number(memo.updatedAt || memo.createdAt || 0)}">
      <div class="work-memo-card-head-v167">
        <div>
          <span class="work-memo-category-v167">${escapeHtml(memo.category || 'その他')}</span>
          <h4>${escapeHtml(memo.title || '無題')}</h4>
        </div>
        <button class="work-memo-pin-v167 ${memo.pinned ? 'active' : ''}" type="button" data-memo-pin="${escapeHtml(memo.id)}" title="${memo.pinned ? '固定を解除' : '上部に固定'}" aria-label="${memo.pinned ? '固定を解除' : '上部に固定'}">☆</button>
      </div>
      <pre class="work-memo-body-v167" tabindex="0" aria-label="${escapeHtml(memo.title || '無題')}の本文（スクロール可能）">${escapeHtml(body)}</pre>
      ${tags.length ? `<div class="work-memo-tags-v167">${tags.map(tag => `<span>${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
      <label class="j-memo-paper-select-v383">付箋の色
        <select data-memo-paper-color="${escapeHtml(memo.id)}" aria-label="${escapeHtml(memo.title || '無題')}の付箋色">${MEMO_PAPER_COLORS.map((color, index) => `<option value="${color}" ${paperColor === color ? 'selected' : ''}>${MEMO_PAPER_LABELS[index]}</option>`).join('')}</select>
      </label>
      <div class="work-memo-meta-v167"><span>${escapeHtml(memo.updatedBy || memo.createdBy || '')}</span><span>${escapeHtml(nowLabel(memo.updatedAt || memo.createdAt))}</span></div>
      <div class="work-memo-actions-v167">
        <button class="ghost-button" type="button" data-memo-copy="${escapeHtml(memo.id)}">コピー</button>
        <button class="ghost-button" type="button" data-memo-task="${escapeHtml(memo.id)}">タスク作成</button>
        <button class="ghost-button" type="button" data-memo-edit="${escapeHtml(memo.id)}">編集</button>
      </div>
    </article>`;
  }

  function openMemoDialog(id = '') {
    ensureMemoView();
    const dialog = document.getElementById('workMemoDialogV167');
    if (!dialog) return;
    const memo = id ? featureState.memos[id] : null;
    featureState.memoEditId = id;
    dialog.dataset.ownerUserV563 = currentUser();
    dialog.dataset.ownerRoomV563 = featureState.roomId;
    dialog.querySelector('#workMemoDialogTitleV167').textContent = memo ? '業務メモを編集' : '新しい業務メモ';
    dialog.querySelector('#workMemoIdV167').value = id;
    dialog.querySelector('#workMemoRevisionV167').value = String(finiteRevision(memo?.revision));
    dialog.querySelector('#workMemoTitleV167').value = memo?.title || '';
    dialog.querySelector('#workMemoCategoryV167').value = MEMO_CATEGORIES.includes(memo?.category) ? memo.category : '定型情報';
    dialog.querySelector('#workMemoPaperColorV385').value = MEMO_PAPER_COLORS.includes(memo?.paperColor) ? memo.paperColor : 'ivory';
    dialog.querySelector('#workMemoTagsV167').value = Array.isArray(memo?.tags) ? memo.tags.join(', ') : '';
    dialog.querySelector('#workMemoBodyV167').value = memo?.body || '';
    dialog.querySelector('#workMemoPinnedV167').checked = Boolean(memo?.pinned);
    dialog.querySelector('#workMemoDeleteV167').hidden = !memo;
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    requestAnimationFrame(() => dialog.querySelector('#workMemoTitleV167')?.focus());
  }

  function memoFromForm() {
    const dialog = document.getElementById('workMemoDialogV167');
    const title = dialog.querySelector('#workMemoTitleV167').value.trim();
    const body = dialog.querySelector('#workMemoBodyV167').value.trim();
    const tags = dialog.querySelector('#workMemoTagsV167').value.split(/[,、\n]/).map(item => item.trim()).filter(Boolean).slice(0, 12);
    return {
      id: dialog.querySelector('#workMemoIdV167').value || (formalFeature ? '' : generateId('memo')),
      revision: finiteRevision(dialog.querySelector('#workMemoRevisionV167').value),
      title,
      body,
      category: dialog.querySelector('#workMemoCategoryV167').value || 'その他',
      paperColor: dialog.querySelector('#workMemoPaperColorV385').value,
      tags,
      pinned: dialog.querySelector('#workMemoPinnedV167').checked
    };
  }

  function validatedMemoBodyFormat(body, value) {
    const format = window.WorkBoardNoteTextFormatV671;
    return format ? format.envelope(body, format.read(body, value)) : null;
  }

  function trimMemoBodyFormat(rawBody, body, value) {
    let result = validatedMemoBodyFormat(rawBody, value);
    if (!result || rawBody === body) return result;
    const format = window.WorkBoardNoteTextFormatV671;
    // Both trim edges are known deletions, not ambiguous text replacements.
    const leftTrimmed = rawBody.trimStart();
    if (leftTrimmed !== rawBody) {
      result = format.retarget(rawBody, leftTrimmed, result, {
        start: 0, end: rawBody.length - leftTrimmed.length
      });
    }
    return leftTrimmed === body ? result : format.retarget(leftTrimmed, body, result, {
      start: body.length, end: leftTrimmed.length
    });
  }

  // Normalize memo input once for Classic and the independent Origin editor.
  // Revision/identity checks and the canonical repository remain the only writers.
  function formalMemoWritable() {
    return formalFeature && featureReadCurrent() && featureState.online && featureState.memosLoaded
      && window.WorkBoardPaletteBridge?.canWriteSharedFeature?.(featureAccountScope, featureState.db) === true;
  }

  async function saveMemoValuesV370(values) {
    if (formalFeature && !formalMemoWritable()) return { ok: false, error: 'write-not-available' };
    const expectedRoom = String(values.ownerRoom || '');
    const expectedUser = String(values.ownerUser || '');
    if (expectedRoom !== featureState.roomId || expectedUser !== currentUser()) {
      return { ok: false, error: 'owner-mismatch' };
    }
    const create = formalFeature && !values.id;
    const id = String(values.id || generateId('memo'));
    const title = String(values.title || '').trim();
    const rawBody = String(values.body || '');
    const body = rawBody.trim();
    if (!title || !body || title.length > 80 || body.length > 6000) {
      return { ok: false, error: 'invalid-input' };
    }
    const category = String(values.category || '定型情報');
    if (!MEMO_CATEGORIES.includes(category)) return { ok: false, error: 'invalid-category' };
    const tags = (Array.isArray(values.tags) ? values.tags : String(values.tags || '').split(/[,、\n]/))
      .map(tag => String(tag).trim()).filter(Boolean).slice(0, 12);
    const expectedRevision = finiteRevision(values.revision);
    const existing = featureState.memos[id] || null;
    if (formalFeature && (!Number.isSafeInteger(values.revision) || values.revision < 0
      || (create ? Boolean(existing) || values.revision !== 0 : !existing || existing.revision !== values.revision)))
      return { ok: false, error: 'revision-or-state-mismatch' };
    if ((existing && finiteRevision(existing.revision) !== expectedRevision)
      || (!existing && expectedRevision !== 0)) {
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    const now = Date.now();
    // Palette NEXT/Classic edits may omit paperColor: preserve the existing choice.
    const proposedPaperColor = values.paperColor ?? existing?.paperColor ?? 'ivory';
    const paperColor = MEMO_PAPER_COLORS.includes(proposedPaperColor) ? proposedPaperColor : 'ivory';
    // A stationery color is presentation metadata, not a new content edit.
    // Keep content-modified ordering stable on color-only changes while the
    // canonical repository still increments revision for conflict detection.
    const originalTags = Array.isArray(existing?.tags) ? existing.tags : [];
    const originalFormat = validatedMemoBodyFormat(existing?.body || '', existing?.bodyFormat);
    // Plain legacy editors do not send formatting. Safe metadata-only edits
    // preserve it, but changed text cannot inherit ranges from the old body.
    const bodyFormat = values.bodyFormat === undefined
      ? (existing?.body === body ? originalFormat : null)
      : trimMemoBodyFormat(rawBody, body, values.bodyFormat);
    const contentUnchanged = Boolean(existing)
      && title === String(existing.title || '')
      && body === String(existing.body || '')
      && JSON.stringify(bodyFormat) === JSON.stringify(originalFormat)
      && category === String(existing.category || '')
      && Boolean(values.pinned) === Boolean(existing.pinned)
      && tags.length === originalTags.length
      && tags.every((tag, index) => tag === originalTags[index]);
    const colorOnly = contentUnchanged
      && paperColor !== (MEMO_PAPER_COLORS.includes(existing.paperColor) ? existing.paperColor : 'ivory');
    const actor = formalFeature ? featureAccountScope.displayName : currentUser();
    const draft = {
      id, title, body, ...(bodyFormat ? { bodyFormat } : {}), category, tags, pinned: Boolean(values.pinned), paperColor,
      revision: expectedRevision,
      createdBy: existing?.createdBy || actor,
      createdAt: Number(existing?.createdAt || now),
      updatedBy: colorOnly ? String(existing.updatedBy || existing.createdBy || actor) : actor,
      updatedAt: colorOnly ? Number(existing.updatedAt || existing.createdAt || now) : now
    };
    const ok = await commitMemo(draft, expectedRevision, { create, colorOnly });
    return ok ? { ok: true, id } : { ok: false, error: 'revision-or-state-mismatch' };
  }

  async function saveMemoFromForm() {
    const dialog = document.getElementById('workMemoDialogV167');
    const memo = memoFromForm();
    const result = await saveMemoValuesV370({
      ...memo, ownerRoom: dialog?.dataset.ownerRoomV563,
      ownerUser: dialog?.dataset.ownerUserV563
    });
    if (!result.ok) {
      const msg = result.error === 'write-not-available'
        ? '正式ログイン版では業務メモの保存はまだ準備中です。'
        : result.error === 'owner-mismatch'
        ? '利用者またはルームが変更されました。メモを開き直してください。'
        : result.error === 'invalid-input' || result.error === 'invalid-category'
          || result.error === 'invalid-tags'
        ? '入力内容を確認してください。'
        : '別のユーザーがこのメモを更新した可能性があります。最新状態を確認してからもう一度保存してください。';
      return showFeatureMessage(msg, true);
    }
    dialog?.close();
    showFeatureMessage('業務メモを保存しました。');
  }

  // Data ownership stays in this sidecar; the shared repository performs the
  // existing revision-safe local/Firebase writes without subscribing again.
  const memoRepository = window.WorkBoardMemoPersistenceV539.create({
    getFeatureState: () => featureState,
    ensureFirebase,
    firebaseModules,
    finiteRevision,
    persistLocalMemos: () => boardStorage().setItem(memoStorageKey(), JSON.stringify(featureState.memos)),
    renderMemoView,
    ...(formalFeature ? { formalScope: featureAccountScope, canWriteFormal: formalMemoWritable } : {})
  });

  async function commitMemo(next, expectedRevision, options) {
    if (formalFeature && !formalMemoWritable()) return false;
    return memoRepository.commit(next, expectedRevision, options);
  }

  async function deleteMemoByIdV167(id, expectedRevision, expectedUser = currentUser()) {
    if (formalFeature && !formalMemoWritable()) return { ok: false, error: 'write-not-available' };
    const memo = featureState.memos[id];
    if (!memo || finiteRevision(memo.revision) !== expectedRevision) {
      showFeatureMessage('対象メモが更新または削除されました。再読込してください。', true);
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    if (!confirm(`「${memo.title || '業務メモ'}」を削除しますか？`)) {
      return { ok: false, error: 'cancelled' };
    }
    // Never adopt the latest revision after confirmation. The repository owns
    // the final Firebase compare-and-swap, and local mode checks the same base.
    if (expectedUser !== currentUser()
      || !featureState.memos[id]
      || finiteRevision(featureState.memos[id].revision) !== expectedRevision) {
      showFeatureMessage('確認中に利用者またはメモが変更されました。削除を中止します。', true);
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    const ok = await memoRepository.remove(id, expectedRevision);
    if (!ok) {
      showFeatureMessage('削除できませんでした。最新状態を確認してください。', true);
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    const dialog = document.getElementById('workMemoDialogV167');
    if (dialog?.open && dialog.querySelector('#workMemoIdV167')?.value === id) dialog.close();
    showFeatureMessage('業務メモを削除しました。');
    return { ok: true };
  }

  async function deleteCurrentMemo() {
    const dialog = document.getElementById('workMemoDialogV167');
    if (dialog?.dataset.ownerUserV563 !== currentUser()
      || dialog?.dataset.ownerRoomV563 !== featureState.roomId) {
      return { ok: false, error: 'owner-mismatch' };
    }
    const id = dialog?.querySelector('#workMemoIdV167')?.value;
    const revision = finiteRevision(dialog?.querySelector('#workMemoRevisionV167')?.value);
    if (!id) return { ok: false, error: 'not-found' };
    return deleteMemoByIdV167(id, revision, dialog.dataset.ownerUserV563);
  }

  async function toggleMemoPin(id) {
    const memo = featureState.memos[id];
    if (!memo) return false;
    const ok = await commitMemo({
      ...memo, id, pinned: !memo.pinned, updatedBy: formalFeature ? featureAccountScope?.displayName : currentUser(), updatedAt: Date.now()
    }, finiteRevision(memo.revision));
    if (!ok) showFeatureMessage('固定設定が更新されました。最新内容を確認してください。', true);
    return ok;
  }

  async function changeMemoPaperColor(id, color, select) {
    const memo = featureState.memos[id];
    if (!memo || !MEMO_PAPER_COLORS.includes(color)) return false;
    if ((memo.paperColor || 'ivory') === color) return true;
    if (select) select.disabled = true;
    try {
      // No second persistence path: the canonical memo repository checks revision.
      const ok = await commitMemo({
        ...memo, id, paperColor: color // Keep the last content update timestamp.
      }, finiteRevision(memo.revision), { colorOnly: true });
      if (!ok) showFeatureMessage('別の利用者がメモを変更しました。最新の付箋色を確認してください。', true);
      return ok;
    } finally {
      if (select?.isConnected) select.disabled = false;
    }
  }

  async function copyMemo(id) {
    if (!featureScopeCurrent()) return false;
    const memo = featureState.memos[id];
    if (!memo) return false;
    const text = memo.body || '';
    try {
      await navigator.clipboard.writeText(text);
      if (!featureScopeCurrent()) return false;
      showFeatureMessage('メモの内容をコピーしました。');
    } catch {
      if (!featureScopeCurrent()) return false;
      window.prompt('コピーしてください。', text);
    }
    return true;
  }

  function createTaskFromMemo(id) {
    if (!featureScopeCurrent()) return;
    const memo = featureState.memos[id];
    if (!memo) return;
    exitMemoMode();
    document.querySelector('.nav-item[data-layout="tasks"]')?.click();
    setTimeout(() => {
      if (!featureScopeCurrent()) return;
      document.getElementById('newTask')?.click();
      setTimeout(() => {
        if (!featureScopeCurrent()) return;
        const title = document.getElementById('taskTitle');
        const description = document.getElementById('taskDescription');
        const tags = document.getElementById('taskTags');
        if (title) title.value = memo.title || '';
        if (description) description.value = memo.body || '';
        if (tags && Array.isArray(memo.tags)) tags.value = memo.tags.join(', ');
      }, 30);
    }, 30);
  }

  function ensureStartDateField() {
    const form = document.getElementById('taskForm');
    if (!form || document.getElementById('taskStartDateV167')) return;
    const due = document.getElementById('taskDueDate');
    const dueLabel = due?.closest('label');
    if (!dueLabel) return;
    const label = document.createElement('label');
    label.className = 'task-start-date-field-v167';
    label.innerHTML = `開始日
      <input id="taskStartDateV167" type="date" />
      <small>未来日を指定すると、その日までは「予約タスク」で管理します。</small>`;
    dueLabel.insertAdjacentElement('beforebegin', label);
    label.querySelector('input')?.addEventListener('input', event => event.target.setCustomValidity(''));
    installTaskSubmitBridge();
    observeTaskDialog();
  }

  function observeTaskDialog() {
    const dialog = document.getElementById('taskDialog');
    if (!dialog || featureState.taskDialogObserver) return;
    featureState.taskDialogObserver = new MutationObserver(() => {
      if (!featureScopeCurrent()) return;
      if (dialog.open || dialog.hasAttribute('open')) populateStartDateFromCurrentTask();
    });
    featureState.taskDialogObserver.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  }

  function populateStartDateFromCurrentTask() {
    // Formal forms own a captured date/revision; subscriptions cannot overwrite drafts.
    if (formalFeature || !featureScopeCurrent()) return;
    const dialog = document.getElementById('taskDialog');
    const input = document.getElementById('taskStartDateV167');
    const id = document.getElementById('taskId')?.value || '';
    if (!dialog || !(dialog.open || dialog.hasAttribute('open')) || !input) return;
    if (document.activeElement !== input) input.value = effectiveTaskStart(id, currentTaskRecords()?.[id]);
  }

  function installTaskSubmitBridge() {
    const form = document.getElementById('taskForm');
    if (!form || form.dataset.startBridgeV167) return;
    form.dataset.startBridgeV167 = 'true';
    form.addEventListener('submit', event => {
      if (formalFeature) return;
      const startInput = document.getElementById('taskStartDateV167');
      const dueInput = document.getElementById('taskDueDate');
      if (!startInput) return;
      const startDate = startInput.value || '';
      const dueDate = dueInput?.value || '';
      if (startDate && dueDate && startDate > dueDate) {
        startInput.setCustomValidity('開始日は期限日以前の日付を指定してください。');
        startInput.reportValidity();
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      const idField = document.getElementById('taskId');
      let id = idField?.value || '';
      const isNew = !id;
      if (isNew && startDate && idField) {
        id = generateId('task');
        idField.value = id;
      }
      if (!id) return;
      const baseRevision = finiteRevision(featureState.tasks[id]?.revision);
      const startRevision = finiteRevision(featureState.taskStarts[id]?.revision);
      featureState.pendingStartSave = { id, startDate, baseRevision, startRevision, isNew, submittedAt: Date.now() };
      const dialog = document.getElementById('taskDialog');
      if (!dialog) return;
      const afterClose = () => {
        const pending = featureState.pendingStartSave;
        featureState.pendingStartSave = null;
        if (pending?.id === id) verifyAndPersistStartDate(pending);
      };
      dialog.addEventListener('close', afterClose, { once: true });
    }, true);
  }

  async function readTask(id) {
    await ensureFirebase();
    if (!featureState.online) return loadLocalTasks()[id] || featureState.tasks[id] || null;
    const { ref, get } = firebaseModules;
    const snapshot = await get(ref(featureState.db, `rooms/${featureState.roomId}/tasks/${id}`));
    return snapshot.exists() ? snapshot.val() : null;
  }

  async function verifyAndPersistStartDate(pending) {
    if (formalFeature) return;
    await new Promise(resolve => setTimeout(resolve, 60));
    let task = await readTask(pending.id);
    if (!task) return;
    const revision = finiteRevision(task.revision);
    const updatedByThisUser = normalizeText(task.updatedBy) === normalizeText(currentUser());
    const updatedDuringSubmit = Number(task.updatedAt || 0) >= pending.submittedAt - 1000;
    const saveSucceeded = pending.isNew
      ? revision >= 1 && updatedByThisUser && updatedDuringSubmit
      : revision > pending.baseRevision && updatedByThisUser && updatedDuringSubmit;
    if (!saveSucceeded) return;
    if (String(effectiveTaskStart(pending.id, task)) === String(pending.startDate || '')) return;
    await persistStartDate(pending.id, pending.startDate, pending.startRevision);
  }

  // Ver.548: Classic owns the submit bridge, single cache and user feedback.
  // The shared repository owns only revision-safe local/remote start-date writes.
  const startDateRepository = window.WorkBoardStartDatePersistenceV548.create({
    getFeatureState: () => featureState,
    ensureFirebase,
    firebaseModules,
    finiteRevision,
    currentUser,
    loadLocalStarts,
    persistLocalStarts: starts => boardStorage().setItem(startStorageKey(), JSON.stringify(starts)),
    reportCleanupError: error => console.warn('Could not clean orphan task start date', error)
  });

  async function persistStartDate(id, startDate, expectedRevision = null) {
    if (formalFeature) return false;
    if (!id || featureState.startDateWriteBusy.has(id)) return false;
    featureState.startDateWriteBusy.add(id);
    try {
      await ensureFirebase();
      const nextDate = String(startDate || '');
      const currentRecord = featureState.taskStarts[id] || {};
      const expected = expectedRevision == null ? finiteRevision(currentRecord.revision) : finiteRevision(expectedRevision);
      const result = await startDateRepository.save(id, nextDate, expected);
      if (!result.ok) {
        showFeatureMessage('開始日は別の端末で更新されています。最新状態を確認してください。', true);
        return false;
      }
      if (result.localOnly) {
        applyFutureTaskUi();
        renderReservedTaskDialogIfOpen();
        window.dispatchEvent(new Event('workboard:task-starts-changed'));
      }
      showFeatureMessage(nextDate && nextDate > todayIso() ? `開始日 ${formatDate(nextDate)} の予約タスクとして保存しました。` : '開始日を保存しました。');
      return true;
    } catch (error) {
      console.warn('Could not save start date', error);
      showFeatureMessage('開始日の保存に失敗しました。タスク本体は保存されています。', true);
      return false;
    } finally {
      featureState.startDateWriteBusy.delete(id);
    }
  }

  // Presentations share this sidecar's existing subscription and repository.
  window.WorkBoardOriginStartBridge = Object.freeze({
    // Only the existing board owner consumes this one-record in-memory base.
    readFormalBase(id, scope, database, task) {
      if (!formalFeature || scope !== featureAccountScope || !featureReadCurrent()
        || !database || database !== featureState.db || !featureState.online
        || !featureState.startsLoaded || !featureState.tasksLoaded) return null;
      const localTask = id && Object.hasOwn(featureState.tasks, id) ? featureState.tasks[id] : null;
      if (task ? !localTask || task.id !== id || localTask.id !== id || localTask.revision !== task.revision : localTask) return null;
      const record = id && Object.hasOwn(featureState.taskStarts, id) ? featureState.taskStarts[id] : null;
      if (record !== null && (!record || !Number.isSafeInteger(record.revision) || record.revision < 1
        || typeof record.date !== 'string')) return null;
      return { record: record === null ? null : JSON.parse(JSON.stringify(record)),
        revision: record?.revision ?? 0, date: effectiveTaskStart(id, task) };
    },
    readSnapshot:() => {
      const starts = JSON.parse(JSON.stringify(featureState.taskStarts || {}));
      // Presentation-only fallback; never persist inferred recurrence dates.
      for (const [id, task] of Object.entries(currentTaskRecords() || {})) {
        if (!Object.prototype.hasOwnProperty.call(starts, id)) {
          const date = effectiveTaskStart(id, task);
          if (date) starts[id] = { date, revision: 0 };
        }
      }
      return starts;
    },
    async save(command={}) {
      if(formalFeature)return {ok:false,error:'write-not-available'};
      if(command.ownerRoom!==featureState.roomId||command.ownerUser!==currentUser())
        return {ok:false,error:'owner-mismatch'};
      const task=window.WorkBoardPaletteBridge?.readSnapshot().tasks.find(x=>x.id===command.id);
      const date=String(command.date||'');
      const parsed=new Date(date+'T12:00:00');
      if(!task||!Number.isSafeInteger(command.revision)||command.revision<0
        ||(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(parsed.getTime())
          ||`${parsed.getFullYear()}-${String(parsed.getMonth()+1).padStart(2,'0')}-${String(parsed.getDate()).padStart(2,'0')}`!==date
          ||(task.dueDate&&date>task.dueDate))))
        return {ok:false,error:'invalid-input'};
      const ok=await persistStartDate(command.id,date,command.revision);
      return ok?{ok:true}:{ok:false,error:'revision-or-state-mismatch'};
    }
  });

  async function cleanupOrphanStarts() {
    if (formalFeature) return;
    return startDateRepository.cleanupOrphans();
  }

  // A generated recurrence has a scheduled occurrence date, but no explicit
  // taskStarts record. Resolve it as the initial start date instead of creating
  // a second write outside the canonical task-completion transaction. Any saved
  // taskStarts entry (including an explicit empty date) takes precedence.
  function effectiveTaskStart(id, task) {
    if (Object.prototype.hasOwnProperty.call(featureState.taskStarts, id)) {
      return String(featureState.taskStarts[id]?.date || '');
    }
    if (task?.recurringParentId && /^\d{4}-\d{2}-\d{2}$/.test(String(task.recurrenceRule?.occurrenceDate || ''))) {
      return String(task.recurrenceRule.occurrenceDate);
    }
    return '';
  }

  function currentTaskRecords() {
    if (formalFeature) return featureScopeCurrent() ? featureState.tasks : {};
    // Local-only commits update Classic's canonical task cache; the feature
    // sidecar has no Firebase task subscription in that mode.
    return featureState.online ? featureState.tasks : loadLocalTasks();
  }

  function futureTasks() {
    const today = todayIso();
    return Object.entries(currentTaskRecords() || {})
      .map(([id, task]) => ({ id, ...(task || {}), startDate: effectiveTaskStart(id, task) }))
      .filter(task => /^\d{4}-\d{2}-\d{2}$/.test(String(task.startDate || '')) && task.startDate > today)
      .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || Number(a.createdAt || 0) - Number(b.createdAt || 0));
  }

  function futureIdSet() {
    return new Set(futureTasks().map(task => task.id));
  }

  function applyFutureTaskUi() {
    if (!featureScopeCurrent()) return;
    ensureReservedTaskButton();
    const future = futureIdSet();
    document.querySelectorAll('[data-task-id]').forEach(node => {
      const id = node.getAttribute('data-task-id');
      node.classList.toggle('future-task-v167-hidden', future.has(id));
    });
    document.querySelectorAll('.board-column').forEach(column => {
      const count = [...column.querySelectorAll('.task-list > [data-task-id]')].filter(node => !node.classList.contains('future-task-v167-hidden')).length;
      const output = column.querySelector('.column-head em');
      if (output) output.textContent = String(count);
    });
    updateSummaryCounts(future);
    updateDashboardCounts(future);
    const button = document.querySelector('[data-reserved-task-open]');
    if (button) {
      const count = future.size;
      button.innerHTML = `予約タスク <span>${count}</span>`;
      button.hidden = count === 0;
    }
    addStartDateToDetail();
  }

  function activeTasks(future) {
    return Object.entries(currentTaskRecords() || {})
      .map(([id, task]) => ({ id, ...(task || {}) }))
      .filter(task => !future.has(task.id));
  }

  function updateSummaryCounts(future) {
    const tasks = activeTasks(future);
    const today = todayIso();
    const open = tasks.filter(task => normalizeText(task.status) !== normalizeText('完了'));
    const current = currentUser();
    const set = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = `${value}件`; };
    set('openCount', open.length);
    set('overdueCount', open.filter(task => task.dueDate && task.dueDate < today).length);
    set('todayCount', open.filter(task => task.dueDate === today).length);
    set('myCount', open.filter(task => normalizeText(task.assignee) === normalizeText(current)).length);
  }

  function updateDashboardCounts(future) {
    const root = document.getElementById('dashboardView');
    if (!root || root.hidden) return;
    const tasks = activeTasks(future);
    const today = todayIso();
    const open = tasks.filter(task => normalizeText(task.status) !== normalizeText('完了'));
    const now = Date.now();
    const month = new Date().getMonth();
    const year = new Date().getFullYear();
    const values = {
      '未完了': open.length,
      '期限超過': open.filter(task => task.dueDate && task.dueDate < today).length,
      '今日まで': open.filter(task => task.dueDate === today).length,
      '放置気味': open.filter(task => now - Number(task.updatedAt || task.createdAt || 0) >= STALE_DAYS * 86400000).length,
      '今月完了': tasks.filter(task => normalizeText(task.status) === normalizeText('完了') && task.completedAt && new Date(task.completedAt).getFullYear() === year && new Date(task.completedAt).getMonth() === month).length
    };
    root.querySelectorAll('.dashboard-kpi').forEach(card => {
      const label = card.querySelector('small')?.textContent?.trim();
      const output = card.querySelector('strong');
      if (output && Object.prototype.hasOwnProperty.call(values, label)) output.textContent = `${values[label]}件`;
    });
  }

  function addStartDateToDetail() {
    const detail = document.getElementById('detailBody');
    if (!detail || detail.classList.contains('empty')) return;
    const selectedTitle = detail.querySelector('h3')?.textContent || '';
    if (!selectedTitle) return;
    const remembered = featureState.lastSelectedTaskId ? featureState.tasks[featureState.lastSelectedTaskId] : null;
    const task = remembered && String(remembered.title || '') === selectedTitle
      ? remembered
      : Object.values(featureState.tasks).find(item => String(item?.title || '') === selectedTitle);
    const startDate = task?.id ? effectiveTaskStart(task.id, task) : '';
    if (!startDate) return;
    if (detail.querySelector('.task-start-detail-v167')) return;
    const infoSection = [...detail.querySelectorAll('.detail-section')].find(section => section.textContent?.includes('タスク情報')) || detail.querySelector('.detail-section');
    if (!infoSection) return;
    const line = document.createElement('div');
    line.className = 'task-start-detail-v167';
    line.innerHTML = `<span>開始日</span><strong>${escapeHtml(formatDate(startDate))}</strong>`;
    infoSection.insertAdjacentElement('afterbegin', line);
  }

  function ensureReservedTaskButton() {
    if (document.querySelector('[data-reserved-task-open]')) return;
    const row = document.querySelector('.task-control-row');
    if (!row) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost-button reserved-task-button-v167';
    button.dataset.reservedTaskOpen = 'true';
    button.hidden = true;
    button.innerHTML = '予約タスク <span>0</span>';
    row.insertAdjacentElement('afterbegin', button);
    button.addEventListener('click', openReservedTaskDialog);
    ensureReservedTaskDialog();
  }

  function ensureReservedTaskDialog() {
    if (document.getElementById('reservedTaskDialogV167')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'reservedTaskDialogV167';
    dialog.className = 'dialog reserved-task-dialog-v167';
    dialog.innerHTML = `
      <div class="dialog-head">
        <div><p class="eyebrow">FUTURE TASKS</p><h2>予約タスク</h2></div>
        <button class="icon-button" type="button" data-reserved-close aria-label="閉じる">×</button>
      </div>
      <p class="reserved-task-lead-v167">開始日が来るまでは通常のタスク一覧から分けて管理します。開始日当日になると自動的に通常表示へ切り替わります。</p>
      <div id="reservedTaskListV167"></div>`;
    document.body.appendChild(dialog);
    dialog.querySelector('[data-reserved-close]')?.addEventListener('click', () => dialog.close());
  }

  function openReservedTaskDialog() {
    ensureReservedTaskDialog();
    renderReservedTaskDialog();
    const dialog = document.getElementById('reservedTaskDialogV167');
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  }

  function renderReservedTaskDialogIfOpen() {
    const dialog = document.getElementById('reservedTaskDialogV167');
    if (dialog && (dialog.open || dialog.hasAttribute('open'))) renderReservedTaskDialog();
  }

  function renderReservedTaskDialog() {
    const root = document.getElementById('reservedTaskListV167');
    if (!root) return;
    const tasks = futureTasks();
    root.innerHTML = tasks.length ? `<div class="reserved-task-list-v167">${tasks.map(task => `
      <article class="reserved-task-card-v167" data-reserved-id="${escapeHtml(task.id)}">
        <div class="reserved-task-date-v167"><small>開始日</small><strong>${escapeHtml(formatDate(task.startDate))}</strong></div>
        <div class="reserved-task-main-v167">
          <h3>${escapeHtml(task.title || '無題')}</h3>
          <p>${escapeHtml(task.assignee || '担当未設定')} / ${escapeHtml(task.status || '')} / 期限：${escapeHtml(task.dueDate ? formatDate(task.dueDate) : 'なし')}</p>
          ${task.description ? `<div>${escapeHtml(String(task.description).slice(0, 120))}${String(task.description).length > 120 ? '…' : ''}</div>` : ''}
        </div>
        <div class="reserved-task-actions-v167">
          <label>開始日<input type="date" value="${escapeHtml(task.startDate)}" data-reserved-date="${escapeHtml(task.id)}" /></label>
          <button class="ghost-button" type="button" data-reserved-save="${escapeHtml(task.id)}">変更</button>
          <button class="ghost-button" type="button" data-reserved-activate="${escapeHtml(task.id)}">今日から開始</button>
        </div>
      </article>`).join('')}</div>` : '<div class="work-memo-empty-v167"><strong>予約タスクはありません。</strong><p>未来の開始日を設定したタスクがここに表示されます。</p></div>';
    root.querySelectorAll('[data-reserved-save]').forEach(button => button.addEventListener('click', async () => {
      const id = button.dataset.reservedSave;
      const input = root.querySelector(`[data-reserved-date="${CSS.escape(id)}"]`);
      if (!input?.value) return;
      const task = featureState.tasks[id];
      if (task?.dueDate && input.value > task.dueDate) return showFeatureMessage('開始日は期限日以前の日付を指定してください。', true);
      await persistStartDate(id, input.value, finiteRevision(featureState.taskStarts[id]?.revision));
    }));
    root.querySelectorAll('[data-reserved-activate]').forEach(button => button.addEventListener('click', async () => {
      const id = button.dataset.reservedActivate;
      await persistStartDate(id, todayIso(), finiteRevision(featureState.taskStarts[id]?.revision));
    }));
  }

  function observeCoreDom() {
    if (!featureScopeCurrent() || featureState.domObserver) return;
    const main = document.getElementById('mainContent');
    const detail = document.getElementById('detailBody');
    const roots = [main, detail].filter(Boolean);
    if (!roots.length) return;
    let scheduled = false;
    // Ver.315: memo-owned render mutations do not require core reconciliation.
    featureState.domObserver = new MutationObserver(mutations => {
      if (!featureScopeCurrent()) return;
      const memoRoot = document.getElementById('workMemoViewV167');
      if (memoRoot && mutations.length && mutations.every(mutation => mutation.target === memoRoot || memoRoot.contains(mutation.target))) return;
      if (scheduled) return;
      scheduled = true;
      featureRenderFrame = requestAnimationFrame(() => {
        featureRenderFrame = null;
        scheduled = false;
        if (!featureScopeCurrent()) return;
        featureState.domObserver.disconnect();
        try {
          createMemoNav();
          ensureMemoView();
          ensureStartDateField();
          bindCoreNavigationExit();
          if (featureState.memoMode) {
            document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.matches('[data-work-memo-layout]')));
            const eyebrow = document.querySelector('.hero .eyebrow');
            const title = document.querySelector('.hero h2');
            if (eyebrow) eyebrow.textContent = 'WORK REFERENCE';
            if (title) title.textContent = '業務メモ';
          }
          applyFutureTaskUi();
        } finally {
          if (featureScopeCurrent()) roots.forEach(root => featureState.domObserver.observe(root, { childList: true, subtree: true }));
        }
      });
    });
    roots.forEach(root => featureState.domObserver.observe(root, { childList: true, subtree: true }));
    main?.addEventListener('click', event => {
      if (!featureScopeCurrent()) return;
      const taskNode = event.target.closest?.('[data-task-id]');
      if (taskNode?.dataset?.taskId) featureState.lastSelectedTaskId = taskNode.dataset.taskId;
    }, true);
  }

  function scheduleDateBoundaryRefresh() {
    clearTimeout(featureState.midnightTimer);
    if (!featureScopeCurrent()) return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2, 0);
    featureState.midnightTimer = setTimeout(() => {
      if (!featureScopeCurrent()) return;
      applyFutureTaskUi();
      scheduleDateBoundaryRefresh();
    }, Math.max(1000, next.getTime() - now.getTime()));
  }

  function showFeatureMessage(message, error = false) {
    if (!featureScopeCurrent()) return;
    const toast = document.getElementById('toast');
    if (toast) {
      toast.textContent = message;
      toast.classList.toggle('error', Boolean(error));
      toast.classList.add('show');
      clearTimeout(showFeatureMessage.timer);
      showFeatureMessage.timer = setTimeout(() => toast.classList.remove('show'), 2600);
      return;
    }
    if (error) alert(message);
  }

  // Palette NEXT reads the canonical memo collection without scraping the
  // Classic DOM or introducing another Firebase subscription / write route.
  const paletteMemoSubscribersV369 = new Set();
  let paletteMemoNotifyQueuedV369 = false;

  function paletteMemoSnapshotV369() {
    if (!featureScopeCurrent()) return [];
    return memoList({ ignoreFilters: true }).map(memo => {
      const body = memo.body || '';
      const bodyFormat = validatedMemoBodyFormat(body, memo.bodyFormat);
      return {
        id: memo.id, title: memo.title || '', body, ...(bodyFormat ? { bodyFormat } : {}),
        category: memo.category || '', tags: Array.isArray(memo.tags) ? [...memo.tags] : [],
        pinned: Boolean(memo.pinned), paperColor: MEMO_PAPER_COLORS.includes(memo.paperColor) ? memo.paperColor : 'ivory',
        revision: finiteRevision(memo.revision),
        createdAt: Number(memo.createdAt || 0),
        updatedAt: Number(memo.updatedAt || memo.createdAt || 0),
        updatedBy: String(memo.updatedBy || memo.createdBy || '')
      };
    });
  }

  function notifyPaletteMemoPreview() {
    if (!paletteMemoSubscribersV369.size || paletteMemoNotifyQueuedV369) return;
    paletteMemoNotifyQueuedV369 = true;
    queueMicrotask(() => {
      paletteMemoNotifyQueuedV369 = false;
      if (!paletteMemoSubscribersV369.size) return;
      const snapshot = paletteMemoSnapshotV369();
      for (const listener of paletteMemoSubscribersV369) {
        try { listener(snapshot); }
        catch (error) { console.error('Palette NEXT memo subscriber failed', error); }
      }
    });
  }

  window.WorkBoardPaletteMemoBridgeV369 = Object.freeze({
    categories: Object.freeze([...MEMO_CATEGORIES]),
    readSnapshot: paletteMemoSnapshotV369,
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('memo subscriber must be a function');
      paletteMemoSubscribersV369.add(listener);
      listener(paletteMemoSnapshotV369());
      return () => paletteMemoSubscribersV369.delete(listener);
    },
    async dispatch(command = {}) {
      if(formalFeature && !formalMemoWritable())return {ok:false,error:'write-not-available'};
      const expectedRoom = String(command.ownerRoom || '');
      const expectedUser = String(command.ownerUser || '');
      if (expectedRoom !== featureState.roomId || expectedUser !== currentUser()) {
        return { ok: false, error: 'owner-mismatch' };
      }
      const id = String(command.id || '');
      const existing = id ? featureState.memos[id] : null;
      const expectedRevision = finiteRevision(command.revision);
      if (formalFeature && command.type !== 'memo.create'
        && (!Number.isSafeInteger(command.revision) || command.revision < 0 || existing?.revision !== command.revision))
        return { ok: false, error: 'revision-or-state-mismatch' };
      if (command.type !== 'memo.create' && (!existing
        || finiteRevision(existing.revision) !== expectedRevision)) {
        return { ok: false, error: 'revision-or-state-mismatch' };
      }
      switch (command.type) {
        case 'memo.create':
          if (id) return { ok: false, error: 'invalid-id' };
          return saveMemoValuesV370({ ...command, id:'', revision:0 });
        case 'memo.update':
          return saveMemoValuesV370({ ...command, id, revision: expectedRevision });
        case 'memo.pin': {
          const ok = await toggleMemoPin(id);
          return ok ? { ok: true, id } : { ok: false, error: 'revision-or-state-mismatch' };
        }
        case 'memo.delete':
          return deleteMemoByIdV167(id, expectedRevision, expectedUser);
        default:
          return { ok: false, error: 'unsupported-action' };
      }
    }
  });

  async function init() {
    if (formalFeature) {
      if (featureStarted || !featureScopeCurrent()) return;
      featureStarted = true;
      window.addEventListener('workboard:account-retired', retireFeatureData, { once: true });
    }
    featureState.roomId = getRoomId();
    if (!formalFeature) {
      featureState.memos = loadLocalMemos();
      featureState.tasks = loadLocalTasks();
      featureState.taskStarts = loadLocalStarts();
    }
    createMemoNav();
    // Capture at window before document/nav listeners can intercept the click.
    // This also precedes the mobile shell's .nav bubble listener reading the active
    // menu label. Replacing the original button handler with a single capture
    // handler also survives a regenerated navigation button after reload.
    window.addEventListener('click', handleMemoNavigationClick, true);
    ensureMemoView();
    ensureStartDateField();
    ensureReservedTaskButton();
    bindCoreNavigationExit();
    observeCoreDom();
    scheduleDateBoundaryRefresh();
    renderMemoView();
    applyFutureTaskUi();
    subscribeFeatureData();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();

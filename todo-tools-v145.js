// Ver.265: lightweight ToDo search/completed controls with direct-view adoption only.
(function installTodoToolsV145() {
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;
  const STORAGE_KEY = 'workBoardTodoCompletedCollapsed';
  let query = '';
  let retainedEditId = '';
  let completedCollapsed = false;

  try {
    completedCollapsed = boardStorage().getItem(STORAGE_KEY) === '1';
  } catch (_) {}

  function normalize(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function setText(node, value) {
    if (node && node.textContent !== value) node.textContent = value;
  }

  function todoHaystack(item) {
    const title = item.querySelector('.todo-text')?.textContent || '';
    const editedTitle = item.querySelector('.todo-detail input')?.value || '';
    const memo = item.querySelector('.todo-detail textarea')?.value || '';
    return normalize(`${title} ${editedTitle} ${memo}`);
  }

  function persistCompletedState() {
    try {
      boardStorage().setItem(STORAGE_KEY, completedCollapsed ? '1' : '0');
    } catch (_) {}
  }

  function createTools(page) {
    let tools = page.querySelector('.todo-tools-v145');
    if (tools) return tools;

    tools = document.createElement('section');
    tools.className = 'todo-tools-v145';
    tools.setAttribute('aria-label', 'ToDo検索');
    tools.innerHTML = `
      <label class="todo-search-box-v145">
        <span class="todo-search-icon-v145" aria-hidden="true">⌕</span>
        <input class="todo-search-input-v145" type="search" autocomplete="off" placeholder="ToDo・メモを検索" aria-label="ToDoとメモを検索" />
        <button class="todo-search-clear-v145" type="button" aria-label="検索をクリア" hidden>×</button>
      </label>
      <span class="todo-search-result-v145" aria-live="polite"></span>
    `;

    const stats = page.querySelector('.todo-page-stats');
    if (stats) stats.insertAdjacentElement('afterend', tools);
    else page.prepend(tools);

    const input = tools.querySelector('.todo-search-input-v145');
    const clear = tools.querySelector('.todo-search-clear-v145');
    input.value = query;
    clear.hidden = !query;

    // Filtering can change focusable rows; avoid updating mid-IME.
    let composingSearch = false;
    const searchNow = () => {
      retainedEditId = ''; // Explicitly changing the query ends the temporary edit exception.
      query = input.value;
      clear.hidden = !query;
      applySearch(page);
    };
    input.addEventListener('compositionstart', () => { composingSearch = true; });
    input.addEventListener('compositionend', () => {
      composingSearch = false;
      searchNow();
    });
    input.addEventListener('input', event => {
      if (event.isComposing || composingSearch) return;
      searchNow();
    });

    clear.addEventListener('click', () => resetSearch(page));

    return tools;
  }

  function resetSearch(page) {
    query = '';
    retainedEditId = '';
    const input = page.querySelector('.todo-search-input-v145');
    if (input) input.value = '';
    applySearch(page);
    input?.focus();
  }

  function compactHeaderIntoTools(page, tools) {
    const header = page.querySelector('.todo-page-head');
    if (!header || !tools) return;

    const actions = header.querySelector('.todo-page-actions');
    if (actions) {
      actions.classList.add('todo-tools-actions-v176');
      tools.appendChild(actions);
    }
    header.remove();
  }

  function ensureCompletedToggle(page) {
    const section = page.querySelector('.todo-list.is-completed');
    if (!section) return;
    const heading = section.querySelector('.todo-list-heading');
    if (!heading) return;

    let actions = heading.querySelector('.todo-list-heading-actions-v145');
    if (!actions) {
      actions = document.createElement('span');
      actions.className = 'todo-list-heading-actions-v145';
      const count = heading.querySelector('.todo-count');
      if (count) actions.appendChild(count);
      heading.appendChild(actions);
    }

    let button = actions.querySelector('.todo-completed-toggle-v145');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'todo-completed-toggle-v145';
      actions.appendChild(button);
      button.addEventListener('click', () => {
        completedCollapsed = !completedCollapsed;
        persistCompletedState();
        applySearch(page);
      });
    }
  }

  function applySearch(page) {
    if (!page?.isConnected) return;
    const tools = createTools(page);
    ensureCompletedToggle(page);

    const needle = normalize(query);
    const items = [...page.querySelectorAll('.todo-list .todo-item')];
    let visible = 0;
    let matched = 0;
    let retained = 0;

    for (const item of items) {
      const match = !needle || todoHaystack(item).includes(needle);
      // Removing the search term from an in-progress edit must not hide the
      // unsaved editor. Retain that row through its successful redraw until
      // the user changes or clears the search.
      const editing = Boolean(needle && !match
        && (item.dataset.todoId === retainedEditId || item.dataset.todoDraftDirtyV527 === 'true'));
      item.hidden = !(match || editing);
      if (match) matched += 1;
      if (editing) retained += 1;
      if (match || editing) visible += 1;
    }

    page.querySelectorAll('.todo-list').forEach(section => {
      const sectionItems = [...section.querySelectorAll('.todo-item')];
      const sectionMatches = sectionItems.filter(item => !item.hidden).length;
      section.hidden = Boolean(needle) && sectionMatches === 0;
    });

    const completed = page.querySelector('.todo-list.is-completed');
    const completedToggle = completed?.querySelector('.todo-completed-toggle-v145');
    if (completed && completedToggle) {
      const collapsedNow = !needle && completedCollapsed;
      completed.classList.toggle('is-collapsed-v145', collapsedNow);
      setText(completedToggle, collapsedNow ? '完了済みを表示' : '完了済みを隠す');
      completedToggle.setAttribute('aria-expanded', collapsedNow ? 'false' : 'true');
      completedToggle.title = needle ? '検索中は完了済みも検索対象として表示します' : '';
      completedToggle.disabled = Boolean(needle);
    }

    let empty = page.querySelector('.todo-search-empty-v145');
    if (needle && visible === 0) {
      if (!empty) {
        empty = document.createElement('p');
        empty.className = 'todo-search-empty-v145';
        const message = document.createElement('span');
        message.className = 'todo-search-empty-message-v145';
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'ghost-button todo-search-reset-v145';
        reset.textContent = '検索を解除して一覧へ戻る';
        reset.addEventListener('click', () => resetSearch(page));
        empty.append(message, document.createTextNode(' '), reset);
        // The reset action belongs next to its search input, not below a
        // potentially long workspace that the user must scroll through.
        tools.insertAdjacentElement('afterend', empty);
      }
      setText(empty.querySelector('.todo-search-empty-message-v145'), `「${query.trim()}」に一致するToDoはありません。`);
      empty.hidden = false;
    } else if (empty) {
      empty.hidden = true;
    }

    const result = tools.querySelector('.todo-search-result-v145');
    setText(result, needle
      ? `${matched}件 / ${items.length}件${retained ? '（編集中・保存後のToDoを一時表示）' : ''}`
      : `全${items.length}件`);
    const clear = tools.querySelector('.todo-search-clear-v145');
    if (clear) clear.hidden = !query;
  }

  // JOURNAL header uses the existing ToDo filter state; no second search owner.
  // It can restore this query after leaving JOURNAL, even when ToDo is hidden.
  window.WorkBoardTodoSearchBridgeV393 = Object.freeze({
    getQuery: () => query,
    setQuery: value => {
      const next = String(value || '');
      if (next === query) return;
      query = next;
      retainedEditId = '';
      const page = document.getElementById('todoView')?.querySelector('.todo-page');
      const input = page?.querySelector('.todo-search-input-v145');
      if (input) input.value = query;
      if (page) applySearch(page);
    }
  });

  function patchPage(page) {
    if (!(page instanceof HTMLElement) || !page.matches('.todo-page') || !page.isConnected) return;
    const tools = createTools(page);
    compactHeaderIntoTools(page, tools);
    ensureCompletedToggle(page);
    applySearch(page);
  }

  function adoptNode(node) {
    if (!(node instanceof Element)) return;
    const page = node.matches('.todo-page') ? node : node.querySelector('.todo-page');
    if (page) patchPage(page);
  }

  function start() {
    const root = document.getElementById('todoView');
    if (!root) return;

    new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type !== 'childList') continue;
        mutation.addedNodes.forEach(adoptNode);
      }
    }).observe(root, { childList: true });

    root.addEventListener('todo-history-updated-v531', () => {
      const page = root.querySelector('.todo-page');
      if (page) applySearch(page);
    });

    root.addEventListener('input', event => {
      if (!query) return;
      if (!event.target?.matches?.('.todo-detail input, .todo-detail textarea')) return;
      const row = event.target.closest('.todo-item[data-todo-id]');
      if (row?.dataset.todoId) retainedEditId = row.dataset.todoId;
      const page = event.target.closest('.todo-page');
      if (page) applySearch(page);
    });

    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== '/' || !document.body.classList.contains('todo-mode')) return;
      const active = document.activeElement;
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
      const input = root.querySelector('.todo-search-input-v145');
      if (!input) return;
      event.preventDefault();
      input.focus();
    });

    patchPage(root.querySelector('.todo-page'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();

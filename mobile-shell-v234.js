// Ver.312: Ver.311監査で同等性を確認したEscape keydown listenerをdrawer/create-menu open中だけ登録し、両方close時に解除する。
// Ver.310: Ver.309監査で同等性を確認したcreate-menu外側click listenerをmenu-open中だけ登録し、close時に解除する。
// Ver.308: Ver.307監査でdynamic Work Memoを含む同等性を確認したnavigation delegationをdocument全体から.navコンテナへ限定する。
// Ver.306: Ver.305監査で同等性を確認したnavigation reconciliationをdocument bubble phaseへ移し、0ms timerを退役する。
// Ver.304: Ver.303監査でcanonical Schedule navigation後の同期renderを確認し、openNewSchedule()の80/220/500ms固定retryを同期tryOpen() 1回へ置換する。
// Ver.302: Ver.301監査で確認したsemantic targetへObserverを縮小し、#boardView直下の.board-column追加・削除時だけ状態タブを再調整する。
// Ver.300: Ver.299監査で確認したcanonical board redraw境界へObserverを縮小し、#boardView直下childListのみ監視する。
// Ver.298: Ver.297監査で確認したresize最小責務へ縮小し、header生成・global click bindingはstartup所有とする。
// resizeはboard tabs / header title / menu buttonのみ復旧し、即時patchAll・board-scoped Observer・conditional loader・nav-scoped bubble-phase navigation sync・schedule作成同期handoffを維持する。
// Ver.294: Ver.293監査でresize recoveryと独立価値がないことを確認したorientationchange 150ms補正を退役する。
// Ver.234: 860px以下のモバイルシェル、作成導線、状態タブ、限定Observerを所有する。
// 表示CSSは ui-mobile-shell-v234.css、version同期は config.js、Schedule Today意味論は app.js が所有する。
(function applyMobileShellV234() {
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;
  const VERSION = String(window.WORK_BOARD_RELEASE_VERSION || window.WORK_BOARD_RELEASE?.version || "234");
  const MOBILE_QUERY = "(max-width: 860px)";
  const STORAGE_ACTIVE_STATUS = "workBoardMobileBoardStatusIndex";
  let createMenuOutsideClickBound = false;
  let mobileEscapeKeydownBound = false;

  function handleCreateMenuOutsideClick(event) {
    if (!event.target?.closest?.("#workMobileHeader")) closeCreateMenu();
  }

  function setCreateMenuOutsideClickBound(shouldBind) {
    if (createMenuOutsideClickBound === shouldBind) return;
    createMenuOutsideClickBound = shouldBind;
    if (shouldBind) {
      document.addEventListener("click", handleCreateMenuOutsideClick);
      return;
    }
    document.removeEventListener("click", handleCreateMenuOutsideClick);
  }

  function handleMobileEscapeKeydown(event) {
    if (event.key !== "Escape") return;
    closeMobileMenu();
    closeCreateMenu();
  }

  function syncMobileEscapeKeydownBound() {
    const shouldBind = Boolean(
      document.body?.classList.contains("work-mobile-menu-open") ||
      document.getElementById("workMobileCreateMenu")?.classList.contains("open")
    );
    if (mobileEscapeKeydownBound === shouldBind) return;
    mobileEscapeKeydownBound = shouldBind;
    if (shouldBind) {
      document.addEventListener("keydown", handleMobileEscapeKeydown);
      return;
    }
    document.removeEventListener("keydown", handleMobileEscapeKeydown);
  }

  function isMobile() {
    return window.matchMedia(MOBILE_QUERY).matches;
  }

  function ensureMobileHeader() {
    if (document.getElementById("workMobileHeader") || !document.body) return;

    const overlay = document.createElement("button");
    overlay.type = "button";
    overlay.className = "work-mobile-overlay";
    overlay.setAttribute("aria-label", "メニューを閉じる");
    overlay.addEventListener("click", closeMobileMenu);

    const header = document.createElement("header");
    header.id = "workMobileHeader";
    header.className = "work-mobile-header";
    header.innerHTML = `
      <button type="button" class="work-mobile-menu-button" aria-label="メニューを開く" aria-expanded="false">☰</button>
      <div class="work-mobile-title">
        <img src="assets/brand.png?v=${VERSION}" alt="" />
        <span class="work-mobile-title-text">業務管理ボード</span>
      </div>
      <button type="button" class="work-mobile-action-button" aria-label="新しいタスクまたは予定を作成" aria-expanded="false" aria-controls="workMobileCreateMenu">＋</button>
      <div id="workMobileCreateMenu" class="work-mobile-create-menu">
        <button type="button" data-mobile-create="task"><span>＋ 新しいタスク<small>作業・依頼を登録</small></span><strong>›</strong></button>
        <button type="button" data-mobile-create="schedule"><span>＋ 新しい予定<small>時間指定の予定を登録</small></span><strong>›</strong></button>
      </div>
    `;

    document.body.prepend(overlay);
    document.body.prepend(header);

    header.querySelector(".work-mobile-menu-button")?.addEventListener("click", () => {
      document.body.classList.toggle("work-mobile-menu-open");
      closeCreateMenu();
      syncMobileMenuButton();
      syncMobileEscapeKeydownBound();
    });

    header.querySelector(".work-mobile-action-button")?.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      toggleCreateMenu();
    }, true);

    header.querySelector("[data-mobile-create='task']")?.addEventListener("click", () => {
      closeCreateMenu();
      openNewTask();
    });

    header.querySelector("[data-mobile-create='schedule']")?.addEventListener("click", () => {
      closeCreateMenu();
      openNewSchedule();
    });
  }

  function closeMobileMenu() {
    document.body?.classList.remove("work-mobile-menu-open");
    syncMobileMenuButton();
    syncMobileEscapeKeydownBound();
  }

  function syncMobileMenuButton() {
    const button = document.querySelector(".work-mobile-menu-button");
    if (!button) return;
    const open = document.body?.classList.contains("work-mobile-menu-open");
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.textContent = open ? "×" : "☰";
  }

  function toggleCreateMenu() {
    const menu = document.getElementById("workMobileCreateMenu");
    const button = document.querySelector(".work-mobile-action-button");
    if (!menu) return;
    const open = !menu.classList.contains("open");
    menu.classList.toggle("open", open);
    button?.setAttribute("aria-expanded", open ? "true" : "false");
    setCreateMenuOutsideClickBound(open);
    syncMobileEscapeKeydownBound();
  }

  function closeCreateMenu() {
    document.getElementById("workMobileCreateMenu")?.classList.remove("open");
    document.querySelector(".work-mobile-action-button")?.setAttribute("aria-expanded", "false");
    setCreateMenuOutsideClickBound(false);
    syncMobileEscapeKeydownBound();
  }

  function openNewTask() {
    const selectors = ["[data-new-task]", "#newTask", ".toolbar-new-task"];
    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (button) {
        button.click();
        return;
      }
    }
  }

  function openNewSchedule() {
    const tryOpen = () => {
      const button = document.querySelector("[data-new-schedule]");
      if (button) {
        button.click();
        return true;
      }
      return false;
    };
    if (tryOpen()) return;
    document.querySelector(".nav-item[data-layout='schedule'], [data-layout='schedule']")?.click();
    tryOpen();
  }

  function syncMobileHeaderTitle() {
    const title = document.querySelector(".work-mobile-title-text");
    const icon = document.querySelector(".work-mobile-title img");
    if (!title) return;
    const active = document.querySelector(".nav-item.active");
    const activeIcon = active?.querySelector("img")?.getAttribute("src");
    title.textContent = active?.textContent?.trim() || "業務管理ボード";
    if (icon) icon.src = activeIcon || `assets/brand.png?v=${VERSION}`;
  }

  function getBoardColumnLabel(column) {
    const titleNode = column.querySelector(".column-title span:last-child") || column.querySelector(".column-head strong") || column.querySelector(".column-head");
    const raw = titleNode?.textContent || "状態";
    return raw.replace(/☰/g, "").replace(/\s+/g, " ").trim() || "状態";
  }

  function getActiveIndex(columns) {
    const saved = Number(boardStorage().getItem(STORAGE_ACTIVE_STATUS) || 0);
    if (Number.isNaN(saved)) return 0;
    return Math.max(0, Math.min(columns.length - 1, saved));
  }

  function setActiveIndex(index) {
    boardStorage().setItem(STORAGE_ACTIVE_STATUS, String(index));
  }

  function patchMobileBoardTabs() {
    const board = document.querySelector(".board-view");
    let tabs = document.querySelector(".work-mobile-status-tabs");

    if (!isMobile() || !board || board.offsetParent === null) {
      if (tabs) tabs.remove();
      document.querySelectorAll(".work-mobile-active-column").forEach(column => column.classList.remove("work-mobile-active-column"));
      return;
    }

    const columns = [...board.querySelectorAll(".board-column")];
    if (!columns.length) {
      if (tabs) tabs.remove();
      return;
    }

    if (!tabs) {
      tabs = document.createElement("div");
      tabs.className = "work-mobile-status-tabs";
      board.parentNode?.insertBefore(tabs, board);
    } else if (tabs.nextElementSibling !== board) {
      board.parentNode?.insertBefore(tabs, board);
    }

    const signature = columns.map(column => `${getBoardColumnLabel(column)}:${column.querySelectorAll(".task-card").length}`).join("|");
    if (tabs.dataset.signature !== signature) {
      tabs.dataset.signature = signature;
      const buttons = columns.map((column, index) => {
        const label = getBoardColumnLabel(column);
        const count = column.querySelectorAll(".task-card").length;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "work-mobile-status-tab";
        button.dataset.boardTabIndex = String(index);
        button.setAttribute("aria-pressed", "false");
        button.textContent = `${label} ${count}`;
        button.addEventListener("click", () => {
          const selectedIndex = Number(button.dataset.boardTabIndex || 0);
          setActiveIndex(selectedIndex);
          applyActiveColumn(selectedIndex, true);
        });
        return button;
      });
      tabs.replaceChildren(...buttons);
    }

    applyActiveColumn(getActiveIndex(columns), false);
  }

  function applyActiveColumn(activeIndex, scrollToTabs) {
    const board = document.querySelector(".board-view");
    const tabs = document.querySelector(".work-mobile-status-tabs");
    if (!board || !tabs) return;
    const columns = [...board.querySelectorAll(".board-column")];
    if (!columns.length) return;

    activeIndex = Math.max(0, Math.min(columns.length - 1, activeIndex));
    columns.forEach((column, index) => column.classList.toggle("work-mobile-active-column", index === activeIndex));
    tabs.querySelectorAll(".work-mobile-status-tab").forEach((button, index) => {
      const active = index === activeIndex;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const activeButton = tabs.querySelector(`.work-mobile-status-tab[data-board-tab-index="${activeIndex}"]`);
    if (activeButton) {
      const left = activeButton.offsetLeft - ((tabs.clientWidth - activeButton.offsetWidth) / 2);
      tabs.scrollLeft = Math.max(0, left);
    }
    // 状態切替時もページの縦位置は変更しない。
  }

  function bindGlobalClicks() {
    if (window.__workBoardMobileFixClicksV101) return;
    window.__workBoardMobileFixClicksV101 = true;
    document.querySelector(".nav")?.addEventListener("click", event => {
      if (event.target?.closest?.(".nav-item")) {
        closeMobileMenu();
        syncMobileHeaderTitle();
        patchMobileBoardTabs();
      }
    });
  }

  function patchAll() {
    ensureMobileHeader();
    patchMobileBoardTabs();
    syncMobileHeaderTitle();
    syncMobileMenuButton();
    bindGlobalClicks();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", patchAll, { once: true });
  } else {
    patchAll();
  }

  let scheduled = false;
  const schedulePatch = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      patchMobileBoardTabs();
      syncMobileHeaderTitle();
      syncMobileMenuButton();
    });
  };

  let boardTabsScheduled = false;
  const scheduleBoardTabs = () => {
    if (boardTabsScheduled) return;
    boardTabsScheduled = true;
    requestAnimationFrame(() => {
      boardTabsScheduled = false;
      patchMobileBoardTabs();
    });
  };

  const startObserver = () => {
    const boardView = document.getElementById("boardView");
    if (!boardView) return;
    new MutationObserver(records => {
      const hasBoardColumnChange = records.some(record =>
        [...record.addedNodes, ...record.removedNodes]
          .some(node => node.nodeType === 1 && node.matches?.(".board-column"))
      );
      if (hasBoardColumnChange) scheduleBoardTabs();
    }).observe(boardView, { childList: true });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }

  window.addEventListener("resize", schedulePatch);
})();
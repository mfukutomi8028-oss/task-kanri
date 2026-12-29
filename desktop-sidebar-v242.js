// Ver.290: retire the redundant V159 compatibility runtime after the Ver.289 boundary audit.
// v158 core exclusively owns the 860/861px desktop-state boundary while preserving the proven Ver.242 behavior.
// Ver.318: retire the redundant V158 startup semantic decoration; native nav text remains the accessible-name owner.
// Ver.324: scope document keydown/dragend/drop ownership to an expanded, unpinned desktop sidebar.
// v160 text-only polish keeps startup/pageshow correction without the body-wide MutationObserver.
// Legacy class names, localStorage keys and physical rollback assets remain for CSS/cache/state compatibility.

/* === Preserved desktop-sidebar-v158 core === */
// Ver.158: desktop auto-collapsing sidebar with hover/focus/drag reveal and optional pinning.
// Ver.161: pointer-activated navigation no longer leaves focus inside the sidebar and blocking auto-collapse.
(function installDesktopSidebarV158() {
  const DESKTOP_QUERY = "(min-width: 861px)";
  const STORAGE_KEY = "work-board-desktop-sidebar-pinned-v158";
  const BODY_BASE_CLASS = "desktop-sidebar-v158";
  const BODY_EXPANDED_CLASS = "desktop-sidebar-expanded";
  const BODY_PINNED_CLASS = "desktop-sidebar-pinned";
  const media = window.matchMedia(DESKTOP_QUERY);

  let sidebar = null;
  let pinButton = null;
  let pinned = false;
  let expanded = false;
  let expandTimer = 0;
  let collapseTimer = 0;
  let pointerNavActivation = false;
  let documentLifecycleBoundV324 = false;

  function readPinned() {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function writePinned(value) {
    try {
      localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
    } catch {}
  }

  function clearTimers() {
    if (expandTimer) window.clearTimeout(expandTimer);
    if (collapseTimer) window.clearTimeout(collapseTimer);
    expandTimer = 0;
    collapseTimer = 0;
  }

  function updatePinButton() {
    if (!pinButton) return;
    pinButton.setAttribute("aria-pressed", pinned ? "true" : "false");
    pinButton.title = pinned
      ? "固定を解除して、通常は折りたたむ"
      : "左メニューを常に表示する";
    const label = pinButton.querySelector(".desktop-sidebar-pin-label-v158");
    if (label) label.textContent = pinned ? "固定を解除" : "メニューを固定";
    const icon = pinButton.querySelector(".desktop-sidebar-pin-icon-v158");
    if (icon) icon.textContent = pinned ? "📍" : "📌";
  }

  function handleDocumentKeydownV324(event) {
    pointerNavActivation = false;
    if (event.key !== "Escape" || pinned) return;
    setExpanded(false);
  }

  function handleDocumentDragEndV324() {
    scheduleCollapse(180);
  }

  function handleDocumentDropV324() {
    scheduleCollapse(180);
  }

  function syncDocumentLifecycleV324() {
    const shouldBind = Boolean(media.matches && !pinned && expanded);
    if (documentLifecycleBoundV324 === shouldBind) return;
    documentLifecycleBoundV324 = shouldBind;

    if (shouldBind) {
      document.addEventListener("keydown", handleDocumentKeydownV324);
      document.addEventListener("dragend", handleDocumentDragEndV324, true);
      document.addEventListener("drop", handleDocumentDropV324, true);
      return;
    }

    document.removeEventListener("keydown", handleDocumentKeydownV324);
    document.removeEventListener("dragend", handleDocumentDragEndV324, true);
    document.removeEventListener("drop", handleDocumentDropV324, true);
  }

  function applyState() {
    const body = document.body;
    if (!body) return;
    syncDocumentLifecycleV324();

    if (!media.matches) {
      body.classList.remove(BODY_BASE_CLASS, BODY_EXPANDED_CLASS, BODY_PINNED_CLASS);
      body.removeAttribute("data-desktop-sidebar-state");
      return;
    }

    body.classList.add(BODY_BASE_CLASS);
    body.classList.toggle(BODY_PINNED_CLASS, pinned);
    body.classList.toggle(BODY_EXPANDED_CLASS, !pinned && expanded);
    body.dataset.desktopSidebarState = pinned ? "pinned" : (expanded ? "expanded" : "collapsed");
    updatePinButton();
  }

  function setExpanded(value) {
    if (!media.matches || pinned) {
      expanded = false;
      applyState();
      return;
    }
    expanded = Boolean(value);
    applyState();
  }

  // 項目を押している間に広げると、位置がずれて、離したときに別の場所を押したことになる。
  const isPressingNav = () => pointerNavActivation && Boolean(sidebar?.matches(":active"));

  function scheduleExpand(delay = 80) {
    if (!media.matches || pinned) return;
    if (collapseTimer) window.clearTimeout(collapseTimer);
    collapseTimer = 0;
    if (expanded) return;
    if (expandTimer) window.clearTimeout(expandTimer);
    expandTimer = window.setTimeout(() => {
      expandTimer = 0;
      if (!isPressingNav()) setExpanded(true);
    }, delay);
  }

  function scheduleCollapse(delay = 220) {
    if (!media.matches || pinned) return;
    if (expandTimer) window.clearTimeout(expandTimer);
    expandTimer = 0;
    if (collapseTimer) window.clearTimeout(collapseTimer);
    collapseTimer = window.setTimeout(() => {
      collapseTimer = 0;
      if (sidebar?.matches(":hover") || sidebar?.matches(":focus-within")) return;
      setExpanded(false);
    }, delay);
  }

  function setPinned(value) {
    pinned = Boolean(value);
    expanded = false;
    writePinned(pinned);
    clearTimers();
    applyState();
  }

  function ensurePinButton() {
    if (!sidebar) return;
    pinButton = sidebar.querySelector(".desktop-sidebar-pin-v158");
    if (pinButton) {
      updatePinButton();
      return;
    }

    pinButton = document.createElement("button");
    pinButton.type = "button";
    pinButton.className = "desktop-sidebar-pin-v158";
    pinButton.innerHTML = `
      <span class="desktop-sidebar-pin-icon-v158" aria-hidden="true">📌</span>
      <span class="desktop-sidebar-pin-label-v158">メニューを固定</span>
    `;
    pinButton.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      setPinned(!pinned);
      if (!pinned) scheduleCollapse(260);
    });

    const brand = sidebar.querySelector(".brand");
    if (brand) brand.insertAdjacentElement("afterend", pinButton);
    else sidebar.prepend(pinButton);
    updatePinButton();
  }

  function bindEvents() {
    if (!sidebar || sidebar.dataset.desktopSidebarV158Bound === "true") return;
    sidebar.dataset.desktopSidebarV158Bound = "true";

    sidebar.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse" || event.pointerType === "pen") scheduleExpand(70);
    });
    sidebar.addEventListener("pointerleave", () => scheduleCollapse(220));

    // Mouse/pen clicks focus the navigation button. That focus used to keep
    // :focus-within true even after the pointer left, so auto-collapse stopped.
    // Track pointer activation so only pointer clicks are blurred; keyboard
    // navigation keeps its focus and accessibility behavior.
    sidebar.addEventListener("pointerdown", event => {
      const navItem = event.target.closest(".nav-item");
      pointerNavActivation = Boolean(
        navItem && (event.pointerType === "mouse" || event.pointerType === "pen")
      );
    });
    sidebar.addEventListener("pointercancel", () => {
      pointerNavActivation = false;
    });

    sidebar.addEventListener("focusin", () => {
      if (!pinned && !isPressingNav()) {
        clearTimers();
        setExpanded(true);
      }
    });
    sidebar.addEventListener("focusout", event => {
      if (event.relatedTarget && sidebar.contains(event.relatedTarget)) return;
      scheduleCollapse(160);
    });

    sidebar.addEventListener("dragenter", () => {
      if (!pinned) {
        clearTimers();
        setExpanded(true);
      }
    });
    sidebar.addEventListener("dragover", () => {
      if (!pinned && !expanded) setExpanded(true);
    });

    sidebar.addEventListener("click", event => {
      if (pinned || event.target.closest(".desktop-sidebar-pin-v158")) {
        pointerNavActivation = false;
        return;
      }

      const navItem = event.target.closest(".nav-item");
      if (!navItem) {
        pointerNavActivation = false;
        return;
      }

      if (pointerNavActivation && document.activeElement === navItem) {
        navItem.blur();
      }
      const pressedByPointer = pointerNavActivation;
      pointerNavActivation = false;
      // 押している間は広げないので、離した後もメニューの上にいれば、ここで広げる。
      if (pressedByPointer && !expanded && sidebar.matches(":hover")) scheduleExpand();
      else scheduleCollapse(160);
    });
  }

  function start() {
    sidebar = document.querySelector(".sidebar");
    if (!sidebar) return;
    pinned = readPinned();
    ensurePinButton();
    bindEvents();
    applyState();
  }

  function onMediaChange() {
    clearTimers();
    expanded = false;
    pointerNavActivation = false;
    applyState();
  }

  if (typeof media.addEventListener === "function") media.addEventListener("change", onMediaChange);
  else if (typeof media.addListener === "function") media.addListener(onMediaChange);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.addEventListener("pageshow", applyState);
})();

/* === Ver.242 text-only pin presentation === */
// The Ver.242 audit proved that the old body-wide observer only recovered a synthetic
// reinserted legacy icon. The live runtime creates the pin once, so startup/pageshow
// correction is sufficient and avoids reacting to unrelated application DOM mutations.
(function refineDesktopSidebarPinV242() {
  function apply() {
    const button = document.querySelector('.desktop-sidebar-pin-v158');
    if (!button) return;

    button.querySelectorAll('.desktop-sidebar-pin-icon-v158').forEach(node => node.remove());
    button.classList.add('desktop-sidebar-pin-text-only-v160');
  }

  function start() {
    apply();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  window.addEventListener('pageshow', apply);
})();

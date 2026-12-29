// Ver.304 のリリース正本。全配布資産と動的 loader はこの inventory を参照する。
// 初回描画では旧HTMLに残る過去アイコンや未補正UIを見せず、現行資産へ置換してから表示する。
(function installFirstPaintGuardV304() {
  'use strict';

  const VERSION = '817';
  const root = document.documentElement;
  // 通常はOriginを開く。Originを読み込めないときに選んだ予備の画面だけを、この端末に覚える。
  const FALLBACK_KEY = 'workBoardFallbackDisplay';
  let sessionFallback = false;
  function readMode() {
    try { return localStorage.getItem(FALLBACK_KEY) === 'classic' ? 'classic' : 'modern'; }
    catch { return sessionFallback ? 'classic' : 'modern'; }
  }
  function saveMode(mode) {
    sessionFallback = mode === 'classic';
    try {
      if (sessionFallback) localStorage.setItem(FALLBACK_KEY, 'classic');
      else localStorage.removeItem(FALLBACK_KEY);
    } catch { /* 保存できない端末では、開いている間だけ切り替わる。 */ }
  }
  root.dataset.wbDisplay = readMode();
  window.WorkBoardStartup = Object.freeze({ FALLBACK_KEY, readMode, saveMode });
  const bootClass = 'wb-first-paint-v304';
  const legacyIconMap = new Map([
    ['assets/brand.png', 'assets/matoria-icon.svg'],
    ['assets/nav-today-v87.png', 'assets/nav-today-v169.svg'],
    ['assets/nav-todo-v142.svg', 'assets/nav-todo-v168.svg'],
    ['assets/nav-task-v87.png', 'assets/nav-task-v169.svg'],
    ['assets/nav-schedule-v87.png', 'assets/nav-schedule-v169.svg'],
    ['assets/nav-memo-v167.svg', 'assets/nav-memo-v168.svg'],
    ['assets/summary-mine.png', 'assets/nav-mine-v169.svg'],
    ['assets/nav-star-menu.png', 'assets/nav-star-v169.svg'],
    ['assets/nav-done.png', 'assets/nav-done-v169.svg'],
    ['assets/summary-open.png', 'assets/summary-open-v169.svg'],
    ['assets/summary-overdue.png', 'assets/summary-overdue-v169.svg'],
    ['assets/summary-today.png', 'assets/nav-today-v169.svg']
  ]);

  root.classList.add(bootClass);

  const guardStyle = document.createElement('style');
  guardStyle.id = 'wb-first-paint-style-v304';
  guardStyle.textContent = `
    html.${bootClass} { background: #eef7fb; }
html.${bootClass} body { visibility: hidden !important; }
    html.${bootClass} #wbBootScreen {
      visibility: visible !important; display: grid !important; place-items: center;
      position: fixed; inset: 0; z-index: 2147483646; padding: 24px;
      box-sizing: border-box; background: #f7f9fb; color: #324358;
      font-family: -apple-system, BlinkMacSystemFont, "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif;
    }
    html.${bootClass} #wbBootScreen .wb-boot-content {
      display: grid; justify-items: center; gap: 12px; text-align: center;
      max-width: 340px; line-height: 1.55; font-size: 14px;
    }
    html.${bootClass} #wbBootScreen .wb-boot-mark {
      width: 34px; height: 34px; border: 3px solid #dce5ed; border-top-color: #6089aa;
      border-radius: 50%; animation: wb-boot-spin 0.9s linear infinite;
    }
    html.${bootClass} #wbBootScreen strong { font-size: 19px; font-weight: 700; }
    html.${bootClass} #wbBootScreen p { margin: 0; color: #66798c; }
    html.${bootClass} :is(#wbBootRetry, #wbBootFallback):not([hidden]) {
      display: inline-flex; padding: 8px 17px; border-radius: 8px;
      border: 1px solid #b9c7d4; color: #344961; background: white; cursor: pointer;
    }
    @keyframes wb-boot-spin { to { transform: rotate(360deg); } }
  `;
  (document.head || root).appendChild(guardStyle);

  function assetKey(value) {
    const raw = String(value || '').split('?')[0].replace(/\\/g, '/');
    const index = raw.lastIndexOf('assets/');
    return index >= 0 ? raw.slice(index) : raw.replace(/^\.\//, '');
  }

  function upgradeImage(img) {
    if (!img || img.nodeType !== 1 || String(img.tagName).toLowerCase() !== 'img') return;
    const replacement = legacyIconMap.get(assetKey(img.getAttribute('src')));
    if (!replacement) return;
    const next = `${replacement}?v=${VERSION}`;
    if (img.getAttribute('src') !== next) img.setAttribute('src', next);
  }

  function patchNode(node) {
    if (!node || node.nodeType !== 1) return;
    if (String(node.tagName).toLowerCase() === 'img') upgradeImage(node);
    node.querySelectorAll?.('img').forEach(upgradeImage);
  }

  const iconObserver = new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(patchNode));
  });
  iconObserver.observe(root, { childList: true, subtree: true });
  window.__WB_LEGACY_ICON_OBSERVER_V304__ = iconObserver;

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('img').forEach(upgradeImage);
    document.getElementById('wbBootRetry')?.addEventListener('click', () => location.reload());
    document.getElementById('wbBootFallback')?.addEventListener('click', () => { saveMode('classic'); location.reload(); });
  }, { once: true });

  let compatibilityFinalized = false;
  function finalizeLegacyIconCompatibility() {
    if (compatibilityFinalized) return;
    document.querySelectorAll('img').forEach(upgradeImage);
    iconObserver.disconnect();
    compatibilityFinalized = true;
  }

  let revealed = false;
  let assetsReady = Boolean(window.WORK_BOARD_ASSETS_READY);
  let coreReady = Boolean(window.WORK_BOARD_CORE_READY);
  let stallTimer = 0;
  function selectedDisplayReady() {
    return root.dataset.wbDisplay === 'classic' || (root.dataset.modernOriginReady === 'true'
      && Boolean(document.getElementById('modernOriginRoot')));
  }
  function revealCurrentUi() {
    if (revealed || !assetsReady || !coreReady || !selectedDisplayReady()) return;
    revealed = true;
    window.clearTimeout(stallTimer);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.classList.remove(bootClass);
      guardStyle.remove();
      root.dataset.firstPaintVersion = VERSION;
    }));
  }
  function handleAssetsReady() {
    assetsReady = true;
    finalizeLegacyIconCompatibility();
    revealCurrentUi();
  }
  function handleCoreReady() { coreReady = true; revealCurrentUi(); }
  if (window.WORK_BOARD_ASSETS_READY) handleAssetsReady();
  else window.addEventListener('workboard:assets-ready', handleAssetsReady, { once: true });
  if (window.WORK_BOARD_CORE_READY) handleCoreReady();
  else window.addEventListener('workboard:core-ready', handleCoreReady, { once: true });
  window.addEventListener('workboard:display-ready', revealCurrentUi);
  // Never expose an incomplete Classic page on timeout; show a retry control.
  // The login screen may stay open for minutes; count only after it is done.
  const watchForStall = () => { stallTimer = window.setTimeout(() => {
    if (revealed) return;
    if (!window.WorkBoardSession?.current()) return watchForStall();
    const message = document.getElementById('wbBootMessage');
    if (message) message.textContent = '読み込みに時間がかかっています。通信状態をご確認ください。';
    for (const id of ['wbBootRetry', 'wbBootFallback']) {
      const button = document.getElementById(id);
      if (button) button.hidden = false;
    }
  }, 18000); };
  watchForStall();
})();

window.WORK_BOARD_RELEASE = Object.freeze({
  version: "817",
  requiredAssets: [
    "trouble-log.js",
    "origin-task-picker.js", "reminder-center.js", "japanese-holidays.js", "push-worker.js", "origin-messaging-entry.js", "origin-messaging-launcher.js", "origin-messaging-live.js", "origin-messaging.css", "origin-messaging.js", "workspace-messaging-activity.js", "workspace-messaging-api.js", "workspace-messaging-confirmations.js", "workspace-messaging-core.js", "workspace-messaging-directory-sync.js", "workspace-messaging-file-draft.js", "workspace-messaging-live-commands.js", "workspace-messaging-notifications.js", "workspace-messaging-personal.js", "workspace-messaging-record-links.js", "workspace-messaging-refs.js", "workspace-messaging-reference-picker.js", "workspace-messaging-inline-refs.js", "workspace-messaging-inline-editor.js", "workspace-messaging-business-draft.js", "workspace-messaging-session.js", "workspace-messaging-shared.js", "workspace-messaging-search.js", "workspace-messaging-store.js", "workspace-messaging-unread-sync.js",
    "index.html", "style.css", "color-themes-v329.css", "color-themes-v329.js", "modern-display-v356.css", "modern-display-v356.js", "note-text-format-v671.js", "origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "personal-sticky-core-v659.js", "personal-sticky-store-v659.js", "origin-personal-sticky-v659.js", "work-report-core.js", "import-links-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "project-core.js", "workspace-projects.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "audit-log.js", "trash-core.js", "trash-store.js", "workspace-intake.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "request.html", "request.css", "request.js", "about.html", "status.html", "status.js", "security.html", "public-page.css", "assets/about-board-v805.webp", "admin.html", "site-admin.css", "site-usage.js", "site-plans.js", "site-incidents.js", "site-admin.js", "origin-modern-v372.js", "todo-ui-v142.css", "ui-todo-light-v189.css", "ui-task-light-v189.css", "ui-schedule-mobile-v189.css", "ui-schedule-copy-v225.css", "ui-workflow-insights-v192.css", "ui-task-prerequisites-comments-v192.css", "ui-task-relations-reminders-v192.css", "ui-task-detail-responsive-v192.css", "ui-workflow-detail-v186.css", "ui-inbox-archive-v186.css", "ui-task-detail-tools-v192.css", "ui-comment-mentions-v191.css", "ui-sidebar-v180.css", "ui-task-toolbar-v179.css", "ui-comment-reactions-v191.css", "ui-work-memo-v190.css", "ui-reserved-task-v190.css", "ui-icon-system-v178.css", "ui-core-density-v188.css", "ui-brand-v185.css", "mine-icon-fix-v121.css", "ui-motion-v533.css", "app.js", "workspace-core-v537.js", "workspace-write-v538.js", "todo-sync-v136.js", "task-delete-v134.js", "recurrence-series-v354.js", "todo-controls-v144.js", "todo-tools-v145.js", "todo-history-v146.js", "dialog-lifecycle-v239.js", "todo-preview-v147.js", "workflow-core-v150.js", "workspace-archive-v540.js", "workspace-reminder-v541.js", "workspace-inbox-read-v542.js", "workspace-inbox-event-v543.js", "workspace-duplicate-meta-v545.js", "workflow-v152.js", "dependencies-v149.js", "saved-views-v148.js", "list-column-sort-v229.js", "insights-v148.js", "comments-tabs-v149.js", "completion-unpin-v150.js", "relationships-v152.js", "reminders-v152.js", "inbox-ui-v183.js", "task-watch-store.js", "task-work-logs.js", "inbox-events-v183.js", "archive-ui-v182.js", "workspace-duplicate-atomic-v544.js", "workspace-duplicate-cleanup-v546.js", "duplicate-merge-v182.js", "detail-layout-v154.js", "user-registration-v191.js", "company-core.js", "company-work-core.js", "company-store.js", "people-store.js", "office-core.js", "office-store.js", "routine-core.js", "routine-store.js", "board-inquiry.js", "board-idle.js", "board-logins.js", "board-handover.js", "board-roster.js", "sensitive-text-core.js", "board-policy.js", "person-data-core.js", "board-person-data.js", "board-account.js", "comment-mentions-v191.js", "comment-reactions-v191.js", "workspace-memo-v539.js", "workspace-start-date-v548.js", "work-features-v167.js", "work-features-ui-v190.js", "icon-system-v169.js", "workspace-bulk-update-v547.js", "bulk-actions-v243.js", "favorite-ui-v237.js", "brand-v185.js", "desktop-sidebar-v242.js", "config.js", "board-session.css", "board-session.js", "board-second-factor.js", "board-company-login.js", "demo-store.js", "demo-company.js", "release-manifest.js",
    "ui-activity-dialog-v193.css", "ui-task-list-sort-v193.css", "ui-date-segment-controls-v230.css", "ui-version-display-v232.css", "ui-mobile-shell-v234.css", "date-segment-controls-v230.js",
    "assets/matoria-icon.png", "assets/matoria-icon.svg", "assets/matoria-notification.svg", "app.webmanifest", "assets/matoria-app-180.png", "assets/matoria-app-192.png", "assets/matoria-app-512.png", "assets/matoria-app-maskable-512.png", "assets/nav-todo-v168.svg", "assets/nav-memo-v168.svg",
    "assets/nav-today-v169.svg", "assets/nav-task-v169.svg", "assets/nav-schedule-v169.svg", "assets/nav-mine-v169.svg", "assets/nav-star-v169.svg", "assets/nav-done-v169.svg", "assets/summary-open-v169.svg", "assets/summary-overdue-v169.svg",
  ],
  optionalAssets: ["mobile-shell-v234.js"],
  // 公開のときに、下の画面部品を少ないファイルへまとめる。問題があれば false にして公開すると、1つずつの読み込みへ戻る。
  bundleAssets: true,
  dynamicStyles: ["ui-activity-dialog-v193.css", "ui-task-list-sort-v193.css", "ui-date-segment-controls-v230.css", "ui-version-display-v232.css", "ui-todo-light-v189.css", "ui-task-light-v189.css", "ui-schedule-mobile-v189.css", "ui-schedule-copy-v225.css", "ui-workflow-insights-v192.css", "ui-task-prerequisites-comments-v192.css", "ui-task-relations-reminders-v192.css", "ui-task-detail-responsive-v192.css", "ui-workflow-detail-v186.css", "ui-inbox-archive-v186.css", "ui-task-detail-tools-v192.css", "ui-comment-mentions-v191.css", "ui-sidebar-v180.css", "ui-task-toolbar-v179.css", "ui-comment-reactions-v191.css", "ui-work-memo-v190.css", "ui-reserved-task-v190.css", "ui-icon-system-v178.css", "ui-core-density-v188.css", "ui-brand-v185.css", "color-themes-v329.css", "modern-display-v356.css", "ui-motion-v533.css", "ui-mobile-shell-v234.css"],
  dynamicScripts: ["brand-v185.js", "desktop-sidebar-v242.js", "date-segment-controls-v230.js", "todo-controls-v144.js", "todo-tools-v145.js", "todo-history-v146.js", "dialog-lifecycle-v239.js", "todo-preview-v147.js", "workflow-core-v150.js", "workspace-archive-v540.js", "workspace-reminder-v541.js", "workspace-inbox-read-v542.js", "workspace-inbox-event-v543.js", "workspace-duplicate-meta-v545.js", "workflow-v152.js", "dependencies-v149.js", "saved-views-v148.js", "list-column-sort-v229.js", "insights-v148.js", "comments-tabs-v149.js", "completion-unpin-v150.js", "relationships-v152.js", "reminders-v152.js", "inbox-ui-v183.js", "task-watch-store.js", "task-work-logs.js", "inbox-events-v183.js", "archive-ui-v182.js", "workspace-duplicate-atomic-v544.js", "workspace-duplicate-cleanup-v546.js", "duplicate-merge-v182.js", "detail-layout-v154.js", "user-registration-v191.js", "company-core.js", "company-work-core.js", "company-store.js", "people-store.js", "office-core.js", "office-store.js", "routine-core.js", "routine-store.js", "board-inquiry.js", "board-idle.js", "board-logins.js", "board-handover.js", "board-roster.js", "sensitive-text-core.js", "board-policy.js", "person-data-core.js", "board-person-data.js", "board-account.js", "comment-mentions-v191.js", "comment-reactions-v191.js", "workspace-memo-v539.js", "workspace-start-date-v548.js", "note-text-format-v671.js", "work-features-v167.js", "work-features-ui-v190.js", "icon-system-v169.js", "workspace-bulk-update-v547.js", "bulk-actions-v243.js", "favorite-ui-v237.js", "origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "origin-personal-sticky-v659.js", "work-report-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "origin-modern-v372.js", "color-themes-v329.js", "modern-display-v356.js"],
  // Screen-specific bundles are kept in the full inventory for Pages, but only
  // the active display enters the blocking startup chain.
  deferredDisplayAssets: {
    modern: { styles: [], scripts: ["origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "origin-personal-sticky-v659.js", "work-report-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "origin-modern-v372.js"] }
  },
  mobileScripts: ["mobile-shell-v234.js"]
});
window.WORK_BOARD_RELEASE_VERSION = window.WORK_BOARD_RELEASE.version;
window.WORK_BOARD_VERSION = window.WORK_BOARD_RELEASE.version;

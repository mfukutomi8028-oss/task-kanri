// Ver.304 のリリース正本。全配布資産と動的 loader はこの inventory を参照する。
// 準備が済むまでは、作りかけの画面を見せずに案内を表示する。
(function installFirstPaintGuardV304() {
  'use strict';

  const VERSION = '826';
  const root = document.documentElement;
  const bootClass = 'wb-first-paint-v304';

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
    html.${bootClass} #wbBootRetry:not([hidden]) {
      display: inline-flex; padding: 8px 17px; border-radius: 8px;
      border: 1px solid #b9c7d4; color: #344961; background: white; cursor: pointer;
    }
    /* スマホでは、これから出る一覧と同じ形を先に見せる。 */
    @media (max-width: 770px) {
      html.${bootClass} #wbBootScreen { align-content: end; background: #f5f5f3; }
      html.${bootClass} #wbBootScreen::before {
        content: ""; position: absolute; inset: 72px 12px 0; opacity: .75; border-radius: 18px; animation: wb-boot-wait 1.4s ease-in-out infinite alternate;
        background: linear-gradient(#e3e6ec 0 0) 0 0/46% 22px no-repeat, radial-gradient(circle 12px, #e3e6ec 97%, #0000) -4px 38px/64px 76px repeat-y, linear-gradient(#e3e6ec 16px, #0000 0 26px, #ebedf1 0 38px, #0000 0) 56px 58px/calc(100% - 84px) 76px repeat-y;
      }
      html.${bootClass} #wbBootScreen .wb-boot-content { position: relative; margin-bottom: 40px; padding: 14px 24px; border-radius: 18px; background: #fff; }
    }
    @media (prefers-reduced-motion: reduce) { html.${bootClass} #wbBootScreen::before { animation: none; } }
    @keyframes wb-boot-wait { from { opacity: .4; } }
    @keyframes wb-boot-spin { to { transform: rotate(360deg); } }
  `;
  (document.head || root).appendChild(guardStyle);

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('wbBootRetry')?.addEventListener('click', () => location.reload());
  }, { once: true });

  let revealed = false;
  let assetsReady = Boolean(window.WORK_BOARD_ASSETS_READY);
  let coreReady = Boolean(window.WORK_BOARD_CORE_READY);
  let stallTimer = 0;
  function displayReady() {
    return root.dataset.modernOriginReady === 'true' && Boolean(document.getElementById('modernOriginRoot'));
  }
  function revealCurrentUi() {
    if (revealed || !assetsReady || !coreReady || !displayReady()) return;
    revealed = true;
    window.clearTimeout(stallTimer);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.classList.remove(bootClass);
      guardStyle.remove();
      root.dataset.firstPaintVersion = VERSION;
    }));
  }
  function showTrouble(reason) {
    const message = document.getElementById('wbBootMessage'), retry = document.getElementById('wbBootRetry');
    if (message) message.textContent = `${reason}通信状態を確認して、再読み込みしてください。保存した内容は消えていません。`;
    if (retry) retry.hidden = false;
  }
  function handleAssetsReady() {
    assetsReady = true;
    revealCurrentUi();
    // 部品が届かず画面を作れないと分かったら、待たせずに案内する。
    if (!revealed && !displayReady() && window.WORK_BOARD_ASSET_SUMMARY?.scripts?.failed) showTrouble('画面を読み込めませんでした。');
  }
  function handleCoreReady() { coreReady = true; revealCurrentUi(); }
  if (window.WORK_BOARD_ASSETS_READY) handleAssetsReady();
  else window.addEventListener('workboard:assets-ready', handleAssetsReady, { once: true });
  if (window.WORK_BOARD_CORE_READY) handleCoreReady();
  else window.addEventListener('workboard:core-ready', handleCoreReady, { once: true });
  window.addEventListener('workboard:display-ready', revealCurrentUi);
  // Never expose an incomplete page on timeout; show a retry control.
  // The login screen may stay open for minutes; count only after it is done.
  const watchForStall = () => { stallTimer = window.setTimeout(() => {
    if (revealed) return;
    if (!window.WorkBoardSession?.current()) return watchForStall();
    showTrouble('読み込みに時間がかかっています。');
  }, 18000); };
  watchForStall();
})();

window.WORK_BOARD_RELEASE = Object.freeze({
  version: "826",
  requiredAssets: [
    "trouble-log.js",
    "origin-task-picker.js", "reminder-center.js", "japanese-holidays.js", "push-worker.js", "origin-messaging-entry.js", "origin-messaging-launcher.js", "origin-messaging-live.js", "origin-messaging.css", "origin-messaging.js", "workspace-messaging-activity.js", "workspace-messaging-api.js", "workspace-messaging-confirmations.js", "workspace-messaging-core.js", "workspace-messaging-directory-sync.js", "workspace-messaging-file-draft.js", "workspace-messaging-live-commands.js", "workspace-messaging-notifications.js", "workspace-messaging-personal.js", "workspace-messaging-record-links.js", "workspace-messaging-refs.js", "workspace-messaging-reference-picker.js", "workspace-messaging-inline-refs.js", "workspace-messaging-inline-editor.js", "workspace-messaging-business-draft.js", "workspace-messaging-session.js", "workspace-messaging-shared.js", "workspace-messaging-search.js", "workspace-messaging-store.js", "workspace-messaging-unread-sync.js",
    "index.html", "style.css", "color-themes-v329.css", "color-themes-v329.js", "note-text-format-v671.js", "origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "personal-sticky-core-v659.js", "personal-sticky-store-v659.js", "origin-personal-sticky-v659.js", "work-report-core.js", "import-links-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "project-core.js", "workspace-projects.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-glass.js", "origin-desk.js", "origin-phone.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "audit-log.js", "trash-core.js", "trash-store.js", "workspace-intake.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "request.html", "request.css", "request.js", "about.html", "status.html", "status.js", "security.html", "public-page.css", "assets/about-board-v805.webp", "admin.html", "site-admin.css", "site-usage.js", "site-plans.js", "site-incidents.js", "site-admin.js", "origin-modern-v372.js", "app.js", "workspace-core-v537.js", "workspace-write-v538.js", "todo-sync-v136.js", "task-delete-v134.js", "recurrence-series-v354.js", "workflow-core-v150.js", "workspace-archive-v540.js", "workspace-reminder-v541.js", "workspace-inbox-read-v542.js", "workspace-inbox-event-v543.js", "workspace-duplicate-meta-v545.js", "workflow-v152.js", "dependencies-v149.js", "completion-unpin-v150.js", "reminders-v152.js", "task-watch-store.js", "task-work-logs.js", "inbox-events-v183.js", "archive-ui-v182.js", "workspace-duplicate-atomic-v544.js", "workspace-duplicate-cleanup-v546.js", "duplicate-merge-v182.js", "user-registration-v191.js", "company-core.js", "company-work-core.js", "company-store.js", "people-store.js", "office-core.js", "office-store.js", "routine-core.js", "routine-store.js", "board-inquiry.js", "board-idle.js", "board-logins.js", "board-handover.js", "board-roster.js", "sensitive-text-core.js", "board-policy.js", "person-data-core.js", "board-person-data.js", "board-account.js", "comment-reactions-v191.js", "workspace-memo-v539.js", "workspace-start-date-v548.js", "work-features-v167.js", "config.js", "board-session.css", "board-session.js", "board-second-factor.js", "board-company-login.js", "demo-store.js", "demo-company.js", "release-manifest.js",
    "ui-date-segment-controls-v230.css", "date-segment-controls-v230.js",
    "assets/matoria-icon.png", "assets/matoria-icon.svg", "assets/matoria-notification.svg", "app.webmanifest", "assets/matoria-app-180.png", "assets/matoria-app-192.png", "assets/matoria-app-512.png", "assets/matoria-app-maskable-512.png"],
  // 公開のときに、下の画面部品を少ないファイルへまとめる。問題があれば false にして公開すると、1つずつの読み込みへ戻る。
  bundleAssets: true,
  dynamicStyles: ["color-themes-v329.css"],
  dynamicScripts: ["date-segment-controls-v230.js", "workflow-core-v150.js", "workspace-archive-v540.js", "workspace-reminder-v541.js", "workspace-inbox-read-v542.js", "workspace-inbox-event-v543.js", "workspace-duplicate-meta-v545.js", "workflow-v152.js", "dependencies-v149.js", "completion-unpin-v150.js", "reminders-v152.js", "task-watch-store.js", "task-work-logs.js", "inbox-events-v183.js", "archive-ui-v182.js", "workspace-duplicate-atomic-v544.js", "workspace-duplicate-cleanup-v546.js", "duplicate-merge-v182.js", "user-registration-v191.js", "company-core.js", "company-work-core.js", "company-store.js", "people-store.js", "office-core.js", "office-store.js", "routine-core.js", "routine-store.js", "board-inquiry.js", "board-idle.js", "board-logins.js", "board-handover.js", "board-roster.js", "sensitive-text-core.js", "board-policy.js", "person-data-core.js", "board-person-data.js", "board-account.js", "comment-reactions-v191.js", "workspace-memo-v539.js", "workspace-start-date-v548.js", "note-text-format-v671.js", "work-features-v167.js", "origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "origin-personal-sticky-v659.js", "work-report-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-glass.js", "origin-desk.js", "origin-phone.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "origin-modern-v372.js", "color-themes-v329.js"]
});
window.WORK_BOARD_RELEASE_VERSION = window.WORK_BOARD_RELEASE.version;
window.WORK_BOARD_VERSION = window.WORK_BOARD_RELEASE.version;

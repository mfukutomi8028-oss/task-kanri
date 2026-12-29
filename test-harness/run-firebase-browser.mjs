import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const env = { ...process.env, WORK_BOARD_FIREBASE_E2E: '1' };

function runCase({ spec, grep = '' }) {
  const args = [cli, 'test', spec, '--workers=1'];
  if (grep) args.push('--grep', grep);

  const result = spawnSync(
    process.execPath,
    args,
    {
      cwd: ROOT,
      stdio: 'inherit',
      env
    }
  );

  if (result.error) {
    console.error(result.error);
    return 1;
  }
  return result.status ?? 1;
}

// Firebase clients leave asynchronous listeners/WebSockets behind until the
// Playwright process exits. Run each write-heavy E2E case in its own process so
// the next seed + initial RTDB subscription starts from a clean browser runtime.
// Assertions and the shared Emulator remain unchanged.
const cases = [
  { spec: 'tests/firebase-emulator-recurring-delete-v658.spec.mjs', grep: 'Origin recurring delete one succeeds remotely' },
  { spec: 'tests/firebase-emulator-recurring-delete-v658.spec.mjs', grep: 'Origin recurring delete following succeeds remotely' },
  { spec: 'tests/firebase-emulator-recurring-delete-v658.spec.mjs', grep: 'Origin recurring delete all succeeds remotely' },
  { spec: 'tests/firebase-emulator-recurring-delete-v658.spec.mjs', grep: 'Origin recurring delete refuses a real concurrent change' },
  { spec: 'tests/firebase-emulator-write.spec.mjs', grep: 'boots in remote-online mode' },
  { spec: 'tests/firebase-emulator-write.spec.mjs', grep: 'archives and restores' },
  { spec: 'tests/firebase-emulator-write.spec.mjs', grep: 'writes personal inbox events' },
  { spec: 'tests/firebase-emulator-write.spec.mjs', grep: 'generates an assignee notification' },
  { spec: 'tests/firebase-emulator-write.spec.mjs', grep: 'keeps one idempotent inbox event' },
  { spec: 'tests/firebase-emulator-duplicate.spec.mjs' },
  { spec: 'tests/firebase-emulator-todo.spec.mjs', grep: 'adds a personal ToDo' },
  { spec: 'tests/firebase-emulator-todo.spec.mjs', grep: 'completes a ToDo' },
  { spec: 'tests/firebase-emulator-todo.spec.mjs', grep: 'edits ToDo title and memo' },
  { spec: 'tests/firebase-emulator-todo.spec.mjs', grep: 'promotes a ToDo into a task' },
  { spec: 'tests/firebase-emulator-todo.spec.mjs', grep: 'shows a Firebase-synchronized prior completion' },
  { spec: 'tests/firebase-emulator-work-features.spec.mjs', grep: 'adds a shared business memo' },
  { spec: 'tests/firebase-emulator-work-features.spec.mjs', grep: 'edits a shared business memo' },
  { spec: 'tests/firebase-emulator-work-features.spec.mjs', grep: 'deletes a shared business memo' },
  { spec: 'tests/firebase-emulator-work-features.spec.mjs', grep: 'saves a future task start date' },
  { spec: 'tests/firebase-emulator-work-features-audit-v244.spec.mjs', grep: 'stale business-memo revision is rejected' },
  { spec: 'tests/firebase-emulator-work-features-audit-v244.spec.mjs', grep: 'guarded orphan cleanup removes a start record' },
  { spec: 'tests/firebase-emulator-work-features-audit-v244.spec.mjs', grep: 'guarded orphan cleanup preserves a start record' },
  { spec: 'tests/firebase-emulator-workflow-audit-v245.spec.mjs', grep: 'v150 dependency child transaction preserves unrelated workflow records' },
  { spec: 'tests/firebase-emulator-workflow-audit-v245.spec.mjs', grep: 'Origin personal saved-view' },
  { spec: 'tests/firebase-emulator-workflow-audit-v245.spec.mjs', grep: 'stale reminder save and clear preserve the remote winner' },
  { spec: 'tests/firebase-emulator-archive-duplicate-audit-v246.spec.mjs', grep: 'stale archive restore preserves the remote winner' },
  { spec: 'tests/firebase-emulator-archive-duplicate-audit-v246.spec.mjs', grep: 'stale duplicate merge preserves the remote target' },
  { spec: 'tests/firebase-emulator-workflow-inbox-audit-v247.spec.mjs', grep: 'mark-all preserves later arrivals and stale read toggles preserve the remote winner' },
  { spec: 'tests/firebase-emulator-user-comments.spec.mjs', grep: 'adds a shared user' },
  { spec: 'tests/firebase-emulator-user-comments.spec.mjs', grep: 'keeps one user and one meta revision increment' },
  { spec: 'tests/firebase-emulator-user-comments.spec.mjs', grep: 'adds a comment reaction' },
  { spec: 'tests/firebase-emulator-user-comments.spec.mjs', grep: 'removes only the current user' },
  { spec: 'tests/firebase-emulator-comment-replies-v215.spec.mjs' },
  { spec: 'tests/firebase-emulator-comment-notifications-v235.spec.mjs' },
  { spec: 'tests/firebase-emulator-schedule-copy-v225.spec.mjs' },
  { spec: 'tests/firebase-emulator-bulk-actions-v243.spec.mjs', grep: 'remote non-delete bulk commits atomically' },
  { spec: 'tests/firebase-emulator-bulk-actions-v243.spec.mjs', grep: 'remote bulk complete preserves recurring-child semantics' },
  { spec: 'tests/firebase-emulator-bulk-actions-v243.spec.mjs', grep: 'remote bulk delete delegates to canonical cleanup' },
  { spec: 'tests/firebase-emulator-bulk-actions-v243.spec.mjs', grep: 'reassigned knowledge is preserved' },
  { spec: 'tests/firebase-emulator-task-import-v686.spec.mjs' },
  { spec: 'tests/firebase-emulator-intake.spec.mjs' },
  { spec: 'tests/firebase-emulator-task-input-v691.spec.mjs' },
  { spec: 'tests/firebase-emulator-find-overview-v693.spec.mjs' },
  { spec: 'tests/firebase-emulator-project-planning-v694.spec.mjs' },
  { spec: 'tests/firebase-emulator-project-schedule-v695.spec.mjs' },
  { spec: 'tests/firebase-emulator-work-logs-v696.spec.mjs' },
  { spec: 'tests/firebase-emulator-project-copy-v696.spec.mjs' },
  { spec: 'tests/firebase-emulator-documents-v697.spec.mjs' },
  { spec: 'tests/firebase-emulator-files-v698.spec.mjs' },
  { spec: 'tests/firebase-emulator-push-v701.spec.mjs' },
  { spec: 'tests/firebase-emulator-invite-v703.spec.mjs' },
  { spec: 'tests/firebase-emulator-private-project-v705.spec.mjs' },
  { spec: 'tests/firebase-emulator-contributor-v706.spec.mjs' },
  { spec: 'tests/firebase-emulator-audit-v707.spec.mjs' },
  { spec: 'tests/firebase-emulator-trash-v708.spec.mjs' },
  { spec: 'tests/firebase-emulator-backup-v709.spec.mjs' },
  { spec: 'tests/firebase-emulator-company-v800.spec.mjs' },
  { spec: 'tests/firebase-emulator-company-v802.spec.mjs' },
  { spec: 'tests/firebase-emulator-office-v810.spec.mjs' },
  { spec: 'tests/firebase-emulator-closing-v811.spec.mjs' },
  { spec: 'tests/firebase-emulator-logins-v812.spec.mjs' },
  { spec: 'tests/firebase-emulator-second-factor-v812.spec.mjs' },
  { spec: 'tests/firebase-emulator-people-v808.spec.mjs' },
  { spec: 'tests/firebase-emulator-routine-v810.spec.mjs' },
];

for (const testCase of cases) {
  const status = runCase(testCase);
  if (status !== 0) process.exit(status);
}

process.exit(0);
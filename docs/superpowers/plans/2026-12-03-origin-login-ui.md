# Origin Login UI Implementation Plan

**Goal:** Improve the isolated login presentation and password handling while retaining the existing sign-in, switch, session and logout behavior.

**Architecture:** Revise the existing loopback preview HTML/CSS/client directly. Use Origin-inspired blue ink and accent, a compact two-column desktop layout, single-column mobile layout, native accessible controls, and the existing status regions. No new public login or SDK integration in this task.

**Tech Stack:** HTML, CSS, browser JavaScript, Chromium Playwright.

**Spec:** docs/superpowers/specs/2026-12-02-origin-account-auth-design.md

## Constraints and choices
- Keep existing IDs, demo accounts, local-only marker, CSP and API contracts; never imply a reset email or remember-session control works before SDK integration.
- Password visibility is off initially; explicit toggle is keyboard operable, resets on credential submission, account change, cancellation, session lock and page concealment. Keep masked value clearing behavior, do not log credentials.
- Preserve existing draft/identity rules and old browser tests. Improve visible status and focus without changing authentication decisions. No production changes, no new external assets, no deployment.

## Verification and implementation (2026-12-03)
- [x] Baseline source blob hashes verified against ee57b1b8b519f36217f29e7ca883f2831bf6f65f: HTML b8fb0d7ddd6a934c2170db2990548a606fcd7643, CSS 8f73b11750bf287e7836a2becf96638e8c0a56de, JS 24dea80d7dc274c7cb706da816eaa13812cb533f.
- [x] Local in-memory Chromium document with original HTML/CSS/JS, mock API responses and origin-specific broadcast disabled. RED: four expected failures (password toggle, account change, blur, switch guidance/cancel focus); four behavior regressions passed. One additional screenshot test did not capture in RED. GREEN final 9/9 including eight behavioral tests and one actual screenshot capture test. Desktop 1280, mobile 390, narrow 320; no horizontal overflow; 44px minimum action controls in local tests. Verified normal and rejected login, dirty draft confirmation, account switching, logout, revocation and offline recovery against simulated API state. Visually inspected desktop and mobile images, improved Japanese line wrapping and reran tests. Node syntax check on final client.js passed.
- [x] Revise existing preview assets only. Explicit password toggle with aria-pressed, clear and remask on submission/account changes/cancel/lock, mask on blur/pagehide/hidden, switch guidance and focus restoration, readable Origin palette and responsive arrangement. Current session card emphasizes identity and role. Authentication contracts and prior test selectors preserved. No fake password reset or persistence controls.
- [x] Add four equivalent tests to existing tests/staged-auth-ui-v580.spec.mjs. New repository Playwright suite is pending CI; no claim of running the actual repository suite locally.
- [x] Previous CI run 47020896060: all nine component jobs and final regression gate passed. New source blobs match the exact locally tested HTML/CSS/client SHA.
- [ ] Local git ls-remote failed DNS; local HTTP server started but Chromium navigation to localhost and synthetic URL was blocked by administrator policy. In-memory browser tests therefore do not prove real URL/CSP/cookie/BroadcastChannel behavior. Full npm test failed ENOENT package.json in the partial checkout. Independent reviewer unavailable. Full CI, real emulator and actual PC/iPhone testing remain required.

## Next gates
- Use formal browser SDK session controller in a separately isolated integration, not the preview's cookie-based synthetic flow. Implement email/password entry, verification and reset, session persistence and opt-in personal-device persistence, with actual Auth contract tests. Do not expose self-registration or a fake reset action.
- Durable logout-pending lock across reloads/tabs; session projection uses UID rather than display-name comparison. The existing demo failure/retry behavior is not a production logout guarantee.
- Continue actual suspension and reactivation boundary, attachment/record-origin write fences, board save/read coverage (including sticky notes), verified person mappings, migration/restore, legacy shutdown, real Rules export and review. No live Auth, Firebase, Supabase or site deployment. Production remains NO_GO.

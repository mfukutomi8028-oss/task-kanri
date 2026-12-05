# Origin authenticated task detail editor checkpoint

Baseline aee14cb019ec3a5849e93aa77ec492bd9602730e, Draft #1066. Production NO_GO.

- Connect the seven scalar fields to the existing isolated formal task editor, only for a projected reviewed ordinary task and an authenticated editor/admin. The existing schedule-options callback supplies exact reviewed choices; original legacy assignments remain selectable unchanged. If choices cannot be verified, no detailed or title-only fallback save is allowed from that editor.
- Reuse the existing task-edit route, optimistic revision, generation fence, saved ACK and same-request-ID retry. Freeze the complete seven-field payload at first submission. Do not modify status, recurrence, tags, checklist, comments or history.
- Remove detail controls during transient authorization/board refresh and restore the same-scope draft; clear all detail values on role/account loss, capability disappearance or disposal. A newer record revision blocks an unsent edit. An uncertain write remains historical and requires explicit same-ID retry while the capability remains available.
- The loopback asset allowlist includes the two browser-safe modules; the loopback service still does not advertise extended detail projection. The public main app and production configuration are unchanged.
- New focused helper tests ran under Node v22.16.0: initial 0/5 (missing exports), after implementation 5/5. Helper syntax checked; uploaded helper and test blobs match local hashes. The existing wire dependency was manually copied from the connector's text response for the focused local test; its exact repository bytes were not independently verified. Full checkout fails DNS (Could not resolve host: github.com). The actual UI integration, browser fixtures, HTTP/RTDB and independent review are unexecuted. New browser fixture scenarios prepared for save/readback, missing choices, recheck/account switch and exact retry; asset allowlist test extended but not run.
- No regression test, GitHub Actions dispatch, billing, production data access, migration, Rules change or main merge.

Next: standalone task creation using the reviewed composite creation model; then tags/checklist and other task feature parity. The current integration is a candidate within the isolated formal UI, not a production release.

# Origin authenticated ordinary task detail fields

Baseline: 268a4a1ff4bcac06479d989254b24bc7f26c3f53; Draft #1066; Production NO_GO.

This checkpoint extends the existing task edit planner, not a deployed writer. Seven scalar fields (assignee, category, priority, requester, dueDate, dueTime, pinned) are accepted only as an exact validated command. Reuse reviewed assignment choices, reject missing/invalid legacy fields and recurrence links, preserve the V578 command and digest, use a distinct detailed edit digest in the existing ledger, and retain comments/history/status/checklist/tags/unknown fields. Replay checks the persisted values when the task is still on the recorded revision. No public UI or service routes are changed by this initial checkpoint.

Verification: new wire/projection/assignment tests RED 0/4, GREEN 4/4; helper syntax checked, tested blob SHA ba8884dc7f67650337ab980c6948e81383c25533 and test SHA 367a7773dc67537d0f0a2470ad1724bea607ef09. Planner tests prepared but not executed: full checkout failed (Could not resolve host: github.com). Existing regression and Actions not run. Independent review pending. No production access, data migration, billing, Rules change or main merge.

Next: add the production-only opt-in read projection and mutation dispatch, then connect the current authenticated editor. Standalone creation, tags, checklist and recurring task operations are separate work. Do not treat this isolated planner as release-ready.

## Production transport and HTTP candidate

Extended the existing board read projection, browser wire validation and task-edit dispatch with a trusted enableBoardTaskDetails flag, off by default and dependent on reads, writes and reviews. Details are projected only for editors/admins with a reviewed ordinary task, without filling in missing legacy fields. Existing V578 commands/receipts and preview behavior are unchanged. Extended writes are sent through the existing approval check and atomic room transaction with exact committed-room evidence. No new deployed route or public UI change.

Prepared a synthetic transport/HTTP integration fixture covering opt-in read/save, historical replay, viewer denial and disabled flag. It and the planner tests have not been executed because the checkout is unavailable. The wire helper's four focused tests are the only newly executed tests in this checkpoint. Regression/Actions, independent review and real Firebase verification remain pending. Production NO_GO.

Next: connect the seven fields to the authenticated task editor using reviewed assignment choices; then complete standalone task creation, tags/checklist and other feature parity. Never infer missing legacy values or allow the public legacy writer as a fallback.

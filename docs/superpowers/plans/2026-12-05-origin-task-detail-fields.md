# Origin authenticated ordinary task detail fields

Baseline: 268a4a1ff4bcac06479d989254b24bc7f26c3f53; Draft #1066; Production NO_GO.

This checkpoint extends the existing task edit planner, not a deployed writer. Seven scalar fields (assignee, category, priority, requester, dueDate, dueTime, pinned) are accepted only as an exact validated command. Reuse reviewed assignment choices, reject missing/invalid legacy fields and recurrence links, preserve the V578 command and digest, use a distinct detailed edit digest in the existing ledger, and retain comments/history/status/checklist/tags/unknown fields. Replay checks the persisted values when the task is still on the recorded revision. No public UI or service routes are changed by this initial checkpoint.

Verification: new wire/projection/assignment tests RED 0/4, GREEN 4/4; helper syntax checked, tested blob SHA ba8884dc7f67650337ab980c6948e81383c25533 and test SHA 367a7773dc67537d0f0a2470ad1724bea607ef09. Planner tests prepared but not executed: full checkout failed (Could not resolve host: github.com). Existing regression and Actions not run. Independent review pending. No production access, data migration, billing, Rules change or main merge.

Next: add the production-only opt-in read projection and mutation dispatch, then connect the current authenticated editor. Standalone creation, tags, checklist and recurring task operations are separate work. Do not treat this isolated planner as release-ready.

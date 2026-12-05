# Origin detailed standalone task creation

Baseline cf2cbde194d739de88b0eb6c1f8d1cbbbb7689ba; draft #1066; production NO_GO.

Existing task-lifecycle create command stays valid. With the existing explicit production enableBoardTaskDetails switch (off by default), a separate exact create shape {kind,requestId,values} accepts the same ordinary task fields as the schedule-derived creation model. The legacy preview writer and validator reject this shape. The server reuses the existing task constructor, scoped deterministic ID, ledger, reviewed assignment options, approved identity, room transaction, exact commit evidence and ACK. Canonical digest distinguishes detailed from old create requests. Empty tags/checklist are omitted on detailed create, matching Firebase RTDB empty-collection elision; nonempty values and deterministic checklist IDs are stored. Existing schedule composite validation is extracted into the browser-safe shared module without changing field order, accepted default states or normalization. Recurrence is explicitly none; initial completed/custom status and new fields are excluded.

Verification: new dependency-free field/prepare tests 0/5 before implementation, 5/5 afterward (Node v22.16.0); syntax check passed; Git blobs match locally tested hashes. Planner and transport/HTTP integration are unexecuted; full checkout fails DNS (Could not resolve host: github.com). No regression/Actions, real Firebase operations, production deployment or main merge. Independent review pending.

Next connect the isolated formal editor to the advertised taskCreationDetailsAvailable flag. Maintain old behavior for disabled feature and no fallback on failed reviewed options. Existing task tag/checklist editing and recurrence remain separate work.

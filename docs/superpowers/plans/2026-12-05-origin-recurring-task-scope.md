# Recurring task authenticated parity — next design checkpoint

Current staged planners intentionally require isExplicitNonrecurringTask and reject both outgoing and incoming recurrence links. Do not remove this guard globally to enable recurring task mutations.

Next steps:
- Inventory recurrence-series-v354.js, task-recurrence-termination tests, reservation-v657 and recurring-delete-v658 behavior. Confirm current recurrence rule schema, seriesId/parent/next links, completion and future-start reservation behavior, and legacy records.
- Define isolated recurrence-aware read projection and separate explicit recurrence commands. Preserve existing nonrecurring planner contracts. Design same-room, revision-bound, atomic writes with operation receipts and deterministic next occurrence, and ensure every affected series member and dependent reference is included in deletion review.
- Verify user-facing single/this-and-following/all deletion semantics and recurrence end conditions; preserve the approved future-start reservation behavior. Use synthetic fixtures only. Do not enable production until migration and integrated security checks are reviewed.

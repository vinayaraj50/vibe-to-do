# Vibe-To-Do - App Identity

## 1. Purpose
- Provide an offline interface to create, track, review, and close development tasks handled by multiple AIs in the same project.

## 2. Runtime Model
- Runs as a local HTML app: `vibe-to-do.html`.
- No server runtime and no cloud/database dependency.
- UI actions must read/write project files directly.
- Persistent state must exist as real files in the repository.
- Browser-only persistence (`localStorage`, `sessionStorage`, IndexedDB, hidden cache) is not allowed as a source of truth.

## 3. Layout Contract
- Two-pane layout with a draggable vertical divider.
- Left pane: Human Task List.
- Right pane: AI Swarm Feed (communication-first, read-only visualization).

## 4. Left Pane: Human Task List
### Tabs
- `Active`
- `Completed`

### Task States
| State | Set By |
|---|---|
| Open | Human |
| For Review | AI |
| Complete | Human |

- AI submits by setting `For Review`.
- Only human can set `Complete`.
- `For Review` tasks must be clearly highlighted.
- AI may set `For Review` only when no other AI contributor on that task is still `in_progress`.

### Task Creation
- Input auto-expands to fit long content.
- Must support direct paste (`Ctrl+V`).
- If pasted content contains an image:
  - Save image as a project file.
  - Render an attachment thumbnail in the composer/task UI (no raw markdown-only preview).
  - Provide a per-thumbnail close/remove control before submission.

### Task Display
- Show first two lines by default.
- Provide per-task expand/collapse toggle.
- Render attachment thumbnails directly in task cards.
- Each attachment thumbnail must include a close/remove button to remove that attachment from the task text.
- Task action menu (three-dot options) must always render above surrounding rows and remain fully clickable.
- Sort-by control must support both chronological/text modes and workflow-status modes so `for_review`, active/open, suspended (`OFF`), and completed tasks can be ordered predictably.
- Active Tasks and Swarm Feed panes must preserve user scroll position during refresh/rerender cycles.
- Swarm Feed auto-follow to newest entries is allowed only when the user is already near the bottom.
- Each task card must expose an explicit in-app `ON/OFF` toggle that maps directly to active/suspended state.
- Active task cards must support swipe gestures: right swipe completes task, left swipe queues delete with 15-second undo.
- AI-injected automation placeholder tasks must not appear in Active; they must be auto-routed to `For Review`.
- Periodic server refresh must never overwrite a newer local task status/state with an older remote snapshot.
- Markdown image attachments must render as inline thumbnails in task cards.
- Inline attachment thumbnails must expose close/remove controls.
- Task action menus (3-dot options) must render above neighboring task cards and remain fully clickable.

### Deletion
- Active tasks: delete with 15-second undo.
- Completed tasks: allow permanent batch delete.
- **Soft Delete Standard**: To prevent "resurrection" of deleted tasks during offline sync cycles, deletions must use the "Soft Delete" pattern. Tasks are marked with `deleted: true` and an updated timestamp instead of being immediately removed from the file.
- Once a task is marked `deleted: true`, stale remote refresh snapshots must not resurrect it in Active/Completed views.
- **Undo Logic**: Deletion undo is implemented by toggling the `deleted` flag back to `false` or `undefined`.

### AI Note Field
- AI must include a short note (5-20 words) when submitting for review.
- When a human revokes `For Review`, the UI must offer an optional admin comment field.
- If provided, the admin revoke comment must be stored in task metadata/thread and shown with the AI note so the next AI sees both contexts.
- AI completion handoff must include a plain-language confirmation message once no pending claimable tasks remain.
- Human can move task back to `Active` if rework is needed.

### Backup and Restore
- Manual backup for all tasks + attachments.
- Restore fully replaces current task data.

## 5. Right Pane: AI Swarm Feed (Read-Only)
- Must render human-readable items only (never raw JSON).
- Data inputs:
  - `vibe-tasks.json`
  - `.agent/swarm/swarm-queue.json`
  - `.agent/swarm/agent-capabilities.json`

### Display Fields
- AI thread message preview from `task.aiThread` (primary feed content)
- AI author/agent id for each message
- Message event/status (`claimed`, `plan_review_request`, `plan_reviewed`, `runtime_verification`, `peer_confirmation`, `review`, etc.)
- Task context reference (`task.id`) for each communication item
- Fallback signal cards when no AI communication exists: queue task state and online/stale agent presence labels

### Behavior
- Read-only: no edits from this pane.
- Must stay synchronized with file contents.
- Task actions in the left pane (status/review/delete/swipe cues) must be in-app UI controls, not browser popup dialogs (`alert`/`prompt`/`confirm`).

## 6. Canonical Data Model
### 6.1 Canonical Files
| File | Purpose | Owner |
|---|---|---|
| `vibe-tasks.json` | Canonical task state for left pane + AI collaboration metadata | Human + AI (state limits apply) |
| `.agent/swarm/swarm-queue.json` | Swarm queue + assignment state for read-only visualization | Swarm tooling |
| `.agent/swarm/agent-capabilities.json` | AI capability registry and presence metadata | Swarm tooling |
| `.attachments/vibe-to-do/` | Task attachment binaries (images/files) referenced by tasks | Human + AI |

### 6.2 `vibe-tasks.json` Minimum Schema
- Root required keys:
  - `version` (string)
  - `exportedAt` (ISO datetime string)
  - `tasks` (array)
- Task required keys:
  - `id` (string, unique)
  - `text` (string)
  - `status` (enum: `open` | `for_review` | `complete`)
  - `createdAt` (ISO datetime string)
  - `updatedAt` (ISO datetime string)
- Task optional keys:
  - `deleted` (boolean, indicates soft-deletion)
  - `aiComment` (string, 5-20 words when AI submits review)
  - `adminComment` (string, latest optional human revoke-review note)
  - `reviewComments` (array of `{ actor, event, message, at }`)
  - `reviewValidation` (`{ version, method, taskId, validatedBy, validatedAt, summaryHash, verificationEvidence? }`)
  - `peerReviewConfirmation` (`{ version, confirmedBy, confirmedFor, confirmedAt, evidence, note?, onlineAgentCountAtConfirmation }`)
  - `reviewValidationFailure` (`{ at, reasons[] }` when governance blocks invalid review handoff)
  - `attachments` (array of `{ id, path, type, name, sizeBytes }`)
  - `swarm_intel.planReview` (`{ required, route, state, currentVersion, requestedBy, reviewerAgent, requestTaskId, reviewedTaskId, approvedVersion, approvedBy, approvedAt, lockedToAgent, ... }`)
  - `taskLane`, `instructionFiles`, `runtimeRequirements`, `runtimeVerifierAgent`, `aiContributions`, `aiCoordination`, `swarm_intel`, `aiThread`, `previousStatus`

### 6.3 `swarm-queue.json` Minimum Schema
- Root required keys:
  - `updated_at` (ISO datetime string or `null`)
  - `tasks` (array)
- Queue task recommended keys:
  - `id` (string, unique subtask id)
  - `title` or `taskText` (string)
  - `status` (enum such as `queued`, `claimed`, `in_progress`, `review`, `blocked`)
  - `assignedAgent` (string or `null`)
  - `taskType` (enum such as `execution`, `review-implementation-plan`, `reviewed-implementation-plan`)
  - `parentTaskId` (string for plan-review subtasks)
  - `planVersion` (string like `p1`, `p2`)
  - `route` (`debug` | `new_feature` | `automated_tests` | `others`)
  - `reviewerAgent` (string or `null`)
  - `planSummary` / `reviewSummary` (string for plan-review subtasks)
  - `recommendation` (`approve` | `approve_with_changes` | `reject`)
  - `updatedAt` (ISO datetime string)

### 6.4 `agent-capabilities.json` Minimum Schema
- Root required keys:
  - `version` (string)
  - `updatedAt` (ISO datetime string or `null`)
  - `agents` (object map)
- Agent entry recommended keys:
  - `capabilities` (string[])
  - `online` (boolean)
  - `ttlSeconds` (number)
  - `joinedAt`, `lastSeenAt`, `updatedAt` (ISO datetime strings)

## 7. State Transition Matrix
| From | To | Allowed By | Notes |
|---|---|---|---|
| `open` | `for_review` | AI, Human | Standard "work submitted" transition |
| `for_review` | `open` | Human only | Rework requested |
| `for_review` | `complete` | Human only | Final acceptance |
| `open` | `complete` | Human only | Allowed for direct manual closure |
| `complete` | `open` | Human only | Reopen if regression found |

### Forbidden Transitions
- AI must never set `complete`.
- AI must never hard-delete tasks.
- AI must never move a task to `for_review` while another AI on the same task remains `in_progress`.
- AI must never start implementation for `debug`/`new_feature`/`automated_tests` without a corresponding `reviewed-implementation-plan` subtask for the current plan version.
- If implementation deviates from reviewed plan, AI must pause implementation and open a new `review-implementation-plan` cycle before continuing.
- While `swarm_intel.planReview.lockedToAgent` is set, non-owner AI must not claim that parent task.
- For runtime-required tasks (`browser_runtime` / UI-console verification), only `antigravity` may record runtime verification evidence and submit `for_review`; other AIs must hand off.
- Runtime verification evidence must include labeled `URL`, `ARTIFACT`, and one runtime context field (`CONSOLE`, `NETWORK`, `DOM`, `SELECTOR`, `ERROR`, or `RESULT`).
- Runtime verification `ARTIFACT` must reference an existing local artifact file path (`.png`, `.har`, `.log`, `.json`, or `.txt`).
- AI `for_review` transitions are valid only with a `reviewValidation` stamp produced by the protocol gate (`vibe:mark-review`), except `auto_placeholder_route` and human UI submit routes.
- For runtime/high-risk tasks, if an eligible second AI is online, AI review handoff requires peer confirmation (`peer-confirm`) by a different AI before `mark-review`.
- Any actor must not bypass states by writing undeclared status values.

## 8. Governance Law
- AI agents are forbidden from deleting tasks.
- AI agents can move tasks only to `For Review`.
- `Complete` and permanent deletion are human-only actions.
- For implementation tasks, AI must complete the plan-review subtask cycle (`review-implementation-plan` -> `reviewed-implementation-plan`) before code edits.
- Plan-review cycle is command-gated through `plan-review-request`, `plan-review-submit`, and `plan-review-accept`; direct queue edits are invalid.
- Runtime verification ownership is reserved to `antigravity` for runtime-required tasks; without `antigravity` runtime evidence, `for_review` is invalid.

## 9. Ownership and Change Control
- Product owner: Vinay.
- Technical stewards: maintainers of `vibe-to-do.html` and swarm tooling.
- Change policy:
  - Any behavior/schema change must update this file and `PROJECT-meta.json` in the same change set.
  - If a change modifies status semantics, update the State Transition Matrix before implementation merge.
  - If a change adds/removes task or swarm fields, update the Canonical Data Model section before implementation merge.

## 10. Canonical Priority
- If any other file conflicts with Vibe-To-Do behavior, this document is the source of truth.

## 11. Parallel Edit Safety (vibe-to-do.html)
- Required workflow for AI edits to `vibe-to-do.html`:
  1. `node scripts/vibe-html-safe-edit.js begin --agent <agent-id>`
  2. Apply HTML changes
  3. `node scripts/vibe-html-safe-edit.js end --agent <agent-id>`
- Locking scope must remain HTML-only (`vibe-to-do.html`) so queue operations are never blocked.
- Queue files (`vibe-tasks.json`, `swarm-queue.json`, `agent-capabilities.json`) must be validated as parseable JSON before ending the session.
- Queue drift during the session is allowed and expected under parallel AI work; edits must preserve it, not overwrite it.

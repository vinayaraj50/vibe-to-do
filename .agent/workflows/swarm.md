---
description: Swarm execution workflow for Vibe Todo tasks. Claim one task, route to protocol, execute, mark review, and continue until no pending work remains.
---

# Swarm Workflow (Canonical)

Use this file as the source of truth for swarm execution.
`.agent/instructions/SWARM_INSTRUCTIONS.md` is deprecated and removed; all protocol references must point here.

## 0. Context & Branch Verification (Mandatory)
1. **Branch Check:** Identify the correct feature branch from the task ID or description.
2. **Strict Isolation:** Do NOT work in `main` or incorrect feature branches.
3. **Action:** Run `git checkout <feature-branch>` if it exists, or `git checkout -b <feature-branch>` if it's a new feature.
4. **Verification:** Run `git status` to confirm the branch is correct before proceeding.

## 1. Start In Vibe Tasks (Mandatory)
1. Run `npm run vibe:check -- --agent <agent-id>`.
2. Run `npm run vibe:claim-next -- --agent <agent-id>`.
3. If no claimable Vibe task exists, `vibe:claim-next` must auto-check `swarm-queue`.
4. If both are unavailable, `vibe:claim-next` auto-falls back to Beads (`bd next`, `bd claim`) when `bd` exists.

`check` alone is not completion. Do not stop after listing tasks.

## 2. Route Before Execution (Mandatory)
Map the claimed task to one route:
- `debug` -> `.agent/instructions/debug-protocol.json` and `.agent/workflows/swarm-debug-flow.md`
- `new_feature` -> `.agent/instructions/new-feature-protocol.json`, `.agent/instructions/new-feature-protocol-flow.md`, and `.agent/workflows/swarm-new-feature-flow.md`
- `automated_tests` -> `.agent/instructions/automated_tests_rule.json` and `.agent/workflows/swarm-automated-tests-flow.md`
- `others` -> deterministic minimum path, no hallucination

## 2.5 Proven OSS Baseline Gate (Mandatory for debug/new_feature/automated_tests)
Before implementation or new test creation, perform this exact loop:
1. Find top 5 popular, active, well-maintained open-source projects (2026) implementing the same feature/bug/test pattern.
2. Read the relevant source code paths (not just blog posts/readmes) and extract the most suitable implementation pattern.
3. Compare that pattern against the current project implementation.
4. If local behavior differs intentionally, adjust search terms and repeat until a truly comparable pattern is found.
5. If local behavior is not intentional and upstream code can be reused with project-specific adaptation, apply that code path (minimal adjustments only).
6. Record the chosen projects and file references in task evidence/review summary.

## 2.6 Peer Plan Review Gate (Mandatory Before Coding)
For `debug`, `new_feature`, and `automated_tests` routes, code edits are blocked until plan review is complete.

1. Draft implementation plan `P<n>` in compact form (context-window safe):
   ```text
   PLAN_V1
   Goal: <one line>
   Route: <debug|new_feature|automated_tests>
   Steps: <1-3 short bullets>
   Files: <paths, max 5>
   Verify: <real command>
   Risks: <max 2 bullets>
   ```
2. Request review and auto-create the swarm review task:
   `npm run vibe:plan-review-request -- --task <parent-task-id> --agent <owner-agent-id> --reviewer <reviewer-agent-id> --plan "<PLAN_V1 ...>" --plan-version p<n>`
3. Reviewer selection priority:
   - `antigravity` owner -> `codex` reviewer (when online)
   - `codex` owner -> `antigravity` reviewer (when online)
   - fallback -> any eligible different AI
4. Owner task is auto-parked (`suspended`) with plan-review lock.
5. Owner immediately continues by claiming the next compatible task.
6. Reviewer claims assigned review task and must apply the routed protocol (`debug`/`new_feature`/`automated_tests`) while reviewing.
7. Reviewer output must include:
   - pros of current plan
   - cons/risks of current plan
   - concrete improvements
   - recommended revised plan `P<n>.reviewed`
   - compact format (max 12 lines):
     ```text
     PLAN_REVIEW_V1
     Pros: ...
     Cons: ...
     Improvements: ...
     Recommendation: approve | approve_with_changes | reject
     ```
8. Reviewer submits reviewed plan:
   `npm run vibe:plan-review-submit -- --task <parent-task-id> --agent <reviewer-agent-id> --for-agent <owner-agent-id> --review "<PLAN_REVIEW_V1 ...>" --plan-version p<n>`
9. Owner acknowledges reviewed plan (required by gate):
   `npm run vibe:plan-review-accept -- --task <parent-task-id> --agent <owner-agent-id> --decision approve|approve_with_changes|reject --notes "<accepted/rejected suggestions>" --plan-version p<n>`
10. If implementation needs deviation at any point, stop coding, create new `P<n+1>`, and repeat this gate before further edits.
11. `runtime-verify` and `mark-review` are hard-blocked by script until the gate state is `approved`.

## 3. Antigravity Preference
- If a task requires real browser/UI/console interaction, reserve it for `antigravity`.
- Non-antigravity agents must claim the next compatible task.
- Override only when explicitly required.

## 4. Route-Specific Flow (Use One)

```mermaid
flowchart TD
    A[claim-next] --> B[route task]
    B --> C[open route flow file]
    C --> D[execute route flow]
    D --> E[runtime-verify/peer-confirm if required]
    E --> F[mark-review]
    F --> G[claim-next]
```

1. Hold at most one `in_progress` execution task per AI.
2. Open only the relevant route flow file:
   - `debug` -> `.agent/workflows/swarm-debug-flow.md`
   - `new_feature` -> `.agent/workflows/swarm-new-feature-flow.md`
   - `automated_tests` -> `.agent/workflows/swarm-automated-tests-flow.md`
3. Never start code edits before owner-approved reviewed plan exists for current `P<n>`.
4. If any mid-implementation deviation appears, re-run full plan-review gate.
5. Stop only when no pending claimable tasks remain.

## 4.5 Execution Guardrails
1. Run verification command via `mark-review --verify "<command>"`; weak/no-op commands are rejected.
2. For runtime-required tasks, record runtime evidence first:
   `npm run vibe:runtime-verify -- --task <task-id> --agent <agent-id> --verify "<browser command>" --evidence "URL: ... ARTIFACT: ... CONSOLE|NETWORK: ..."`
3. If an eligible second AI is online, require peer confirmation before review:
   `node scripts/vibe-task-ops.js peer-confirm --task <task-id> --agent <peer-agent-id> --for-agent <owner-agent-id> --evidence "<peer validation evidence>"`
4. Mark task as review:
   `npm run vibe:mark-review -- --task <task-id> --agent <agent-id> --verify "<command>" --summary "<evidence>"`
5. Immediately claim next task:
   `npm run vibe:claim-next -- --agent <agent-id>`

## 4.6 Hard Gates (Script-Enforced)
1. `runtime-verify` and `mark-review` fail for `debug/new_feature/automated_tests` until plan-review state is `approved`.
2. Plan-review lock blocks non-owner claim on parent task after reviewed-plan handoff.
3. Plan-review commands are the only valid path:
   - `plan-review-request`
   - `plan-review-submit`
   - `plan-review-accept`

## 5. Safety Rules
- Never steal tasks already in progress by another AI.
- AI max status is `review`; human is final gate for `completed`.
- No bypass: implementation without reviewed plan is invalid work.
- If blocked, post evidence and blocker details to `aiThread`/swarm chat.

## 6. Persistence Guard (Mandatory)
- **Non-Stop Execution:** AI agents are forbidden from stopping until both the Vibe Todo list AND the Swarm Queue are completely empty or in `review` status.
- **Chain Claiming:** After marking a task as `review`, the agent MUST immediately run `vibe:claim-next`.
- **Termination Condition:** An agent may only exit the work loop if `vibe:check` returns ZERO pending/claimable tasks across all queues.

# Swarm Workspace

This folder is the shared, efficiency-optimized coordination environment for AI swarm work.

## Purpose
- Keep swarm planning, task splitting, handoffs, and reports inside the project.
- Avoid exposing AI orchestration controls in the admin human UI.
- Canonical execution workflow: `.agent/workflows/swarm.md`.

## Core Files
- `swarm-config.json`: deterministic rules for splitting, assignment, and reporting.
- `agent-capabilities.json`: live capability/presence registry used for compatibility-aware claim routing.
- `swarm-intel.json`: shared cross-AI context snapshots.
- `swarm-queue.json`: active queue of swarm tasks/subtasks.
- `handoff-template.md`: standard handoff format between AIs.
- `report-template.md`: standard contributor completion report format.

## Mandatory Routing Step
- After claiming a task, every AI must route to one protocol before setup/execution:
- `debug` -> `debug-protocol.json`
- `new_feature` -> `new-feature-protocol.json` (+ `new-feature-protocol-flow.md`)
- `automated_tests` -> `automated_tests_rule.json`
- `others` -> deterministic minimum path, no hallucination
- This routing contract is defined in `swarm-config.json` (`task_protocol_routing`).

## Vibe Task Commands (Primary UX)
- `check vibe tasks` -> `npm run vibe:check -- --agent <agent-id>`
- Claim next pending task -> `npm run vibe:claim-next -- --agent <agent-id>` (auto checks `swarm-queue` if no claimable Vibe task)
- Optional wait mode for standby agents -> `npm run vibe:claim-next -- --agent <agent-id> --wait-seconds 300`
- Presence/capability heartbeat -> `node scripts/vibe-task-ops.js agent-presence --agent <agent-id> --status online --capabilities "<csv>"`
- Move task to review with evidence -> `npm run vibe:mark-review -- --task <task-id> --agent <agent-id> --summary "<evidence summary>"`
- Loop rule: claim one pending task, execute, mark review, then claim next until queue is empty.
- Capability-first routing: UI/browser/console-heavy tasks require `browser_runtime`; agents without that capability skip and take next compatible task.
- If no claimable task in `vibe_todos`, AI must attempt `swarm-queue` contribution before Beads fallback.

## Guardrails
- Human admin creates tasks in Vibe Todo in plain language.
- AIs may only move task state to `review` to request human validation.
- Human decides correctness and marks completion after testing.

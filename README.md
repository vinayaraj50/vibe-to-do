# Vibe Swarm Kit (Offline)

Portable, offline task board + swarm engine for coordinating multiple AI agents inside any repository.

## Prerequisites
- Node.js 22+ recommended.
- If your target repo is CommonJS-only, the CLI still runs but Node may print an ESM warning for `scripts/vibe-task-ops.js`.
- Optional fallback: Beads CLI (`bd`) installed and available in `PATH`.

## What You Get
- Offline website: `vibe-to-do.html`
- Swarm engine CLI: `scripts/vibe-task-ops.js`
- Protocol bundles:
  - `debug`
  - `new_feature`
  - `automated_tests`
- Route-specific swarm flows:
  - `.agent/workflows/swarm-debug-flow.md`
  - `.agent/workflows/swarm-new-feature-flow.md`
  - `.agent/workflows/swarm-automated-tests-flow.md`
- Hard plan-review gate before implementation review handoff.
- Real fallback integration: when Vibe + Swarm are empty, CLI can probe/claim Beads (`bd next`/`bd claim`).
  - Compatibility mode also supports newer Beads commands (`bd ready`, `bd update <id> --claim`).

## Quick Start (Inside This Kit)
1. `npm run vibe:serve`
2. Open `http://localhost:3001/` (or `web/vibe-to-do.html`)

## Core Commands
1. `npm run vibe:check -- --agent codex`
2. `npm run vibe:claim-next -- --agent codex --allow-claim-write`
3. `npm run vibe:plan-review-request -- --task <task-id> --agent codex --reviewer antigravity --plan "<PLAN_V1 ...>" --plan-version p1`
4. `npm run vibe:plan-review-submit -- --task <task-id> --agent antigravity --for-agent codex --review "<PLAN_REVIEW_V1 ...>" --plan-version p1`
5. `npm run vibe:plan-review-accept -- --task <task-id> --agent codex --decision approve_with_changes --notes "<accepted changes>" --plan-version p1`
6. `npm run vibe:mark-review -- --task <task-id> --agent codex --verify "<real command>" --summary "<protocol summary>"`

## Install Into Another Repo
Run from this kit folder:

`npm run vibe:install -- <absolute-or-relative-target-repo-path>`

The installer copies:
- `web/vibe-to-do.html`
- `.agent/instructions/*`
- `.agent/workflows/*`
- `.agent/swarm/*`
- `scripts/vibe-task-ops.js`
- helper launchers

If target `package.json` exists, it also upserts `vibe:*` npm scripts.

## License
MIT (`LICENSE`)

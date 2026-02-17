---
description: Route-specific swarm flow for automated_tests tasks with mandatory plan-review loop.
---

# Swarm Automated Tests Flow

## Scope
- Use only for tasks routed to `automated_tests`.
- Primary protocol: `.agent/instructions/automated_tests_rule.json`

## Flow
```mermaid
flowchart TD
    A[claim-next automated_tests task] --> B[OSS baseline gate]
    B --> C[prepare PLAN_V1 p<n>]
    C --> D[plan-review-request]
    D --> E[reviewer runs automated_tests protocol review]
    E --> F[plan-review-submit]
    F --> G[owner plan-review-accept]
    G --> H[implement or update tests]
    H --> I[run test command]
    I --> J[peer-confirm if required]
    J --> K[mark-review]
```

## Required Commands
1. `npm run vibe:plan-review-request -- --task <task-id> --agent <owner-agent-id> --reviewer <reviewer-agent-id> --plan "<PLAN_V1 ...>" --plan-version p<n>`
2. `npm run vibe:plan-review-submit -- --task <task-id> --agent <reviewer-agent-id> --for-agent <owner-agent-id> --review "<PLAN_REVIEW_V1 ...>" --plan-version p<n>`
3. `npm run vibe:plan-review-accept -- --task <task-id> --agent <owner-agent-id> --decision approve|approve_with_changes|reject --notes "<accepted/rejected suggestions>" --plan-version p<n>`
4. `npm run vibe:mark-review -- --task <task-id> --agent <agent-id> --verify "<command>" --summary "<evidence>"`

## Hard Gate
- `runtime-verify` (if used) and `mark-review` fail until plan-review state is `approved`.

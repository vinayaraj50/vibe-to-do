---
description: Route-specific swarm flow for new_feature tasks with mandatory plan-review loop.
---

# Swarm New Feature Flow

## Scope
- Use only for tasks routed to `new_feature`.
- Primary protocols:
  - `.agent/instructions/new-feature-protocol.json`
  - `.agent/instructions/new-feature-protocol-flow.md`

## Flow
```mermaid
flowchart TD
    A[claim-next new_feature task] --> B[OSS baseline gate]
    B --> C[feature-precheck source-of-truth files]
    C --> D[prepare PLAN_V1 p<n>]
    D --> E[plan-review-request]
    E --> F[reviewer runs new_feature protocol review]
    F --> G[plan-review-submit]
    G --> H[owner plan-review-accept]
    H --> I[implement feature]
    I --> J[runtime-verify if required]
    J --> K[peer-confirm if required]
    K --> L[mark-review]
```

## Required Commands
1. `npm run vibe:feature-precheck -- --task <task-id> --agent <agent-id> --files "<csv source-of-truth files>"`
2. `npm run vibe:plan-review-request -- --task <task-id> --agent <owner-agent-id> --reviewer <reviewer-agent-id> --plan "<PLAN_V1 ...>" --plan-version p<n>`
3. `npm run vibe:plan-review-submit -- --task <task-id> --agent <reviewer-agent-id> --for-agent <owner-agent-id> --review "<PLAN_REVIEW_V1 ...>" --plan-version p<n>`
4. `npm run vibe:plan-review-accept -- --task <task-id> --agent <owner-agent-id> --decision approve|approve_with_changes|reject --notes "<accepted/rejected suggestions>" --plan-version p<n>`
5. `npm run vibe:runtime-verify -- --task <task-id> --agent <agent-id> --verify "<browser command>" --evidence "URL: ... ARTIFACT: ... CONSOLE|NETWORK: ..."` (only when runtime required)
6. `npm run vibe:mark-review -- --task <task-id> --agent <agent-id> --verify "<command>" --summary "<evidence>"`

## Hard Gate
- `runtime-verify` and `mark-review` fail until plan-review state is `approved`.

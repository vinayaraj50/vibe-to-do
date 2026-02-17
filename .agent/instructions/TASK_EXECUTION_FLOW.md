# AI Task Execution Flow (Vibe Todo + Swarm)

This is the canonical decision path for AI execution on every task.

## Scope
- Starts from a human request.
- Routes work through Vibe Todo lanes (`add_feature`, `debug`, `doubt`).
- Supports an explicit `automated_tests_rule.json` execution branch inside implementation work.
- Applies swarm split and queue rules when parallel work is worth it.
- Ends at `review` for human final validation.

## Team Work Area
- `.agent/swarm/swarm-config.json`
- `.agent/swarm/swarm-queue.json`
- `.agent/swarm/swarm-intel.json`

```mermaid
flowchart TB
    A["New task request from human"] --> B["Load active Vibe Todo context"]
    B --> B1{"Task already has lane/protocol mapping?"}
    B1 -->|Yes| F["Use existing routed protocol"]
    B1 -->|No| C{"Task type"}

    C -->|Implementation| D["Add feature / debug / automated tests"]
    C -->|Question / doubt / brainstorm| Q1["Read PROJECT-meta.json + app-identity + project structure"]

    D --> E{"Estimate > 1 minute AND parallel AI reduces total time?"}
    E -->|Yes| S1["Enter swarm mode: read workflows/swarm.md + swarm-config"]
    E -->|No| F

    S1 --> S2{"Open unassigned swarm subtask exists?"}
    S2 -->|Yes| S3["Claim subtask and start"]
    S2 -->|No| S4["Create subtasks per split rule and claim first"]
    S3 --> F
    S4 --> F

    F --> P{"Select protocol"}
    P --> P1["Debug -> debug-protocol.json"]
    P --> P2["New feature -> new-feature-protocol.json (+ new-feature-protocol-flow.md)"]
    P --> P3["Automated tests -> automated_tests_rule.json"]
    P --> P4["Others -> deterministic minimum path + report assumptions"]
    P1 --> O1["Run Proven OSS Baseline Gate (Top-5 source-code comparison loop)"]
    P2 --> O1
    P3 --> O1
    O1 --> E1["Implement fix/change with routed protocol"]

    P3 --> T1["Read prior AI outcomes before running new batch"]
    T1 --> T2["Run highest-value remaining batch only"]
    T2 --> T3["Share cross-useful findings to aiThread/swarm chat"]

    Q1 --> Q2["Identify concern area, inspect relevant code, search internet if needed"]
    Q2 --> Q3["Reply in layman terms with concrete next action"]

    P4 --> E1
    E1 --> E2["Run verification command (must pass): --verify <command>"]
    E2 --> B0{"Runtime/browser confirmation required?"}
    B0 -->|No| C1{"Eligible second AI online?"}
    B0 -->|Yes| B1["Run runtime-verify with structured evidence: URL + ARTIFACT + CONSOLE/NETWORK/DOM"]
    B1 --> C1
    C1 -->|No| R1["Update task evidence + aiContributions/aiThread"]
    C1 -->|Yes| C2["Second AI runs peer-confirm for task owner with concrete evidence"]
    C2 --> R1
    T3 --> R1
    Q3 --> R1

    R1 --> V{"Blocked by missing env/secrets/telemetry?"}
    V -->|Yes| V1["STOP with explicit reason"]
    V -->|No| Z1["Set task status to review (AI max status)"]
    Z1 --> Z2["Human validates and marks completed"]
```

## Deterministic Rules
- Do not skip Vibe Todo context check.
- Reuse existing task lane/protocol mapping when present; avoid re-routing unless context changed.
- Classify task type fast, then choose one primary protocol path.
- Use swarm only when both conditions are true: estimate > 1 minute and parallelism saves time.
- In swarm mode, check for open subtasks before creating new subtasks.
- Route real UI/browser/console tasks by required capability (for example `browser_runtime`) and keep non-capable agents on standby or next compatible work.
- Proven OSS Baseline Gate is mandatory for `debug`, `new_feature`, and `automated_tests`:
  find top 5 active OSS projects (2026), read relevant source code, compare with local implementation, verify whether differences are intentional, and if not intentional reuse upstream logic with minimal local adaptation.
- If the difference appears intentional, refine search terms and repeat the OSS comparison loop until a truly comparable baseline is found.
- Runtime evidence contract is mandatory:
  runtime/browser tasks must record `URL`, `ARTIFACT`, and one context label (`CONSOLE`, `NETWORK`, `DOM`, `SELECTOR`, `ERROR`, or `RESULT`) before review handoff.
- Runtime evidence must reference a real local artifact file path (`.png`, `.har`, `.log`, `.json`, `.txt`) that exists.
- Review commands must include `--verify "<command>"`; weak/no-op commands are rejected.
- For runtime/high-risk tasks, use strong verification commands (e2e/test/verify paths), not placeholder checks.
- Conditional 2-AI confirmation law:
  if an eligible second AI is online, review handoff requires `peer-confirm` by a different AI before `mark-review`.
- Never steal a subtask already `in_progress` by another AI.
- For `debug`, root-cause proof and validation evidence are mandatory.
- For `automated tests`, follow real-environment-first evidence rules from `automated_tests_rule.json`.
- For `automated tests`, consume prior AI outcomes first and publish cross-useful findings immediately.
- For full automated runs (`run all rules` / full suite), use the swarm protocol in `automated_tests_rule.json` and keep planner AI as an active contributor.
- For `others`, use deterministic minimum path and record assumptions.
- **Persistence Mode:** Agents MUST NOT exit until `vibe:check` confirms all Vibe and Swarm queues are cleared (no pending/claimable work).
- Review transitions must carry `reviewValidation` evidence metadata from approved gate paths (`mark-review`, `runtime-verify` + `mark-review`, or approved UI/system routes).
- AI can move status to `review` only. Human is final gate for `completed`.

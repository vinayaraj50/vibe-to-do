# New Feature Protocol Flow

Use this flow with `new-feature-protocol.json` to execute features with low ambiguity and low hallucination risk.

```mermaid
flowchart TB
    A["Start add_feature task"] --> B["Read Global Rules + app-identity + AGENTS.md"]
    B --> C{"Rules missing or conflicting?"}
    C -->|Yes| C1["STOP: INVALID_GLOBAL_RULES"]
    C -->|No| D["Translate user intent to concrete feature scope"]

    D --> E["Update identity contract before coding: purpose, owner, surfaces, data impact, security impact, observability, rollback"]
    E --> F{"Feature cannot be defined clearly?"}
    F -->|Yes| F1["STOP: FEATURE_NOT_STRUCTURALLY_DEFINED"]
    F -->|No| G["Pattern validation: find top-5 active OSS references on comparable stack and read source code"]

    G --> H{"Canonical pattern found?"}
    H -->|No| H1["STOP: no reliable ecosystem pattern"]
    H -->|Yes| H2{"Local difference intentional?"}
    H2 -->|Yes| H3["Adjust search terms and repeat OSS search loop"]
    H3 --> G
    H2 -->|No| I["Attempt adaptation to <=20% local modification or near-verbatim upstream adoption"]

    I --> J{"Adaptation <=20%?"}
    J -->|Yes| K["Proceed with implementation"]
    J -->|No| L["Retry reference search with different prompts and candidates"]
    L --> M{"Attempts used < 3?"}
    M -->|Yes| I
    M -->|No| N["Explain blocker in layman terms and request human approval to deviate"]

    N --> O{"Human approved deviation?"}
    O -->|No| O1["STOP: ADAPTATION_THRESHOLD_NOT_MET_PENDING_APPROVAL"]
    O -->|Yes| P["Proceed with documented deviation reason"]
    P --> K

    K --> Q["UI reuse gate: search existing UI modules with >=3 query variants"]
    Q --> R{"Reusable UI module found?"}
    R -->|Yes| S["Extend/compose existing module"]
    R -->|No| T["Create new UI module only with documented non-fit evidence"]

    S --> U["Implement in slices: scaffold -> wiring/state -> edge/error -> observability"]
    T --> U

    U --> V["File scope control: only required files, justify each change"]
    V --> W["Keep feature isolated and removable without breaking unrelated flows"]
    W --> X["Run tests and runtime validation"]
    X --> Y{"Validation passed?"}
    Y -->|No| Y1["Fix root cause and re-validate"]
    Y1 --> X
    Y -->|Yes| Z["Move task to review (AI max status)"]

    Z --> Z1["Human validates and marks completed"]
```

## Hard Stops
- `STOP: INVALID_GLOBAL_RULES`
- `STOP: ARCHITECTURE_MISALIGNMENT`
- `STOP: FEATURE_NOT_STRUCTURALLY_DEFINED`
- `STOP: ADAPTATION_THRESHOLD_NOT_MET_PENDING_APPROVAL`
- `STOP: VALIDATION_ENVIRONMENT_REQUIRED`
- `STOP: OBSERVABILITY_INSUFFICIENT`
- `STOP: PRODUCTION_SECRETS_REQUIRED`
- `STOP: EXTERNAL_SERVICE_WITHOUT_MOCK`

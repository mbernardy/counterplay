# Plan Platform operations and access

Produce only plans/004-platform-operations.md. Read AGENTS.md, plans/001-shared-foundation.md and docs/effect-services.md first. Baseline b06ef2e already includes the full five-player local setup; inspect current source and docs rather than planning to recreate it.

Scope: Permission matrix, admin game list/detail, state and cost inspection, intervention audit and recovery UX. Cloud owns shared identity/enforcement/storage and usage emission. Specify requirements instead of duplicating those implementations.

User decisions: first human release uses live sessions with configurable deadlines; missed combat deadline uses legal wait unless a valid provisional default exists. Agents may save a default early, continue investigating and replace it or commit a final move. Saving is not executing. Shared foundation specifies durable expiry and race semantics. Other proposed defaults remain open recommendations.

Deliver a self-contained design/spike plan: current evidence with file references, goals/non-goals, flows, proposed contracts, decisions and tradeoffs, ordered proposed tickets with stable local IDs, dependencies, owned files, acceptance scenarios and verification commands. Clearly distinguish shared prerequisite tickets owned by another workstream from your own tickets. Include a short handoff summary and unresolved decisions. Do not edit the foundation or index; root owns reconciliation. Escalate material conflicts to root using Orca ask. No subworkers.

Planning only. Do not edit source, dependencies, lockfile, schemas, environments or stores; do not provision/deploy or run paid inference. Run bun run setup in this new worktree as required by AGENTS.md (preserve ignored environments, never print secrets); no dev server needed. For this docs-only change validate git diff --check and source reference existence. Future package-boundary implementation tickets must require bun run test, bun run check, bun run build with Node 24 and Bun workspace conventions. Do not claim these tests or live campaign evidence were run for this planning task.

Commit your assigned document, push your child branch and open a ready-for-review docs-only PR targeting mbernardy/plan-next-game-work, never main. User explicitly authorized child planning; root will review and integrate. Do not merge your PR or publish external tickets. Report PR, commit, checks, proposed dependencies and unresolved questions through worker_done once per dispatch. A failed verification/PR step must be reported honestly.

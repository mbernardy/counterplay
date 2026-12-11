# Integrated planning sequence

Status: all four planning PRs reviewed, reconciled and integrated. This document orders proposed work; no implementation workers have been dispatched. Child ticket IDs remain stable. Shared dependency aliases below refer to the same implementation, not additional tickets.

## Canonical dependency mapping

| Shared need | Child aliases | Canonical work |
|---|---|---|
| Root contract/ownership decisions | `CLOUD-P1` | Foundation 001 and this reconciliation; root owns shared package exports, manifests, root lockfile and web composition coordination |
| Timing, lobby and participation policy | `CLOUD-P2` | `H-01`, with Game input and root product decisions |
| Access/operations requirements | `CLOUD-P3` | `OPS-01`; reconcile with `H-01` before enforcement implementation |
| Game fallback fixtures | `CLOUD-P4` | `GX-01` plus root decision on allocation/travel timeout policies |
| Identity and scoped reads | `GX-DEP-ACCESS`, `SH-ACCESS`, `SHARED-ACCESS` | `CLOUD-04` built on `CLOUD-02`; `OPS-01` specifies the permissions |
| Durable decisions, lobby/start, snapshots and timing | `GX-DEP-DECISIONS`, `SH-DECISION`, `SHARED-DECISIONS` | `CLOUD-02`, `CLOUD-03` and transport in `CLOUD-04` |
| Agent defaults/finals and dispatch | `SH-AGENT` | `CLOUD-05` and `CLOUD-06` |
| Usage and budgets | `SHARED-USAGE` | `CLOUD-05`; dashboard in `OPS-03` |
| Durable operator controls | `SHARED-CONTROL` | `CLOUD-02` owns receipts, audit, guarded cancel and safe resume; `CLOUD-03` owns fenced recovery jobs; `CLOUD-04` owns authorized transport. Console in `OPS-04` |
| Scoped board | `SH-BOARD` | `GX-02` component against fixtures |
| Participation shell and controls | `GX-DEP-HUMAN` | `H-02` shell then `H-03` controls; agreed component interface in `H-01` |

## Avoiding integration cycles

`GX-02` builds the board using an agreed fixture contract without requiring the completed human shell. `H-03` consumes that board component, not completed `GX-03`. `GX-03` then connects the live tactical adapter to the Human-owned shell/controls. The final combined fixture verification follows both. Do not give both owners the shell entry file.

`CLOUD-07` is the end-to-end acceptance milestone, not a prerequisite to build the human or admin clients. Human and Platform build against the contracts from `CLOUD-02`–`CLOUD-06`. The hosted acceptance task consumes those clients after integration.

`H-01`, `OPS-01` and `CLOUD-01` are design/spike tasks and may develop concurrently. Each supplies requirements and evidence to a root contract review. None should wait for another's finished production implementation. `GX-01` supplies baseline rules/visibility fixtures; root must resolve the fallback policy before dependent authority implementation.

## Proposed waves

1. **Resolve contracts and feasibility:** `H-01`, `OPS-01`, `CLOUD-01`, and `GX-01`. Root closes implementation-blocking decisions and assigns exact file ownership. No provider or identity product has been selected by the planning documents.
2. **Authority and independent UI fixtures:** `CLOUD-02` and `GX-02`. After the board lands, `GX-04` practice can proceed. Mechanics experiments `GX-07` and `GX-05` are optional, separately selected work after `GX-01`; neither changes production rules.
3. **Durability and access:** `CLOUD-03` and `CLOUD-04` after shared authority contracts. Serialize composition/shared repository edits even when service modules are independent.
4. **Clients and inference:** `CLOUD-05`, `H-02`, and `OPS-02` as their actual prerequisites land. Then `CLOUD-06`, `H-03`, `GX-03`, and `OPS-03` follow the dependency map. Implement `OPS-04` only after explicit control contracts exist. Serialize the two admin detail integrations.
5. **Hosted acceptance:** `CLOUD-07` with the one-human client, scoped tactical board, agent integration and minimal operator inspection. Verify restart, expiry, defaults, access and cost coverage before expanding to `H-04` multi-human acceptance or `CLOUD-08` external harness enrollment.

Rules changes such as `GX-06` remain product-gated. The mechanics roadmap is a comparison of candidates, not approval to ship all candidates.

## Product decisions still open

- Invite-only lobby, host permissions, fixed seats after start, and human-infected rollout.
- Deadline presets/ranges, per-offer timing and practical total session waiting budget. The current globally sequential scheduler remains the baseline; no parallel-city rewrite is implied.
- Allocation fallback (proposed balanced split) and travel fallback (proposed shortest delay with canonical tie-break). Only combat Wait and provisional-default semantics are user-approved.
- Prolonged outage behavior and any incident/cancellation classification. Absolute deadlines through restart are proposed; pausing/extending deadlines is not approved.
- Operator scope, host cancellation, post-game disclosure, research access/retention and memory reuse.
- Storage/jobs/identity provider choices, measured scheduling latency and Flue usage visibility. These require feasibility evidence.
- Budget units, unresolved charge disposition and exceptional paid retry authority. The default proposal avoids blind retries of ambiguous paid calls.

## Shared file ownership constraints

Root coordinates package/export and build-entry edits before dispatch. Cloud owns shared API composition and its named transport tests; Human owns live entry and participation tests; Game owns tactical components/tests; Platform owns admin components/tests. Broad ownership of all web tests or all web UI is not granted to any child.

Engine and rules-description changes are serialized with their consumer adapters. Root lockfile and storage schema have one writer per wave. Each implementation task must name exact owned paths and the upstream commit it builds against.

## Review and validation status

- Human PR #12: reviewed and squash-integrated after latest-head CI passed.
- Game PR #11: expanded mechanics revision reviewed and squash-integrated after latest-head CI passed.
- Platform PR #10: reviewed and squash-integrated after latest-head CI passed.
- Cloud PR #13: revisions reviewed; control ownership, deferred pause, scoped revision tokens and narrow transport ownership reconciled. Squash-integrated after latest-head CI passed.

Documentation checks do not establish runtime security or durability. Implementation tickets retain the source plans' unit/service/integration and direct-API acceptance criteria. Report fixtures, a real model decision and a complete model campaign distinctly.

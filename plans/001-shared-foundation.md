# Shared foundation for Counterplay's next phase

Status: shared basis for child planning. Explicit agreements are recorded below; other defaults remain proposals for the children to evaluate.
Baseline: `b06ef2e` (reviewed alongside the identical tracked tree in `tuna`).
Purpose: agree shared contracts and ownership before four planning worktrees produce implementation tickets. This document is a design brief, not authorization to implement its proposals.

## Agreed direction

- Plan four areas: game mechanics/player experience, cloud authority/execution, platform operations/access, and human participation.
- First human release targets live sessions with configurable turn deadlines. Hours/days correspondence play is deferred; durable waits must not require a live process.
- User approved legal wait on a missed combat deadline and requested provisional default moves while agents continue investigating.
- Human combat UX shows `Next move: Wait` initially. If the person takes no action, expiry executes Wait. Present the current provisional choice and deadline explicitly so humans and agents use the same decision semantics. Alternative move selection may update the provisional choice; provide a distinct explicit immediate-commit action and show whether an update has been saved by the server.
- The project is open source and the user intends to keep it that way. Assume callers know every route, protocol and implementation detail. Apply proportionate server-side security for a casual game; obscurity, hidden UI and undocumented endpoints are not access controls. Competitive anti-cheat is outside the initial scope.
- Preserve the existing authoritative rules engine, scoped observations, separate player endpoints, decision identities, tool evidence, replay, and evidence-bound player memory.
- Vercel remains a deployment target. Preserve container support and design the player boundary for future mixed Vercel/VM/arbitrary-harness execution. Implementing every host is not the first milestone.

## Current implementation

- `packages/game/src/game.js`: pure game rules and observations. Keep deterministic logic independent of Effect.
- `packages/runner/src/session.js`: authoritative scheduling, option generation, player requests, message delivery, reflection and memory. `request()` generates one decision ID across its in-process retry attempts; `play()` advances the campaign sequentially. These are building blocks, not durable recovery guarantees.
- `packages/runner/src/service.js`: single active campaign and operator API; restart marks unfinished runs interrupted.
- `packages/runner/src/store.js`: local JSON persistence; run and summary writes are separate.
- `packages/agent/src/player-service.ts` and `player-store.ts`: scoped tool operations and per-player decision state. Flue conversation storage is separate from authoritative game storage.
- `compose.local-campaign.yaml`: one runner plus five isolated player containers, private credentials and volumes.
- `packages/web/src/app.js`: local manual sandbox. `lab.js` and `api/[...path].js`: operator/replay UI and proxy, not an authenticated multiplayer client.
- `docs/local-player-campaign.md`, `docs/local-campaign-usage.md`, and `docs/effect-services.md`: existing protocol, acceptance and service conventions to preserve.

## Proposed shared vocabulary

| Concept | Meaning |
|---|---|
| Account | Authenticated real person; independent of a game character or model persona |
| Game membership | Account's access to a particular game, including host/player/spectator permissions |
| Seat | Stable participant slot in one game; owns an allowed faction/character assignment |
| Controller | Human input or an agent harness assigned to a seat; changes require explicit policy |
| Character/unit | Entity controlled within the rules engine; infected can control multiple units |
| Persona | Existing model behavior/memory policy, not account identity or faction |
| Platform role | Administrative authority across games; distinct from being a game host |
| Decision | Durable request for one authorized choice against a particular game state |

Do not rename existing wire fields casually. Child plans must describe compatibility for existing human/agent persona values and player IDs.

## Proposed invariants

### Authority and visibility

One logical authority commits each game's state. Multiple workers may execute jobs, but must not commit competing transitions. Players submit intentions through authenticated, seat-scoped access; hosting an agent grants no operator access.

The server computes legal options and observations. Authorization applies to state reads, mutations, subscriptions, messages, memories, transcripts, replay and exports, not only pages. Omniscient operator data must never enter a player payload. Spectator policy remains explicit rather than inheriting operator access.

### Open-source security boundary

Cloud owns an inventory of externally reachable routes, jobs/callback entry points and subscription channels, each classified as deliberately public, authenticated player-scoped, or privileged operator-only. Platform contributes the permission matrix and game/human planners identify presentation/data needs. New routes must select an explicit policy; omission must not grant access. Authenticate machine callbacks as well as browsers and enforce resource-level authorization for every referenced game, seat, decision and artifact.

Scope data on the server before serialization or broadcast. Client filtering, hard-to-guess IDs, CORS, hidden buttons and unpublished route names do not protect game state. Player credentials must never unlock the omniscient operator API, raw replay frames, other players' memory, research exports or provisional intentions. Decide when post-game artifacts may become visible rather than automatically making them public. Restrict or omit development/debug surfaces in production and keep operator/inference credentials server-side.

Production access must fail closed when authentication configuration is absent; preserve tokenless local development only through an explicit local-only adapter/configuration. Review the current runner's optional-token behavior and the Vercel proxy during migration rather than carrying their local trust assumptions into hosting. Arbitrary external player endpoints also require a server-side outbound network/credential policy before user registration is enabled; do not turn the coordinator into a proxy to internal services.

Acceptance tests call APIs directly with no identity, a different account/game/seat identity, an ordinary player identity attempting operator access, and expired/revoked credentials. Cover read, write, reconnect/subscription, replay/export and debug paths, including hidden fields in serialized responses and cross-user caches. Keep this a bounded access-control and visibility test matrix, not an open-ended anti-cheat effort. Root reviews coverage of all exposed surfaces before the first hosted human milestone.

### Durable decisions and recovery

Persist decision identity, seat/controller binding, relevant state revision, offered options or reproducible option identity, status, and any authoritative deadline before dispatch. Persist completion and state advancement atomically or through an equivalent recoverable protocol.

A repeated identical submission returns the recorded result; conflicting, stale, expired or wrong-seat submissions cannot mutate state. Submission and deadline resolution compete through one atomic rule. A deadline is server-owned; a browser countdown is presentation only.

Use durable jobs and ownership/lease rules for recovery. Promise continuations and Effect interruption are not durable scheduling. Do not claim exactly-once provider execution: ambiguous paid requests require an explicit reconciliation/retry policy, even if state commits are idempotent.

Waiting for a human must not hold an HTTP request or occupy a worker for the whole turn. Reconnect restores the current scoped state and pending decision. Versioned notifications allow the client to recover missed updates.

### Provisional default moves (agreed capability)

A controller can durably save a provisional choice for the current decision, continue investigating, and replace it or explicitly commit a final choice before the deadline. Saving a default does not execute the move, finish the decision, reset the clock, or send its associated teammate message. This is one current-decision fallback, distinct from a queue of future moves.

The server resolves a decision once: an accepted final submission wins; otherwise deadline expiry commits the latest accepted valid provisional choice; otherwise it applies the phase's timeout policy (legal wait for combat). No last-second interrupt or final model response is required. A valid saved default must survive a provider timeout/disconnection, process restart, and late model completion; controller failure must not bypass the authoritative resolution policy.

Both provisional writes and final commits bind authenticated seat/controller, decision ID, revision and offered option identity. Define ordered updates and idempotency so a delayed old retry cannot overwrite a newer default. The deadline and final/default submissions compete atomically; updates arriving after authoritative expiry cannot change its result. Revalidate legality at resolution; reject/invalidate stale choices and use the declared timeout fallback rather than reinterpret an old option index in a new option list.

Record default updates and resolution source (final/default/timeout policy) for auditing without exposing intentions to other players. Cloud owns persistence, arbitration and the transport contract; the agent integration exposes save/replace/clear-default and final-commit operations without confusing provisional tool evidence with a committed makeMove. Human planning decides how to present this same primitive to people. Specify which allocation/travel decisions support it and their no-default policy. Exact API names are child design work.

Acceptance scenarios: save at 5 seconds and no final by a 30-second deadline uses the saved move; replacement before expiry uses the newer move; early final commit completes immediately; no default uses wait; stale/late updates cannot change the result; a duplicate retry cannot overwrite a newer default; restart preserves both default and original deadline. No queued move executes against changed hidden information.

Human UX acceptance: a fresh combat decision visibly starts with `Next move: Wait`; doing nothing resolves Wait at expiry. Reconnect restores the server-acknowledged next move and original deadline. A locally selected but unsaved move must not be presented as the guaranteed next move. If a saved choice becomes invalid, communicate its invalidation and the applicable Wait fallback. Allocation/travel need truthful phase-specific labels rather than displaying an unavailable Wait action.

### Lifecycle and timing

Separate gameplay phase (allocation, combat, travel, finished) from orchestration status (lobby, running, awaiting input, paused, failed, completed, canceled). Exact names and transitions belong to the cloud plan; all consumers must share their meanings.

Live-game timing is selected before start and visible to participants. Define which decision types have deadlines, when clocks begin, and how server outage differs from player absence. A missed player deadline and provider failure are different events and must not silently award a winner.

Preserve existing legal turn ordering initially. The human plan must investigate whether waiting in one city blocks another and propose any concurrency change explicitly; cloud must not independently change game semantics for throughput.

### Costs and audit

Execution emits usage records correlated to game, seat/controller, decision and attempt. Distinguish reported usage/cost, estimates, and unknown costs; retries remain attributable. Budget reservation/enforcement belongs to execution, dashboard aggregation to platform operations.

Record privileged interventions with actor, reason and resulting change. Inspecting a game and modifying it are separate capabilities. Preserve the original competitive/research record when an intervention invalidates it.

### State and memory

Game state, private player memory, conversation state and research artifacts have distinct access and retention requirements. Define memory ownership and concurrency explicitly before allowing multiple games to update the same persistent player profile. No global shared roster as an accidental multiplayer default.

Version rules, decision protocol and saved artifacts deliberately. Existing replay fixtures must remain readable; changes to gameplay do not rewrite historical evidence.

## Proposed first-release defaults to discuss

1. Invitation-based games with a lobby. A host assigns seats/controllers with participants' consent before start; randomized assignment can be a later lobby option.
2. Agreed: on a missed combat decision deadline, use the valid provisional default if present, otherwise existing legal wait behavior. Proposed: explicit phase-specific defaults for allocation/travel and no automatic AI takeover initially.
3. Reconnect resumes control of the same seat. Leaving, repeated absence and removal require a declared policy; no silent reassignment.
4. Ship direct decisions first. Queued conditional intentions remain a design topic, not a prerequisite for first human play; any later queue must revalidate against current permitted observations and state.
5. Start with player, game host and platform operator capabilities. Public omniscient live spectating is deferred. Choose an identity provider during cloud/access planning, after defining capabilities.
6. Admin starts with inspection, costs, cancellation and explicit recovery controls. Arbitrary god-mode state editing is deferred until audit and replay semantics are designed.

## Ownership: one author for each shared contract

| Owner | Owns | Other workstreams contribute |
|---|---|---|
| Root coordinator | This foundation, shared decisions, integrated ticket DAG, root dependency/lockfile coordination | Proposed changes with rationale; no independent edits to the foundation |
| Cloud | Durable state, game/decision lifecycle, scheduler, identity integration and server authorization plumbing, player-host protocol, usage emission | Human supplies timing/reconnect requirements; platform supplies access and accounting requirements |
| Platform | Permission matrix requirements, operator workflows/UI, usage presentation, audit requirements | Cloud implements shared enforcement; platform does not create a parallel account/game store |
| Human | Lobby/participation UX, seat assignment policy, deadline UX, reconnect/absence requirements, queued-intention design | Cloud owns durable scheduling; game owns shared tactical UI |
| Game | Rules evolution, board/actions/information UI, onboarding and balance/playtest design | Human supplies interaction needs; game does not independently add accounts or scheduling |

Cloud and platform must reconcile the permission matrix before implementation tickets for identity/access are ready. Human and cloud must reconcile timing semantics before scheduler tickets are ready.

## Child planning deliverables and boundaries

Each child owns exactly one document: `plans/002-game-experience.md`, `plans/003-cloud-execution.md`, `plans/004-platform-operations.md`, or `plans/005-human-participation.md`.

Each produces current-state evidence, goals/non-goals, concrete flows/contracts, open decisions with recommended answers, staged tickets with dependencies and owned files, and acceptance/validation criteria. Tickets are proposed Markdown records initially, not automatically published external issues.

Children may read all source; they must not implement code, change dependencies, migrate data, run paid campaigns, provision cloud resources, or edit another plan. Conflicting shared assumptions are escalations to root, not permission to invent a second abstraction. Each child targets the root planning branch with a docs-only PR.

## Implementation ordering proposed for the integrated backlog

1. Reconcile foundation and child designs; identify interface prerequisites and shared files before dispatch.
2. Cloud implements durable authority, decisions, minimal identity/access and usage events. Game may independently implement agreed pure-rule/playtest work with explicit ownership.
3. Deliver a thin cloud vertical slice: one live human plus agents, scoped access, durable waiting/reconnect, restart recovery and basic operator inspection.
4. Expand human and admin features in parallel against established contracts. Add mechanics incrementally with versioned rules and scenario tests.
5. Add external harness hosting and richer queueing only after protocol and operational evidence justify them.

## Verification and completion

Planning verification: `git diff --check` succeeds; all relative source references exist; each proposed implementation ticket names dependencies, owned files and observable done criteria. No code checks are claimed from this documentation review.

Implementation tickets affecting package boundaries require `bun run test`, `bun run check`, and `bun run build` from the repo root. Node 24 runs the test suite and Flue; Bun owns dependencies/scripts and the root lockfile. New worktrees run `bun run setup`, preserve ignored environments and use isolated stores/ports. New server workflows follow `docs/effect-services.md` with injected capabilities and faithful test layers.

Required future scenarios include duplicate and stale submissions, deadline/submission races, process death before/after state commit, ambiguous provider responses, reconnect after missed updates, wrong-seat access, hidden-state leakage, budget exhaustion and concurrent memory updates. Separate baseline/fixture checks, a real model decision, and a complete model campaign in reports.

The user selected live sessions and accepted wait on timeout, adding provisional default moves. These are sufficient shared constraints for child planning. Invitation/seat policy, provider selection and other proposed defaults remain planning questions, not implicitly approved product decisions.

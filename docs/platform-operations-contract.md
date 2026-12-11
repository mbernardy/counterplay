# Platform access, inspection and recovery contract

OPS-01 deliverable for [MET-10](https://linear.app/mbernard/issue/MET-10/ops-01-define-platform-access-inspection-and-recovery-contract). The route names, wire fields and response codes below are contract examples for Cloud review. Release decisions are listed at the end. See the [shared foundation](../plans/001-shared-foundation.md), [Platform plan](../plans/004-platform-operations.md), [Cloud plan](../plans/003-cloud-execution.md), [Human plan](../plans/005-human-participation.md) and [integrated sequence](../plans/006-integrated-sequence.md).

## Authority and baseline

Live deadlines are configurable. A controller can save, replace or clear one provisional choice while investigating. Saving a choice neither applies it nor delivers its message. A human combat offer starts with **Next move: Wait**. A valid final commit wins before the authoritative deadline. At combat expiry, apply the latest valid saved choice or legal Wait. Assume callers know every route and protocol. Enforce access and visibility on the server.

Two current paths motivate the hosted boundary. The local runner's `authorized()` accepts requests when `RUNNER_TOKEN` is unset, and `GET /api/runs/:id/export` returns the run record. The web catch-all forwards the caller's bearer header to the configured runner. Keep the legacy lab and exports on an explicit, isolated local/development path that cannot read hosted records. Cloud and Root verify both the direct runner and hosted route composition. [Runner service](../packages/runner/src/service.js) · [Web proxy](../packages/web/api/%5B...path%5D.js)

The existing five-player harness has separate endpoints, credentials and private volumes for `h0`–`h3` and `infected`. These identities map to seats inside a game. The legacy `human` and `agent` persona values describe play and memory policy. A hosted account, seat, controller binding and attempt are distinct identities. [Harness composition](../compose.local-campaign.yaml) · [Local player contract](local-player-campaign.md) · [Local artifacts](local-campaign-usage.md)

## Resource authorization

Resolve the principal from verified session or service credentials. Use current grants for the requested resource and audience before reading, writing, computing aggregates or serializing a response. A supplied role, seat, game, cursor, decision, attempt or artifact ID conveys no authority. Grants combine only when each requested capability is independently valid. The matrix specifies the proposed first hosted slice.

| Resource or capability | Unrelated account or spectator | Seat player | Host only | Same-account host + player | Seat-bound harness | Inspector only | Recovery only | Revoked inspector account |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Game list and lifecycle | Deny | Own memberships | Hosted games | Hosted games and own memberships | Deny | Granted scope | Deny list. Address a named in-scope target for confirmation | Any remaining membership scope only |
| Lobby, invites, seat assignment, timing and start | Deny | Redeem own valid invite and accept own seat under approved policy | Own lobby under approved policy | Host operations plus own acceptance | Deny | Deny | Deny | Any remaining lobby rights only |
| Observation, authorized messages, options, scoped history and reconnect | Deny | Own seat | Deny tactical reads | Own seat | Current bound decision and seat only | Use operator projection | Deny | Any remaining seat rights only |
| Unresolved default and save, replace, clear or final commit | Deny | Own current decision | Deny | Own current decision | Current bound decision/attempt | Presence and timestamp only through inspection | Deny | Any remaining seat rights only |
| Private memory | Deny | Seat UI only if explicitly approved | Deny | Own seat UI only if explicitly approved | Its own permitted scratchpad via trusted adapter | Deny | Deny | Any remaining explicit seat rights only |
| Committed authoritative board, operational timeline, usage, budget and intervention audit | Deny | Deny | Deny | Deny | Deny | Scoped curated reads | Deny | Deny |
| Cancel and safe resume, eligibility and receipts | Deny | Deny | Deny | Deny | Deny | Read audit and safe health, deny commands and command tokens | Named target with action-specific grant, minimal confirmation and own receipts | Deny absent an independently current recovery grant |
| Authoritative historical frame or raw artifact/debug/export | Deny | Deny | Deny | Deny | Deny | Curated committed frames only. Raw artifacts, diagnostics and full export denied | Deny | Deny |
| Finished result and replay | Deny | Approved summary and same seat-scoped history | Approved summary for hosted game | Approved summary and own seat history | Active bound decision data only | Curated result and authorized committed history | Effect summary in own receipt only | Any remaining approved membership rights only |

Invalid, expired or revoked account authentication denies all protected requests. Grant revocation takes effect even while the account session remains valid. An account with both inspection and recovery grants can call both surfaces. Inspection responses carry no command token. Recovery-only responses contain the target, eligibility and bounded confirmation data. They expose neither a gameplay snapshot nor other actors' receipts. Keep the confirmation projection useful for a named target supplied through an authorized incident handoff.

Fixture principals include account `acct-kim` with both host and accepted `h1` membership in `g-47`, inspector `acct-lee`, and recovery-only `acct-jo` with resume authority for `g-47` and cancel authority for `g-48`. Kim's host read sees roster and timing. Kim's player reconnect sees only the `h1` observation and any `h1` offer. Neither call receives the `h0` offer below. Harness `host-flue` on the current `h0` binding sees its open decision and acknowledged default. It cannot open the `h1` view. If Lee loses inspection while remaining an authenticated account, the previously issued inspection cursor supplies no access.

Queue and scheduler ingress require a dedicated service principal or a verified trusted invocation. Bind job claims, audience, operation and execution fence to durable identifiers. A harness grant binds host, game, seat, controller binding, decision and attempt epoch. Authenticate historical usage reports via a separate bounded callback capability. It cannot read current moves or submit on an expired or revoked attempt. Public surfaces are limited to explicitly inventoried static material, minimal liveness and validated identity entry points.

Check policy before filtering and counting, then paginate. Bind cursors to the audience, query and authorized scope. Apply the same checks to historical detail, artifact fetches, callbacks, receipt lookup and subscription delivery. On grant loss, terminate the stream and discard undelivered payloads. Use private, no-store responses and clear privileged browser state on access loss. Enforce same-origin request integrity for browser mutations and fail closed when required hosted authentication is missing. Cloud owns typed error mapping, policy and the route inventory. New workflows follow [Effect service design](effect-services.md).

## Inspection projections

**List.** A bounded page returns `observedAt`, `nextCursor` and rows with `gameId`, `updatedAt`, phase, execution lifecycle, outcome when recorded, rules version, counts by controller kind, last transition, next pending deadline if any, a safe attention reason and usage coverage. Use Cloud's orchestration lifecycle and report job health and reflection status separately. Sort by `updatedAt` and `gameId` within a stable page snapshot. Bind the cursor to filters for phase, lifecycle and attention. Refresh starts a new snapshot. A usage outage leaves the rest of the inspection available.

**Detail and frames.** Show gameplay, execution and metering separately. Example inspector detail at `GET /api/operator/games/g-47`:

```json
{
  "gameId": "g-47",
  "inspectionCursor": "inspect_a2",
  "observedAt": "2026-12-11T19:00:18Z",
  "gameRevision": 41,
  "rulesVersion": "0.0.3",
  "decisionProtocolVersion": 2,
  "phase": "combat",
  "lifecycle": "awaiting_input",
  "outcome": null,
  "timing": {"combatSeconds": 30},
  "seats": [{"seatId": "h0", "controllerId": "ctl-8", "kind": "harness"}],
  "pendingDecisions": [{
    "decisionId": "d-62",
    "seatId": "h0",
    "type": "combat",
    "offeredAtRevision": 41,
    "openedAt": "2026-12-11T19:00:00Z",
    "expiresAt": "2026-12-11T19:00:30Z",
    "status": "open",
    "savedDefault": {"present": true, "savedAt": "2026-12-11T19:00:05Z"}
  }],
  "jobs": [{"jobId": "job-82", "kind": "expireDecision", "status": "scheduled", "runAfter": "2026-12-11T19:00:30Z"}],
  "attempts": [{"attemptId": "att-9", "decisionId": "d-62", "status": "provider_timeout", "usageStatus": "ambiguous"}],
  "attention": "provider_timeout",
  "usageCoverage": "partial"
}
```

The JSON is an excerpt of a five-seat fixture. A frame read takes an explicit committed revision and returns `gameId`, `gameRevision`, `projectionVersion`, `rulesVersion`, the committed display board/city and unit state, and allowlisted committed event fields. Include the last committed event reference in detail to link into the frame timeline. Pin a historical revision while polling for newer committed state. Poll with fresh authorization and show when the latest read is stale or unavailable.

Inspector time uses `observedAt` and the persisted deadline. At zero, show **Awaiting resolution** until the authority reports a durable result. Distinguish healthy waiting, overdue expiry, interrupted/failed work, ambiguous execution and post-game work. The timeline reports provider failure independently from deadline resolution. After resolution, expose the decision and seat IDs, source (`final`, `provisional_default`, `timeout_policy`), safe applied action, nominal and effective times and applied revision. A canceled decision has its own disposition. For a staged travel decision, link the staged result to the later application when available. Inspectors can see committed display state and applied actions with the approved projection. Exclude raw engine state, seed, private messages, unresolved option IDs or indices, decision tokens, scratchpads, prompts, tool payloads and credentials. Player and harness views are independently computed from their observations and omit numeric authority revisions so hidden commits cannot be inferred from gaps.

**Usage.** Drill down from game to seat/controller, purpose, decision and attempt, including post-game work when attributable. Cloud emits a versioned page of effective per-call records and a bounded aggregate over the entire authorized filtered snapshot. Include `asOf`, a filter-bound cursor, completeness and the denominator when known. Key calls by stable attempt/call identity. Record event ID and revision, correction lineage, attribution, time, attempt status, safe model labels and metric-specific units and provenance. A partial join remains unattributed or unknown. Provider request IDs and raw provider errors stay in Cloud's reconciliation path.

```json
{
  "asOf": "2026-12-11T19:01:00Z",
  "nextCursor": "usage_b3",
  "coverage": {"state": "partial", "totalCalls": 5, "reported": 2, "estimated": 1, "unknown": 1, "nonBillable": 1},
  "totals": [{"currency": "USD", "unit": "microunit", "reported": "520", "estimated": "40"}],
  "admission": {"state": "exhausted", "currency": "USD", "unit": "microunit", "limit": "1000", "outstandingReserved": "440"},
  "entry": {
    "gameId": "g-47", "seatId": "h0", "controllerId": "ctl-8", "purpose": "combat",
    "decisionId": "d-62", "attemptId": "att-9", "callId": "call-1", "attemptStatus": "provider_timeout",
    "meterEventId": "meter-7", "meterRevision": 2, "supersedes": "meter-6",
    "requestedModel": "fixture/model-a", "resolvedModel": "fixture/model-a", "reportedAt": "2026-12-11T19:00:55Z",
    "cost": {"currency": "USD", "unit": "microunit", "amount": "520", "provenance": "reported"},
    "metrics": [{"name": "input", "unit": "token", "quantity": "240", "provenance": "reported"}]
  }
}
```

`entry` is one excerpt from the paginated set. In this fixture, `att-9` has two calls. The first corrects its 400 estimate to 520 reported and the second remains unknown. An independent retry elsewhere in the fixture is estimated at 40, another call has a reported zero, and a fixture call is explicitly non-billable. The total is 520 reported plus 40 estimated with one unknown. The earlier estimate stays in event lineage and is counted zero times in the effective totals. A second currency, if present, gets its own bucket. Sum exact amounts by currency and unit, including known costs for canceled or rejected attempts. An absent cost has unknown provenance and no amount. Admission limit and outstanding reservations are independent of accrued cost. Report the authoritative admission state even if the displayed subtotals do not explain it. A feed outage and a verified zero have distinct display states.

## Cancel and safe resume

Get a fresh confirmation from the recovery surface for a single named target and requested action. Example `GET /api/recovery/games/g-47/eligibility?operation=resumeCheckpoint`:

```json
{
  "gameId": "g-47",
  "operation": "resumeCheckpoint",
  "eligible": true,
  "reasonCode": "checkpoint_recoverable",
  "confirmedState": {"lifecycle": "failed", "jobHealth": "failed", "gameplayFinished": false},
  "checkpoint": {"id": "cp-41", "gameRevision": 41},
  "observedAt": "2026-12-11T19:00:25Z",
  "changeToken": "eligibility_f8"
}
```

The token is an opaque precondition bound to the current operational eligibility revision, grant/principal, game and action. It conveys no authorization. Cloud advances the eligibility revision when the checkpoint, lifecycle, pending decision, job claim/fence or provider reconciliation changes the action's eligibility or expected effect. This can happen without a board move. Reevaluate time-based conditions at commit even when the persisted revision is unchanged. Ineligible confirmations have a safe reason and no usable token. An older frame and an inspector's read cursor cannot supply an eligibility precondition.

Require confirmation and a bounded, nonblank reason rendered as text. Example `POST /api/recovery/games/g-47/interventions`:

```json
{
  "gameId": "g-47",
  "operation": "resumeCheckpoint",
  "expectedChangeToken": "eligibility_f8",
  "operationId": "op-19",
  "reason": "Resume the committed checkpoint after the expiry worker stopped."
}
```

Cloud derives the actor and verifies the route and body match. Check current action grant even for replay. In a replay namespace scoped to actor and target, return the existing authorized receipt for identical intent before testing the old precondition. A different operation, reason or expected token under the same ID conflicts. For a new ID, recheck precondition, action eligibility and current authority at commit. A stale token yields `409 stale_eligibility`. Fetch a new confirmation and require the operator to confirm again under a new operation ID.

- **Cancel** serializes with gameplay commits, expiry and scheduler writes. The effective transition fences stale workers and attempt move authority, closes open decisions and preserves committed history and any existing outcome. Historical usage can still reconcile. Offer cancellation after gameplay ends only if eligible post-game work is active, subject to the host/operations decision below.
- **Resume checkpoint** resumes the committed checkpoint, fences superseded claims and resumes the same open decision, deadline and accepted default where applicable. Schedule overdue expiry before further play under the agreed outage policy. Require durable evidence of a safe continuation. A healthy wait, canceled game, inconsistent checkpoint or required replay of an ambiguous paid call is ineligible.
- **Receipt and audit** record the effective transition, execution fence, receipt, append-only audit event and durable job wake-up together through Cloud authority. Acknowledge only durable state. A wake-up or later job result can be pending, running, succeeded or failed even though the command already took effect. Read progress through the existing receipt, with execution updates linked to it.

```json
{
  "gameId": "g-47", "operationId": "op-19", "interventionId": "iv-14", "auditId": "audit-108",
  "operation": "resumeCheckpoint", "status": "applied", "effectiveAt": "2026-12-11T19:00:26Z",
  "result": {"lifecycle": "awaiting_input", "checkpointId": "cp-41", "gameRevision": 41},
  "execution": {"jobId": "job-83", "status": "queued"}
}
```

The initiating actor can look up the receipt by operation ID under its current action grant. Inspector audit pages carry the intervention and audit IDs, sequence/cursor, actor stable ID and safe display label, action, reason, target, server timestamps, prior/resulting lifecycle and revisions, eligibility impact, and applicable checkpoint, job, decision and attempt references. Later outcomes append events linked to the intervention. Strip private player details, unsafe provider errors and secrets from projected logs. Denials and stale commands have no gameplay, receipt or intervention side effect. Log denials through Cloud's separate security policy with a safe correlation ID.

Example inspector audit event from a separate cancellation fixture:

```json
{
  "auditId": "audit-109", "sequence": 3, "interventionId": "iv-15", "gameId": "g-48",
  "actor": {"accountId": "acct-jo", "displayName": "Jo"},
  "action": "cancel", "reason": "Stop the stalled post-game reflection.",
  "requestedAt": "2026-12-11T19:05:00Z", "effectiveAt": "2026-12-11T19:05:01Z",
  "before": {"phase": "finished", "lifecycle": "running", "reflectionStatus": "pending", "gameRevision": 85},
  "after": {"phase": "finished", "lifecycle": "canceled", "reflectionStatus": "skipped", "gameRevision": 85},
  "eligibilityImpact": "execution_fenced",
  "affectedJobs": ["job-99"], "affectedAttempts": ["att-22"]
}
```

## Fixture walkthroughs

| Case | Setup and expected evidence |
| --- | --- |
| Provider timeout with saved default | At `19:00:05Z` Cloud acknowledges a legal option and its private message for `d-62` as default version 1. A provider timeout at `19:00:18Z` leaves that default and the original `19:00:30Z` deadline intact. Restart the expiry worker. With no timely final, revalidate and commit the saved choice once as `provisional_default` and deliver any attached message once to authorized recipients at application. A late final is denied. Repeat with a replacement accepted before timeout and a delayed identical v1 retry. The retry returns the v1 receipt and expiry uses v2. Repeat with a clear or invalidated combat choice and expect `timeout_policy`, legal Wait and no provisional message. |
| Cancel after a terminal board | At revision 85 of `g-48` the phase is `finished` with a terminal survivor outcome, execution is `running` and reflection is `pending`. Cancel before reflection commits. Audit event `audit-109` records execution as `canceled` and reflection as `skipped` while preserving the finished phase, revision 85 and its outcome. Late output from the fenced reflection job cannot publish or update memory. A late verified cost can still reconcile. Repeat against a `completed` run with no outstanding work and expect ineligible with no intervention. |
| Stale eligibility without a board move | Read `eligibility_f8` at revision 41 while execution is `failed` and Cloud confirms a recoverable checkpoint. In this variant, a scheduler acquires the relevant lease and makes operator recovery ineligible while revision 41 stays current. Submit the old token as a new command. Expect `409 stale_eligibility`, no fence bump and no intervention or extra job. Refresh must show the changed operational eligibility. |
| Lost response after effective intervention | In the variant with no intervening claim, `op-19` restores `awaiting_input` at checkpoint `cp-41` with a queued wake-up. Persist `iv-14`, `audit-108` and the wake-up, then drop the HTTP response and restart. A currently authorized lookup or identical resend returns the same IDs and effective time with current execution progress. Count one intervention and one logical wake-up. Changed intent with the same ID conflicts. Revoking the recovery grant before replay or lookup denies it. |
| Ambiguous paid attempt | A persisted send marker and reservation exist when the worker loses the provider result. No upstream ID is available in this fixture. Preserve unknown cost and outstanding exposure. Never start a replacement paid call just because the job is redelivered. If Cloud can fence the attempt and process a deterministic checkpoint/expiry, allow that continuation with usage still ambiguous. If recovery requires replaying that call, deny resume. Reconcile authoritative late evidence by call identity when available and apply its correction once, including after cancellation. |

## Direct API acceptance matrix

Run through direct runner and hosted edges where reachable, with fixture identities and warm caches. Example mappings are `401 unauthenticated` for absent/invalid credentials, uniform `404 not_found` for missing or invisible resources, `403 forbidden` for a denied action on an already visible resource, `409` for stale/ineligible writes or conflicting operation IDs, `400 invalid_request` for malformed authorized inputs, and `503 unavailable` for unavailable guarded services. Safe error body example `{"code":"not_found","supportId":"support-47"}`. Match absent and invisible responses without returning target metadata. Denied mutations must leave state, deadlines, claims, charges, receipts and intervention history untouched.

| Direct request or fixture manipulation | Expected denial or disclosure limit |
| --- | --- |
| Anonymous, expired or revoked session calls hosted list, reads, commands, reconnect, replay, usage or receipt | 401 and no privileged payload. Intentionally public liveness returns minimal status. With missing hosted auth configuration, fail startup or return guarded 503 even when a legacy bearer is supplied. |
| Different-game account guesses game/seat/decision/frame/receipt IDs, edits list filters, or reuses a foreign cursor | 404 for invisible concrete resources. Never include hidden members, counts, existence signals or costs. Reject or invalidate invalid/foreign cursors without widening scope. |
| Same-game player or host+player reads another seat or writes its default/final. Host-only requests tactical data before accepting a seat. | Controlled denial, with the same visibility checks on reads, writes, history and reconnect. Serialized authorized host+player response contains only the requested allowed lobby or own seat projection. |
| Player or host+player requests operator detail/frames/audit/usage or sends cancel/resume | Denied at the API. Faking a role, reusing a player view cursor, or obtaining a command token cannot create operator rights. |
| Inspector with a visible game calls recovery. Recovery-only actor directly reads operator data or someone else's receipt. | Inspector cannot get a token or mutate. Recovery-only has target confirmation and own receipt access for the granted action and target. Guessing an out-of-scope target or another actor's receipt ID returns the same result as an absent one. |
| Revoked inspector reuses session, prior inspector cursor or open subscription. Revoked recovery actor replays an accepted command. | Current grants govern both fresh and cached reads. Terminate or deny delivery, including buffered data. No receipt on replay without current grant. A separately valid player grant still produces only the scoped seat view. |
| Harness supplies wrong host audience, game, player, decision, attempt or fenced epoch, or directly calls operator APIs | Deny protected access and new gameplay writes. A verified historical usage report on the separate callback path can reconcile its bound call only. |
| Browser or harness calls queue/worker ingress. Service principal supplies wrong audience or stale lease epoch. | Deny untrusted invocation. An authenticated but stale claim cannot commit, reopen a closed decision or recreate a paid attempt. |
| Read raw replay, frames, report/export/research, scratchpad, conversation or debug path after win or cancel, using member, inspector, recovery or legacy bearer | Hosted raw surfaces deny or are absent. Try legacy `/api/runs/g-47/export`, sibling `frames`, `report` and `research`, and direct proxy forwarding. No hosted artifact, private diagnostics or paid research job. |
| Cookie mutation without required request integrity, forged actor, changed game ID or extra control fields | Deny or reject schema. Server supplies actor, verifies target and accepts only bounded command input. No write just because origin matches. |
| Reconnect or warm-cache request as a different account or seat | No reuse of private snapshots, notifications or receipt payloads across principals. Verify serialized bodies omit hidden units, seed, other decisions/options/messages, provisional content and raw artifacts. |

## Cloud delivery map

| Cloud owner | Backend contract or capability | Consumers |
| --- | --- | --- |
| `CLOUD-02` | Game identity, protocol/rules/artifact versions, roster/seat/controller records, recorded outcome and phase, lifecycle, authoritative revisions/checkpoints, committed frames/events and game update time. Persists offer identity, type/status, deadline/timing, default versions and evidence, final/expiry arbitration, source, nominal/effective time, disposition and applied revision. | Platform list/detail/frame and timelines through Cloud access. Human and harness use scoped decisions and revisions through transport. |
| `CLOUD-02` | Operational eligibility revision and action descriptors, guarded cancel/resume, precondition validation, fence advancement, idempotency key/intent matching, own receipt identity/effective result and append-only audit including actor, reason, linked effects and sequence. | Recovery confirmation/command/receipt and inspector audit. |
| `CLOUD-03` | Job kind/ID/status, due time, safe health signal, checkpoint wake-up, lease and fencing evidence, expiry/overdue processing, separate reflection status and linked execution results. | Inspector job/attention data, Cloud eligibility, receipt progress. |
| `CLOUD-04` | Sessions, memberships, resource-scoped grants, controller/harness authentication, current authorization and revocation, source-known surface inventory, scoped reads and safe field projection, server observation time, opaque cursors and stable authorized pagination/filters. Owns direct transport, mutation integrity, token audience binding, receipt retrieval, public/legacy/debug gates, safe errors, no-store and security-denial logging. | Every hosted audience. Root owns shared route composition. |
| `CLOUD-05` | Attempt identity/status, send marker and reconciliation evidence, call/event/revision identity and corrections, workload attribution, safe model/provenance/time fields, units/currency/value, filtered usage coverage and totals, reservation and authoritative budget/admission state. Supplies ambiguity evidence to eligibility computation. | Inspector usage and attention. Cloud uses private provider IDs and cost evidence to reconcile. |
| `CLOUD-06` | First-party adapter's versioned principal and command/usage correlation, bounded tool proof, private seat data, timeout events and legacy five-player compatibility. | Seat-bound harness and Cloud services. Inspector reads only curated downstream attempt metadata. |
| `CLOUD-07` | Hosted acceptance and route review, including both deployment edges, artifact isolation and restart fixtures. | Root, Human and Platform acceptance. `CLOUD-08` owns deferred external harness enrollment. |

Cloud owns shared enforcement and persistence. Platform owns these projection requirements and the operator presentation in OPS-02 through OPS-04. Human owns participation policy and UX. Reconcile the interfaces before dependent implementation.

## Product decisions for root review

| Decision | Recommendation and release consequence |
| --- | --- |
| Grant scope and provisioning | Start with named inspectors and a smaller, separately assigned recovery group. Scope grants per game or explicitly named set and let Cloud enforce revocation on reads, writes and delivery. Decide who provisions and revokes these grants before hosted access. |
| Post-game disclosure | Release a membership-scoped result and keep history within existing seat visibility, including observations that were actually available before death. Host-only sees the result/status. Completion or cancellation grants no raw artifacts or public replay. Decide the fields and audiences of any shared replay explicitly. |
| Research access and memory retention | Preserve the player identity and evidence-bound scratchpad as a persistent learning record that can follow the player across campaigns and authorized harnesses. Isolate live work by game and seat. For approved reuse, load a pinned version of the explicitly owned player profile and publish authorized, evidence-bound updates with profile version checks and provenance. Preserve research evidence for separately authorized analysis of tactics and learning across runs, with game version, player history and model/harness attribution. Keep that research evidence out of player context. Give transient conversation state and routine raw diagnostics their own limited retention policy. Retain safe audit and metering evidence through the approved support and reconciliation window. Give committed replay its own disclosure and retention policy. Defer hosted raw export and scratchpad browsing. Root and Cloud still need to agree consent, access and reuse rules, retention durations, deletion of source and derived copies, and research read audit. Preserve authorized local research paths. [Original Meta Project brief](https://linear.app/mbernard/document/meta-project-a226be3c2198) |
| Host operations and terminal cancellation | Host manages approved pre-start lobby operations only. Recommend platform-only, reasoned cancellation of eligible execution, including active post-game work while preserving the outcome. Defer host cancellation, pause, substitution, rewinds and manual move/clock overrides until participant and audit policies are approved. |
| Clocks, noncombat and outages | Preserve original deadlines across restart and prioritize overdue expiry. Confirm phase-specific allocation/travel fallbacks, presets, outage classification and any pause/extension policy with Human, Game and Cloud. Approved combat Wait and provisional semantics apply independently. |
| Ambiguous cost, metering and budget authority | Keep ambiguous exposure reserved and visible, allow safe deterministic continuation, and exclude a paid retry or reservation-release action from these controls. Approve reconciliation window, authoritative charge evidence, budget units/limits and who may record an unresolved disposition. If exceptional paid retry is later approved, require its own authority, an audited new attempt and reservation, and keep both attempts attributable. Establish metering coverage with Cloud before claiming complete costs. |

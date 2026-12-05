# Effect service design

Counterplay's default for new or materially changed server workflows is an Effect program with explicit dependencies and typed failures. This is a review standard. The existing prototype is Promise-based; introduce Effect in focused changes, not a repository-wide rewrite. Keep `@counterplay/game` deterministic and framework-independent.

## Boundaries

```text
HTTP / job / Flue adapter -> campaign service -> repository or provider port
                                  |                       |
                                  +-> clock, IDs, RNG     +-> live storage / model adapter
```

- **Schemas** decode untrusted requests, persisted JSON, configuration and provider output at the boundary that owns them. Pass named domain values afterward; derive types from schemas rather than maintaining duplicate definitions.
- **Repositories** perform small reads, writes and documented atomic operations. They own query syntax, row decoding, transactions and persistence errors. They do not decide visibility, campaign transitions, memory policy or HTTP status codes.
- **Services** enforce campaign policy and coordinate capabilities. Keep player observation scoping and scratchpad provenance explicit. Services accept decoded domain inputs, not framework requests or SDK payloads.
- **Transport/job adapters** handle transport decoding, authenticated identity, layer composition, error mapping and final runtime execution. Keep workflow policy out of routes and queue handlers.
- **The database** enforces integrity across callers: keys, uniqueness, idempotency, authorization constraints and atomic invariants. Full JSON decoding and application policy belong in schemas and services.

## Capabilities and layers

Define focused capabilities using `Context.Tag` with explicit interfaces. Methods return `Effect.Effect<Success, ExpectedError, Requirements>`. Prefer a campaign repository, model provider and clock over one application-wide service.

Use explicit production `Live` layers and faithful test layers. Runtime callers import a tag and layer, not `make<Service>` constructors. SDK construction and Promise-to-Effect conversion belong in live adapters; use `Effect.tryPromise` and translate failures into owned tagged errors while retaining their causes.

Allow requirements to propagate until the application, route or job composition root supplies the live graph. Do not provide concrete dependencies deep inside reusable operations. Acquire resources with `Layer.scoped` or `Effect.acquireRelease` when cleanup is required, and share the composed layer instead of rebuilding clients per operation.

Execute the runtime only at the outer boundary or in tests. Services and repositories must not call `Effect.runPromise`, `Effect.runSync` or construct another runtime.

## Failures, concurrency and interruption

- Model expected failures with `Data.TaggedError`: invalid action, observation unavailable, campaign conflict, provider timeout or repository unavailable. Define each error where its meaning belongs.
- Preserve typed failures to the handling boundary. Translate only when a layer adds meaning; map errors to transport responses once with exhaustive tagged handling. Avoid broad catches that erase all failures into a generic error.
- Use Effect concurrency with explicit limits, schedules and timeouts within workflows. Do not mix handwritten Promise retry loops into an otherwise Effect-based service.
- Inject time, randomness, identifiers and model providers whenever their values affect outcomes. Pure engine functions can continue receiving explicit seeds or values.
- Preserve cancellation and resource cleanup across adapters. Do not treat an interrupted or timed-out model request as a successful decision or award a winner.
- Effect interruption is not durable job execution. Vercel campaign jobs still need persisted progress, idempotency, ownership/lease rules and a deliberate policy for ambiguous provider retries. Never assume process memory survives a restart.

## Tests and review

Exercise services through tags with small faithful layers. Use explicit in-memory state when needed; do not mock imported application modules. Test workflow outcomes and expected errors. Repository contract tests verify that test and live implementations honor the same observable behavior; transport tests cover decoding, authentication, mapping and wiring.

Keep these Counterplay invariants visible in tests: city-scoped human observations, infected observations limited to their units' sight, no hindsight for dead players, evidence-bound notes, campaign-local characters, and separate researcher access.

Anti-slop supports boundary parsing, preservation of type evidence, dependency injection and layer composition. It does not prove policy-free repositories, typed errors, thin routes, correct visibility, scoped resources or durable execution. Those remain review obligations. Check the installed Effect API when implementing these patterns; Effect 3 is installed in the agent package for focused player-service work; the lint plugins are not yet installed.

Adapted from the service conventions in Shikshak and Sevak, with Counterplay's game/runtime boundaries retained.

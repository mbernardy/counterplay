# Local player campaign contract

This integration targets one complete real-model campaign locally, before production hosting or balance work. Integration branch: `feature/local-player-campaign`.

## Acceptance

- Five player containers run the Flue player: `h0`, `h1`, `h2`, `h3`, and `infected`. Infected is one player controlling its units, not one container per infected unit.
- Each player has a fixed `PLAYER_ID`, its own credential and private writable data volume. No shared player volume, host source mount, Docker socket, operator token or authoritative game JSON is exposed to a player.
- Agents actually call injected tools to inspect their state and commit their choices. A direct final JSON answer without the required tool calls is not a successful tool-driven turn.
- The trusted runner validates and applies choices, records tool evidence and replay frames, and drives allocation, actions, travel, terminal state and reflection.
- All five players reflect through the scratchpad tool using only their own observed evidence, including dead/departed players. Persist the resulting notes and show that the next campaign loads them; a second full model campaign is not required.
- Run one real Opus 5.5 campaign to a legitimate game terminal state and successful reflection, without substituting baseline decisions or changing rules just to finish. Preserve an inspectable run/report. A decision cap or infrastructure timeout is a failed/incomplete run, not a game outcome.

## Wire contract

Keep the existing runner-to-agent `POST /decide` bridge, scoped request fields and structured response compatibility. Add:

- `decisionId`: unique per logical decision (stable across retries), with `runId` and fixed player identity. Do not use only game turn or seed as a key.
- `cityObservations`: infected requests only, a map of currently available city names to `getGameState(game, 'infected', cityName)`. This is scoped infected vision, never omniscient state. Humans receive no such map.
- Each configured endpoint is bound to exactly one player. The agent service rejects any request whose player differs from `PLAYER_ID`, and authenticates using that player's `FLUE_RUNNER_TOKEN`.
- Environment `PLAYER_ENDPOINTS` on the runner: JSON mapping each player ID to `{ "url": "http://player-h0:4191/decide", "token": "..." }`. Existing single-endpoint/baseline modes may remain for compatibility, but the local campaign command requires all five entries and no fallback. Preserve `FLUE_MODEL` / `MODEL_NAME` and per-player model overrides.

Successful action/allocation/travel responses retain `{ choice, message }`; reflection retains `{ notes }`. Add bounded `toolCalls` records containing tool name, decision ID and sanitized arguments/results suitable for the transcript. Credentials never enter records. The runner validates response choice/evidence as before. Duplicate submissions for a decision must not apply twice, and stale/cross-decision access must fail.

Canonical evidence entries are `{name, decisionId, arguments, result}`, with `result: {ok: boolean, data?: JSON, error?: string}`. Only `ok: true` satisfies successful-call requirements. Result data may be a bounded sanitized summary rather than a duplicate of full state. Limit evidence to 64 records and 32768 serialized UTF-8 bytes; reject overflow, do not silently drop required calls. In per-player endpoint mode require successful `getGameState` and `getOptions` before `makeMove`, and `getScratchpad` before `updateScratchpad` for reflection. All required records belong to the active decision. Submitted choice/message (missing tool message means empty string) or notes must match bridge output. Native tool implementations enforce these rules independently of transcript validation.

Container contract: server working directory `/app/packages/agent`, command `node dist/server.mjs`, port 4191. Set `PLAYER_DATA_DIR=/data/player` and `FLUE_DB_PATH=/data/flue.db` on a private per-player `/data` volume. CLI from repository/image root: `node packages/agent/src/player-cli.ts state|options|act|scratchpad|reflect`. Agent runtime images include the CLI's needed source/imports but not other packages' source or authoritative game files.

## Player tools and CLI

The agent package owns the injected tool implementations and a small CLI over the same scoped JSON decision files. No new package is required solely for the CLI.

- `getGameState` / CLI `state`: returns the current player's scoped observation and decision context. Humans cannot request another city; infected may select from `cityObservations`.
- `getOptions` / CLI `options`: returns the current decision's offered choices, including allocation and travel choices.
- `makeMove` / CLI `act`: accepts a choice index and optional teammate message, commits one result for the active decision. The trusted runner later applies it.
- `getScratchpad` / CLI `scratchpad`: returns only this player's current notes.
- `updateScratchpad` / CLI `reflect`: submits evidence-bound notes only during reflection. No full-run outcome or other players' scratchpads are available.

These may be backed by private per-decision JSON input/output in the player container. Bind run/player/decision identity in trusted code, never in model-supplied filesystem paths. Use atomic output and explicit duplicate/stale handling. Flue tools call the same implementation as the CLI; do not claim shell use if the model only invokes native tools. Keep the model's supported tool path reliable and observable.

## Ownership and integration

1. Runner worker owns `packages/runner/**` and its tests. Implements decision identity, all-city scoped infected inputs, endpoint routing and transcript evidence. No shared dependency/lockfile changes without coordinator agreement.
2. Agent worker owns `packages/agent/**` and its tests. Implements fixed identity, tools/CLI, private decision IO, Flue tool loop, authentication and structured bridge outputs. No compose/Docker/root lockfile edits without agreement.
3. Local harness worker owns `Dockerfile`, `compose*.yaml`, `scripts/local-campaign*`, root command/docs updates and root test script wiring. Builds the five-container topology, per-player secrets/volumes, bounded launch/wait/export checks and useful failure diagnostics. Can develop against this contract while runner/agent work proceeds; real-model acceptance waits for their integration.

Root reviews and squash-integrates child PRs into this feature branch, then validates the combined campaign. Workers must target this feature branch, not `main`, and report their commits, PR, tests and unresolved assumptions. Existing `.env` and volumes are preserved. Production hosting, full Effect migration and lint rollout are outside this task; keep additions focused and honor the documented service boundaries.

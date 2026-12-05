# Counterplay GamePlayer

The first Flue agent, using Opus 5.5 through Vercel AI Gateway. Scaffolded with `@flue/cli init --target node --deploy`.

`src/agents/game-player.ts` defines the player. The game runner sends scoped observations and legal choices to `POST /decide`. Flue keeps a separate durable conversation per campaign, player and model in SQLite. Only validated scratchpad notes carry into another campaign. The agent uses native Flue tools; it has no shell, arbitrary filesystem, operator API or omniscient game tools.

## Run with the game

In the repository root, copy `.env.example` to `.env`. Set `AI_GATEWAY_API_KEY` to your Vercel AI Gateway key and `FLUE_RUNNER_TOKEN` to a random internal token (for example, generate one with `openssl rand -hex 32`). Then:

```sh
docker compose -f compose.yaml -f compose.flue.yaml up --build -d
```

Each service must have one fixed `PLAYER_ID` (`h0`, `h1`, `h2`, `h3` or `infected`) and its own `FLUE_RUNNER_TOKEN`, private `PLAYER_DATA_DIR` (default `/data/player`), and Flue database. The bridge rejects other player IDs and requires a stable `decisionId` in every request. The isolated local campaign harness configures five services; legacy shared-player endpoints cannot serve multiple identities through this bridge.

`FLUE_MODEL` defaults to `vercel-ai-gateway/anthropic/claude-opus-5.5`. `PLAYER_MODELS` can override individual players with full Flue model specifiers.

## Local development

From this directory:

```sh
cd ../..
bun install --frozen-lockfile
cd packages/agent
cp .env.example .env
# Set AI_GATEWAY_API_KEY and FLUE_RUNNER_TOKEN in .env.
bun run dev
```

Checks: `bun run check:types`, `bun run build`, `node --test test/*.test.ts`.

Health checks verify the service; `inferenceConfigured` reports whether a key is present, not whether it is valid. An actual model run is required to verify credentials and model access. The evidence-based research report remains available; model research is deliberately rejected by this player bridge so full-game observations cannot enter a player conversation.

## Tools and source CLI

The authenticated bridge opens a private decision and dispatches a trusted identity signal to Flue. The agent must call `getGameState` and `getOptions` before `makeMove`, or `getScratchpad` before `updateScratchpad`. Submission ends the model turn. `/decide` returns only the committed `{choice,message}` or `{notes}`, with bounded `{name,decisionId,arguments,result}` evidence. Final text alone fails. Reflection tools expose only this player's notes and observed event IDs; the runner validates and persists notes for the next campaign.

`getOptions` returns `{decisionId,task,options:[{choice,option}]}` with only the offered legal option payloads. Select by `option` and copy its exact zero-based `choice` field into `makeMove`; never count array positions or reuse numbers from previous decisions. Numbers are decision-local, and invalid indices fail closed. Explicit choices reduce counting ambiguity but do not prevent every model selection error. Trusted request options, committed `{choice,message}` replies and canonical evidence are unchanged; existing versioned requests remain accepted and saved decisions are not rewritten.

The source CLI uses those same operations against the active private decision. In the example, use `0` only if the desired entry returned by `options` has `choice: 0`. From `/app` in the runtime image:

```sh
node packages/agent/src/player-cli.ts state
node packages/agent/src/player-cli.ts options
node packages/agent/src/player-cli.ts act '{"choice":0,"message":""}'
node packages/agent/src/player-cli.ts scratchpad
node packages/agent/src/player-cli.ts reflect '{"notes":[{"text":"A lesson","evidence":[1]}]}'
```

Only infected may use `state '{"city":"east"}'`, and only for a city in the supplied `cityObservations`. CLI arguments never select paths, runs, decisions or players; identity comes from the trusted active file and `PLAYER_ID`. The CLI binds the active identity once when it starts. It is an operator/debug entry point, not a shell tool exposed to the model. Do not run it concurrently with a real model decision unless deliberately participating in that same decision.

The runtime image needs Node 24, `packages/agent/src/**`, the agent manifest, and installed workspace dependencies (including Flue, Valibot and Effect). The server additionally needs `packages/agent/dist/**`; it runs as `node dist/server.mjs` from `/app/packages/agent`. No source from another package is imported. Model inference uses `AI_GATEWAY_API_KEY` and defaults to Opus 5.5 through Vercel AI Gateway; model selection honors the request override, `FLUE_MODEL`, then `MODEL_NAME`.

`PLAYER_DATA_DIR` contains `owner.json`, `active.json`, and one SHA-256-named directory per run/player/decision containing `decision.json` (scoped input, evidence, committed output). Writes use a private `.next` file and atomic rename under an exclusive `.lock` directory. Conflicting submissions fail; identical submissions are idempotent. Replayed HTTP decisions return the original committed result without invoking the model. Tools bound to an older decision fail after the active decision changes. An unsuccessful model turn closes the decision; a retry of the same input can reopen it while it remains active.

This is a local single-service filesystem adapter. A process killed during a filesystem transaction can leave `.lock` behind; it fails closed rather than guessing that a writer is dead. Stop all processes using that private volume before removing an abandoned `.lock`. Do not share a volume between player services or expose it to another player. Production durable/resumable hosting remains outside this adapter.

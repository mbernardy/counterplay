# Counterplay GamePlayer

The first Flue agent, using Opus 5.5 through Vercel AI Gateway. Scaffolded with `@flue/cli init --target node --deploy`.

`src/agents/game-player.ts` defines the player. The game runner sends scoped observations and legal choices to `POST /decide`. Flue keeps a separate durable conversation per campaign, player and model in SQLite. Only validated scratchpad notes carry into another campaign. The agent has no filesystem or omniscient game tools.

## Run with the game

In the repository root, copy `.env.example` to `.env`. Set `AI_GATEWAY_API_KEY` to your Vercel AI Gateway key and `FLUE_RUNNER_TOKEN` to a random internal token (for example, generate one with `openssl rand -hex 32`). Then:

```sh
docker compose -f compose.yaml -f compose.flue.yaml up --build -d
```

Open http://localhost:4180 and launch a model campaign. Flue is reachable only within the Compose network. The inference key is passed only to Flue. Game records and Flue conversations have separate persistent volumes.

`FLUE_MODEL` defaults to `vercel-ai-gateway/anthropic/claude-opus-5.5`. `PLAYER_MODELS` can override individual players with full Flue model specifiers.

## Local development

From this directory:

```sh
cd ../..
bun install --frozen-lockfile
cd packages/agent
cp .env.example .env
# Set AI_GATEWAY_API_KEY and FLUE_RUNNER_TOKEN in .env.
bunx flue run src/agents/game-player.ts --message "Introduce your role in META."
bun run dev
```

Checks: `bun run check:types`, `bun run build`, `node --test test/*.test.ts`.

Health checks verify the service; `inferenceConfigured` reports whether a key is present, not whether it is valid. An actual model run is required to verify credentials and model access. The evidence-based research report remains available; model research is deliberately rejected by this player bridge so full-game observations cannot enter a player conversation.

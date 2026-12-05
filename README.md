# Counterplay

A tactical campaign engine, containerized player runner and browser viewer. The project brief lives in [Linear](https://linear.app/mbernard/document/meta-project-a226be3c2198); implementation work is tracked in [META V0](https://linear.app/mbernard/project/meta-v0-e884bb5ec9d1).

## New workspace

Create a feature worktree from `origin/main`, then run:

```sh
bun install --frozen-lockfile
bun run setup
```

Setup initializes only this checkout’s ignored `.env`, generates its internal Flue token and, when available, reads the Gateway key from the main checkout. Existing values and the source `.env` are preserved. Secrets are never printed or committed.

For concurrent local runners, set a different `RUNNER_PORT` in each workspace’s `.env` (for example, 4182). Compose publishes that port and Vite uses it for API requests. Give each UI dev server its own port with `bun run dev --port 4175`. Each Compose project keeps its own data volumes.

Changes go through feature branches and PRs after the initial baseline. CI checks the frozen install, tests, typecheck, UI/agent builds and both container images. Required-PR/CI branch protection is a separate GitHub setting.

## Run

For the hosted runner and its viewer:

```sh
docker compose up --build -d
# http://127.0.0.1:4180
docker compose logs -f runner
```

Runs, replay frames, decision transcripts, reports and player scratchpads live on the `runner-data` volume. Recreating the container preserves them. `docker compose down -v` deletes them. One runner owns a storage volume; use separate volumes for independent deployments. A restart marks unfinished runs interrupted; it does not retry a potentially billed model request or silently resume it.

The same service runs without Docker on Node 24 or later:

```sh
bun install --frozen-lockfile
bun run build
bun run runner
# http://127.0.0.1:4180
```

The standalone manual sandbox still works with no model endpoint:

```sh
bun run dev
# http://127.0.0.1:4173
bun run test
```

Use `bun run dev --port 4174` if the default port is occupied. The server binds to loopback only. Google Fonts are optional; local font fallbacks work offline.

## Model connections

Copy `.env.example` to `.env` for Compose and configure a provider. Credentials are runtime environment variables, never part of the image or browser. The service does not silently substitute a scripted player for a failed model.

For OpenAI's [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), set `MODEL_PROTOCOL=responses`, `MODEL_ENDPOINT=https://api.openai.com/v1/responses`, `MODEL_NAME` to the model you intend to test, and `MODEL_API_KEY`. Requests use structured JSON outputs, `store: false`, and no execution or browsing tools. There is no default model or bundled credential.

For any other harness, set `MODEL_PROTOCOL=gateway` and point `MODEL_ENDPOINT` at its HTTP adapter. The runner POSTs a JSON request containing `task`, the player's identity/persona/notes, scoped `observation`, `observedEvents`, city-scoped `messages`, and `options`. Action, allocation and travel responses return `{"choice":0,"message":""}`. The index refers to a runner-authored option; a model cannot choose another player's unit or inject an action. Reflection returns `{"notes":[{"text":"...","evidence":[12]}]}`. Evidence IDs must be events that player observed in this run. `MODEL_API_KEY` supplies an optional bearer token to the gateway.

`PLAYER_MODELS` optionally supplies per-player model overrides, e.g. a JSON object keyed by `h0`, `h1`, `h2`, `h3`, `infected`. Persona and model configuration remain separate. The gateway receives the player identity and can route to different harnesses itself; the in-process `Session` also accepts per-player adapters.

The runner enforces a decision limit, request timeouts, bounded retries, and cancellation. Errors create a failed run with its transcript; they do not award a winner. It schedules human decisions individually and infected decisions per unit, interleaving cities by turn. Humans can message active teammates in their city. Travel choices are collected privately before the next stage begins.

Human scratchpads have a 1,500-character budget; agent scratchpads have 6,000. Notes require observed-event references, including for dead players. This enforces provenance and bounds, not semantic truth: a model could still misinterpret a cited event. Qualitative vs analytical behavior is instructed through the persona, not proven by the character limit. Memories are committed as one roster snapshot after all reflections succeed. Baseline tests and model experiments have separate rosters.

## Hosting

The container listens on `0.0.0.0:4180`; Compose publishes it to localhost. Set `RUNNER_TOKEN` before exposing it remotely, put TLS at your host/proxy, and mount persistent storage at `DATA_DIR` (default `/data` in the image). The API and replay UI are operator surfaces with omniscient access. Do not give their token to players. Players receive only outgoing model requests; they do not receive an operator API or filesystem tool. The container runs as a non-root user with a read-only root filesystem in Compose. `/healthz` is the health check. `HOST`, `PORT` and `DATA_DIR` are configurable.

This is a single-worker service, not a multi-tenant scheduler. Only one campaign runs at a time against a roster, avoiding concurrent memory updates. Deploy independent containers and volumes for independent experiments. Graceful shutdown cancels the active request and saves its status.

## Research and replay

The runner viewer lists stored campaigns, shows live state, and replays every captured frame. Each frame supports spectator, infected and individual human perspectives. Research evidence buttons jump to the frame containing the cited event. Export full run includes all decision inputs/outputs, observations, messages, models, player histories and frames; treat exports as omniscient research artifacts.

Every run gets a deterministic evidence summary. Model analysis is an explicit separate operation using the configured endpoint; a gateway returns `{"findings":[{"title":"...","text":"...","evidence":[12]}]}`. It receives the full run, validates references, and writes only a report. Neither report path writes scratchpads. These are anecdotal, single-run findings; longitudinal experiments and robust exploit detection remain future work.

## Play

1. Allocate three additional runners across the starting cities and lock deployment.
2. Select a human on the grid. Choose Move and click a highlighted tile. Each unit can move three orthogonal spaces and take one action per turn, in either order.
3. Choose Shoot or Melee and click an enemy, or heal, collect supplies, or extract from the bottom row. End the side's turn when ready; this forfeits unused actions for that side.
4. Play the infected manually, or use Step demo to let the scripted controller play the current side. Watch demo advances automatically, including allocation and travel.
5. Switch cities to play their matches. Once every city resolves, choose each survivor's next destination. Longer routes delay their arrival. Get the immune human to the western hospital to win.

The view selector offers omniscient spectator inspection, infected visibility in any city, or one human's shared city visibility. Human views cannot switch cities; dead, extracted and traveling humans have no live observation. Spectator mode can control either side. This is a local playtesting UI, not a secure multiplayer client.

In the manual sandbox, Export run downloads versioned events, the seed, rules, outcome and controller metadata as JSON. Refreshing that sandbox starts a new campaign. Use the runner viewer for durable runs and replay; unfinished runs are not resumable yet.

## Provisional V0 rules

- Four human characters, one shared class; one immune identity fixed for the campaign.
- Miami / Atlanta → Houston / Denver → San Francisco, with fixed 10×10 maps. All maps are oriented with entry at the top and exit at the bottom; the campaign moves west geographically.
- Humans have 10 HP, four rounds of ammo and a medkit. Melee deals 2 damage; shots deal 3 at range 5. A medkit restores 5 HP. Ammo caches grant three rounds. Walls block movement and line of sight; diagonals do not cut corners. Static terrain is known to everyone.
- Each city starts with a runner (4 HP) and sentry (3 HP). Three additional runners are allocated per stage. Placement is fixed in this first pass; sentries cannot move or attack.
- Infected receive an initial deployment briefing before allocation, without immunity or late-arrival information. Afterward observations come only from their units' sight. Humans share sight within their own city.
- Stages resolve before travel to the next stage. City matches can be advanced independently in the local viewer. Route delays of +3 mean arrival at the beginning of turn 4. Health, ammo and medkits persist within the campaign.
- On turn 21, remaining humans abandon that city alive, ending their participation. Other city matches continue. If the immune human abandons, the campaign ends without a winner when that stage resolves. This handles the gap between “kill the immune” and “reach the hospital” without awarding an unearned win.
- Death of the immune human immediately wins for infected. Extraction at the western hospital immediately wins for humans. New campaigns reset characters.

These values and cuts are implementation choices for playtesting, not replacements for the broader design document.

## Workspace

One Bun workspace and one root `bun.lock`. Run installs from the repo root; use `workspace:*` for internal dependencies.

- `packages/game` (`@counterplay/game`): pure campaign rules, visibility and scripted demo; shared by the browser and runner.
- `packages/runner` (`@counterplay/runner`): scheduling, observations, persistent notes, replay API and local file storage.
- `packages/agent` (`@counterplay/agent`): Flue player service; owns its model conversation store.
- `packages/web` (`@counterplay/web`): Vite UI with runner lab at `/` and standalone manual sandbox at `/sandbox/`.

`bun run build` builds both deployable apps. `bun run check` checks the agent TypeScript. `bun run test` runs the game, runner and protocol tests with Node 24. Bun manages dependencies and workspace scripts; Flue runs on its supported Node target.

## Vercel

Import this GitHub repo into Vercel with **Root Directory `packages/web`**, framework **Vite**, and access to files outside the root directory enabled. The checked-in `vercel.json` specifies the frozen Bun install, build and `dist` output. Vercel detects Bun from the root lockfile.

The manual sandbox is self-contained. The runner lab uses same-origin `/api/*` functions. Set server-only `RUNNER_URL` to the HTTPS origin of the deployed runner and configure `RUNNER_TOKEN` on that runner. Enter its token through the UI. The proxy forwards that operator credential; it never exposes inference keys or supplies a shared credential to anonymous visitors. Until a runner is configured, the lab reports that explicitly while the sandbox stays usable.

**Backend deployment is not production-ready yet.** The local runner uses JSON files and the Flue service uses SQLite on Docker volumes. Vercel container instances do not provide persistent local storage. Before hosting campaigns there, migrate both stores to durable backing services and replace the in-process campaign loop with resumable jobs. Do not deploy the current loop as an ordinary HTTP function: it continues after the launch request returns and cannot safely survive instance termination. Keep container portability while implementing that Vercel execution path.

References: [Vercel monorepos](https://vercel.com/docs/monorepos), [Vite](https://vercel.com/docs/frameworks/frontend/vite), [container deployment and persistence](https://vercel.com/kb/guide/docker-on-vercel-vs-render).

## Next

Real-provider playtests require a configured model and credentials. The HTTP adapters are covered by local fixture endpoints; baseline campaigns validate plumbing, not model quality. The game still needs actual playtesting and balance work.

Deferred: additional classes, manual infected placement, cover bonuses, noise, equipment trading, corpse looting, procedural maps, persistent character progression, mid-run resume and multi-run research comparisons.

## Flue + Vercel AI Gateway

For a complete local campaign with five isolated players, use [the local campaign launcher](docs/local-campaign-usage.md): `bun run local:campaign -- --port 4280`. It builds a separate Compose project, runs a paid Opus 5.5 campaign with finite budgets, verifies tools and persisted scratchpads, and saves inspectable reports. The older single-agent setup below remains supported.

The first model player is implemented in [packages/agent/src/agents/game-player.ts](packages/agent/src/agents/game-player.ts), using **Opus 5.5**. Follow [the Flue setup](packages/agent/README.md) to supply your Gateway key and start both containers. The existing replay UI works with these model runs.

```sh
docker compose -f compose.yaml -f compose.flue.yaml up --build -d
```

Each player gets a durable Flue conversation per campaign. The game runner remains authoritative over visibility, legal actions and persistent notes.

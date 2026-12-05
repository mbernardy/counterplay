# Five-player local campaign

Requires Node 24, Bun, Docker with Compose, and a Vercel AI Gateway key. Run `bun install --frozen-lockfile` and `bun run setup` from the repository root. Setup initializes the ignored `.env` without modifying the main checkout's environment. Set `AI_GATEWAY_API_KEY` there if setup could not find one. Never paste keys into commands or reports.

After the runner and agent implementations have been integrated, run:

```sh
bun run local:campaign -- --port 4280 --seed 0 --max-decisions 1200 --timeout-seconds 7200
```

This command makes paid model calls. It builds and starts a standalone six-container stack, launches one model campaign, waits at most two hours after launch, then exports and verifies the result. The default model is `vercel-ai-gateway/anthropic/claude-opus-5.5`; existing `FLUE_MODEL` and `PLAYER_MODELS` overrides are supported. The decision budget is enforced by the runner; timeout, decision-cap exhaustion, infrastructure failures, and incomplete reflections all produce a nonzero exit and a failed verification report. A legitimate terminal outcome may have no winner.

The launcher generates a fresh `counterplay-accept-*` Compose project and unique credentials on every invocation. Port 4280 is separate from the existing localhost:4180 stack; concurrent acceptance runs must use distinct `--port` values. Port 4180 is refused, and an occupied port fails before startup. An existing project directory is never reused by `run`. Do not combine `compose.local-campaign.yaml` with either of the older Compose files. Existing baseline and single-agent stacks and volumes remain available unchanged.

Each of `h0`, `h1`, `h2`, `h3`, and `infected` has one Flue container with fixed identity, its own bearer credential and private named volume. The runner maps all five identities to their individual endpoints. Players receive the Gateway key for inference, but no operator credential, source mount, Docker socket, other player's volume, or authoritative game/runner source. Only the runner publishes a localhost port. Containers run as non-root with read-only root filesystems and dropped capabilities. The shared Docker network is transport connectivity, not permission to read another player's data; bearer tokens enforce the per-player boundary.

Artifacts are written under the printed `data/local-campaign/<project>/` path, with private directory/file permissions. `run.json` contains the omniscient transcript and replay frames; `research-report.json` contains the deterministic evidence report; `verification.json` records pass/fail, terminal outcome, per-player tool-driven turn counts and memory checks. `roster-after-restart.json` and `next-campaign-roster.json` show persisted notes. The latter comes from the exact `loadPlayers` function used by campaign creation, invoked in the runner without another model campaign. Verification requires every applied decision to have ordered successful state/options/move tools, and every player (including dead or departed players) to read and update its scratchpad with matching output. It also requires at least one new persisted evidence-bound note per player. These checks are stricter than accepting a direct final JSON response.

The private `credentials.json` is needed to manage this stack. Do not publish it. Reports and captured logs redact the known credentials, but the campaign artifacts contain private player observations and memory and should still be treated as operator research data. Avoid `docker compose config` or `docker inspect` output when sharing diagnostics: resolved container environments contain secrets.

Successful runs leave the stack available for inspection. Failures attempt cancellation and stop only that generated project to avoid continued inference. To collect fresh diagnostics or safely remove the stopped containers/network, use the exact printed project:

```sh
bun run local:campaign -- diagnostics --project counterplay-accept-<printed-suffix>
bun run local:campaign -- down --project counterplay-accept-<printed-suffix>
```

Cleanup never passes `--volumes`, never prunes Docker, and preserves every old volume, credential file and artifact. A forced interruption may leave containers running; use the printed `down` command. Build/startup is bounded to 20 minutes and service health to three minutes; inspect `startup.txt`, `compose-status.txt`, `compose-logs.txt` and `verification.json` for failures.

`bun run test:local-campaign` runs structural topology and synthetic transcript checks without model calls. The root `bun run test` includes those checks. These fixtures are not a real model decision or a complete real-model campaign; only a successful supervised acceptance run supplies that evidence. The legacy single-agent code cannot satisfy this verifier.

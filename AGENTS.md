# Counterplay

## Workspace and hosting

- Use Bun workspaces and the root `bun.lock`; install dependencies from the repo root. Do not add npm lockfiles or independent installs.
- Keep packages focused: `game` is pure shared rules, `runner` owns campaigns and memory, `agent` owns Flue conversations, and `web` owns the UI and Vercel-facing routes.
- Import shared code through package exports and `workspace:*` dependencies, not paths into another package's source.
- UIs must build for Vercel. Never put inference keys or shared operator credentials into browser environment variables.
- Containers remain supported for runners. Production Vercel execution must use durable external storage and resumable jobs; local JSON/SQLite volumes are development adapters.
- Run `bun run test`, `bun run check`, and `bun run build` for changes affecting package boundaries. Node 24 runs the Flue service and Node test suite; Bun owns installation and scripts.
- Preserve ignored `.env` files when moving or updating workspaces.
- New work uses a feature branch in its own Orca worktree, based on `origin/main`, and merges through a PR. Do not push a feature branch directly to remote `main` unless explicitly requested.
- Run `bun run setup` in a new checkout to initialize its ignored environment. It can read the main checkout's Gateway key but never writes that source file. Give concurrent local runners distinct `RUNNER_PORT` values.

- Before starting a dev server, check whether one is already running or the app is reachable. Use `bun run dev`, not `npm run dev`.
- Model inference uses Vercel AI Gateway. Do not introduce direct provider credentials for these flows. Check project and workspace configuration before declaring live testing blocked; an empty shell environment alone is not evidence. Never print secrets.
- Keep test mutations in isolated local stores, not production data or another workspace's volumes. Give concurrent UI dev servers distinct ports as well.
- Distinguish baseline/fixture tests, a real model decision and a complete model campaign when reporting validation.

## Effect and service design

- Follow [docs/effect-services.md](docs/effect-services.md) for new or materially changed server workflows, services, repositories, layers and routes.
- Use Effect for workflows coordinating persistence, model calls, authorization, retries or other external dependencies. Keep deterministic game rules and small pure helpers independent of Effect. Adopt incrementally; do not rewrite unrelated stable code for consistency.
- Define injectable `Context.Tag` capabilities with named inputs, typed expected errors, and explicit `Live` and test layers. Requirements propagate to the composition root.
- Repositories own simple persistence operations and atomic mechanics. Services own workflow policy and business constraints. Routes decode transport input, provide layers, map errors and run the completed program.
- Do not call `Effect.runSync` or `Effect.runPromise` inside services or repositories, or construct sibling services and SDK clients there.
- Use meaningful JSDoc for exported contracts, operations and non-obvious invariants. Keep local `//` comments brief; explain behavior rather than narrating syntax.

## Anti-slop

- Decode external data at its owning boundary and carry domain types inward. Do not replace schemas with scattered `typeof` checks, assertions or generic dictionaries.
- Preserve type evidence. Avoid widening then asserting, chained casts, anonymous `object`/`unknown` service contracts and reflection used to bypass known shapes. Prefer inference, named contracts and `satisfies`. Explain unavoidable assertions with a specific safety justification.
- Test services with injected, faithful layers rather than mocking imported application modules. Keep clock, randomness, IDs and providers injectable when they affect behavior.
- Compose Effect services through tags and layers; runtime callers should not import project-local `make<Service>` constructors.
- Do not disable rules, add blanket ignores or weaken types to make checks pass. Fix the owning abstraction; narrow exceptions need concrete reasons.
- **Current status:** Effect 3 is installed in `packages/agent` for the local player service work; existing Promise code is being adopted incrementally. The anti-slop Oxlint plugins are not installed. These are design/review requirements, not claims of automated enforcement. Use the `install-anti-slop` skill when installing lint enforcement; enable generic rules and Effect rules for Effect code. The constructor-import rule does not cover package-alias imports, so review those explicitly.

## Orca orchestration

Use supervised Orca orchestration for substantial work split into independent tickets when the root agent coordinates and integrates results. Small edits and routine local investigation do not need workers.

- Read the current `orchestration` skill for task state, dispatch and messaging, and `orca-cli` for worktrees, terminals and browser control. Follow their version-matched commands rather than old terminal-launch recipes. Do not use raw `git worktree` commands for Orca-managed workspaces.
- Prefer fresh Codex worker sessions unless the user requests another agent. Choose model and reasoning effort deliberately from the current local catalog (`codex debug models`), rather than accidentally inheriting the global default.
- Use a lightweight model for bounded mechanical work, a general coding model for ordinary features and reviews, and a stronger reasoning model for ambiguous architecture, difficult debugging or security-sensitive changes. Start with the lowest effort likely to succeed; reserve very high effort for unusually hard tasks. Do not hardcode a stale model roster here.
- Do not bypass approvals or sandboxing unless explicitly authorized by the user. A worker's scope remains bounded by its task regardless of execution mode.

### Coordinator responsibilities

1. Establish shared architecture and contracts, then create and push a root feature/integration branch from `origin/main` before creating child worktrees.
2. Read all requested tickets and blockers. Build a small task DAG; dispatch only ready work. Specify scope, non-goals, owned files, acceptance criteria, validation commands and PR target for every task.
3. Give each ticket a child worktree and branch. Set both the explicit Git base (integration branch) and Orca parent (root worktree); lineage and ancestry are separate.
4. Run tickets concurrently only when contracts and file ownership do not overlap. Serialize shared-file changes or extract a prerequisite first. Do not have multiple workers independently change the engine, shared protocol, root lockfile or storage schema.
5. Stay available to coordinate. Monitor completion, escalation and decision gates; answer questions and review every diff and validation result. A heartbeat, timeout or idle terminal is not completion. Workers report `worker_done` once per dispatch using the skill's protocol.
6. Send review fixes to the owning worker. Integrate approved child PRs into the root branch in dependency order, validate each wave, and update dependent workers before dispatching them.
7. Open one project-level PR from the fully integrated root branch to `main`. Child PRs target the integration branch, never `main`.
8. Keep authorized Linear updates aligned with reality: In Progress after dispatch, Done only after integration and validation. Include ticket keys in task and PR context when tickets exist.

## Pull requests

- Squash-merge PRs (`gh pr merge --squash`), including child PRs into integration branches. GitHub is configured to allow squash merges only. Use the PR title and body for the resulting commit; do not create merge commits or use rebase merges.
- Use concise outcome-focused titles and include associated Linear keys. Explain resulting behavior and meaningful validation; create ready-for-review PRs unless drafts were requested.
- Before merging, check CI on the latest commit, resolve review requests, confirm mergeability and respect branch protection. Never bypass required checks or use an admin override.

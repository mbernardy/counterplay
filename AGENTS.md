# Counterplay

- Use Bun workspaces and the root `bun.lock`; install dependencies from the repo root. Do not add npm lockfiles or independent installs.
- Keep packages focused: `game` is pure shared rules, `runner` owns campaigns and memory, `agent` owns Flue conversations, and `web` owns the UI and Vercel-facing routes.
- Import shared code through package exports and `workspace:*` dependencies, not paths into another package's source.
- UIs must build for Vercel. Never put inference keys or shared operator credentials into browser environment variables.
- Containers remain supported for runners. Production Vercel execution must use durable external storage and resumable jobs; local JSON/SQLite volumes are development adapters.
- Run `bun run test`, `bun run check`, and `bun run build` for changes affecting package boundaries. Node 24 runs the Flue service and Node test suite; Bun owns installation and scripts.
- Preserve ignored `.env` files when moving or updating workspaces.
- New work uses a feature branch in its own Orca worktree, based on `origin/main`, and merges through a PR. Do not push a feature branch directly to remote `main` unless explicitly requested.
- Run `bun run setup` in a new checkout to initialize its ignored environment. It can read the main checkout's Gateway key but never writes that source file. Give concurrent local runners distinct `RUNNER_PORT` values.

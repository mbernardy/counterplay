import { Effect, Layer } from 'effect';
import * as v from 'valibot';
import { PlayerIdSchema } from './protocol.ts';
import { PlayerRepository, PlayerRepositoryLive } from './player-store.ts';
import { PlayerServiceLive } from './player-service.ts';

/** Trusted process configuration is shared by HTTP, native tools and the source CLI. */
export function playerConfiguration(env: NodeJS.ProcessEnv = process.env) {
  return {
    playerId: v.parse(PlayerIdSchema, env.PLAYER_ID),
    directory: env.PLAYER_DATA_DIR ?? '/data/player',
  };
}

/** Compose once at each adapter boundary; service code never executes its own runtime. */
export function playerLayer(config = playerConfiguration()) {
  const repository = PlayerRepositoryLive(config);
  return Layer.merge(repository, PlayerServiceLive.pipe(Layer.provide(repository)));
}

/** The CLI binds the current identity once before any command is evaluated. */
export const activeIdentity = Effect.flatMap(PlayerRepository, repository => repository.active());

import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { timingSafeEqual } from 'node:crypto';
import { Effect, Either } from 'effect';
import { defaultModel, modelSpecifier } from './model.ts';
import { parseDecisionRequest } from './protocol.ts';
import type { Identity } from './protocol.ts';
import { playerConfiguration, playerLayer } from './player-runtime.ts';
import { PlayerService } from './player-service.ts';
import { requestIdentity } from './player-store.ts';

/** The Flue adapter must settle or abort the model turn before returning. */
export interface PlayerConversation {
  run(input: { identity: Identity; model: string; task: string; signal: AbortSignal }): Promise<void>;
}

/** Authenticated bridge; raw Flue conversation routes are deliberately not exposed. */
export function playerApp(conversation: PlayerConversation, env: NodeJS.ProcessEnv = process.env) {
  const app = new Hono();
  let running = false;
  app.get('/healthz', c => c.json({ ok: true, provider: 'vercel-ai-gateway', inferenceConfigured: !!env.AI_GATEWAY_API_KEY }));
  app.use('*', async (c, next) => {
    const token = env.FLUE_RUNNER_TOKEN;
    if (!token || !env.PLAYER_ID) return c.json({ error: 'Configure PLAYER_ID and FLUE_RUNNER_TOKEN' }, 503);
    const actual = Buffer.from(c.req.header('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${token}`);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return c.json({ error: 'Unauthorized' }, 401);
    return next();
  });
  app.use('*', bodyLimit({ maxSize: 2_000_000 }));
  app.post('/decide', async c => {
    let config;
    try { config = playerConfiguration(env); }
    catch { return c.json({ error: 'Invalid fixed player configuration' }, 503); }
    let request;
    try { request = parseDecisionRequest(await c.req.json()); }
    catch { return c.json({ error: 'Invalid scoped decision request' }, 400); }
    if (request.player.id !== config.playerId) return c.json({ error: 'Player identity mismatch' }, 403);
    if (!env.AI_GATEWAY_API_KEY) return c.json({ error: 'Set AI_GATEWAY_API_KEY in the Flue container environment' }, 503);
    let model;
    try { model = modelSpecifier(request.model ?? env.FLUE_MODEL ?? env.MODEL_NAME ?? defaultModel); }
    catch { return c.json({ error: 'Invalid Gateway model' }, 400); }
    if (running) return c.json({ error: 'Player already has an active model turn' }, 409);
    running = true;
    const layer = playerLayer(config);
    const identity = requestIdentity(request);
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(55_000)]);
    let admitted = false;
    try {
      const begin = await Effect.runPromise(Effect.flatMap(PlayerService, service => service.begin({ request })).pipe(Effect.provide(layer), Effect.either));
      if (Either.isLeft(begin)) return c.json({ error: begin.left.message }, begin.left.code === 'storage' ? 503 : 409);
      if (begin.right.response) return c.json({ ...begin.right.response, toolCalls: begin.right.toolCalls });
      admitted = true;
      await conversation.run({ identity, model, task: request.task, signal });
      const result = await Effect.runPromise(Effect.flatMap(PlayerService, service => service.result({ identity })).pipe(Effect.provide(layer), Effect.either));
      if (Either.isLeft(result)) return c.json({ error: result.left.message }, 502);
      return c.json(result.right);
    } catch {
      return c.json({ error: 'Flue tool decision failed' }, 502);
    } finally {
      try {
        if (admitted) await Effect.runPromise(Effect.flatMap(PlayerService, service => service.close({ identity })).pipe(Effect.provide(layer), Effect.either));
      } finally { running = false; }
    }
  });
  return app;
}

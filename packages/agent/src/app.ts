import { createAgentRouter } from '@flue/runtime/routing';
import { Hono } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { init } from '@flue/runtime';
import { bodyLimit } from 'hono/body-limit';
import { GamePlayer } from './agents/game-player.ts';
import { defaultModel, modelSpecifier } from './model.ts';
import { conversationId, parseDecisionRequest, parseReply } from './protocol.ts';

const app = new Hono();

app.get('/healthz', (c) => c.json({ ok: true, provider: 'vercel-ai-gateway', inferenceConfigured: !!process.env.AI_GATEWAY_API_KEY }));
app.use('*', async (c, next) => {
  const token = process.env.FLUE_RUNNER_TOKEN;
  if (!token) return c.json({ error: 'Configure FLUE_RUNNER_TOKEN for the HTTP service' }, 503);
  const actual = Buffer.from(c.req.header('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return c.json({ error: 'Unauthorized' }, 401);
  return next();
});
app.use('*', bodyLimit({ maxSize: 2_000_000 }));
app.route('/agents/game-player', createAgentRouter(GamePlayer));

// The runner owns this bridge. Models have no tool for calling it or reading other conversations.
app.post('/decide', async (c) => {
  try {
    const request = parseDecisionRequest(await c.req.json());
    if (!process.env.AI_GATEWAY_API_KEY) return c.json({ error: 'Set AI_GATEWAY_API_KEY in the Flue container environment' }, 503);
    const model = modelSpecifier(request.model ?? process.env.FLUE_MODEL ?? defaultModel);
    const handle = init(GamePlayer, { id: conversationId(request.runId, request.player.id, model) });
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(55_000)]);
    try {
      const receipt = await handle.dispatch({ initialData: { playerId: request.player.id, model }, message: { kind: 'user', body: JSON.stringify(request) } });
      const reply = await handle.read(receipt, { signal });
      return c.json(parseReply(reply.text, request));
    } catch (error) {
      if (signal.aborted) await handle.abort();
      throw error;
    }
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Flue decision failed' }, 502);
  }
});

export default app;

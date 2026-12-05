import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Effect, Layer, ManagedRuntime } from 'effect';
import * as v from 'valibot';
import { JsonSchema, MoveSchema, parseDecisionRequest } from '../src/protocol.ts';
import type { DecisionRequest } from '../src/protocol.ts';
import { PlayerRepositoryLive, PlayerRepositoryTest, requestIdentity } from '../src/player-store.ts';
import { PlayerService, PlayerServiceLive } from '../src/player-service.ts';
import type { PlayerCommand } from '../src/player-service.ts';
import { playerTools } from '../src/player-tools.ts';
import { parseCli } from '../src/player-cli.ts';
import { playerApp } from '../src/bridge.ts';
import { playerLayer } from '../src/player-runtime.ts';

function request(patch: Partial<DecisionRequest> = {}) {
  return parseDecisionRequest({
    runId: 'test-campaign', decisionId: 'decision-1', task: 'action',
    player: { id: 'h0', persona: 'human', notes: [{ text: 'Old lesson', evidence: [0] }] },
    observation: { city: { name: 'west' }, units: ['h0'] },
    options: [{ action: 'wait' }, { action: 'move' }],
    observedEvents: [{ id: 1, text: 'Waited in west' }],
    ...patch,
  });
}
const fixture = request();
const identity = requestIdentity(fixture);
const readState: PlayerCommand = { name: 'getGameState', arguments: {} };
const readOptions: PlayerCommand = { name: 'getOptions', arguments: {} };
const move: PlayerCommand = { name: 'makeMove', arguments: { choice: 0, message: '' } };
const scratchpad: PlayerCommand = { name: 'getScratchpad', arguments: {} };
const reflection: PlayerCommand = { name: 'updateScratchpad', arguments: { notes: [{ text: 'Wait when blocked', evidence: [1] }] } };

const OfferedOptionsSchema = v.strictObject({
  decisionId: v.string(), task: v.string(),
  options: v.array(v.strictObject({ choice: v.number(), option: JsonSchema })),
});

for (const task of ['action', 'allocate', 'travel'] as const) {
  test(`${task}: explicit choices preserve and select exact first, middle and last offered payloads`, async t => {
    const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('h0'))));
    t.after(() => runtime.dispose());
    const options = Array.from({ length: 17 }, (_, index) => task === 'action'
      ? { action: 'move', target: `tile-${index}` }
      : task === 'allocate'
        ? { allocation: { west: index, east: 16 - index }, units: [`unit-${index}`] }
        : { destination: `city-${index}`, route: ['west', `city-${index}`] });
    for (const target of [0, 8, 14, 16]) {
      const input = request({ decisionId: `${task}-${target}`, task, options });
      const before = structuredClone(input);
      const bound = requestIdentity(input);
      await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
      const call = (command: PlayerCommand) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: bound, command })));
      await call(readState);
      const offered = v.parse(OfferedOptionsSchema, await call(readOptions));
      assert.equal(offered.decisionId, input.decisionId);
      assert.equal(offered.task, task);
      assert.equal(offered.options.length, 17);
      assert.deepEqual(offered.options.map(entry => entry.option), before.options);
      const selected = offered.options.find(entry => JSON.stringify(entry.option) === JSON.stringify(before.options[target]));
      assert.ok(selected);
      assert.equal(selected.choice, target);
      for (const choice of [-1, 0.5, 17]) {
        await assert.rejects(call({ name: 'makeMove', arguments: { choice, message: '' } }), /Invalid/);
      }
      await assert.rejects(runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity: bound }))), /No tool submission/);
      const committed = v.parse(MoveSchema, await call({ name: 'makeMove', arguments: { choice: selected.choice, message: '' } }));
      assert.deepEqual(input.options[committed.choice], selected.option);
      assert.deepEqual(input, before);
      const saved = await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
      assert.deepEqual(saved.request, before);
      assert.deepEqual(saved.toolCalls[1], {
        name: 'getOptions', decisionId: input.decisionId, arguments: {}, result: { ok: true, data: { count: 17 } },
      });
      const next = request({ decisionId: `${task}-${target}-next`, task, options: [{ action: 'wait' }] });
      await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: next })));
      await assert.rejects(call({ name: 'makeMove', arguments: committed }), /no longer active/);
      const pending = await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: next })));
      assert.equal(pending.response, undefined);
      assert.deepEqual(pending.toolCalls, []);
      await runtime.runPromise(Effect.flatMap(PlayerService, s => s.close({ identity: requestIdentity(next) })));
    }
  });
}

for (const adapter of ['memory', 'files'] as const) {
  test(`${adapter}: scoped lifecycle, atomic duplicate handling, and stale decision rejection`, async t => {
    const directory = await mkdtemp(join(tmpdir(), 'player-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const repository = adapter === 'memory' ? PlayerRepositoryTest('h0') : PlayerRepositoryLive({ directory, playerId: 'h0' });
    const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(repository)));
    t.after(() => runtime.dispose());
    const begin = (input: DecisionRequest) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
    const call = (command: PlayerCommand, bound = identity) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: bound, command })));
    await begin(fixture);
    await assert.rejects(call(move), /Call getGameState and getOptions/);
    await assert.rejects(call(readState, { ...identity, playerId: 'h1' }), /identity mismatch/);
    await assert.rejects(call({ name: 'getGameState', arguments: { city: 'east' } }), /outside/);
    const state = await call(readState);
    assert.deepEqual(v.parse(v.object({ observation: v.unknown() }), state).observation, fixture.observation);
    await call(readOptions);
    await assert.rejects(call({ name: 'makeMove', arguments: { choice: 2, message: '' } }), /Invalid/);
    const submissions = await Promise.all([call(move), call(move)]);
    assert.deepEqual(new Set(submissions.map(value => JSON.stringify(value))), new Set([
      JSON.stringify({ choice: 0, message: '' }), JSON.stringify({ duplicate: true, choice: 0, message: '' }),
    ]));
    await assert.rejects(call({ name: 'makeMove', arguments: { choice: 1, message: '' } }), /already committed/);
    const complete = await begin(fixture);
    assert.equal(complete.toolCalls.length, 3);
    assert.deepEqual(complete.response, { choice: 0, message: '' });
    await assert.rejects(begin(request({ options: [{ action: 'different' }] })), /reused/);
    const next = request({ decisionId: 'decision-2', task: 'travel' });
    await begin(next);
    await assert.rejects(call(move), /no longer active/);
    assert.deepEqual((await begin(fixture)).response, { choice: 0, message: '' });
    await assert.rejects(call(readState, { ...identity, runId: 'other' }), /no longer active/);
  });
}

test('infected may read only supplied cityObservations; allocation and travel use offered options', async t => {
  const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('infected'))));
  t.after(() => runtime.dispose());
  const input = request({ player: { id: 'infected', persona: 'agent', notes: [] }, task: 'allocate', cityObservations: { east: { units: ['infected-visible'] } } });
  const bound = requestIdentity(input);
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
  const call = (command: PlayerCommand) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: bound, command })));
  await assert.rejects(call({ name: 'getGameState', arguments: { city: 'west' } }), /outside/);
  await assert.rejects(call({ name: 'getGameState', arguments: { city: 'toString' } }), /outside/);
  const state = await call({ name: 'getGameState', arguments: { city: 'east' } });
  assert.deepEqual(v.parse(v.object({ observation: v.unknown() }), state).observation, { units: ['infected-visible'] });
  await call(readOptions);
  assert.deepEqual(await call(move), { choice: 0, message: '' });
});

test('reflection requires scratchpad, cites only observed events, and never edits another player', async t => {
  const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('h0'))));
  t.after(() => runtime.dispose());
  const input = request({ task: 'reflect', options: [], observation: null });
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
  const call = (command: PlayerCommand) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity, command })));
  await assert.rejects(call(reflection), /getScratchpad/);
  const notes = await call(scratchpad);
  assert.deepEqual(v.parse(v.object({ notes: v.unknown(), observedEvents: v.unknown() }), notes), { notes: input.player.notes, observedEvents: input.observedEvents });
  await assert.rejects(call(move), /not valid/);
  await assert.rejects(call({ name: 'updateScratchpad', arguments: { notes: [{ text: 'Unknown outcome', evidence: [2] }] } }), /Invalid/);
  await assert.rejects(call({ name: 'updateScratchpad', arguments: { notes: [{ text: 'x'.repeat(1501), evidence: [1] }] } }), /Invalid/);
  assert.deepEqual(await call(reflection), reflection.arguments);
  const result = await runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity })));
  assert.deepEqual(v.parse(v.object({ notes: v.unknown() }), result).notes, reflection.arguments.notes);
});

test('native Flue definitions execute the service and commit without final JSON', async t => {
  const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('h0'))));
  t.after(() => runtime.dispose());
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: fixture })));
  const definitions = playerTools(command => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity, command }))));
  assert.deepEqual(definitions.map(tool => tool.name), ['getGameState', 'getOptions', 'makeMove', 'getScratchpad', 'updateScratchpad']);
  const log = { info() {}, warn() {}, error() {} };
  const context = { toolCallId: 'test-tool', log };
  await assert.rejects(runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity }))), /final text alone/);
  await definitions[0].run({ ...context, data: v.parse(definitions[0].input, {}) });
  const options = await definitions[1].run({ ...context, data: v.parse(definitions[1].input, {}) });
  assert.deepEqual(options.output, {
    decisionId: fixture.decisionId, task: fixture.task,
    options: [{ choice: 0, option: { action: 'wait' } }, { choice: 1, option: { action: 'move' } }],
  });
  const submission = await definitions[2].run({ ...context, data: v.parse(definitions[2].input, { choice: 0 }) });
  assert.equal(submission.terminate, true);
  assert.deepEqual(submission.output, { choice: 0, message: '' });
  const result = await runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity })));
  const parsed = v.parse(v.object({ toolCalls: v.array(v.object({ name: v.string() })) }), result);
  assert.deepEqual(parsed.toolCalls.map(call => call.name), ['getGameState', 'getOptions', 'makeMove']);
  const reflectionRequest = request({ decisionId: 'reflection', task: 'reflect', options: [] });
  const reflectionIdentity = requestIdentity(reflectionRequest);
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: reflectionRequest })));
  const reflectionTools = playerTools(command => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: reflectionIdentity, command }))));
  await reflectionTools[3].run({ ...context, data: {} });
  const reflected = await reflectionTools[4].run({ ...context, data: reflection.arguments });
  assert.equal(reflected.terminate, true);
  assert.deepEqual(reflected.output, reflection.arguments);
  const agentSource = await readFile(new URL('../src/agents/game-player.ts', import.meta.url), 'utf8');
  assert.match(agentSource, /playerTools\(command/);
  assert.match(agentSource, /useTool\(tool\)/);
  assert.match(agentSource, /useDelivery\(\)/);
  assert.doesNotMatch(agentSource, /useSandbox|useSubagent/);
});

test('malformed request/CLI input and arbitrary path or player selectors fail closed', () => {
  for (const patch of [
    { decisionId: undefined }, { observedEvents: [{ id: '1' }] }, { observedEvents: [null] },
    { cityObservations: { east: {} } }, { player: { id: 'h0', persona: 'unknown' } },
  ]) assert.throws(() => parseDecisionRequest({ ...fixture, ...patch }));
  for (const argv of [
    ['act', '{'], ['act', '{"choice":-1}'], ['act', '{"choice":0.5}'],
    ['act', '{"choice":0,"playerId":"h1"}'], ['state', '{"path":"/etc/passwd"}'],
    ['scratchpad', '{"player":"h1"}'], ['reflect', '{"notes":[{"text":"x","evidence":[]}]}'],
    ['state', '{}', '/other'], ['unknown'],
  ]) assert.throws(() => parseCli(argv));
  assert.deepEqual(parseCli(['act', '{"choice":0}']), move);
});

test('tool evidence overflow rejects the operation without silently dropping evidence', async t => {
  const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('h0'))));
  t.after(() => runtime.dispose());
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: fixture })));
  const call = (command: PlayerCommand) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity, command })));
  await call(readState);
  await call(readOptions);
  for (let index = 0; index < 62; index++) await call(scratchpad);
  await assert.rejects(call(move), /budget/);
  await assert.rejects(runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity }))), /No tool submission/);
});

test('private file IO persists across processes and runnable source CLI shares all operations', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'player-cli-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const layer = playerLayer({ directory, playerId: 'h0' });
  await Effect.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: fixture })).pipe(Effect.provide(layer)));
  const cli = (verb: string, args = '{}') => JSON.parse(execFileSync(process.execPath, ['packages/agent/src/player-cli.ts', verb, args], {
    cwd: new URL('../../../', import.meta.url), env: { ...process.env, PLAYER_ID: 'h0', PLAYER_DATA_DIR: directory }, encoding: 'utf8', stdio: 'pipe',
  }));
  assert.equal(cli('state').playerId, 'h0');
  const native = playerTools(command => Effect.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity, command })).pipe(Effect.provide(layer))));
  const nativeOptions = await native[1].run({ toolCallId: 'native-options', log: { info() {}, warn() {}, error() {} }, data: {} });
  assert.deepEqual(cli('options'), nativeOptions.output);
  assert.equal(cli('scratchpad').notes.length, 1);
  assert.deepEqual(cli('act', '{"choice":0}'), { choice: 0, message: '' });
  assert.equal(cli('act', '{"choice":0}').duplicate, true);
  const input = request({ decisionId: 'reflection', task: 'reflect', options: [] });
  await Effect.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })).pipe(Effect.provide(layer)));
  cli('scratchpad');
  assert.deepEqual(cli('reflect', JSON.stringify(reflection.arguments)), reflection.arguments);
  const entries = await readdir(directory);
  assert.equal(entries.includes('.lock'), false);
  assert.equal(entries.filter(entry => /^[a-f0-9]{64}$/.test(entry)).length, 2);
  await assert.rejects(Effect.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: request({ player: { id: 'h1', persona: 'human', notes: [] } }) })).pipe(Effect.provide(playerLayer({ directory, playerId: 'h1' })))), /another player/);
  await writeFile(join(directory, 'active.json'), '{malformed');
  assert.throws(() => cli('state'));
});

test('HTTP bridge authenticates fixed player, rejects final-only replies, returns committed tools and deduplicates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'player-bridge-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { PLAYER_ID: 'h0', PLAYER_DATA_DIR: directory, FLUE_RUNNER_TOKEN: 'test-token', AI_GATEWAY_API_KEY: 'fixture-no-inference' };
  let executeTools = false;
  let runs = 0;
  const app = playerApp({ run: async ({ identity: bound }) => {
    runs++;
    if (!executeTools) return;
    for (const command of [readState, readOptions, move]) {
      await Effect.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: bound, command })).pipe(Effect.provide(playerLayer({ playerId: 'h0', directory }))));
    }
  } }, env);
  const post = (body: unknown, token = 'test-token') => app.request('/decide', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await playerApp({ run: async () => {} }, {}).request('/decide', { method: 'POST' })).status, 503);
  assert.equal((await post(fixture, 'wrong')).status, 401);
  assert.equal((await post({ ...fixture, player: { id: 'h1', persona: 'human' } })).status, 403);
  assert.equal((await app.request('/agents/game-player', { method: 'POST', headers: { authorization: 'Bearer test-token' } })).status, 404);
  assert.equal((await post(fixture)).status, 502);
  executeTools = true;
  const response = await post(fixture);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.choice, 0);
  assert.equal(body.toolCalls.length, 3);
  assert.equal(JSON.stringify(body).includes('test-token'), false);
  assert.equal((await post(fixture)).status, 200);
  assert.equal(runs, 2);
  assert.equal((await post({ ...fixture, options: [{ action: 'changed' }] })).status, 409);
});

test('evidence is bounded by UTF-8 bytes, not characters, and overflow cannot commit notes', async t => {
  const runtime = ManagedRuntime.make(PlayerServiceLive.pipe(Layer.provide(PlayerRepositoryTest('h0'))));
  t.after(() => runtime.dispose());
  const input = request({ decisionId: 'd'.repeat(200), task: 'reflect', options: [], player: { id: 'h0', persona: 'agent', notes: [] } });
  const bound = requestIdentity(input);
  await runtime.runPromise(Effect.flatMap(PlayerService, s => s.begin({ request: input })));
  const call = (command: PlayerCommand) => runtime.runPromise(Effect.flatMap(PlayerService, s => s.execute({ identity: bound, command })));
  for (let i = 0; i < 63; i++) await call(scratchpad);
  // 6000 UTF-16 code units fit the persona budget but exceed the evidence byte limit with prior reads.
  await assert.rejects(call({ name: 'updateScratchpad', arguments: { notes: [{ text: '界'.repeat(6000), evidence: [1] }] } }), /budget/);
  await assert.rejects(runtime.runPromise(Effect.flatMap(PlayerService, s => s.result({ identity: bound }))), /No tool submission/);
});

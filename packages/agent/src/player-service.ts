import { Context, Effect, Layer } from 'effect';
import * as v from 'valibot';
import { MoveSchema, ReflectionSchema, parseReply } from './protocol.ts';
import type { DecisionRequest, Identity, Json } from './protocol.ts';
import { PlayerError, PlayerRepository } from './player-store.ts';
import type { DecisionRecord, ToolCall, ToolName } from './player-store.ts';

export const StateInputSchema = v.strictObject({ city: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(200))) });
export const EmptyInputSchema = v.strictObject({});
export const CommandSchema = v.variant('name', [
  v.strictObject({ name: v.literal('getGameState'), arguments: StateInputSchema }),
  v.strictObject({ name: v.literal('getOptions'), arguments: EmptyInputSchema }),
  v.strictObject({ name: v.literal('getScratchpad'), arguments: EmptyInputSchema }),
  v.strictObject({ name: v.literal('makeMove'), arguments: MoveSchema }),
  v.strictObject({ name: v.literal('updateScratchpad'), arguments: ReflectionSchema }),
]);
export type PlayerCommand = v.InferOutput<typeof CommandSchema>;

/** Each operation uses a trusted identity; arguments can select only permitted game actions. */
export class PlayerService extends Context.Tag('counterplay/PlayerService')<PlayerService, {
  begin: (input: { request: DecisionRequest }) => Effect.Effect<DecisionRecord, PlayerError>;
  execute: (input: { identity: Identity; command: PlayerCommand }) => Effect.Effect<Json, PlayerError>;
  result: (input: { identity: Identity }) => Effect.Effect<Json, PlayerError>;
  close: (input: { identity: Identity }) => Effect.Effect<Json, PlayerError>;
}>() {}

function hasRead(record: DecisionRecord, name: ToolName): boolean {
  return record.toolCalls.some(call => call.name === name && call.decisionId === record.request.decisionId && call.result.ok);
}
function requireReads(record: DecisionRecord, names: ToolName[]) {
  if (names.some(name => !hasRead(record, name))) throw new PlayerError({ code: 'required', message: `Call ${names.join(' and ')} before submitting` });
}
function appendEvidence(record: DecisionRecord, call: ToolCall): DecisionRecord {
  const toolCalls = [...record.toolCalls, call];
  if (toolCalls.length > 64 || Buffer.byteLength(JSON.stringify(toolCalls), 'utf8') > 32768) {
    throw new PlayerError({ code: 'overflow', message: 'Tool evidence exceeds its bounded budget' });
  }
  return { ...record, toolCalls };
}

function execute(record: DecisionRecord, command: PlayerCommand): { record: DecisionRecord; value: Json } {
  const request = record.request;
  const submission = command.name === 'makeMove' || command.name === 'updateScratchpad';
  if (record.response && submission) {
    if (JSON.stringify(command.arguments) === JSON.stringify(record.response)) return { record, value: { duplicate: true, ...record.response } };
    throw new PlayerError({ code: 'duplicate', message: 'A different result is already committed' });
  }
  if (record.closed || record.response) throw new PlayerError({ code: 'stale', message: 'Decision is closed' });
  let value: Json;
  let summary: Json;
  switch (command.name) {
    case 'getGameState': {
      const city = command.arguments.city;
      let observation = request.observation;
      if (city !== undefined) {
        if (request.player.id !== 'infected' || !request.cityObservations || !Object.hasOwn(request.cityObservations, city)) {
          throw new PlayerError({ code: 'identity', message: 'City is outside this player observation' });
        }
        observation = request.cityObservations[city];
      }
      value = {
        runId: request.runId, playerId: request.player.id, decisionId: request.decisionId,
        task: request.task, persona: request.player.persona, unitId: request.unitId ?? null,
        observation,
        availableCities: request.player.id === 'infected' ? Object.keys(request.cityObservations ?? {}) : [],
        objective: request.objective, rules: request.rules, rulebook: request.rulebook,
        stages: request.stages, messages: request.messages, observedEvents: request.observedEvents,
      };
      summary = { task: request.task, playerId: request.player.id, city: city ?? null, observedEventCount: request.observedEvents.length };
      break;
    }
    case 'getOptions':
      value = {
        decisionId: request.decisionId, task: request.task,
        options: request.options.map((option, choice) => ({ choice, option })),
      };
      summary = { count: request.options.length };
      break;
    case 'getScratchpad':
      value = { playerId: request.player.id, notes: request.player.notes, observedEvents: request.observedEvents, persona: request.player.persona, task: request.task };
      summary = { playerId: request.player.id, noteCount: request.player.notes.length, observedEventCount: request.observedEvents.length };
      break;
    case 'makeMove':
    case 'updateScratchpad': {
      if ((command.name === 'updateScratchpad') !== (request.task === 'reflect')) throw new PlayerError({ code: 'invalid', message: 'Submission is not valid for this task' });
      requireReads(record, request.task === 'reflect' ? ['getScratchpad'] : ['getGameState', 'getOptions']);
      const response = parseReply(JSON.stringify(command.arguments), request);
      record = { ...record, response, closed: true };
      value = response;
      summary = { committed: true };
      break;
    }
  }
  return {
    record: appendEvidence(record, { name: command.name, decisionId: request.decisionId, arguments: command.arguments, result: { ok: true, data: summary } }),
    value,
  };
}

/** Workflow policy depends only on an injected repository; transport runs the Effect. */
export const PlayerServiceLive = Layer.effect(PlayerService, Effect.gen(function* () {
  const repository = yield* PlayerRepository;
  return {
    begin: input => repository.activate(input),
    execute: ({ identity, command }) => repository.update({ identity, change: record => {
      try { return execute(record, command); }
      catch (error) {
        if (error instanceof PlayerError) throw error;
        throw new PlayerError({ code: 'invalid', message: 'Invalid player submission' });
      }
    } }),
    result: ({ identity }) => repository.read({ identity }).pipe(Effect.flatMap(record => {
      if (!record.response) return Effect.fail(new PlayerError({ code: 'required', message: 'No tool submission; final text alone is not a decision' }));
      return Effect.succeed({ ...record.response, toolCalls: record.toolCalls });
    })),
    close: ({ identity }) => repository.update({ identity, change: record => ({ record: { ...record, closed: true }, value: null }) }),
  } satisfies Context.Tag.Service<typeof PlayerService>;
}));

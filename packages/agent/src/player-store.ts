import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Context, Data, Effect, Layer, Schedule } from 'effect';
import * as v from 'valibot';
import { DecisionRequestSchema, IdentitySchema, JsonSchema, PlayerIdSchema, ResponseSchema } from './protocol.ts';
import type { DecisionRequest, Identity, Json } from './protocol.ts';

/** Expected local lifecycle failures; filesystem causes never go to the model. */
export class PlayerError extends Data.TaggedError('PlayerError')<{
  code: 'invalid' | 'identity' | 'stale' | 'duplicate' | 'busy' | 'storage' | 'required' | 'overflow';
  message: string;
}> {}

export const ToolNameSchema = v.picklist(['getGameState', 'getOptions', 'makeMove', 'getScratchpad', 'updateScratchpad']);
export type ToolName = v.InferOutput<typeof ToolNameSchema>;
export const ToolCallSchema = v.strictObject({
  name: ToolNameSchema, decisionId: IdentitySchema.entries.decisionId,
  arguments: JsonSchema,
  result: v.strictObject({ ok: v.boolean(), data: v.optional(JsonSchema), error: v.optional(v.string()) }),
});
export type ToolCall = v.InferOutput<typeof ToolCallSchema>;
export const DecisionRecordSchema = v.strictObject({
  request: DecisionRequestSchema,
  toolCalls: v.pipe(v.array(ToolCallSchema), v.maxLength(64)),
  response: v.optional(ResponseSchema),
  closed: v.boolean(),
});
export type DecisionRecord = v.InferOutput<typeof DecisionRecordSchema>;

/** A transaction changes one decision atomically; the callback is pure workflow policy. */
export interface DecisionUpdate {
  record: DecisionRecord;
  value: Json;
}
export class PlayerRepository extends Context.Tag('counterplay/PlayerRepository')<PlayerRepository, {
  activate: (input: { request: DecisionRequest }) => Effect.Effect<DecisionRecord, PlayerError>;
  active: () => Effect.Effect<Identity, PlayerError>;
  read: (input: { identity: Identity }) => Effect.Effect<DecisionRecord, PlayerError>;
  update: (input: { identity: Identity; change: (record: DecisionRecord) => DecisionUpdate }) => Effect.Effect<Json, PlayerError>;
}>() {}

export function requestIdentity(request: DecisionRequest): Identity {
  return { runId: request.runId, playerId: request.player.id, decisionId: request.decisionId };
}
export function sameIdentity(a: Identity, b: Identity): boolean {
  return a.runId === b.runId && a.playerId === b.playerId && a.decisionId === b.decisionId;
}

function storageError(cause: unknown): PlayerError {
  return cause instanceof PlayerError ? cause : new PlayerError({ code: 'storage', message: 'Player decision storage unavailable or malformed' });
}
const ErrorCodeSchema = v.object({ code: v.string() });
function hasCode(error: unknown, code: string): boolean {
  const result = v.safeParse(ErrorCodeSchema, error);
  return result.success && result.output.code === code;
}

/** Private JSON adapter. Only trusted configuration supplies a path; IDs become hashes. */
export const PlayerRepositoryLive = (config: { directory: string; playerId: Identity['playerId'] }) => Layer.succeed(PlayerRepository, (() => {
  const directory = config.directory;
  const key = (identity: Identity) => createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  const path = (identity: Identity) => join(directory, key(identity), 'decision.json');
  const activePath = join(directory, 'active.json');
  const lockPath = join(directory, '.lock');
  async function atomicWrite(filename: string, value: Json) {
    await writeFile(`${filename}.next`, JSON.stringify(value), { mode: 0o600 });
    await rename(`${filename}.next`, filename);
  }
  async function readActive() {
    return v.parse(IdentitySchema, JSON.parse(await readFile(activePath, 'utf8')));
  }
  async function readRecord(identity: Identity) {
    const record = v.parse(DecisionRecordSchema, JSON.parse(await readFile(path(identity), 'utf8')));
    if (!sameIdentity(identity, requestIdentity(record.request))) throw new PlayerError({ code: 'identity', message: 'Decision identity mismatch' });
    return record;
  }
  async function assertActive(identity: Identity) {
    if (identity.playerId !== config.playerId) throw new PlayerError({ code: 'identity', message: 'Player identity mismatch' });
    if (!sameIdentity(identity, await readActive())) throw new PlayerError({ code: 'stale', message: 'Decision is no longer active' });
  }
  const acquire = Effect.tryPromise({
    try: async () => {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      try { await mkdir(lockPath, { mode: 0o700 }); }
      catch (error) {
        if (hasCode(error, 'EEXIST')) throw new PlayerError({ code: 'busy', message: 'Player decision store is busy' });
        throw error;
      }
    }, catch: storageError,
  }).pipe(Effect.retry({
    schedule: Schedule.intersect(Schedule.spaced('10 millis'), Schedule.recurs(100)),
    while: error => error.code === 'busy',
  }));
  function locked<A>(work: () => Promise<A>): Effect.Effect<A, PlayerError> {
    return Effect.acquireUseRelease(acquire,
      () => Effect.tryPromise({ try: work, catch: storageError }),
      () => Effect.promise(() => rm(lockPath, { recursive: true, force: true })),
    ).pipe(Effect.uninterruptible);
  }
  return {
    activate: ({ request }) => locked(async () => {
      const identity = requestIdentity(request);
      if (identity.playerId !== config.playerId) throw new PlayerError({ code: 'identity', message: 'Player identity mismatch' });
      const ownerPath = join(directory, 'owner.json');
      try {
        const owner = v.parse(PlayerIdSchema, JSON.parse(await readFile(ownerPath, 'utf8')));
        if (owner !== config.playerId) throw new PlayerError({ code: 'identity', message: 'Volume belongs to another player' });
      } catch (error) {
        if (!hasCode(error, 'ENOENT')) throw error;
        await atomicWrite(ownerPath, config.playerId);
      }
      let previous: DecisionRecord | undefined;
      try { previous = await readRecord(identity); }
      catch (error) { if (!hasCode(error, 'ENOENT')) throw error; }
      if (previous) {
        if (JSON.stringify(previous.request) !== JSON.stringify(request)) throw new PlayerError({ code: 'duplicate', message: 'Decision ID reused with different input' });
        if (previous.response) return previous;
        await assertActive(identity);
        const reopened = { ...previous, closed: false };
        await atomicWrite(path(identity), reopened);
        return reopened;
      }
      try {
        const active = await readRecord(await readActive());
        if (!active.closed && !active.response) throw new PlayerError({ code: 'busy', message: 'Another decision is active' });
      } catch (error) { if (!hasCode(error, 'ENOENT')) throw error; }
      const record: DecisionRecord = { request, toolCalls: [], closed: false };
      await mkdir(join(directory, key(identity)), { recursive: true, mode: 0o700 });
      await atomicWrite(path(identity), record);
      await atomicWrite(activePath, identity);
      return record;
    }),
    active: () => locked(async () => {
      const identity = await readActive();
      await assertActive(identity);
      return identity;
    }),
    read: ({ identity }) => locked(async () => {
      await assertActive(identity);
      return readRecord(identity);
    }),
    update: ({ identity, change }) => locked(async () => {
      await assertActive(identity);
      const { record, value } = change(await readRecord(identity));
      await atomicWrite(path(identity), record);
      return value;
    }),
  } satisfies Context.Tag.Service<typeof PlayerRepository>;
})());

/** Faithful in-memory layer for service tests, including identity and duplicate semantics. */
export const PlayerRepositoryTest = (playerId: Identity['playerId']) => Layer.suspend(() => {
  const records = new Map<string, DecisionRecord>();
  let active: Identity | undefined;
  const key = (identity: Identity) => JSON.stringify(identity);
  const attempt = <A>(work: () => A) => Effect.try({ try: work, catch: storageError });
  const assertActive = (identity: Identity) => {
    if (identity.playerId !== playerId) throw new PlayerError({ code: 'identity', message: 'Player identity mismatch' });
    if (!active || !sameIdentity(active, identity)) throw new PlayerError({ code: 'stale', message: 'Decision is no longer active' });
  };
  const get = (identity: Identity) => {
    const record = records.get(key(identity));
    if (!record) throw new PlayerError({ code: 'stale', message: 'Decision unavailable' });
    return structuredClone(record);
  };
  return Layer.succeed(PlayerRepository, {
    activate: ({ request }) => attempt(() => {
      const identity = requestIdentity(request);
      if (identity.playerId !== playerId) throw new PlayerError({ code: 'identity', message: 'Player identity mismatch' });
      const previous = records.get(key(identity));
      if (previous) {
        if (JSON.stringify(previous.request) !== JSON.stringify(request)) throw new PlayerError({ code: 'duplicate', message: 'Decision ID reused with different input' });
        if (previous.response) return structuredClone(previous);
        assertActive(identity);
        const reopened = { ...previous, closed: false };
        records.set(key(identity), structuredClone(reopened));
        return structuredClone(reopened);
      }
      if (active) {
        const current = get(active);
        if (!current.closed && !current.response) throw new PlayerError({ code: 'busy', message: 'Another decision is active' });
      }
      const record: DecisionRecord = { request, toolCalls: [], closed: false };
      records.set(key(identity), structuredClone(record));
      active = identity;
      return record;
    }),
    active: () => attempt(() => {
      if (!active) throw new PlayerError({ code: 'stale', message: 'No active decision' });
      return structuredClone(active);
    }),
    read: ({ identity }) => attempt(() => { assertActive(identity); return get(identity); }),
    update: ({ identity, change }) => attempt(() => {
      assertActive(identity);
      const update = change(get(identity));
      records.set(key(identity), structuredClone(update.record));
      return update.value;
    }),
  });
});

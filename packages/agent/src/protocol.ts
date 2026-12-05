import { createHash } from 'node:crypto';
import * as v from 'valibot';

/** JSON is decoded once at the runner/file boundary; game payloads remain opaque here. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export const JsonSchema: v.GenericSchema<unknown, Json> = v.lazy(() => v.union([
  v.null(), v.boolean(), v.pipe(v.number(), v.finite()), v.string(),
  v.array(JsonSchema), v.record(v.string(), JsonSchema),
]));
export const PlayerIdSchema = v.picklist(['h0', 'h1', 'h2', 'h3', 'infected']);
export const IdentitySchema = v.strictObject({
  runId: v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]{1,80}$/)),
  playerId: PlayerIdSchema,
  decisionId: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
});
export type Identity = v.InferOutput<typeof IdentitySchema>;
export const NoteSchema = v.strictObject({
  text: v.pipe(v.string(), v.minLength(1), v.maxLength(6000)),
  evidence: v.pipe(v.array(v.pipe(v.number(), v.integer())), v.minLength(1)),
});
export const NotesSchema = v.pipe(v.array(NoteSchema), v.maxLength(8));
export const MoveSchema = v.strictObject({
  choice: v.pipe(v.number(), v.integer(), v.minValue(0)),
  message: v.optional(v.pipe(v.string(), v.maxLength(500)), ''),
});
export const ReflectionSchema = v.strictObject({ notes: NotesSchema });
export const ResponseSchema = v.union([MoveSchema, ReflectionSchema]);
export type PlayerResponse = v.InferOutput<typeof ResponseSchema>;
export const DecisionRequestSchema = v.object({
  runId: IdentitySchema.entries.runId,
  decisionId: IdentitySchema.entries.decisionId,
  player: v.object({
    id: PlayerIdSchema, persona: v.picklist(['human', 'agent']),
    notes: v.optional(v.array(JsonSchema), () => []),
  }),
  task: v.picklist(['action', 'allocate', 'travel', 'reflect']),
  model: v.optional(v.string()),
  options: v.pipe(v.array(JsonSchema), v.maxLength(500)),
  observedEvents: v.array(v.intersect([
    v.record(v.string(), JsonSchema), v.object({ id: v.pipe(v.number(), v.integer()) }),
  ])),
  observation: v.optional(JsonSchema, null),
  cityObservations: v.optional(v.record(v.string(), JsonSchema)),
  objective: v.optional(JsonSchema, null),
  rules: v.optional(JsonSchema, null),
  rulebook: v.optional(v.string(), ''),
  stages: v.optional(JsonSchema, null),
  unitId: v.optional(v.string()),
  messages: v.optional(v.array(JsonSchema), () => []),
});
export type DecisionRequest = v.InferOutput<typeof DecisionRequestSchema>;

/** A conversation retains context only for this campaign, player and model. */
export function conversationId(runId: string, playerId: string, model: string): string {
  return `campaign-${runId}-${playerId}-${createHash('sha256').update(model).digest('hex').slice(0, 12)}`;
}

/** Reject city maps for humans rather than accidentally exposing another city. */
export function parseDecisionRequest(value: unknown): DecisionRequest {
  const request = v.parse(DecisionRequestSchema, value);
  if (request.task !== 'reflect' && request.options.length === 0) throw new Error('Invalid options');
  if (request.player.id !== 'infected' && request.cityObservations !== undefined) throw new Error('Humans cannot receive cityObservations');
  return request;
}

/** Validate a proposed submission against this player's offered options and observed evidence. */
export function parseReply(text: string, request: DecisionRequest): PlayerResponse {
  if (text.length > 40_000) throw new Error('Agent reply exceeds size limit');
  const value: unknown = JSON.parse(text);
  if (request.task === 'reflect') {
    const result = v.parse(ReflectionSchema, value);
    const observed = new Set(request.observedEvents.map(event => event.id));
    if (result.notes.some(note => !note.text.trim() || note.evidence.some(id => !observed.has(id)))) throw new Error('Reflection cites unobserved evidence');
    if (result.notes.reduce((size, note) => size + note.text.length, 0) > (request.player.persona === 'human' ? 1500 : 6000)) throw new Error('Reflection exceeds persona budget');
    return result;
  }
  const result = v.parse(MoveSchema, value);
  if (result.choice >= request.options.length) throw new Error('Agent must choose an available option');
  return result;
}

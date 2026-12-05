import { createHash } from 'node:crypto';

export type DecisionRequest = {
  runId: string;
  player: { id: string; persona: string };
  task: 'action' | 'allocate' | 'travel' | 'reflect';
  model?: string;
  options: unknown[];
  observedEvents: { id: number }[];
  [key: string]: unknown;
};

export function conversationId(runId: string, playerId: string, model: string): string {
  return `campaign-${runId}-${playerId}-${createHash('sha256').update(model).digest('hex').slice(0,12)}`;
}

export function parseDecisionRequest(value: unknown): DecisionRequest {
  if (!value || typeof value !== 'object') throw new Error('Expected a decision request');
  const r = value as Partial<DecisionRequest>;
  if (typeof r.runId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(r.runId)) throw new Error('A campaign runId is required');
  if (!r.player || !['h0','h1','h2','h3','infected'].includes(r.player.id)) throw new Error('Unknown player');
  if (!['human','agent'].includes(r.player.persona)) throw new Error('Unknown persona');
  if (!r.task || !['action','allocate','travel','reflect'].includes(r.task)) throw new Error('Unsupported player task');
  if (!Array.isArray(r.options) || r.options.length > 500 || (r.task !== 'reflect' && r.options.length === 0)) throw new Error('Invalid options');
  if (!Array.isArray(r.observedEvents) || r.observedEvents.some(e=>!e || !Number.isInteger(e.id))) throw new Error('Invalid observed event IDs');
  if (r.model !== undefined && typeof r.model !== 'string') throw new Error('Invalid model');
  return r as DecisionRequest;
}

export function parseReply(text: string, request: DecisionRequest): object {
  if (text.length > 40_000) throw new Error('Agent reply exceeds size limit');
  const result = JSON.parse(text);
  if (request.task === 'reflect') {
    if (!result || !Array.isArray(result.notes) || result.notes.length > 8) throw new Error('Invalid reflection');
    const observed = new Set(request.observedEvents.map(e=>e.id));
    let length = 0;
    for (const note of result.notes) {
      if (typeof note.text !== 'string' || !note.text.trim() || !Array.isArray(note.evidence) || !note.evidence.length || note.evidence.some((id: unknown)=>!observed.has(id as number))) throw new Error('Reflection cites unobserved evidence');
      length += note.text.length;
    }
    if (length > (request.player.persona === 'human' ? 1500 : 6000)) throw new Error('Reflection exceeds persona budget');
    return { notes: result.notes };
  }
  if (!result || !Number.isInteger(result.choice) || result.choice < 0 || result.choice >= request.options.length || typeof result.message !== 'string' || result.message.length > 500) throw new Error('Agent must choose an available option');
  return { choice: result.choice, message: result.message };
}

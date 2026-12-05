import assert from 'node:assert/strict';

export const PLAYER_IDS = ['h0', 'h1', 'h2', 'h3', 'infected'];
const outcomes = {
  infected: ['The immune human was killed.'],
  humans: ['The immune human reached the hospital.'],
  neither: ['The immune human survived, but abandoned the campaign.', 'No immune human reached the hospital.', 'No humans remain in the campaign.'],
};

/** Fail closed on incomplete runs, missing native tool evidence, or uncommitted memory. */
export function verifyCampaign(run, roster) {
  assert.equal(run.status, 'completed', `Campaign status: ${run.status}; ${run.error || ''}`);
  assert.equal(run.game.phase, 'finished', 'Game never reached a terminal state');
  assert.ok(outcomes[run.game.outcome?.winner]?.includes(run.game.outcome.reason), 'Unknown game outcome');
  assert.ok(Array.isArray(run.frames) && run.frames.length > 1, 'Replay frames missing');
  assert.ok(Array.isArray(run.transcripts) && run.transcripts.length > 0, 'Transcripts missing');
  const turns = Object.fromEntries(PLAYER_IDS.map(id => [id, 0]));
  const reflections = new Set();
  const decisions = new Set();
  for (const entry of run.transcripts) {
    if (entry.error) continue; // A failed attempt is not a committed turn.
    assert.ok(PLAYER_IDS.includes(entry.actor), 'Unknown transcript actor');
    assert.equal(entry.input.player.id, entry.actor);
    assert.equal(entry.input.runId, run.id);
    const decisionId = entry.input.decisionId;
    assert.ok(typeof decisionId === 'string' && decisionId.length > 0, 'Missing decision identity');
    assert.ok(!decisions.has(decisionId), 'Duplicate committed decision');
    decisions.add(decisionId);
    const calls = entry.output?.toolCalls;
    assert.ok(Array.isArray(calls) && calls.length <= 64, 'Missing or excessive tool evidence');
    assert.ok(Buffer.byteLength(JSON.stringify(calls)) <= 32768, 'Oversized tool evidence');
    for (const call of calls) assert.equal(call.decisionId, decisionId, 'Cross-decision tool evidence');
    const successful = calls.filter(call => call.result?.ok === true);
    const names = successful.map(call => call.name);
    if (entry.task === 'reflect') {
      const write = names.indexOf('updateScratchpad');
      assert.ok(names.indexOf('getScratchpad') >= 0 && names.indexOf('getScratchpad') < write, 'Reflection must read then update scratchpad');
      assert.deepEqual(successful[write].arguments.notes, entry.output.notes, 'Reflection tool/output mismatch');
      assert.ok(entry.output.notes.length > 0, 'Reflection produced no persisted notes');
      assert.ok(!reflections.has(entry.actor), 'Duplicate reflection');
      reflections.add(entry.actor);
    } else {
      assert.ok(['action', 'allocate', 'travel'].includes(entry.task), 'Unknown turn task');
      const move = names.indexOf('makeMove');
      for (const name of ['getGameState', 'getOptions']) {
        assert.ok(names.indexOf(name) >= 0 && names.indexOf(name) < move, `Missing ${name} before makeMove`);
      }
      assert.equal(successful[move].arguments.choice, entry.output.choice, 'Move tool/output mismatch');
      assert.equal(successful[move].arguments.message || '', entry.output.message, 'Message tool/output mismatch');
      turns[entry.actor]++;
    }
  }
  assert.equal(Object.values(turns).reduce((sum, n) => sum + n, 0), run.decisions, 'Not every applied decision has tool evidence');
  for (const id of PLAYER_IDS) {
    assert.ok(turns[id] > 0, `No active tool-driven turn for ${id}`);
    assert.ok(reflections.has(id), `Missing successful reflection for ${id}`);
    assert.equal(run.models[id].harness, 'flue', `Non-Flue model for ${id}`);
    assert.equal(roster[id].lastRun, run.id, `Memory not committed for ${id}`);
    assert.deepEqual(roster[id].notes, run.players[id].notes, `Persisted notes differ for ${id}`);
    assert.equal(roster[id].campaigns, run.players[id].campaigns);
    assert.ok(roster[id].notes.some(note => note.runId === run.id && note.text.trim() && note.evidence.length), `No new persisted note for ${id}`);
  }
  return { runId: run.id, outcome: run.game.outcome, decisions: run.decisions, toolDrivenTurns: turns, reflectedPlayers: [...reflections], persistedScratchpads: PLAYER_IDS };
}

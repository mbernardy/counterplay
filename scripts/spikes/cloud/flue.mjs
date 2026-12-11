// Run against the built application with an in-process transport. No listening sockets.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

function records(directory) {
  const path = join(directory, 'calls');
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : [];
}

function response(tool, args, id, model) {
  const events = [
    { type: 'message_start', message: { id, model, usage: { input_tokens: 12, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'use-' + id, name: tool, input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ];
  return new Response(events.map(event => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

async function child(mode, directory) {
  const tools = ['getGameState', 'getOptions', 'makeMove'];
  const marker = join(directory, 'reserved-call-1-dispatch-started');
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(new URL(request.url).hostname, 'ai-gateway.vercel.sh');
    if (mode === 'recover') {
      assert.ok(existsSync(marker));
      // Simulated admission check at the last transport boundary, before a second send.
      console.log('Recovered Flue submission attempted dispatch while original charge was unknown');
      process.exit(74);
    }
    if (mode === 'interrupt' || mode === 'before-send') {
      appendFileSync(marker, 'reservation held', { flag: 'wx', flush: true });
      if (mode === 'before-send') process.exit(73);
    }
    // Only the test provider knows this count. Recovery reads the authority marker.
    const call = records(directory).length;
    appendFileSync(join(directory, 'calls'), mode + '\n');
    if (mode === 'interrupt') process.exit(73); // Accepted by fixture provider, no reply or usage.
    assert.ok(call < tools.length, 'unexpected additional provider dispatch');
    return response(tools[call], call === 2 ? { choice: 0 } : {}, 'fixture-msg-' + call, (await request.json()).model);
  };

  const { loadFlueNodeApplication } = await import('../../../packages/agent/dist/app.mjs');
  const resolveAgent = createRequire(new URL('../../../packages/agent/package.json', import.meta.url));
  const { observe } = await import(resolveAgent.resolve('@flue/runtime', { conditions: new Set(['import']) }));
  observe(event => {
    if (event.type === 'turn') appendFileSync(join(directory, 'usage'), JSON.stringify({
      id: event.response.responseId, input: event.response.usage?.input, output: event.response.usage?.output,
      cost: event.response.usage?.cost?.total,
    }) + '\n');
  });
  const app = await loadFlueNodeApplication();
  if (mode === 'recover') {
    await new Promise(resolve => setTimeout(resolve, 50_000));
    throw new Error('expected Flue recovery to reach the provider gate');
  }
  try {
    const reply = await app.fetch(new Request('http://fixture.invalid/decide', {
      method: 'POST',
      headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
      body: JSON.stringify({ runId: 'probe', decisionId: 'd', task: 'action', player: { id: 'h0', persona: 'human' },
        options: [{ action: 'wait' }], observation: {}, observedEvents: [] }),
    }));
    const body = await reply.json();
    assert.equal(reply.status, 200, JSON.stringify(body));
    assert.deepEqual(Object.keys(body).sort(), ['choice', 'message', 'toolCalls']);
    assert.equal(body.choice, 0);
    assert.deepEqual(body.toolCalls.map(call => call.name), tools);
    console.log('bridge keys:', Object.keys(body).sort().join(','));
  } finally {
    await app.stop();
  }
}

if (process.argv[2]) {
  await child(process.argv[2], process.env.PLAYER_DATA_DIR);
} else {
  const directory = mkdtempSync(join(tmpdir(), 'met7-flue-'));
  function run(mode, data, code = 0) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), mode], {
      env: { PATH: process.env.PATH, FLUE_DB_PATH: join(data, 'flue.db'), PLAYER_DATA_DIR: data,
        PLAYER_ID: 'h0', FLUE_RUNNER_TOKEN: 'fixture', AI_GATEWAY_API_KEY: 'fixture' },
      stdio: 'inherit', timeout: 60000,
    });
    assert.equal(result.status, code, result.error?.message);
  }
  try {
    run('complete', directory);
    run('replay', directory);
    assert.deepEqual(records(directory), ['complete', 'complete', 'complete']);
    const turns = readFileSync(join(directory, 'usage'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(turns.map(({ id, input, output }) => [id, input, output]),
      [0, 1, 2].map(i => ['fixture-msg-' + i, 12, 4]));
    assert.ok(turns.every(turn => turn.cost > 0));
    console.log('Completed turn metadata:', turns);
    for (const failure of ['before-send', 'interrupt']) {
      const interrupted = mkdtempSync(join(directory, 'interrupt-'));
      run(failure, interrupted, 73);
      run('recover', interrupted, 74);
      assert.deepEqual(records(interrupted), failure === 'before-send' ? [] : ['interrupt']);
      assert.equal(existsSync(join(interrupted, 'usage')), false);
    }
    console.log('Three model calls, one terminal submission, zero calls on restarted replay. Both ambiguous recovery attempts fenced.');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

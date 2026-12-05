import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { PLAYER_IDS, verifyCampaign } from './local-campaign-verify.mjs';

function fixture() {
  const run = { id: 'fixture', status: 'completed', decisions: 5,
    game: { phase: 'finished', outcome: { winner: 'infected', reason: 'The immune human was killed.' } },
    frames: [{}, {}], transcripts: [], models: {}, players: {} };
  for (const id of PLAYER_IDS) {
    run.models[id] = { harness: 'flue' };
    const notes = [{ text: 'Use observed cover.', evidence: [1] }];
    run.players[id] = { notes: notes.map(note => ({ ...note, runId: run.id })), campaigns: 1, lastRun: run.id };
    for (const task of ['action', 'reflect']) {
      const decisionId = `${id}-${task}`;
      const names = task === 'action' ? ['getGameState', 'getOptions', 'makeMove'] : ['getScratchpad', 'updateScratchpad'];
      const output = task === 'action' ? { choice: 0, message: '' } : { notes };
      run.transcripts.push({ actor: id, task, input: { runId: run.id, decisionId, player: { id } },
        output: { ...output, toolCalls: names.map(name => ({ name, decisionId, arguments: name === 'makeMove' || name === 'updateScratchpad' ? output : {}, result: { ok: true } })) } });
    }
  }
  return { run, roster: structuredClone(run.players) };
}
test('accepts complete tool-driven fixture and persisted five-player roster', () => {
  const { run, roster } = fixture();
  assert.equal(verifyCampaign(run, roster).reflectedPlayers.length, 5);
});
for (const [name, mutate] of [
  ['decision cap', run => { run.status = 'failed'; run.error = 'Decision limit reached'; }],
  ['timeout', run => { run.status = 'canceled'; }],
  ['fake outcome', run => { run.game.outcome.reason = 'Decision limit reached'; }],
  ['missing tools', run => { delete run.transcripts[0].output.toolCalls; }],
  ['failed tool', run => { run.transcripts[0].output.toolCalls[0].result.ok = false; }],
  ['wrong order', run => { run.transcripts[0].output.toolCalls.reverse(); }],
  ['cross-decision tool', run => { run.transcripts[0].output.toolCalls[0].decisionId = 'stale'; }],
  ['choice mismatch', run => { run.transcripts[0].output.choice = 2; }],
  ['missing reflection', run => { run.transcripts.pop(); }],
  ['empty scratchpad', run => { run.players.h0.notes = []; }],
  ['missing applied turn', run => { run.decisions++; }],
  ['baseline model', run => { run.models.h0 = { kind: 'baseline' }; }],
]) test(`rejects ${name}`, () => {
  const { run, roster } = fixture(); mutate(run);
  assert.throws(() => verifyCampaign(run, roster));
});
test('rejects roster that did not persist', () => {
  const { run, roster } = fixture(); roster.h0.lastRun = 'old';
  assert.throws(() => verifyCampaign(run, roster));
});
test('failed retries do not count as committed turns', () => {
  const { run, roster } = fixture();
  run.transcripts.unshift({ ...run.transcripts[0], error: 'retry' });
  assert.equal(verifyCampaign(run, roster).decisions, 5);
});
test('agent image excludes authoritative source and retains CLI modules', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const agent = dockerfile.split(' AS agent\n')[1].split('\nFROM runtime AS runner')[0];
  assert.ok(agent.includes('/app/packages/agent/src'));
  assert.ok(!agent.includes('/app/packages/runner') && !agent.includes('/app/packages/game'));
  assert.ok(!agent.includes('/app /app'));
});
const dockerAvailable = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status === 0;
test('resolved Compose binds five identities, credentials and private volumes', { skip: !dockerAvailable }, () => {
  const bindings = Object.fromEntries(PLAYER_IDS.map(id => [id, { url: `http://player-${id}:4191/decide`, token: `fixture-${id}` }]));
  const env = { ...process.env, AI_GATEWAY_API_KEY: 'fixture-gateway', LOCAL_CAMPAIGN_PORT: '4280',
    LOCAL_OPERATOR_TOKEN: 'fixture-operator', LOCAL_PLAYER_ENDPOINTS: JSON.stringify(bindings),
    ...Object.fromEntries(PLAYER_IDS.map(id => [`LOCAL_TOKEN_${id.toUpperCase()}`, `fixture-${id}`])) };
  const config = JSON.parse(execFileSync('docker', ['compose', '-p', 'counterplay-accept-fixture', '-f', 'compose.local-campaign.yaml', 'config', '--format', 'json'], { env, encoding: 'utf8' }));
  assert.equal(Object.keys(config.services).length, 6);
  assert.deepEqual(JSON.parse(config.services.runner.environment.PLAYER_ENDPOINTS), bindings);
  assert.equal(config.services.runner.ports[0].published, '4280');
  const volumes = new Set();
  for (const id of PLAYER_IDS) {
    const player = config.services[`player-${id}`];
    assert.equal(player.environment.PLAYER_ID, id);
    assert.equal(player.environment.FLUE_RUNNER_TOKEN, bindings[id].token);
    assert.equal(player.environment.PLAYER_DATA_DIR, '/data/player');
    assert.ok(!player.environment.RUNNER_TOKEN && !player.environment.LOCAL_OPERATOR_TOKEN);
    assert.equal(player.ports, undefined);
    assert.equal(player.volumes.length, 1);
    assert.equal(player.volumes[0].type, 'volume');
    assert.equal(player.volumes[0].target, '/data');
    assert.ok(!volumes.has(player.volumes[0].source)); volumes.add(player.volumes[0].source);
    assert.equal(player.read_only, true);
    assert.deepEqual(player.cap_drop, ['ALL']);
  }
});

test('launcher failure redacts secrets and stops only its stack; down preserves data', async () => {
  const temporary = await mkdtemp(resolve(tmpdir(), 'counterplay-launcher-'));
  const project = `counterplay-accept-fixture-${randomBytes(6).toString('hex')}`;
  const directory = resolve('data/local-campaign', project);
  const log = resolve(temporary, 'commands.jsonl');
  const probe = createServer();
  await new Promise(resolveListening => probe.listen(0, '127.0.0.1', resolveListening));
  const port = probe.address().port;
  await new Promise(resolveClosed => probe.close(resolveClosed));
  await writeFile(resolve(temporary, 'docker'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(process.env.FIXTURE_LOG, JSON.stringify(process.argv.slice(2))+'\\n');
if(process.argv.includes('up')) { console.error('Fixture startup failure '+process.env.AI_GATEWAY_API_KEY+' '+process.env.LOCAL_OPERATOR_TOKEN); process.exit(1); }
console.log('fixture diagnostics');
`, { mode: 0o700 });
  const env = { ...process.env, PATH: `${temporary}:${process.env.PATH}`, FIXTURE_LOG: log, AI_GATEWAY_API_KEY: 'fixture-secret-never-print' };
  const execute = args => new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, ['scripts/local-campaign.mjs', ...args], { env });
    let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    child.once('error', reject); child.once('close', code => resolveExit({ code, output }));
  });
  try {
    const failed = await execute(['--project', project, '--port', String(port)]);
    assert.equal(failed.code, 1);
    assert.ok(!failed.output.includes(env.AI_GATEWAY_API_KEY));
    const report = await readFile(resolve(directory, 'verification.json'), 'utf8');
    assert.equal(JSON.parse(report).passed, false);
    assert.ok(report.includes('[REDACTED]') && !report.includes(env.AI_GATEWAY_API_KEY));
    const cleaned = await execute(['down', '--project', project]);
    assert.equal(cleaned.code, 0);
    assert.ok(await readFile(resolve(directory, 'credentials.json'), 'utf8'));
    const commands = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.ok(commands.some(args => args.includes('stop')));
    assert.ok(commands.some(args => args.includes('down')));
    for (const args of commands) {
      assert.equal(args[args.indexOf('-p') + 1], project);
      assert.ok(!args.includes('--volumes') && !args.includes('-v') && !args.includes('prune'));
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
    await rm(directory, { recursive: true, force: true });
  }
});

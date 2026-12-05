import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import assert from 'node:assert/strict';
import { PLAYER_IDS, verifyCampaign } from './local-campaign-verify.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  project: { type: 'string' }, port: { type: 'string', default: '4280' },
  seed: { type: 'string', default: '0' }, 'max-decisions': { type: 'string', default: '1200' },
  'timeout-seconds': { type: 'string', default: '7200' }, help: { type: 'boolean' },
} });
if (values.help) {
  console.log('bun run local:campaign -- [--port 4280] [--seed 0] [--max-decisions 1200] [--timeout-seconds 7200]\nbun run local:campaign -- down --project <printed-project>\nRuns a paid model campaign. Artifacts and credentials are private under data/local-campaign/. Down preserves all volumes.');
  process.exit(0);
}
const command = positionals[0] || 'run';
assert.ok(['run', 'down', 'diagnostics'].includes(command) && positionals.length <= 1, 'Unknown command');
function integer(value, min, max, name) {
  const n = Number(value);
  assert.ok(Number.isInteger(n) && n >= min && n <= max, `Invalid ${name}`);
  return n;
}
const project = values.project || `counterplay-accept-${Date.now()}-${randomBytes(3).toString('hex')}`;
assert.match(project, /^counterplay-accept-[a-z0-9-]{1,64}$/, 'Project must start with counterplay-accept-');
if (command !== 'run') assert.ok(values.project, 'Supply the project printed by the launcher');
const directory = resolve(root, 'data/local-campaign', project);
let localEnv = {};
try { localEnv = parseEnv(await readFile(resolve(root, '.env'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const gatewayKey = process.env.AI_GATEWAY_API_KEY || process.env.AGENTGATEWAY_API_KEY || localEnv.AI_GATEWAY_API_KEY || localEnv.AGENTGATEWAY_API_KEY;
let state;
if (command === 'run') {
  assert.ok(gatewayKey, 'Gateway key missing; run bun run setup and configure the ignored .env');
  const port = integer(values.port, 1024, 65535, 'port');
  assert.notEqual(port, 4180, 'Port 4180 belongs to the existing stack');
  await mkdir(resolve(root, 'data/local-campaign'), { recursive: true, mode: 0o700 });
  await mkdir(directory, { mode: 0o700 }); // Existing projects cannot be overwritten or reused accidentally.
  state = { project, port, seed: integer(values.seed, 0, 2147483647, 'seed'),
    maxDecisions: integer(values['max-decisions'], 1, 3000, 'decision budget'),
    timeoutSeconds: integer(values['timeout-seconds'], 1, 86400, 'wait budget'),
    operatorToken: randomBytes(32).toString('hex'),
    tokens: Object.fromEntries(PLAYER_IDS.map(id => [id, randomBytes(32).toString('hex')])),
  };
  await writeFile(resolve(directory, 'credentials.json'), JSON.stringify(state), { mode: 0o600 });
} else {
  state = JSON.parse(await readFile(resolve(directory, 'credentials.json'), 'utf8'));
  assert.equal(state.project, project, 'Project identity mismatch');
  integer(state.port, 1024, 65535, 'stored port');
}
const secrets = [gatewayKey, state.operatorToken, ...Object.values(state.tokens)].filter(Boolean);
const redact = text => secrets.reduce((result, secret) => result.replaceAll(secret, '[REDACTED]'), text);
const env = { ...process.env, AI_GATEWAY_API_KEY: gatewayKey || 'not-needed-for-cleanup',
  FLUE_MODEL: process.env.FLUE_MODEL || localEnv.FLUE_MODEL || 'vercel-ai-gateway/anthropic/claude-opus-5.5',
  PLAYER_MODELS: process.env.PLAYER_MODELS || localEnv.PLAYER_MODELS || '',
  LOCAL_CAMPAIGN_PORT: String(state.port), LOCAL_OPERATOR_TOKEN: state.operatorToken,
  LOCAL_PLAYER_ENDPOINTS: JSON.stringify(Object.fromEntries(PLAYER_IDS.map(id => [id, { url: `http://player-${id}:4191/decide`, token: state.tokens[id] }]))),
  ...Object.fromEntries(PLAYER_IDS.map(id => [`LOCAL_TOKEN_${id.toUpperCase()}`, state.tokens[id]])),
};
async function artifact(name, value) {
  await writeFile(resolve(directory, name), redact(typeof value === 'string' ? value : JSON.stringify(value, null, 2)), { mode: 0o600 });
}
/** Capture subprocess output privately; diagnostics must never print interpolated credentials. */
async function compose(args, timeout = 120000) {
  return new Promise((resolveResult, reject) => {
    const child = spawn('docker', ['compose', '--project-directory', root, '-p', project, '-f', 'compose.local-campaign.yaml', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const collect = chunk => { output = (output + chunk.toString()).slice(-4_000_000); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, timeout);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolveResult(redact(output));
      else reject(new Error(`Compose ${args[0]} failed (${code ?? 'timeout'}): ${redact(output)}`));
    });
  });
}
const origin = `http://127.0.0.1:${state.port}`;
async function api(path, method = 'GET', body) {
  const response = await fetch(`${origin}${path}`, { method, headers: { Authorization: `Bearer ${state.operatorToken}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${method} ${path}: HTTP ${response.status}`);
  return response.json();
}
async function diagnostics() {
  for (const [name, args] of [['compose-status.txt', ['ps', '-a']], ['compose-logs.txt', ['logs', '--no-color', '--tail', '300']]]) {
    try { await artifact(name, await compose(args)); }
    catch (error) { await artifact(name, error.message); }
  }
}
let runId;
console.log(`Project: ${project}\nArtifacts: ${directory}\nRunner: ${origin}`);
try {
  if (command === 'down') {
    await compose(['down', '--timeout', '20']);
    console.log('Stack stopped; all volumes and artifacts preserved.');
  } else if (command === 'diagnostics') {
    await diagnostics();
  } else {
    await new Promise((resolvePort, reject) => {
      const probe = createServer(); probe.once('error', reject);
      probe.listen(state.port, '127.0.0.1', () => probe.close(resolvePort));
    });
    console.log('Building isolated images and waiting for all six services (up to 20 minutes).');
    await artifact('startup.txt', await compose(['up', '--build', '-d', '--wait', '--wait-timeout', '180'], 1200000));
    const config = await api('/api/config');
    assert.equal(config.modelConfigured, true, 'Runner has no configured model routing');
    const launched = await api('/api/runs', 'POST', { mode: 'model', seed: state.seed, maxDecisions: state.maxDecisions });
    assert.match(launched.id, /^[a-zA-Z0-9_-]+$/);
    runId = launched.id;
    await artifact('launch.json', { project, runId, seed: state.seed, maxDecisions: state.maxDecisions, timeoutSeconds: state.timeoutSeconds, model: env.FLUE_MODEL });
    const deadline = Date.now() + state.timeoutSeconds * 1000;
    let previous = '';
    while (true) {
      const status = await api(`/api/runs/${runId}`);
      await artifact('status.json', status);
      const progress = `${status.status}: ${status.decisions} decisions`;
      if (progress !== previous) { console.log(progress); previous = progress; }
      if (!['ready', 'running', 'reflecting'].includes(status.status)) break;
      assert.ok(Date.now() < deadline, 'Campaign wait budget exhausted; run incomplete');
      await new Promise(resolveWait => setTimeout(resolveWait, 3000));
    }
    const run = await api(`/api/runs/${runId}/export`);
    await artifact('run.json', run);
    await artifact('research-report.json', await api(`/api/runs/${runId}/report`));
    verifyCampaign(run, await api('/api/players'));
    await compose(['restart', 'runner']);
    await compose(['up', '-d', '--wait', '--wait-timeout', '90', 'runner']);
    const roster = await api('/api/players');
    await artifact('roster-after-restart.json', roster);
    // This is the same loader used by POST /api/runs, without launching inference.
    const loaded = JSON.parse(await compose(['exec', '-T', 'runner', 'node', '--input-type=module', '-e', "import {Store} from './packages/runner/src/store.js'; import {loadPlayers} from './packages/runner/src/session.js'; console.log(JSON.stringify(await loadPlayers(new Store(process.env.DATA_DIR),{},'roster')));"]));
    assert.deepEqual(loaded, roster, 'New-campaign roster loader differs from persisted API roster');
    await artifact('next-campaign-roster.json', loaded);
    const result = verifyCampaign(run, loaded);
    await artifact('verification.json', { passed: true, ...result, rosterReloadedAfterRestart: true, nextCampaignLoaderVerified: true });
    await diagnostics();
    console.log(`Verified campaign ${runId}. Report: ${resolve(directory, 'verification.json')}`);
  }
} catch (error) {
  if (runId) {
    try { await api(`/api/runs/${runId}/cancel`, 'POST'); } catch { /* Already terminal or unavailable. */ }
    try { await artifact('run.json', await api(`/api/runs/${runId}/export`)); } catch { /* Preserve earlier export. */ }
  }
  await artifact('verification.json', { passed: false, runId, error: redact(error.message) });
  await diagnostics();
  // Stop only this generated project so a failed/capped acceptance cannot keep spending.
  if (command === 'run') {
    try { await compose(['stop', '--timeout', '20']); }
    catch (stopError) { await artifact('stop-error.txt', stopError.message); }
  }
  console.error(`Verification failed. See ${resolve(directory, 'verification.json')}`);
  process.exitCode = 1;
}
console.log(`Safe cleanup: bun run local:campaign -- down --project ${project}`);

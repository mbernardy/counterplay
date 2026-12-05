import { readFile, writeFile, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';

// Only the current checkout is written. The main checkout's .env is a source.
const root = fileURLToPath(new URL('../', import.meta.url));
const localPath = resolve(root, '.env');
async function optionalFile(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}
let content = await optionalFile(localPath);
if (!content) content = await readFile(resolve(root, '.env.example'), 'utf8');
const local = parseEnv(content);
const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim();
const sourcePath = resolve(dirname(common), '.env');
const source = sourcePath === localPath ? local : parseEnv(await optionalFile(sourcePath));
function fill(name, value) {
  if (local[name]?.trim() || !value?.trim()) return;
  // Appending avoids rewriting existing entries, comments or other secrets.
  content += `\n${name}=${JSON.stringify(value)}\n`;
  local[name] = value;
}
fill('AI_GATEWAY_API_KEY', local.AGENTGATEWAY_API_KEY || source.AI_GATEWAY_API_KEY || source.AGENTGATEWAY_API_KEY);
fill('FLUE_RUNNER_TOKEN', randomBytes(32).toString('hex'));
await writeFile(localPath, content, { mode: 0o600 });
await chmod(localPath, 0o600);
console.log(`Workspace environment ready. Gateway key ${local.AI_GATEWAY_API_KEY ? 'configured' : 'not configured; baseline mode is available'}.`);

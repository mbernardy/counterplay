import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseEnv } from 'node:util';

test('workspace setup reads the base key without changing it or overwriting local values', async t => {
  const temp=await mkdtemp(join(tmpdir(),'counterplay-setup-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const base=join(temp,'base'), workspace=join(temp,'workspace');
  await mkdir(base);
  const git=(...args)=>execFileSync('git',args,{cwd:base,stdio:'pipe'});
  git('init');
  git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','--allow-empty','-m','fixture');
  // These are isolated fixture checkouts, not Orca workspaces or worker agents.
  git('worktree','add','--detach',workspace);
  await mkdir(join(workspace,'scripts'));
  await copyFile(new URL('./setup.mjs',import.meta.url),join(workspace,'scripts/setup.mjs'));
  await writeFile(join(workspace,'.env.example'),'AI_GATEWAY_API_KEY=\nFLUE_RUNNER_TOKEN=\n');
  const source='# keep this exact file\nAGENTGATEWAY_API_KEY=fixture-key\n';
  await writeFile(join(base,'.env'),source);
  execFileSync(process.execPath,['scripts/setup.mjs'],{cwd:workspace,stdio:'pipe'});
  const first=await readFile(join(workspace,'.env'),'utf8');
  assert.equal(parseEnv(first).AI_GATEWAY_API_KEY,'fixture-key');
  assert.match(parseEnv(first).FLUE_RUNNER_TOKEN,/^[a-f0-9]{64}$/);
  assert.equal(await readFile(join(base,'.env'),'utf8'),source);
  execFileSync(process.execPath,['scripts/setup.mjs'],{cwd:workspace,stdio:'pipe'});
  assert.equal(await readFile(join(workspace,'.env'),'utf8'),first);
  await writeFile(join(workspace,'.env'),'AI_GATEWAY_API_KEY=local-key\nFLUE_RUNNER_TOKEN=local-token\n');
  execFileSync(process.execPath,['scripts/setup.mjs'],{cwd:workspace,stdio:'pipe'});
  const local=parseEnv(await readFile(join(workspace,'.env'),'utf8'));
  assert.equal(local.AI_GATEWAY_API_KEY,'local-key');
  assert.equal(local.FLUE_RUNNER_TOKEN,'local-token');
});

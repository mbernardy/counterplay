import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getGameState,allocate } from '@counterplay/game';
import { configuredAdapter,configuredPlayers,BaselineAdapter } from '../src/adapters.js';
import { Session,loadPlayers,PLAYER_IDS,nextDecision } from '../src/session.js';
import { Store } from '../src/store.js';
import { validateToolCalls } from '../src/evidence.js';

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'local-player-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=new Store(dir);
  return {store,players:await loadPlayers(store)};
}
function evidence(input,response) {
  const call=(name,args={})=>({name,decisionId:input.decisionId,arguments:args,result:{ok:true}});
  return input.task==='reflect'?[call('getScratchpad'),call('updateScratchpad',{notes:response.notes})]:
    [call('getGameState'),call('getOptions'),call('makeMove',{choice:response.choice,message:response.message})];
}
function toolAdapter() {
  const baseline=new BaselineAdapter();
  return {metadata:{kind:'tool-fixture'},requiresToolEvidence:true,async decide(input) {
    const response=await baseline.decide(input);
    return {...response,toolCalls:evidence(input,response)};
  }};
}

test('five bindings route URL, private token and model overrides without fallback',async t=>{
  const received=[];
  const server=createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;
    received.push({path:req.url,token:req.headers.authorization,input:JSON.parse(text)});
    res.end(JSON.stringify({choice:0,message:''}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const endpoints=Object.fromEntries(PLAYER_IDS.map(id=>[id,{url:`http://127.0.0.1:${server.address().port}/${id}`,token:`secret-${id}`} ]));
  const env={PLAYER_ENDPOINTS:JSON.stringify(endpoints),FLUE_MODEL:'default-flue',MODEL_NAME:'other',PLAYER_MODELS:JSON.stringify({h2:'override'})};
  const {adapter,adapters}=configuredPlayers(env);
  assert.equal(adapter,null);
  for(const id of PLAYER_IDS)await adapters[id].decide({player:{id},task:'allocate'});
  for(const [index,id] of PLAYER_IDS.entries()) {
    assert.equal(received[index].path,`/${id}`);
    assert.equal(received[index].token,`Bearer secret-${id}`);
    assert.equal(received[index].input.model,id==='h2'?'override':'default-flue');
    assert.equal(adapters[id].requiresToolEvidence,true);
    assert.ok(!JSON.stringify(adapters[id].metadata).includes('secret'));
  }
  const defaults=configuredPlayers({PLAYER_ENDPOINTS:env.PLAYER_ENDPOINTS});
  await defaults.adapters.h0.decide({player:{id:'h0'},task:'allocate'});
  assert.equal(Object.hasOwn(received.at(-1).input,'model'),false);
  for(const bad of ['', '{}', 'null', '[]', '{bad',JSON.stringify({...endpoints,h0:undefined}),JSON.stringify({...endpoints,h0:endpoints.h1})]) {
    assert.throws(()=>configuredPlayers({...env,PLAYER_ENDPOINTS:bad,MODEL_ENDPOINT:'http://fallback.invalid'}));
  }
  assert.throws(()=>configuredPlayers({...env,PLAYER_MODELS:'{"unknown":"x"}'}));
  const legacy=configuredPlayers({MODEL_ENDPOINT:'http://legacy.invalid',MODEL_PROTOCOL:'flue',FLUE_MODEL:'legacy',PLAYER_MODELS:'{"h0":"override"}'});
  assert.equal(legacy.adapter.model,'legacy');assert.equal(legacy.adapters.h0.model,'override');
});

test('blank optional player models preserve defaults without weakening endpoint validation',()=>{
  const endpoints=JSON.stringify(Object.fromEntries(PLAYER_IDS.map(id=>[id,{url:`http://${id}.invalid/decide`,token:`secret-${id}`}])));
  for(const PLAYER_MODELS of ['', ' \t\n ']) {
    const env={PLAYER_MODELS,MODEL_ENDPOINT:'http://legacy.invalid',MODEL_NAME:'legacy-model',FLUE_MODEL:'flue-model'};
    const legacy=configuredPlayers(env);
    assert.equal(legacy.adapter.model,'legacy-model');
    assert.deepEqual(legacy.adapters,{});
    const local=configuredPlayers({...env,PLAYER_ENDPOINTS:endpoints});
    assert.equal(local.adapter,null);
    assert.deepEqual(Object.keys(local.adapters),PLAYER_IDS);
    for(const id of PLAYER_IDS)assert.equal(local.adapters[id].model,'flue-model');
    for(const PLAYER_ENDPOINTS of ['', ' \t\n ', '{}'])assert.throws(()=>configuredPlayers({...env,PLAYER_ENDPOINTS}));
  }
});

test('Flue model precedence does not replace Responses or gateway model names',()=>{
  const env={MODEL_ENDPOINT:'http://model.invalid',MODEL_NAME:'protocol-model',FLUE_MODEL:'vercel-ai-gateway/vendor/flue-model'};
  for(const MODEL_PROTOCOL of ['responses','gateway',undefined]) {
    assert.equal(configuredAdapter({...env,MODEL_PROTOCOL}).model,'protocol-model');
    const players=configuredPlayers({...env,MODEL_PROTOCOL,PLAYER_MODELS:'{"h0":"override"}'});
    assert.equal(players.adapter.model,'protocol-model');
    assert.equal(players.adapters.h0.model,'override');
  }
  assert.equal(configuredAdapter({...env,MODEL_PROTOCOL:'flue'}).model,env.FLUE_MODEL);
  assert.equal(configuredAdapter({...env,MODEL_PROTOCOL:'flue',FLUE_MODEL:''}).model,'protocol-model');
});

test('tool evidence rejects stale, failed, unordered, conflicting and oversized submissions',()=>{
  const input={decisionId:'current',task:'action'},response={choice:0,message:''};
  const good=()=>({...response,toolCalls:evidence(input,response)});
  assert.equal(validateToolCalls(good(),input,true).length,3);
  const invalid=[
    r=>{r.toolCalls[0].decisionId='stale';},
    r=>{r.toolCalls[1].result.ok=false;},
    r=>{r.toolCalls.reverse();},
    r=>{r.toolCalls[2].arguments.choice=1;},
    r=>{r.toolCalls[2].arguments.message='different';},
    r=>{r.toolCalls[0].result.data='é'.repeat(17000);},
    r=>{r.toolCalls=Array.from({length:65},()=>r.toolCalls[0]);},
    r=>{delete r.toolCalls;},
  ];
  for(const mutate of invalid) {const r=good();mutate(r);assert.throws(()=>validateToolCalls(r,input,true));}
  const duplicate=good();duplicate.toolCalls.push(structuredClone(duplicate.toolCalls[2]));
  assert.equal(validateToolCalls(duplicate,input,true).length,4);
  duplicate.toolCalls[3].arguments.choice=1;
  assert.throws(()=>validateToolCalls(duplicate,input,true));
  const sanitized=good();sanitized.toolCalls[0].result.data={token:'never persist',hidden:'arbitrary'};
  assert.ok(!JSON.stringify(validateToolCalls(sanitized,input,true)).includes('never persist'));
  const reflection={decisionId:'reflection',task:'reflect'},notes={notes:[{text:'Observed',evidence:[1]}]};
  const reply={...notes,toolCalls:evidence(reflection,notes)};
  validateToolCalls(reply,reflection,true);
  reply.toolCalls[1].arguments.notes=[];
  assert.throws(()=>validateToolCalls(reply,reflection,true));
});

test('logical identities survive retries and infected city maps exactly match engine vision',async t=>{
  const f=await fixture(t),seen=[];
  const adapter={metadata:{kind:'fixture'},async decide(input) {
    seen.push(input);return {choice:seen.length===1?-1:0,message:''};
  }};
  const s=new Session({...f,adapter});
  await s.request(nextDecision(s.record.game));
  assert.equal(seen[0].decisionId,seen[1].decisionId);
  for(const [city,view] of Object.entries(seen[0].cityObservations))assert.deepEqual(view,getGameState(s.record.game,'infected',city));
  allocate(s.record.game,{Miami:2,Atlanta:1});
  await s.request(nextDecision(s.record.game));
  assert.notEqual(seen[2].decisionId,seen[0].decisionId);
  assert.equal(Object.hasOwn(seen[2],'cityObservations'),false);
  assert.deepEqual(seen[2].player,s.record.players[seen[2].player.id]);
  const other=new Session({...f,adapter});
  await other.request(nextDecision(other.record.game));
  assert.notEqual(seen[3].decisionId,seen[0].decisionId);
});

test('tool-driven fixture campaign mutates once, reflects all five and reloads private memory',async t=>{
  const f=await fixture(t),adapter=toolAdapter(),decide=adapter.decide;
  adapter.decide=async input=>{
    const response=await decide(input);
    response.toolCalls.push(structuredClone(response.toolCalls.at(-1)));
    return response;
  };
  const session=new Session({...f,adapter,seed:2});
  const running=session.play();
  await assert.rejects(()=>session.play(),/already started/);
  const run=await running;
  assert.equal(run.status,'completed',run.error);
  assert.equal(run.transcripts.filter(t=>t.task!=='reflect').length,run.decisions);
  assert.equal(new Set(run.transcripts.map(t=>t.decisionId)).size,run.transcripts.length);
  await assert.rejects(()=>session.play(),/already started/);
  const next=await loadPlayers(f.store);
  for(const id of PLAYER_IDS) {
    assert.equal(next[id].campaigns,1);
    const reflection=run.transcripts.find(t=>t.actor===id&&t.task==='reflect');
    assert.deepEqual(reflection.input.observedEvents,run.observed[id]);
    assert.equal(reflection.input.observation,null);
    assert.equal(Object.hasOwn(reflection.input,'outcome'),false);
    assert.ok(reflection.input.observedEvents.every(event=>run.game.events.find(e=>e.id===event.id).audience.includes(id)));
    if(id==='infected')assert.deepEqual(reflection.input.cityObservations,{});
    else assert.equal(Object.hasOwn(reflection.input,'cityObservations'),false);
  }
  const nextSession=new Session({store:f.store,players:next,adapter});
  await nextSession.request(nextDecision(nextSession.record.game));
  assert.deepEqual(nextSession.record.transcripts[0].input.player.notes,next.infected.notes);
});

test('late timed-out response cannot mutate, retries use the same identity and no evidence fails closed',async t=>{
  const f=await fixture(t),ids=[];
  const adapter={metadata:{kind:'slow'},requiresToolEvidence:true,async decide(input) {
    ids.push(input.decisionId);
    await new Promise(resolve=>setTimeout(resolve,40));
    return {choice:0,message:'',toolCalls:evidence(input,{choice:0,message:''})};
  }};
  const s=new Session({...f,adapter,decisionTimeoutMs:5});
  const run=await s.play();
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(run.status,'failed');assert.equal(run.decisions,0);assert.equal(run.game.phase,'allocation');
  assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);
  assert.equal(await f.store.get('players','roster'),null);
  adapter.decide=async()=>({choice:0,message:''});
  const missing=await new Session({...f,adapter}).play();
  assert.equal(missing.status,'failed');assert.equal(missing.decisions,0);
});

test('last-player invalid reflection leaves the entire prior roster atomic',async t=>{
  const f=await fixture(t);await f.store.put('players','roster',f.players);
  const adapter=toolAdapter(),decide=adapter.decide;
  adapter.decide=async input=>{
    if(input.task==='reflect'&&input.player.id==='infected')return {notes:[{text:'Unobserved',evidence:[999999]}]};
    return decide(input);
  };
  const run=await new Session({...f,adapter}).play();
  assert.equal(run.status,'failed');assert.equal(run.game.phase,'finished');
  assert.deepEqual(await f.store.get('players','roster'),f.players);
  const retries=run.transcripts.filter(t=>t.task==='reflect'&&t.actor==='infected');
  assert.equal(retries.length,2);assert.equal(retries[0].decisionId,retries[1].decisionId);
});

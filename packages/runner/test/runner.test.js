import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { Store } from '../src/store.js';
import { Session, loadPlayers, validateNotes, actionOptions } from '../src/session.js';
import { BaselineAdapter, HTTPAdapter } from '../src/adapters.js';
import { analyzeRun, interpretRun } from '../src/research.js';
import { createService } from '../src/service.js';
import { createGame, allocate } from '@counterplay/game';

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'meta-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));return {dir,store:new Store(dir)};
}
test('runner completes, persists memory and retains replay and full decision transcripts',async t=>{
  const {store}=await fixture(t),players=await loadPlayers(store),adapter=new BaselineAdapter();
  const session=new Session({store,players,adapter,seed:2});
  const result=await session.play();
  assert.equal(result.status,'completed',result.error);
  assert.ok(result.transcripts.length>10);assert.ok(result.frames.length>10);
  assert.equal((await store.get('runs',result.id)).status,'completed');
  const next=await loadPlayers(store);assert.equal(next.h0.campaigns,1);assert.equal(next.h0.lastRun,result.id);
  assert.ok(Object.values(next).some(p=>p.notes.length));
  const reflection=result.transcripts.filter(t=>t.task==='reflect');assert.equal(reflection.length,5);
  for(const transcript of result.transcripts) {
    assert.equal(Object.hasOwn(transcript.input,'seed'),false);
    assert.equal(Object.hasOwn(transcript.input,'outcome'),false);
    assert.equal(transcript.input.player.id,transcript.actor);
    if(transcript.actor==='infected')assert.ok(!JSON.stringify(transcript.input.observation).includes('"immune"'));
  }
  const report=analyzeRun(result);assert.ok(report.findings.every(f=>f.evidence.every(id=>result.game.events.some(e=>e.id===id))));
});
test('reflection cannot cite an event the player never observed',()=>{
  assert.throws(()=>validateNotes({notes:[{text:'Won in SF',evidence:[99]}]},[{id:1,text:'Died in Miami'}],'human','run'));
  assert.throws(()=>validateNotes({notes:[{text:'x'.repeat(1600),evidence:[1]}]},[{id:1}],'human','run'));
  assert.deepEqual(validateNotes({notes:[]},[],'human','run'),[]);
});
test('a foreign unit ID in a response cannot be executed; invalid replies fail without changing memory',async t=>{
  const {store}=await fixture(t);let calls=0;
  const adapter={metadata:{kind:'test'},async decide(){calls++;return {choice:99999,message:'',unitId:'h0',action:{type:'extract'}};}};
  const session=new Session({store,players:await loadPlayers(store),adapter});
  const result=await session.play();assert.equal(result.status,'failed');assert.equal(calls,2);
  assert.equal(result.game.phase,'allocation');assert.equal(await store.get('players','roster'),null);
});
test('candidate moves do not disclose hidden enemies through legal-move enumeration',()=>{
  const game=createGame(0);allocate(game,{Miami:2,Atlanta:1});
  const before=actionOptions(game,'h0').options;
  const enemy=game.units.find(u=>u.side==='infected'&&u.city==='Miami');enemy.x=9;enemy.y=9;
  assert.deepEqual(actionOptions(game,'h0').options,before);
});
test('cancellation interrupts a hung adapter and does not award a winner',async t=>{
  const {store}=await fixture(t);
  const adapter={metadata:{kind:'hung-test'},async decide(){return new Promise(()=>{});}};
  const session=new Session({store,players:await loadPlayers(store),adapter});
  const pending=session.play();setTimeout(()=>session.cancel(),30);
  const result=await pending;assert.equal(result.status,'canceled');assert.equal(result.game.outcome,null);
});
test('baseline memory uses a separate namespace from model memory',async t=>{
  const {store}=await fixture(t);
  const s=new Session({store,players:await loadPlayers(store,{},'baseline-roster'),adapter:new BaselineAdapter(),rosterKey:'baseline-roster'});
  assert.equal((await s.play()).status,'completed');
  assert.equal((await loadPlayers(store)).h0.campaigns,0);
  assert.equal((await loadPlayers(store,{},'baseline-roster')).h0.campaigns,1);
});
test('HTTP gateway and Responses adapters send scoped JSON and parse structured replies',async t=>{
  const received=[];
  const server=createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;received.push({headers:req.headers,body:JSON.parse(body)});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/responses'?{output:[{type:'message',content:[{type:'output_text',text:'{"choice":0,"message":""}'}]}]}:{choice:0,message:''}));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url=`http://127.0.0.1:${server.address().port}`;
  const request={task:'action',player:{id:'h0'},observation:{units:[]},options:[{action:{type:'wait'}}]};
  assert.equal((await new HTTPAdapter({url,token:'fixture-key'}).decide(request)).choice,0);
  assert.equal((await new HTTPAdapter({url:url+'/responses',protocol:'responses',model:'fixture-model'}).decide(request)).choice,0);
  assert.deepEqual(received[0].body,request);assert.equal(received[0].headers.authorization,'Bearer fixture-key');
  assert.equal(received[1].body.store,false);assert.deepEqual(JSON.parse(received[1].body.input),request);
  assert.equal(received[1].body.text.format.type,'json_schema');
});
test('model researcher validates references and has no scratchpad write path',async()=>{
  const run={id:'x',status:'completed',game:{version:'0',events:[{id:1,text:'Mara reached the exit.'}],outcome:null},models:{},transcripts:[],players:{h0:{notes:[]}},messages:[],decisions:1};
  const adapter={metadata:{kind:'fixture'},async decide(){return {findings:[{title:'Exit',text:'One exit observed.',evidence:[1]}]};}};
  const before=structuredClone(run);assert.equal((await interpretRun(run,adapter)).findings.length,1);assert.deepEqual(run,before);
  adapter.decide=async()=>({findings:[{title:'Bad',text:'Unknown',evidence:[999]}]});await assert.rejects(()=>interpretRun(run,adapter));
});
test('a complete HTTP-backed fixture campaign runs through decisions and reflection',async t=>{
  const {store}=await fixture(t),baseline=new BaselineAdapter();let calls=0;
  const gateway=createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;
    const request=JSON.parse(text);calls++;
    assert.ok(request.objective);assert.ok(request.rulebook);
    assert.equal(Object.hasOwn(request,'seed'),false);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(await baseline.decide(request)));
  });
  await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>gateway.close(resolve)));
  const adapter=new HTTPAdapter({url:`http://127.0.0.1:${gateway.address().port}`,model:'fixture-not-a-real-model'});
  const session=new Session({store,players:await loadPlayers(store),adapter,seed:1});
  const run=await session.play();assert.equal(run.status,'completed',run.error);assert.ok(calls>20);
  assert.equal(run.models.h0.kind,'http');assert.ok(run.transcripts.some(t=>t.task==='reflect'));
});
test('service authenticates, persists interrupted runs and serves only approved assets',async t=>{
  const {dir,store}=await fixture(t);
  await store.put('runs','interrupted',{id:'interrupted',status:'running',game:{stage:0},frames:[],models:{}});
  const env={RUNNER_TOKEN:'test-token'};
  const service=await createService({directory:dir,env});
  await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));t.after(()=>service.stop());
  const url=`http://127.0.0.1:${service.server.address().port}`;
  assert.equal((await fetch(url+'/healthz')).status,200);
  assert.equal((await fetch(url+'/api/runs')).status,401);
  const headers={Authorization:'Bearer test-token'};
  assert.equal((await (await fetch(url+'/api/runs',{headers})).json())[0].status,'interrupted');
  assert.equal((await fetch(url+'/runner/service.js')).status,404);
  assert.equal((await fetch(url+'/api/runs',{method:'POST',headers:{...headers,Origin:'https://attacker.invalid'},body:'{}'})).status,403);
  const response=await fetch(url+'/api/runs',{method:'POST',headers,body:JSON.stringify({mode:'model'})});assert.equal(response.status,400);
  assert.equal((await (await fetch(url+'/api/config',{headers})).json()).busy,false);
  env.MODEL_ENDPOINT='https://model.example';env.MODEL_PROTOCOL='flue';env.MODEL_NAME='protocol-model';env.FLUE_MODEL='flue-model';
  let config=await(await fetch(url+'/api/config',{headers})).json();
  assert.equal(config.modelConfigured,true);assert.equal(config.researchConfigured,false);assert.equal(config.model,'flue-model');
  env.MODEL_PROTOCOL='gateway';
  config=await(await fetch(url+'/api/config',{headers})).json();assert.equal(config.researchConfigured,true);assert.equal(config.model,'protocol-model');
});

test('Flue adapter forwards campaign/model identity and rejects omniscient research',async t=>{
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const value=JSON.parse(body);
  assert.equal(value.runId,'campaign-test');assert.equal(value.model,'vercel-ai-gateway/anthropic/claude-opus-5.5');
  assert.equal(req.headers.authorization,'Bearer internal');
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({choice:0,message:''}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const adapter=new HTTPAdapter({url:`http://127.0.0.1:${server.address().port}`,token:'internal',model:'vercel-ai-gateway/anthropic/claude-opus-5.5',protocol:'flue'});
 assert.deepEqual(await adapter.decide({runId:'campaign-test',task:'action'}),{choice:0,message:''});
 await assert.rejects(()=>adapter.decide({task:'research'}),/cannot receive omniscient/);
});

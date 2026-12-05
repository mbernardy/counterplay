import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, allocate, createGame, makeCity } from '@counterplay/game';
import { Session, loadPlayers, actionOptions } from '../src/session.js';
import { Store } from '../src/store.js';
import { BaselineAdapter } from '../src/adapters.js';

async function fixture(t,adapter=new BaselineAdapter(),maxDecisions=1200) {
  const directory=await mkdtemp(join(tmpdir(),'v003-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=new Store(directory);
  return new Session({store,players:await loadPlayers(store),adapter,maxDecisions});
}

test('runner options and baseline agree with versioned hospital objectives',async()=>{
  for(const version of ['0.0.2','0.0.3'])for(const stage of [0,1,2])for(let x=0;x<10;x++) {
    const game=createGame(0);allocate(game,{Miami:2,Atlanta:1});
    Object.assign(game,{version,stage});Object.assign(game.units[0],{x,y:9});
    const decision=actionOptions(game,'h0');
    assert.equal(decision.options.some(o=>o.action.type==='extract'),stage!==2||version==='0.0.2'||x===4||x===5);
  }
  const game=createGame(0);
  Object.assign(game,{stage:2,phase:'playing',cities:{'San Francisco':makeCity('San Francisco',2)}});
  game.units=[{...game.units[0],city:'San Francisco',x:0,y:9}];
  const decision={...actionOptions(game,'h0'),unitId:'h0',task:'action'};
  const response=await new BaselineAdapter().decide(decision),chosen=decision.options[response.choice];
  assert.deepEqual(chosen.action,{type:'move',x:3,y:9});
  act(game,'h0',chosen.action);
  assert.equal(game.events.at(-1).text,'Mara moved to 3,9.');
  assert.equal(actionOptions(game,'h0').observation.units[0].x,3);
});

test('travel replies persist and reach later same-origin decisions before simultaneous movement',async t=>{
  const inputs=[];let session;
  const adapter={metadata:{kind:'fixture'},async decide(input) {
    inputs.push(input);
    assert.equal(input.task,'travel');
    assert.ok(session.record.game.units.filter(u=>u.side==='humans').every(u=>u.city==='Miami'||u.city==='Atlanta'));
    assert.deepEqual(input.observation,{from:input.player.id==='h1'?'Atlanta':'Miami'});
    assert.equal(input.cityObservations,undefined);
    if(input.player.id==='h2') {
      assert.deepEqual(input.messages.map(m=>m.text),['Meet in Denver']);
      assert.equal(input.messages[0].recipients,undefined);
      const saved=await session.store.get('runs',session.record.id);
      assert.deepEqual(saved.messages[0].recipients,['h0','h2']);
    } else assert.deepEqual(input.messages,[]);
    return {choice:input.player.id==='h0'?1:0,message:input.player.id==='h0'?'Meet in Denver':''};
  }};
  session=await fixture(t,adapter,3);
  const g=session.record.game;g.phase='travel';
  for(const u of g.units.filter(u=>u.side==='humans'))u.status=u.id==='h3'?'abandoned':'extracted';
  const result=await session.play();
  assert.equal(result.status,'failed');assert.match(result.error,/Decision limit/);
  assert.deepEqual(inputs.map(i=>i.player.id),['h0','h1','h2']);
  assert.match(inputs[0].rulebook,/zero-based x,y/);assert.match(inputs[0].rulebook,/\(4,9\) and \(5,9\)/);
  assert.match(inputs[0].rulebook,/Allies do not block sight/);assert.match(inputs[0].rulebook,/cannot be transferred/);
  assert.match(inputs[0].rulebook,/Unseen enemies may heal/);assert.match(inputs[0].rulebook,/sequential/);
  assert.equal(result.game.stage,1);assert.equal(result.game.units.find(u=>u.id==='h0').city,'Denver');
  assert.equal(result.game.units.find(u=>u.id==='h2').city,'Houston');
  const saved=await session.store.get('runs',result.id);
  assert.equal(saved.messages.length,1);assert.equal(saved.messages[0].city,'Miami');
  assert.deepEqual(saved.messages[0].recipients,['h0','h2']);
});

test('message recipients exclude other origins, infected, dead and abandoned, and remain a snapshot',async t=>{
  const session=await fixture(t),g=session.record.game;
  g.phase='travel';
  for(const u of g.units.filter(u=>u.side==='humans'))u.status='extracted';
  const sender=g.units.find(u=>u.id==='h0'),mate=g.units.find(u=>u.id==='h2');
  for(const status of ['dead','abandoned','traveling','active']) {
    mate.status=status;session.recordMessage(sender.id,status);
    assert.deepEqual(session.record.messages.at(-1).recipients,['h0']);
  }
  mate.status='extracted';mate.hp=0;session.recordMessage(sender.id,'zero health');
  assert.deepEqual(session.record.messages.at(-1).recipients,['h0']);mate.hp=10;
  session.recordMessage(sender.id,'Together');const message=session.record.messages.at(-1);
  assert.deepEqual(message.recipients,['h0','h2']);
  mate.city='Denver';mate.status='dead';assert.deepEqual(message.recipients,['h0','h2']);
  const count=session.record.messages.length;
  for(const actor of ['infected','i1','missing','h2'])session.recordMessage(actor,'No');
  session.recordMessage(sender.id,'');assert.equal(session.record.messages.length,count);
  g.phase='playing';sender.status='active';mate.city='Miami';mate.status='extracted';
  session.recordMessage(sender.id,'Combat');assert.deepEqual(session.record.messages.at(-1).recipients,['h0']);
  mate.status='active';session.recordMessage(sender.id,'Combat again');
  assert.deepEqual(session.record.messages.at(-1).recipients,['h0','h2']);
});

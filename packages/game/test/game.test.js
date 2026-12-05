import test from 'node:test';
import assert from 'node:assert/strict';
import { act, allocate, createGame, endTurn, exportRun, getGameState, lineOfSight, reachable, RULES, travel } from '../src/game.js';
import { demoStep } from '../src/demo.js';

const start=()=>{const g=createGame(0);allocate(g,{Miami:2,Atlanta:1});return g;};
const human=g=>g.units.find(u=>u.id==='h0');

test('campaign has exactly one stable immune human and fresh characters',()=>{
  const g=createGame(12);
  assert.equal(g.units.filter(u=>u.immune).length,1);
  assert.equal(human(g).immune,true);
  human(g).hp=1;
  assert.equal(human(createGame(12)).hp,10);
});
test('allocation validates the whole request before mutation and locks',()=>{
  const g=createGame();const before=structuredClone(g);
  assert.throws(()=>allocate(g,{Miami:4,Atlanta:-1}));assert.deepEqual(g,before);
  allocate(g,{Miami:1,Atlanta:2});
  assert.equal(g.units.filter(u=>u.side==='infected').length,7);
  assert.throws(()=>allocate(g,{Miami:1,Atlanta:2}));
});
test('human views are identity scoped and infected views never reveal immunity',()=>{
  const g=start();
  assert.throws(()=>getGameState(g,'h0','Atlanta'));
  const v=getGameState(g,'h0');assert.equal(v.city.name,'Miami');
  assert.equal(Object.hasOwn(v.city,'allocated'),false);
  assert.ok(v.units.every(u=>u.city==='Miami'));
  const infected=g.units.find(u=>u.city==='Miami'&&u.side==='infected');infected.x=1;infected.y=1;
  const enemyView=getGameState(g,'infected','Miami');
  assert.ok(enemyView.units.some(u=>u.id==='h0'));
  assert.ok(enemyView.units.every(u=>!Object.hasOwn(u,'immune')));
  enemyView.units[0].hp=999;assert.notEqual(g.units[0].hp,999);
  assert.ok(!getGameState(g,'h0').units.some(u=>u.city==='Atlanta'));
});
test('initial deployment briefing excludes late arrivals and immunity, and expires after allocation',()=>{
  const g=createGame(0);
  g.units.find(u=>u.id==='h2').status='traveling';
  const view=getGameState(g,'infected','Miami');
  assert.deepEqual(view.initialDeployment,[{id:'h0',name:'Mara',x:1,y:0}]);
  allocate(g,{Miami:2,Atlanta:1});
  assert.equal(getGameState(g,'infected','Miami').initialDeployment,undefined);
});
test('walls block sight including diagonal corners',()=>{
  const c={walls:['1,0']};
  assert.equal(lineOfSight(c,{x:0,y:0},{x:2,y:0}),false);
  assert.equal(lineOfSight(c,{x:0,y:0},{x:1,y:1}),false);
  assert.equal(lineOfSight(c,{x:0,y:0},{x:0,y:3}),true);
});
test('movement follows paths and cannot pass through walls, bodies or move twice',()=>{
  const g=start(),u=human(g);g.cities.Miami.walls=['0,0','2,0','1,1'];
  assert.equal(reachable(g,u).length,0);
  assert.throws(()=>act(g,u.id,{type:'move',x:1,y:2}));
  g.cities.Miami.walls=[];
  act(g,u.id,{type:'move',x:1,y:3});
  assert.throws(()=>act(g,u.id,{type:'move',x:1,y:4}));
  assert.throws(()=>act(g,u.id,{type:'move',x:20,y:0}));
});
test('combat consumes ammunition, enforces turn and action economy, and kills at zero',()=>{
  const g=start(),u=human(g),target=g.units.find(u=>u.side==='infected'&&u.city==='Miami');
  g.cities.Miami.walls=[];target.x=1;target.y=3;target.hp=3;
  act(g,u.id,{type:'attack',target:target.id,weapon:'ranged'});
  assert.equal(u.ammo,3);assert.equal(target.hp,0);assert.equal(target.status,'dead');
  assert.throws(()=>act(g,u.id,{type:'heal'}));
  endTurn(g,'Miami');assert.throws(()=>act(g,u.id,{type:'move',x:2,y:0}));
});
test('humans share city vision but not other cities, dead players stop observing',()=>{
  const g=start(),u=human(g);u.status='dead';
  assert.throws(()=>getGameState(g,u.id));
  const teammate=g.units.find(u=>u.id==='h2');teammate.x=8;teammate.y=8;
  const enemy=g.units.find(u=>u.city==='Miami'&&u.side==='infected');enemy.x=8;enemy.y=7;
  assert.ok(getGameState(g,'h2').units.some(u=>u.id===enemy.id));
  assert.throws(()=>getGameState(g,'h3','Miami'));
});
test('events are witnessed at the time, not retrospectively granted to dead players',()=>{
  const g=start(),u=human(g);u.status='dead';
  act(g,'h2',{type:'move',x:3,y:1});
  const event=g.events.at(-1);assert.ok(event.audience.includes('h2'));assert.ok(!event.audience.includes('h0'));
});
test('humans know the immune identity across cities without receiving the other city state',()=>{
  const g=start();assert.deepEqual(getGameState(g,'h1').immunePlayer,{id:'h0',name:'Mara'});
  assert.equal(getGameState(g,'h1').city.name,'Atlanta');
  assert.equal(Object.hasOwn(getGameState(g,'infected','Atlanta'),'immunePlayer'),false);
});
test('moving out of sight does not reveal the destination through the event log',()=>{
  const g=start();g.cities.Miami.walls=[];
  for(const enemy of g.units.filter(u=>u.side==='infected'&&u.city==='Miami')){enemy.x=0;enemy.y=0;}
  human(g).x=0;human(g).y=5;
  act(g,'h0',{type:'move',x:0,y:8});
  const event=getGameState(g,'infected','Miami').events.at(-1);
  assert.equal(event.text,'Mara moved out of sight.');
  assert.equal(event.views,undefined);
  assert.equal(getGameState(g,'h0').events.at(-1).text,'Mara moved to 0,8.');
});
test('extraction advances to route choice; travel preserves gear and delays arrivals',()=>{
  const g=start();
  for(const u of g.units.filter(u=>u.side==='humans')) {u.y=9;act(g,u.id,{type:'extract'});}
  assert.equal(g.phase,'travel');
  human(g).ammo=2;
  const before=structuredClone(g);assert.throws(()=>travel(g,{h0:'Denver'}));assert.deepEqual(g,before);
  travel(g,{h0:'Denver',h1:'Denver',h2:'Houston',h3:'Houston'});
  assert.equal(g.stage,1);assert.equal(human(g).immune,true);assert.equal(human(g).ammo,2);
  assert.equal(human(g).status,'traveling');assert.equal(human(g).arrival,3);
  assert.ok(!getGameState(g,'infected','Denver').units.some(u=>u.id==='h0'));
  allocate(g,{Houston:1,Denver:2});
  for(let i=0;i<2;i++){endTurn(g,'Denver');endTurn(g,'Denver');}
  assert.equal(human(g).status,'traveling');
  endTurn(g,'Denver');endTurn(g,'Denver');
  assert.equal(human(g).status,'active');
  assert.equal(g.cities.Denver.turn,4);
  assert.ok(!g.units.some(u=>u.id!=='h0'&&u.status==='active'&&u.city==='Denver'&&u.x===human(g).x&&u.y===human(g).y));
});
test('city timeout abandons rather than kills humans',()=>{
  const g=start();g.cities.Miami.turn=RULES.turnLimit;g.cities.Miami.phase='infected';
  endTurn(g,'Miami');
  assert.equal(human(g).status,'abandoned');assert.equal(human(g).hp,10);
  assert.equal(g.cities.Atlanta.status,'active');assert.equal(g.phase,'playing');
});
test('immune death immediately ends the campaign',()=>{
  const g=start(),u=human(g),enemy=g.units.find(u=>u.city==='Miami'&&u.kind==='runner');
  enemy.x=u.x;enemy.y=u.y+1;u.hp=2;endTurn(g,'Miami');
  act(g,enemy.id,{type:'attack',target:u.id,weapon:'melee'});
  assert.equal(g.outcome.winner,'infected');assert.equal(g.phase,'finished');
});
test('hospital extraction wins and exported data cannot mutate the game',()=>{
  const g=start();g.stage=2;human(g).x=4;human(g).y=9;act(g,'h0',{type:'extract'});
  assert.equal(g.outcome.winner,'humans');
  const out=exportRun(g);out.events.length=0;assert.ok(g.events.length>0);
});
test('scripted campaigns terminate and stay deterministic over multiple seeds',()=>{
  for(let seed=0;seed<12;seed++) {
    const run=()=>{const g=createGame(seed);let i=0;while(g.phase!=='finished'&&i++<500)demoStep(g);assert.equal(g.phase,'finished');return exportRun(g);};
    assert.deepEqual(run(),run());
  }
});

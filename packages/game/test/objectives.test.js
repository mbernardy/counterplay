import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createGame, exitTiles, getGameState, isExit, makeCity, VERSION } from '../src/game.js';

function finalGame(version=VERSION) {
  const g=createGame(0);
  Object.assign(g,{version,stage:2,phase:'playing',cities:{'San Francisco':makeCity('San Francisco',2)}});
  g.units=g.units.filter(u=>u.side==='humans');
  for(const u of g.units)Object.assign(u,{city:'San Francisco',status:u.id==='h0'?'active':'dead'});
  return g;
}

test('new hospital extraction accepts exactly (4,9) and (5,9), rejecting other tiles without mutation',()=>{
  assert.equal(VERSION,'0.0.3');
  for(let y=0;y<10;y++)for(let x=0;x<10;x++) {
    const g=finalGame(),u=g.units[0];Object.assign(u,{x,y});
    const before=structuredClone(g);
    if(y===9&&(x===4||x===5)) {
      act(g,u.id,{type:'extract'});assert.equal(g.outcome.winner,'humans');
    } else {
      assert.throws(()=>act(g,u.id,{type:'extract'}),/exit/);assert.deepEqual(g,before);
    }
  }
});

test('earlier stages and historic final maps retain all ten exits',()=>{
  for(const stage of [0,1,2])for(const version of ['0.0.2','0.0.3']) {
    const expected=stage===2&&version==='0.0.3'?[4,5]:[0,1,2,3,4,5,6,7,8,9];
    assert.deepEqual(exitTiles({version,stage}),expected.map(x=>({x,y:9})));
    for(const x of expected) {
      const g=finalGame(version);g.stage=stage;Object.assign(g.units[0],{x,y:9});
      act(g,'h0',{type:'extract'});assert.equal(g.units[0].status,'extracted');
    }
  }
  assert.equal(isExit({version:VERSION,stage:2},{x:4.5,y:9}),false);
  assert.equal(isExit({version:VERSION,stage:0},{x:10,y:9}),false);
});

test('public objectives reveal no units and historic prose and frames remain untouched',()=>{
  const g=finalGame('0.0.2');
  g.events.push({id:2,city:'San Francisco',text:'Mara moved to 1,9.',audience:['spectator']});
  const before=structuredClone(g),view=getGameState(g,'infected','San Francisco');
  assert.deepEqual(view.exits,exitTiles(g));assert.deepEqual(view.units,[]);
  assert.equal(view.version,'0.0.2');
  assert.equal(getGameState(g,'spectator','San Francisco').events.at(-1).text,'Mara moved to 1,9.');
  assert.deepEqual(g,before);
  g.version=VERSION;
  assert.deepEqual(getGameState(g,'infected','San Francisco').exits,[{x:4,y:9},{x:5,y:9}]);
});

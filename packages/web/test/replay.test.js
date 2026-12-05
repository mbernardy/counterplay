import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { createGame, getGameState, exitTiles, isExit, key, makeCity, reachable, STAGES, RULES } from '@counterplay/game';

test('actual replay renderer uses recorded exits and version, zero-based labels, and original event text',async()=>{
  const source=await readFile(new URL('../src/lab.js',import.meta.url),'utf8');
  // Run the real renderer with a minimal DOM; omit networking and event bindings.
  const rendering=source.slice(source.indexOf('\n')+1,source.indexOf("$('launch').onsubmit"));
  for(const version of ['0.0.2','0.0.3']) {
    const game=createGame(0);
    Object.assign(game,{version,stage:2,cities:{'San Francisco':makeCity('San Francisco',2)},units:[]});
    game.events.push({id:2,city:'San Francisco',text:'Mara moved to 1,9.',audience:['spectator']});
    const elements=Object.fromEntries(['view','city','board','events','view-status'].map(id=>[id,{value:id==='view'?'spectator':'San Francisco',innerHTML:'',textContent:''}]));
    const context=createContext({getGameState,isExit,key,game,document:{getElementById:id=>elements[id]},sessionStorage:{getItem:()=>null}});
    const before=structuredClone(game);
    runInContext(rendering+'\ncurrent={frame:{game}};renderBoard();',context);
    assert.equal((elements.board.innerHTML.match(/class="tile [^"]*exit/g)||[]).length,version==='0.0.2'?10:2);
    assert.match(elements.board.innerHTML,/title="4,9"/);
    assert.match(elements.board.innerHTML,/title="0,0"/);
    assert.match(elements['view-status'].textContent,new RegExp(`v${version}`));
    assert.ok(elements.events.innerHTML.includes('Mara moved to 1,9.'));
    assert.deepEqual(game,before);
  }
});

test('sandbox hospital highlights and Extract control agree for allowed and rejected positions',async()=>{
  const source=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
  const rendering=source.slice(source.indexOf('\n\n')+2,source.indexOf('function bind()'));
  for(const x of [0,4,5,9]) {
    const fixture=createGame(0);
    Object.assign(fixture,{stage:2,phase:'playing',cities:{'San Francisco':makeCity('San Francisco',2)}});
    fixture.units=[{...fixture.units[0],city:'San Francisco',x,y:9}];
    const app={innerHTML:''};
    const context=createContext({createGame,getGameState,exitTiles,isExit,key,reachable,STAGES,RULES,fixture,document:{querySelector:()=>app}});
    runInContext(rendering+'\nfunction bind() {}\ngame=fixture;cityName="San Francisco";render();',context);
    assert.equal((app.innerHTML.match(/class="tile [^"]*exit/g)||[]).length,2);
    assert.match(app.innerHTML,/aria-label="4,9[^\"]* exit"/);
    assert.match(app.innerHTML,/aria-label="5,9[^\"]* exit"/);
    const extract=app.innerHTML.match(/<button data-action="extract"[^>]*>/)[0];
    assert.equal(extract.includes('disabled'),x!==4&&x!==5);
  }
});
